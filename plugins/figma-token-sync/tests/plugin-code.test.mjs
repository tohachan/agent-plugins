import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { fileURLToPath } from 'node:url'
import { createPlan, fromSnapshot, verifyReadback } from '../lib/exchange.mjs'
import { readCanonical, compileTokens } from '../lib/compiler.mjs'
import { loadProfile } from '../lib/profile.mjs'
import recording from './fixtures/multimode/before.json' with { type: 'json' }
import { pushCode, snapshotCode } from '../lib/plugin-code.mjs'

function fixture() {
  const collections = []
  const variables = []
  let id = 0
  const figma = {
    fileKey: 'test', root: { name: 'Design system' },
    getLocalTextStylesAsync: async () => [{ id: 'text', name: 'Body', fontSize: 14 }],
    getLocalEffectStylesAsync: async () => [{ id: 'effect', name: 'Elevation', effects: [] }],
    variables: {
      getLocalVariableCollectionsAsync: async () => collections,
      getLocalVariablesAsync: async () => variables,
      createVariableAlias: variable => ({ type: 'VARIABLE_ALIAS', id: variable.id }),
      createVariableCollection(name) {
        const collection = {
          id: String(++id), name, defaultModeId: 'single', modes: [{ name: 'Default', modeId: 'single' }],
          remove: () => collections.splice(collections.indexOf(collection), 1),
        }
        collections.push(collection)
        return collection
      },
      createVariable(name, collection, resolvedType) {
        const variable = {
          id: String(++id), name, variableCollectionId: collection.id, resolvedType,
          description: '', scopes: ['ALL_SCOPES'], valuesByMode: {},
          setValueForMode(mode, value) { this.valuesByMode[mode] = value },
          remove: () => variables.splice(variables.indexOf(variable), 1),
        }
        variables.push(variable)
        return variable
      },
    },
  }
  async function run(script) {
    const result = await runInNewContext('(async function(){' + script + '})()', { figma })
    return JSON.parse(JSON.stringify(result))
  }
  return { collections, variables, run, figma }
}

const base = {
  collection: 'spacing-light', name: 'small', value: 4, resolvedType: 'FLOAT',
  scopes: ['GAP'], description: 'Compact spacing.',
}
const alias = {
  ...base, name: 'gap', collection: 'semantic-light',
  value: { alias: { name: base.name, collection: base.collection } },
}
const code = (variables, fileKey = 'test') => pushCode({ fileKey, variables })

test('reads styles and modes, creates an alias across collections, and repeats without duplicates', async () => {
  const { run } = fixture()
  const empty = await run(snapshotCode())
  assert.equal(empty.textStyles[0].fontSize, 14)
  assert.equal(empty.effectStyles[0].name, 'Elevation')
  assert.equal(empty.variables.length, 0)
  assert.equal((await run(code([alias, base]))).created, 2)
  const snapshot = await run(snapshotCode())
  const original = snapshot.variables.find(v => v.name === base.name)
  assert.deepEqual(snapshot.variables[1].valuesByMode.single, { type: 'VARIABLE_ALIAS', id: original.id })
  assert.equal(snapshot.collections[0].modes.length, 1)
  assert.equal((await run(code([alias, base]))).unchanged, 2)
  const changed = { ...base, id: original.id, collectionId: original.variableCollectionId, value: 6 }
  assert.equal((await run(code([alias, changed]))).updated, 1)
  assert.equal((await run(snapshotCode())).variables[0].valuesByMode.single, 6)
})

test('rejects stale identity, multiple modes, invalid references and wrong file before any writes', async () => {
  const { run, collections, variables } = fixture()
  assert.throws(() => code([alias]), /Invalid alias/)
  assert.throws(() => code([base, base]), /Duplicate/)
  assert.throws(() => code([base, { ...alias, value: { alias } }]), /cycle/)
  await assert.rejects(run(code([base], 'wrong')), /file/)
  assert.equal(collections.length, 0)
  await run(code([base]))
  await assert.rejects(run(code([alias, { ...base, id: 'stale' }])), /variable/)
  collections[0].modes.push({ modeId: 'unexpected' })
  await assert.rejects(run(code([alias, base])), /multi-mode/)
  assert.equal(collections.length, 1)
  assert.equal(variables.length, 1)
})

