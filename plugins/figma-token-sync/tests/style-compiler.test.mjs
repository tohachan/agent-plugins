import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { compileTokens, readCanonical } from '../lib/compiler.mjs'
import { loadProfile } from '../lib/profile.mjs'

const profile = loadProfile(fileURLToPath(new URL('./fixtures/minimal', import.meta.url)))
const px = value => ({ value, unit: 'px' })
const token = ($type, $value) => ({ $type, $value, $description: '' })
const primitive = path => ({ role: 'primitives', path })
const extension = bindings => ({ [profile.figma.figmaExtension]: { bindings } })

function sample() {
  const docs = readCanonical(profile)
  docs.primitives.size = token('dimension', px(16))
  docs.primitives.leading = token('number', 24)
  docs.typography.body = { ...token('typography', {
    fontFamily: 'Inter', fontWeight: 400, fontSize: '{size}', lineHeight: 1.5, letterSpacing: px(0),
  }), $extensions: extension({ fontSize: primitive('size'), lineHeight: { ...primitive('leading'), unit: 'PIXELS' } }) }
  const layer = { color: '{action}', offsetX: px(0), offsetY: px(2), blur: px(4), spread: px(0) }
  docs.effects.card = { ...token('shadow', [layer, { ...layer, color: docs['colors-dark'].accent.$value, inset: true }]),
    $extensions: extension({ 'effects.0.color': { role: 'colors-light', path: 'action' },
      'effects.1.color': { role: 'colors-dark', path: 'accent' } }) }
  return docs
}

test('bound typography uses the current variable value and the declared pixel or percent unit in both offline outputs', () => {
  const docs = sample()
  const result = compileTokens(profile, docs)
  assert.match(result.css, /--body: 400 var\(--size\)\/calc\(var\(--leading\) \* 1px\) Inter/)
  assert.match(result.typescript, /"body": "400 16px\/24px Inter"/)
  docs.primitives.leading.$value = 150
  docs.typography.body.$extensions['example.design'].bindings.lineHeight.unit = 'PERCENT'
  const percent = compileTokens(profile, docs)
  assert.match(percent.css, /calc\(var\(--leading\) \* 1%\)/)
  assert.match(percent.typescript, /"body": "400 16px\/150% Inter"/)
  docs.primitives.leading = token('dimension', { value: 1.25, unit: 'rem' })
  docs.typography.body.$extensions['example.design'].bindings.lineHeight.unit = 'PIXELS'
  assert.match(compileTokens(profile, docs).typescript, /"body": "400 16px\/1.25rem Inter"/)
})

test('two Starter shadow layers keep their physical color targets when a theme uses the same token name', () => {
  const result = compileTokens(profile, sample())
  assert.match(result.css, /--card: 0px 2px 4px 0px var\(--action\), inset 0px 2px 4px 0px #ff6600;/)
  assert.match(result.css, /--card: 0px 2px 4px 0px #0066ff, inset 0px 2px 4px 0px var\(--accent\);/)
  assert.equal(result.typescript.split('"card": "0px 2px 4px 0px #0066ff, inset 0px 2px 4px 0px #ff6600"').length - 1, 2)
})

test('a shared palette follows the active mode, including aliases inherited from its light document', () => {
  const docs = sample()
  const shared = { ...profile, figma: { ...profile.figma, modes: { 'colors-light': 'Light', 'colors-dark': 'Dark' },
    collections: { ...profile.figma.collections, 'colors-light': 'Palette', 'colors-dark': 'Palette' } } }
  const result = compileTokens(shared, docs)
  assert.match(result.typescript, /"light":[\s\S]*?"card": "0px 2px 4px 0px #0066ff, inset 0px 2px 4px 0px #0066ff"/)
  assert.match(result.typescript, /"dark":[\s\S]*?"card": "0px 2px 4px 0px #ff6600, inset 0px 2px 4px 0px #ff6600"/)
})

test('invalid field, unsupported target type, and missing physical color all identify the style field', () => {
  const docs = sample()
  const bindings = docs.typography.body.$extensions['example.design'].bindings
  bindings.lineHeight = { ...primitive('size'), unit: 'PERCENT' }
  assert.throws(() => compileTokens(profile, docs), /body\.lineHeight.*number/)
  delete bindings.lineHeight
  bindings.letterSpacing = primitive('size')
  assert.throws(() => compileTokens(profile, docs), /body\.letterSpacing.*unsupported/)
  delete bindings.letterSpacing
  docs.effects.card.$extensions['example.design'].bindings['effects.1.color'].path = 'action'
  assert.throws(() => compileTokens(profile, docs), /card\.effects\.1\.color.*colors-dark\/action/)
})

test('changing a bound text size retains unbound native line height and relative tracking', () => {
  const docs = sample()
  const style = docs.typography.body
  style.$value.letterSpacing = px(2)
  style.$value.lineHeight = 1.2
  const ext = style.$extensions['example.design']
  delete ext.bindings.lineHeight
  ext.textMetrics = { lineHeight: { unit: 'PIXELS', value: 24 }, letterSpacing: { unit: 'PERCENT', value: 10 } }
  for (const size of [20, 30]) {
    docs.primitives.size.$value = px(size)
    const outputs = compileTokens(profile, docs)
    assert.match(outputs.css, /--body: 400 var\(--size\)\/24px Inter;/)
    assert.match(outputs.css, /--body-letter-spacing: 0\.1em;/)
    assert.ok(outputs.typescript.includes('"body": "400 ' + size + 'px/24px Inter"'))
    assert.ok(outputs.typescript.includes('"body-letter-spacing": "0.1em"'))
  }
  ext.textMetrics.letterSpacing.unit = 'PIXELS'
  assert.throws(() => compileTokens(profile, docs), /letterSpacing/)
})
