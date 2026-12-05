import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { loadProfile } from '../lib/profile.mjs'
import { readCanonical, compileTokens } from '../lib/compiler.mjs'
import { createPlan, fromSnapshot, tokenChanges, verifyReadback } from '../lib/exchange.mjs'

const profile = loadProfile(fileURLToPath(new URL('./fixtures/minimal', import.meta.url)))
const empty = () => ({ fileKey: 'demo', collections: [], variables: [], textStyles: [], effectStyles: [] })
function snapshotOf(plan) {
  const snapshot = empty()
  for (const item of plan.variables) {
    if (!snapshot.collections.some(c => c.name === item.collection)) {
      snapshot.collections.push({ name: item.collection, id: item.collection, defaultModeId: 'm', modes: [{ modeId: 'm' }] })
    }
    let value = item.value
    if (value.alias) value = { type: 'VARIABLE_ALIAS', id: value.alias.collection + '/' + value.alias.name }
    else if (item.resolvedType === 'COLOR') value = Object.fromEntries(Object.entries(value).map(([key, n]) => [key, Math.fround(n)]))
    snapshot.variables.push({ id: item.collection + '/' + item.name, variableCollectionId: item.collection,
      name: item.name, scopes: item.scopes, resolvedType: item.resolvedType, description: item.description, valuesByMode: { m: value } })
  }
  for (const style of plan.styles) {
    const target = style.kind === 'typography' ? snapshot.textStyles : snapshot.effectStyles
    target.push({ ...style.fields, name: style.name, id: style.name,
      ...(style.kind === 'typography' ? { fontName: { family: style.families[0], style: 'Regular' } } : {}) })
  }
  return snapshot
}

test('profile names, partial dark themes, aliases and rem units round trip; unrelated data is left outside', () => {
  const docs = readCanonical(profile)
  const plan = createPlan(profile, empty(), docs)
  assert.deepEqual(plan.variables.find(v => v.name === 'gutter'), { name: 'gutter', collection: 'Scale',
    description: 'Spacing scale.', id: undefined, collectionId: undefined, value: 20, resolvedType: 'FLOAT', scopes: ['GAP'] })
  const snap = snapshotOf(plan)
  snap.collections.push({ name: 'Unmanaged', id: 'extra', modes: [{ modeId: 'a' }, { modeId: 'b' }] })
  snap.variables.push({ id: 'other', variableCollectionId: 'extra', name: 'other' })
  snap.textStyles.push({ name: 'TypographyElsewhere/Name' }, { name: 'Typewriter/Name' })
  snap.effectStyles.push({ name: 'External/FX' })
  assert.deepEqual(fromSnapshot(profile, snap, docs), { docs, skippedStyles: [] })
  verifyReadback(profile, snap, docs)
  const gutter = snap.variables.find(v => v.name === 'gutter')
  gutter.valuesByMode.m = 30
  const changed = fromSnapshot(profile, snap, docs)
  assert.deepEqual(tokenChanges(docs, changed.docs), { added: [], updated: ['primitives/gutter'] })
  assert.match(compileTokens(profile, changed.docs).css, /--gutter: 1.5rem/)
  assert.throws(() => verifyReadback(profile, snap, docs), /read-back differs/)
  const existing = createPlan(profile, snap, docs)
  gutter.id = 'recreated'
  assert.throws(() => verifyReadback(profile, snap, docs, existing), /identity changed/)
})

test('checks actual scopes, shadow/text ownership and unsupported properties before updating existing styles', () => {
  const docs = readCanonical(profile)
  docs.typography = { body: { $type: 'typography', $description: 'Body', $value: {
    fontFamily: ['Available', 'sans-serif'], fontSize: '{gutter}', fontWeight: 'regular',
    lineHeight: 1.5, letterSpacing: { unit: 'px', value: 0 },
  }, $extensions: { [profile.figma.figmaExtension]: { name: 'Type/Body' } } } }
  const snap = snapshotOf(createPlan(profile, empty(), docs))
  const copy = fromSnapshot(profile, snap, docs)
  assert.deepEqual(copy.docs, docs)
  snap.textStyles[0].fontSize = 15
  assert.equal(fromSnapshot(profile, snap, docs).docs.typography.body.$value.fontSize.value, 15)
  snap.textStyles[0].fontName.style = 'Italic'
  assert.throws(() => createPlan(profile, snap, docs), /Unsupported fields/)
  snap.textStyles = []
  snap.variables[0].scopes = ['TEXT_FILL']
  assert.throws(() => verifyReadback(profile, snap, docs), /read-back differs/)
  docs.typography.body.$extensions[profile.figma.figmaExtension].name = 'NotOwned/Body'
  assert.throws(() => createPlan(profile, empty(), docs), /ownership/)
})