test('restores earlier values and removes newly created objects on a failed write', async () => {
  const { run, variables } = fixture()
  await run(code([base]))
  const original = variables[0]
  Object.defineProperty(original, 'scopes', {
    get: () => ['GAP'],
    set: () => { throw new Error('Unsupported scope') },
  })
  const before = await run(snapshotCode())
  await assert.rejects(run(code([
    { ...base, name: 'large', collection: 'another' }, { ...base, value: 5, scopes: ['INVALID'] },
  ])), /Unsupported scope/)
  assert.deepEqual(await run(snapshotCode()), before)
})

test('checks a fresh baseline inside the write batch before any mutation', async () => {
  const { run, variables } = fixture()
  await run(code([base]))
  const before = await run(snapshotCode())
  variables[0].description = 'Designer edited while planning'
  await assert.rejects(run(pushCode({ fileKey: 'test', variables: [base] }, before)), /changed after the snapshot/)
  assert.equal(variables[0].description, 'Designer edited while planning')
})

test('one shared palette keeps physical IDs, mode-specific aliases, sparse overrides and the unselected default', async () => {
  const profile = loadProfile(fileURLToPath(new URL('./fixtures/minimal', import.meta.url)))
  Object.assign(profile.figma.collections, {'colors-light': 'Palette', 'colors-dark': 'Palette'})
  profile.figma.modes = {'colors-light': 'Light', 'colors-dark': 'Dark'}
  const {collections, variables, run} = fixture()
  const original = structuredClone(recording)
  collections.push(...original.collections)
  variables.push(...original.variables.map(v => Object.assign(v, {setValueForMode(mode, value) { this.valuesByMode[mode] = value }})))
  const before = await run(snapshotCode())
  const docs = readCanonical(profile)
  delete docs.primitives.gutter
  assert.deepEqual(fromSnapshot(profile, before, docs).docs, docs)
  verifyReadback(profile, before, docs)
  docs['colors-dark'].accent.$value.components[1] = 0.8
  docs['colors-dark'].action = {...structuredClone(docs['colors-light'].action), $value: structuredClone(docs['colors-dark'].accent.$value)}
  const plan = createPlan(profile, before, docs)
  assert.equal((await run(pushCode(plan, before))).updated, 2)
  const after = await run(snapshotCode())
  verifyReadback(profile, after, docs, plan)
  assert.deepEqual(fromSnapshot(profile, after, docs).docs, docs)
  for (const [i, v] of after.variables.entries()) {
    assert.equal(v.id, before.variables[i].id)
    for (const mode of ['day', 'contrast']) assert.deepEqual(v.valuesByMode[mode], before.variables[i].valuesByMode[mode])
  }
  assert.match(compileTokens(profile, docs).css, /--action:/)
  assert.equal((await run(pushCode(createPlan(profile, after, docs), after))).unchanged, 2)
  const broken = structuredClone(after)
  broken.variables[0].valuesByMode.night = broken.variables[0].valuesByMode.day
  assert.throws(() => verifyReadback(profile, broken, docs), /read-back differs/)
  const wrongId = structuredClone(after)
  wrongId.collections[0].modes[1].modeId = 'new-id'
  for (const row of wrongId.variables) row.valuesByMode['new-id'] = row.valuesByMode.night
  assert.throws(() => verifyReadback(profile, wrongId, docs, plan), /identity changed/)
  delete broken.variables[0].valuesByMode.night
  assert.throws(() => fromSnapshot(profile, broken, docs), /Missing mode value/)
  collections[0].modes[1].name = 'Renamed'
  assert.throws(() => createPlan(profile, {...after, collections}, docs), /Missing or ambiguous mode/)
  await assert.rejects(run(pushCode(plan)), /collection/)
})

