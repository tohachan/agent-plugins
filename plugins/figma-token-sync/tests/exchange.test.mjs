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
  snap.textStyles[0].fontName.style = 'Oblique'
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

test('bound composite styles round trip physical IDs, field units and per-layer roles', () => {
  const docs = readCanonical(profile)
  const snap = snapshotOf(createPlan(profile, empty(), docs))
  const alias = id => ({ type: 'VARIABLE_ALIAS', id })
  const size = snap.variables.find(v => v.name === 'gutter')
  const color = snap.variables.find(v => v.variableCollectionId === 'Day' && v.resolvedType === 'COLOR' && !v.valuesByMode.m.type)
  const dark = snap.variables.find(v => v.variableCollectionId === 'Night' && v.name === color.name)
  assert.ok(dark)
  const leading = { ...size, id: 'lead', name: 'leading', scopes: ['LINE_HEIGHT'], valuesByMode: { m: 30 } }
  snap.variables.push(leading)
  snap.textStyles.push({
    id: 'body', name: 'Type/Bound', fontName: { family: 'Inter', style: 'Regular', variationSettings: { wght: 400, slnt: 0 } },
    fontSize: 20, lineHeight: { unit: 'PIXELS', value: 30 }, letterSpacing: { unit: 'PIXELS', value: 0 },
    boundVariables: { fontSize: alias(size.id), lineHeight: alias(leading.id) },
  })
  const layer = v => ({ type: 'DROP_SHADOW', color: { r: 1, g: 0, b: 0, a: 1 }, offset: { x: 1, y: 0 },
    radius: 2, boundVariables: { color: alias(v.id) } })
  snap.effectStyles.push({ id: 'e', name: 'Elevation/Bound', effects: [layer(color), layer(dark)],
    boundVariables: { effects: [alias(color.id), alias(dark.id)] } })
  const next = fromSnapshot(profile, snap, docs).docs
  const body = next.typography.type.bound
  const shadow = next.effects.elevation.bound
  assert.equal(body.$value.fontSize, '{gutter}')
  assert.equal(body.$value.lineHeight, 1.5)
  assert.equal(body.$extensions[profile.figma.figmaExtension].bindings.lineHeight.unit, 'PIXELS')
  assert.deepEqual(shadow.$value[1].color.components.map(Math.fround), [dark.valuesByMode.m.r, dark.valuesByMode.m.g, dark.valuesByMode.m.b])
  assert.deepEqual(fromSnapshot(profile, snap, next).docs, next)
  const plan = createPlan(profile, snap, next)
  const effect = plan.styles.find(style => style.id === 'e')
  assert.equal(effect.bindings['effects.0.color'].id, color.id)
  assert.equal(effect.bindings['effects.1.color'].id, dark.id)
  assert.equal(plan.styles.find(style => style.id === 'body').fields.lineHeight.unit, 'PIXELS')
  const boundSize = snap.textStyles.at(-1)
  delete boundSize.boundVariables.fontSize
  assert.deepEqual(fromSnapshot(profile, snap, next).docs.typography.type.bound.$value.fontSize, {value: 20, unit: 'px'})
  const unsupported = { ...boundSize, name: 'Type/New', boundVariables: { paragraphSpacing: alias(size.id) } }
  snap.textStyles.push(unsupported, { ...unsupported, name: 'Other/Excluded' })
  assert.match(fromSnapshot(profile, snap, next).skippedStyles[0], /Type\/New\.paragraphSpacing/)
  boundSize.boundVariables.lineHeight = alias('external')
  assert.throws(() => fromSnapshot(profile, snap, next), /Type\/Bound\.lineHeight.*external/)
})

test('readback catches loss or substitution of a native binding for equal-valued variables', () => {
  const docs = readCanonical(profile)
  const snap = snapshotOf(createPlan(profile, empty(), docs))
  const size = snap.variables.find(v => v.name === 'gutter')
  snap.variables.push({ ...size, id: 'same-value', name: 'equal' })
  snap.textStyles.push({ name: 'Type/Ref', id: 'style', fontName: {family:'Inter',style:'Regular'},
    fontSize: 20, lineHeight: {unit:'PIXELS',value:20}, letterSpacing: {unit:'PIXELS',value:0},
    boundVariables: {fontSize: {type:'VARIABLE_ALIAS',id:size.id}} })
  const next = fromSnapshot(profile, snap, docs).docs
  verifyReadback(profile, snap, next)
  snap.textStyles[0].boundVariables.fontSize.id = 'same-value'
  assert.throws(() => verifyReadback(profile, snap, next), /differs at style bindings Type\/Ref/)
})

test('size-bound typography keeps adjacent native units after its size changes', () => {
  const docs = readCanonical(profile)
  const snap = snapshotOf(createPlan(profile, empty(), docs))
  const size = snap.variables.find(v => v.name === 'gutter')
  snap.textStyles.push({ name: 'Type/Body', id: 'body', fontName: {family:'Inter',style:'Regular'},
    fontSize: 20, lineHeight: {unit:'PIXELS',value:24}, letterSpacing: {unit:'PERCENT',value:10},
    boundVariables: {fontSize: {type:'VARIABLE_ALIAS',id:size.id}} })
  const next = fromSnapshot(profile, snap, docs).docs
  let style = createPlan(profile, snap, next).styles[0]
  assert.deepEqual(style.fields.letterSpacing, {unit:'PERCENT',value:10})
  assert.deepEqual(style.fields.lineHeight, {unit:'PIXELS',value:24})
  verifyReadback(profile, snap, next)
  size.valuesByMode.m = 30
  const changed = fromSnapshot(profile, snap, next).docs
  assert.equal(changed.typography.type.body.$value.lineHeight, 0.8)
  assert.deepEqual(changed.typography.type.body.$value.letterSpacing, {value:3,unit:'px'})
  style = createPlan(profile, snap, changed).styles[0]
  assert.deepEqual(style.fields.letterSpacing, {unit:'PERCENT',value:10})
  assert.deepEqual(style.fields.lineHeight, {unit:'PIXELS',value:24})
  assert.deepEqual(fromSnapshot(profile, snap, changed).docs, changed)
})

test('imports a physical layer binding inside a multi-layer shadow alias and keeps an unrelated layer alias', () => {
  const docs = readCanonical(profile)
  const px = value => ({value, unit:'px'})
  const layer = { color: '{accent}', blur: px(4), spread: px(0), offsetX: px(0), offsetY: px(2) }
  const shadow = $value => ({$value, $type: 'shadow', $description:''})
  docs.effects = { Elevation: {
    Group: shadow([layer, { ...layer, inset: true }]), Single: shadow(layer),
    Composite: shadow(['{Elevation.Group}', '{Elevation.Single}']),
  }}
  const snap = snapshotOf(createPlan(profile, empty(), docs))
  const target = snap.variables.find(v => v.variableCollectionId === 'Day' && v.name === 'accent')
  const style = snap.effectStyles.find(s => s.name === 'Elevation/Composite')
  style.effects[1].boundVariables = {color: {type:'VARIABLE_ALIAS',id:target.id}}
  const next = fromSnapshot(profile, snap, docs).docs
  const composite = next.effects.Elevation.Composite
  assert.equal(composite.$value.length, 3)
  assert.equal(composite.$value[1].color, '{accent}')
  assert.equal(composite.$value[2], '{Elevation.Single}')
  assert.equal(composite.$extensions[profile.figma.figmaExtension].bindings['effects.1.color'].path, 'accent')
  compileTokens(profile, next)
  verifyReadback(profile, snap, next)
  assert.deepEqual(fromSnapshot(profile, snap, next).docs, next)
})