test('keeps inherited token types, profile extensions and external alias diagnostics', () => {
  const docs = readCanonical(profile)
  docs.primitives.$type = docs.primitives.gutter.$type
  delete docs.primitives.gutter.$type
  docs.primitives.gutter.$extensions = { retain: 12 }
  const snap = snapshotOf(createPlan(profile, empty(), docs))
  assert.deepEqual(fromSnapshot(profile, snap, docs).docs, docs)
  const gutter = snap.variables.find(v => v.id === 'Scale/gutter')
  snap.variables.push({ ...gutter, id: 'Scale/new', name: 'More/Value 1' })
  const imported = fromSnapshot(profile, snap, docs).docs
  assert.equal(imported.primitives.more['value-1'].$extensions[profile.figma.figmaExtension].name, 'More/Value 1')
  gutter.valuesByMode.m = { type: 'VARIABLE_ALIAS', id: 'external' }
  assert.throws(() => fromSnapshot(profile, snap, docs), /external alias/)
})

for (const aliasFirst of [true, false]) {
  test('imports new same-theme and sparse dark aliases independent of target order: ' + aliasFirst, () => {
    const docs = readCanonical(profile)
    const snap = snapshotOf(createPlan(profile, empty(), docs))
    const accent = snap.variables.find(v => v.id === 'Day/accent')
    const fresh = { ...accent, id: 'new', name: 'Fresh' }
    const alias = { ...accent, id: 'alias', name: 'FreshAlias', valuesByMode: { m: { type: 'VARIABLE_ALIAS', id: fresh.id } } }
    const dark = { ...alias, id: 'dark-alias', name: 'FreshAlias', variableCollectionId: 'Night' }
    snap.variables.push(...(aliasFirst ? [dark, alias, fresh] : [fresh, alias, dark]))
    const pulled = fromSnapshot(profile, snap, docs).docs
    assert.equal(pulled['colors-light'].freshalias.$value, '{fresh}')
    assert.equal(pulled['colors-dark'].freshalias.$value, '{fresh}')
    assert.deepEqual(createPlan(profile, snap, pulled).variables.find(v => v.id === dark.id).value, {
      alias: { collection: 'Day', name: 'Fresh' },
    })
    snap.variables.push({ ...fresh, id: 'dark-shadow', variableCollectionId: 'Night' })
    assert.throws(() => fromSnapshot(profile, snap, docs), /cross-theme/)
  })
}

test('pull retains materialized style references and imports only independent edits', () => {
  const docs = readCanonical(profile)
  const t = (type, name, value) => ({ $type: type, $description: name, $value: value,
    $extensions: { [profile.figma.figmaExtension]: { name } } })
  docs.typography.base = t('typography', 'Type/Base', { fontFamily: 'FAMILY', fontWeight: 'extra-light',
    fontSize: '{gutter}', lineHeight: 1.5, letterSpacing: { unit: 'rem', value: 0.1 } })
  docs.typography.link = t('typography', 'Type/Link', '{base}')
  docs.effects.floating = t('shadow', 'Elevation/Base', { offsetX: { unit: 'rem', value: 0.5 },
    offsetY: '{gutter}', blur: '{gutter}', spread: { unit: 'px', value: 0 },
    color: { colorSpace: 'srgb', components: [0, 0, 0] } })
  docs.effects.clone = t('shadow', 'Elevation/Link', '{floating}')
  const snap = snapshotOf(createPlan(profile, empty(), docs))
  snap.textStyles.forEach(s => { s.fontName = { family: 'Family', style: 'UltraLight' } })
  verifyReadback(profile, snap, docs)
  snap.variables.find(v => v.name === 'gutter').valuesByMode.m = 30
  const pull = () => fromSnapshot(profile, snap, docs).docs
  assert.deepEqual(tokenChanges(docs, pull()), { added: [], updated: ['primitives/gutter'] })
  assert.throws(() => verifyReadback(profile, snap, pull()), /differs at style/)

  // A Figma style follows one changed primitive; independent edits to other fields still reach code.
  const base = snap.textStyles.find(s => s.name === 'Type/Base')
  base.fontSize = 30
  base.letterSpacing = { value: 4, unit: 'PIXELS' }
  const linked = snap.textStyles.find(s => s.name === 'Type/Link')
  linked.letterSpacing = { value: 4, unit: 'PIXELS' }
  const shadow = snap.effectStyles.find(s => s.name === 'Elevation/Base')
  shadow.effects[0].radius = 30
  shadow.effects[0].offset.x = 15
  let next = pull()
  assert.equal(next.typography.base.$value.fontSize, '{gutter}')
  assert.deepEqual(next.typography.base.$value.letterSpacing, { value: 0.2, unit: 'rem' })
  assert.equal(next.typography.link.$value, '{base}')
  assert.equal(next.effects.clone.$value, '{floating}')
  assert.deepEqual(next.effects.floating.$value.offsetX, { value: 0.75, unit: 'rem' })
  assert.equal(next.effects.floating.$value.offsetY, '{gutter}')
  assert.equal(next.effects.floating.$value.blur, '{gutter}')
  // A genuinely different size detaches just that one field.
  base.fontSize = 26
  next = pull()
  assert.deepEqual(next.typography.base.$value.fontSize, { value: 26, unit: 'px' })
  assert.equal(next.typography.base.$value.fontWeight, 'extra-light')
})