test('a sparse pull preserves Dark edits smaller than 1e-6 and pushes back without changing either mode', async () => {
  const profile = loadProfile(fileURLToPath(new URL('./fixtures/minimal', import.meta.url)))
  Object.assign(profile.figma.collections, {'colors-light': 'Palette', 'colors-dark': 'Palette'})
  profile.figma.modes = {'colors-light': 'Light', 'colors-dark': 'Dark'}
  const docs = readCanonical(profile)
  docs.primitives = {}
  docs['colors-dark'] = {}
  docs['colors-light'].accent.$value.components[0] = 0.5
  const {collections, variables, run} = fixture()
  const snapshot = structuredClone(recording)
  collections.push(...snapshot.collections)
  const accent = snapshot.variables.find(v => v.name === 'accent')
  const [r, g, b] = docs['colors-light'].accent.$value.components.map(Math.fround)
  accent.valuesByMode.day = {r, g, b, a: 1}
  accent.valuesByMode.night = {...accent.valuesByMode.day, r: Math.fround(0.5000007)}
  variables.push(...snapshot.variables.map(v => Object.assign(v, {setValueForMode(mode, value) { this.valuesByMode[mode] = value }})))
  const before = await run(snapshotCode())
  assert.throws(() => verifyReadback(profile, before, docs), /read-back differs/)
  const pulled = fromSnapshot(profile, before, docs).docs
  assert.deepEqual(pulled['colors-light'], docs['colors-light'])
  assert.equal(pulled['colors-dark'].accent.$value.components[0], accent.valuesByMode.night.r)
  assert.deepEqual(fromSnapshot(profile, before, pulled).docs, pulled)
  verifyReadback(profile, before, pulled)
  const result = await run(pushCode(createPlan(profile, before, pulled), before))
  assert.equal(result.updated, 0)
  assert.deepEqual(await run(snapshotCode()), before)
})

test('creating an aliased variable in two existing modes allocates a single physical ID per name', async () => {
  const {collections, variables, run} = fixture()
  const collection = {id: 'colors', name: 'Palette', defaultModeId: 'l', modes: [
    {modeId: 'l', name: 'Light'}, {modeId: 'd', name: 'Dark'}]}
  collections.push(collection)
  const rows = collection.modes.flatMap(({modeId, name: modeName}, i) => {
    const primitive = {...base, name: 'value', collection: 'Palette', collectionId: collection.id, modeId, modeName, value: i + 7}
    return [{...primitive, name: 'alias', value: {alias: {name: 'value', collection: 'Palette', modeId}}}, primitive]
  })
  assert.equal((await run(code(rows))).created, 2)
  assert.equal(variables.length, 2)
  const primary = variables.find(v => v.name === 'value'), linked = variables.find(v => v.name === 'alias')
  assert.deepEqual(primary.valuesByMode, {l: 7, d: 8})
  assert.equal(linked.valuesByMode.l.id, primary.id)
  assert.equal(linked.valuesByMode.d.id, primary.id)
  assert.equal((await run(code(rows))).unchanged, 2)
  const conflict = rows.map((v, i) => i ? v : {...v, description: 'Only Light'})
  assert.throws(() => code(conflict), /shared variable metadata/)
  assert.equal(collections.length, 1)
})

function styleFixture() {
  const state = fixture()
  const { figma } = state
  const texts = [], shadows = []
  const fontName = { family: 'Inter', style: 'Regular' }
  figma.getLocalTextStylesAsync = async () => texts
  figma.getLocalEffectStylesAsync = async () => shadows
  figma.listAvailableFontsAsync = async () => [{ fontName }]
  figma.loadFontAsync = async () => {}
  figma.createTextStyle = () => {
    const style = {
      id: 'style-' + texts.length, fontName, fontSize: 12, lineHeight: { unit: 'AUTO' }, boundVariables: {},
      setBoundVariable(field, variable) {
        if (variable) {
          assert.equal(variable.resolvedType, 'FLOAT')
          this.boundVariables[field] = figma.variables.createVariableAlias(variable)
        } else delete this.boundVariables[field]
      },
      remove: () => texts.splice(texts.indexOf(style), 1),
    }
    texts.push(style)
    return style
  }
  figma.createEffectStyle = () => {
    const style = {
      id: 'effect-' + shadows.length, effects: [],
      get boundVariables() { return { effects: this.effects.flatMap(e => e.boundVariables?.color ?? []) } },
      remove: () => shadows.splice(shadows.indexOf(style), 1),
    }
    shadows.push(style)
    return style
  }
  figma.variables.setBoundVariableForEffect = (effect, field, variable) => {
    assert.equal(variable.resolvedType, 'COLOR')
    assert.equal(field, 'color')
    if (effect.type === 'INNER_SHADOW') assert.equal('showShadowBehindNode' in effect, false)
    return { ...effect, boundVariables: { color: figma.variables.createVariableAlias(variable) } }
  }
  return { ...state, texts, shadows }
}

test('serialized batch creates and rebinds text and individual shadow fields, and restores their bindings after a failure', async () => {
  const { run, texts, shadows, figma, variables } = styleFixture()
  const leading = { ...base, name: 'leading', value: 24 }, size = { ...base, name: 'size', value: 16 }
  const ink = { ...base, collection: 'theme-dark', name: 'ink', resolvedType: 'COLOR', value: { r: 0.5, g: 0.25, b: 0, a: 1 }}
  const equalInk = { ...ink, collection: 'theme-light' }
  const target = v => ({ collection: v.collection, name: v.name })
  const textStyle = {
    name: 'Body', kind: 'typography', families: ['Inter'], weight: 400,
    fields: { fontSize: 16, lineHeight: { unit: 'PIXELS', value: 24 }, description: 'Body style' },
    bindings: { fontSize: target(size), lineHeight: target(leading) },
  }
  const drop = { type: 'DROP_SHADOW', color: ink.value, radius: 4, offset: { x: 0, y: 1 }, spread: 0, visible: true, blendMode: 'NORMAL' }
  const shadowStyle = {
    name: 'Popup', kind: 'shadow', fields: { effects: [drop, { ...drop, type: 'INNER_SHADOW' }] },
    bindings: { 'effects.0.color': target(ink), 'effects.1.color': target(equalInk) },
  }
  const rows = [leading, size, ink, equalInk]
  const write = styles => pushCode({ fileKey: 'test', variables: rows, styles })
  const styles = [textStyle, shadowStyle]
  const other = figma.createTextStyle()
  other.name = 'Outside'
  other.boundVariables = { fontWeight: { type: 'VARIABLE_ALIAS', id: 'unmanaged' }}
  assert.equal((await run(write(styles))).styles.created, 2)
  const body = texts[1], popup = shadows[0]
  const textAlias = name => figma.variables.createVariableAlias(variables.find(v => v.name === name))
  assert.deepEqual(body.boundVariables, { fontSize: textAlias('size'), lineHeight: textAlias('leading') })
  const light = popup.effects[1].boundVariables.color, dark = popup.effects[0].boundVariables.color
  assert.notEqual(light.id, dark.id)
  assert.equal(popup.effects[0].showShadowBehindNode, true)
  assert.equal((await run(write(styles))).styles.unchanged, 2)

  const replacement = { ...shadowStyle, bindings: { 'effects.0.color': target(equalInk) } }
  assert.equal((await run(write([replacement]))).styles.updated, 1)
  assert.equal(popup.effects[0].boundVariables.color.id, light.id)
  assert.equal(popup.effects[1].boundVariables, undefined)

  const before = await run(snapshotCode())
  const failing = { ...shadowStyle, fields: { effects: [{ ...drop, radius: 8 }] }, bindings: { 'effects.0.color': target(ink) }}
  figma.variables.setBoundVariableForEffect = () => { throw Error('effect bind failed') }
  await assert.rejects(run(write([{ ...textStyle, bindings: { lineHeight: target(size) }}, failing])), /effect bind failed/)
  assert.deepEqual(await run(snapshotCode()), before)
  assert.throws(() => write([{ ...textStyle, fields: { ...textStyle.fields, lineHeight: {unit:'PERCENT',value:150} } }]), /Body.lineHeight.*PIXELS/)
  assert.throws(() => write([{ ...textStyle, bindings: { fontSize: target(ink) }}]), /Body.fontSize/)
  assert.throws(() => write([{ ...shadowStyle, bindings: { 'effects.3.color': target(ink) }}]), /Popup.effects.3.color/)
  assert.equal(other.boundVariables.fontWeight.id, 'unmanaged')
})
