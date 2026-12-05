import assert from 'node:assert/strict'
import { withLocalStyles } from './fixtures/local-styles.mjs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { compileTokens, readCanonical } from '../lib/compiler.mjs'
import { createPlan, fromSnapshot, refreshStyleFallbacks, verifyReadback } from '../lib/exchange.mjs'
import { libraryCatalog, libraryRequest } from '../lib/library-variables.mjs'
import { snapshotCode, pushCode, libraryStyleInputsCode } from '../lib/plugin-code.mjs'
import { loadProfile } from '../lib/profile.mjs'
import { recordedSnapshot, decodeSnapshot } from '../lib/recording.mjs'
import { replaySnapshot, syncProject } from '../lib/workflow.mjs'

const profile = loadProfile(fileURLToPath(new URL('./fixtures/minimal', import.meta.url)))
const names = Object.values(profile.figma.collections)
const blank = () => Object.fromEntries(Object.keys(profile.files).map(role => [role, {}]))
const ref = { key: 'published-token', collectionKey: 'published-palette' }
const alias = variable => ({ type: 'VARIABLE_ALIAS', id: variable.id })
const color = { r: 0, g: 1, b: 0, a: 1 }

function consumer(prefix, active = true) {
  const collections = [], variables = [], imports = []
  const library = { id: prefix + 'lib', key: ref.collectionKey, remote: true, name: 'Palette',
    defaultModeId: 'day', modes: [{ modeId: 'day', name: 'Light' }, { modeId: 'night', name: 'Dark' }] }
  const base = { id: prefix + 'base', key: 'base', remote: true, variableCollectionId: library.id, name: 'Green',
    resolvedType: 'COLOR', valuesByMode: { day: color, night: { r: 1, g: 0, b: 0, a: 1 } } }
  const published = Object.freeze({ ...base, id: prefix + 'semantic', key: ref.key, name: 'Brand',
    valuesByMode: { day: alias(base), night: alias(base) } })
  const publishedVariables = [published, base]
  const figma = {
    fileKey: prefix, root: { name: prefix }, getLocalTextStylesAsync: async () => [], getLocalEffectStylesAsync: async () => [],
    teamLibrary: {
      getAvailableLibraryVariableCollectionsAsync: async () => active ? [{ ...library, libraryName: 'Foundation' }] : [],
      getVariablesInLibraryCollectionAsync: async key => key === library.key ? publishedVariables : [],
    },
    variables: {
      getLocalVariableCollectionsAsync: async () => [...collections, library],
      getLocalVariablesAsync: async () => [...variables, published],
      getVariableByIdAsync: async id => [...publishedVariables, ...variables].find(v => v.id === id),
      getVariableCollectionByIdAsync: async id => id === library.id ? library : collections.find(c => c.id === id),
      importVariableByKeyAsync: async key => { imports.push(key); return publishedVariables.find(v => v.key === key) },
      createVariableAlias: alias,
      createVariableCollection(name) {
        const group = { name, id: prefix + '/' + name, defaultModeId: 'm', modes: [{ modeId: 'm', name: 'Mode 1' }] }
        collections.push(group)
        return group
      },
      createVariable(name, group, resolvedType) {
        const token = { name, id: group.id + '/' + name, resolvedType, variableCollectionId: group.id, scopes: [], description: '',
          valuesByMode: {}, setValueForMode(mode, value) { this.valuesByMode[mode] = value } }
        variables.push(token)
        return token
      },
    },
  }
  async function run(code) {
    const result = await runInNewContext('(async () => {' + code + '})()', { figma, setTimeout, clearTimeout })
    return JSON.parse(JSON.stringify(result))
  }
  return { figma, run, base, published, variables, imports, collections, publishedVariables }
}

function localAlias(env) {
  const api = env.figma.variables
  const v = api.createVariable('accent', api.createVariableCollection('Day'), 'COLOR')
  v.scopes = ['FRAME_FILL']
  v.setValueForMode('m', alias(env.published))
  return v
}

test('discovers enabled keys and round-trips immutable library identity between consumer files and replay', async () => {
  const first = consumer('first')
  localAlias(first)
  assert.deepEqual(await libraryCatalog(first.figma, undefined, libraryRequest),
    [{ key: ref.collectionKey, name: 'Palette', libraryName: 'Foundation' }])
  assert.deepEqual((await libraryCatalog(first.figma, ref.collectionKey, libraryRequest)).map(v => v.key), ['base', ref.key])
  const before = await first.run(snapshotCode(names))
  assert.equal(before.variables.length, 1)
  assert.equal(before.externalVariables.length, 2)
  const recording = recordedSnapshot(before)
  const docs = fromSnapshot(profile, decodeSnapshot(recording), blank()).docs
  const token = docs['colors-light'].accent
  assert.deepEqual(token.$extensions[profile.figma.figmaExtension].externalVariable, ref)
  assert.deepEqual(token.$value.components, [0, 1, 0])
  assert.match(compileTokens(profile, docs).css, /--accent: #00ff00/)
  assert.ok((await replaySnapshot('diff', profile, recording, 'first')).updated.includes('colors-light/accent'))

  const second = consumer('second')
  const empty = await second.run(snapshotCode(names))
  const plan = createPlan(profile, empty, docs)
  assert.equal((await second.run(pushCode(plan, empty, names))).created, 1)
  assert.deepEqual(second.imports, [ref.key])
  assert.deepEqual(second.variables[0].valuesByMode.m, alias(second.published))
  const after = await second.run(snapshotCode(names))
  verifyReadback(profile, after, docs, plan)
  assert.deepEqual(fromSnapshot(profile, after, docs).docs, docs)
  assert.equal((await second.run(pushCode(createPlan(profile, after, docs), after, names))).unchanged, 1)
  assert.deepEqual(second.imports, [ref.key])

  second.base.valuesByMode.day = { r: 0, g: 0, b: 1, a: 1 }
  const changed = await second.run(snapshotCode(names))
  assert.deepEqual(refreshStyleFallbacks(profile, docs, changed)['colors-light'].accent.$value.components, [0, 0, 1])
  second.variables[0].valuesByMode.m = color
  const literal = fromSnapshot(profile, await second.run(snapshotCode(names)), docs).docs['colors-light'].accent
  assert.equal(literal.$extensions, undefined)
})

test('inaccessible libraries and bad selected modes fail before local mutation, unrelated files skip discovery', async () => {
  const source = consumer('a')
  localAlias(source)
  const docs = fromSnapshot(profile, await source.run(snapshotCode(names)), blank()).docs
  const disabled = consumer('b', false)
  const empty = await disabled.run(snapshotCode(names))
  await assert.rejects(disabled.run(pushCode(createPlan(profile, empty, docs), empty, names)), /not enabled/)
  assert.equal(disabled.variables.length, 0)
  assert.equal(disabled.collections.length, 0)
  localAlias(disabled)
  const inaccessible = await disabled.run(snapshotCode(names))
  assert.throws(() => fromSnapshot(profile, inaccessible, blank()), /accent.*unavailable library variable.*not enabled/)
  disabled.figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync = () => assert.fail('unrelated library read')
  assert.equal((await disabled.run(snapshotCode(['Other']))).externalVariables, undefined)
  const target = consumer('c')
  const badProfile = structuredClone(profile)
  badProfile.figma.libraryModes = { [ref.collectionKey]: { 'colors-light': 'Missing' } }
  const clean = await target.run(snapshotCode(names))
  await assert.rejects(target.run(pushCode(createPlan(badProfile, clean, docs), clean, names)), /Unknown or ambiguous library mode Missing/)
  target.base.valuesByMode.day = alias(target.published)
  await assert.rejects(target.run(pushCode(createPlan(profile, clean, docs), clean, names)), /cyclic published variable/)
  assert.equal(target.collections.length, 0)
  target.figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync = () => new Promise(() => {})
  await assert.rejects(libraryCatalog(target.figma, undefined, libraryRequest, Date.now() + 5), /Library request timed out/)
})

test('one shared local palette inherits an external alias and emits the appropriate dark library fallback', async () => {
  const env = consumer('shared')
  const local = localAlias(env)
  const group = env.collections[0]
  group.name = 'Palette'
  group.defaultModeId = 'local-light'
  group.modes = [{ name: 'Light', modeId: 'local-light' }, { name: 'Dark', modeId: 'local-dark' }]
  local.valuesByMode = { 'local-light': alias(env.published), 'local-dark': alias(env.published) }
  const shared = structuredClone(profile)
  Object.assign(shared.figma.collections, { 'colors-light': group.name, 'colors-dark': group.name })
  shared.figma.modes = { 'colors-light': 'Light', 'colors-dark': 'Dark' }
  shared.figma.libraryModes = { [ref.collectionKey]: { 'colors-light': 'Light', 'colors-dark': 'Dark' } }
  const before = await env.run(snapshotCode(Object.values(shared.figma.collections)))
  const docs = fromSnapshot(shared, before, blank()).docs
  assert.deepEqual(docs['colors-light'].accent.$value.components, [0, 1, 0])
  assert.deepEqual(docs['colors-dark'].accent.$value.components, [1, 0, 0])
  const sparse = structuredClone(docs)
  sparse['colors-dark'] = {}
  assert.deepEqual(fromSnapshot(shared, before, sparse).docs, docs)
  assert.deepEqual(refreshStyleFallbacks(shared, sparse, before), docs)
  delete shared.figma.libraryModes
  assert.deepEqual(refreshStyleFallbacks(shared, sparse, before), sparse)
  assert.deepEqual(fromSnapshot(shared, before, sparse).docs, sparse)
})

test('local style bindings and nested local aliases retain published sources across push, read-back and offline build', async () => {
  const env = withLocalStyles(consumer('style-consumer'))
  const metric = { ...env.published, id: 'remote-size', key: 'published-size', name: 'Body size',
    resolvedType: 'FLOAT', valuesByMode: { day: 18, night: 20 } }
  env.publishedVariables.push(metric)
  const ns = profile.figma.figmaExtension
  const docs = blank()
  const base = (type, value, extension) => ({
    $type: type, $value: value, $description: '',
    ...(extension && { $extensions: { [ns]: extension } }),
  })
  const px = value => ({ value, unit: 'px' })
  docs['colors-light'].brand = base('color', { colorSpace: 'srgb', components: [0, 0, 0] }, { externalVariable: ref })
  docs['colors-light'].ink = base('color', '{brand}')
  const sizeRef = { ...ref, key: metric.key }
  docs.primitives.size = base('number', 8, { externalVariable: sizeRef })
  docs.primitives.bodySize = base('number', '{size}')
  docs.typography.body = base('typography', {
    fontFamily: 'Inter', fontSize: px(8), fontWeight: 400, letterSpacing: px(0), lineHeight: 1.5,
  }, { name: 'Type/Body', bindings: { fontSize: { role: 'primitives', path: 'bodySize' } } })
  docs.effects.popup = base('shadow', {
    color: '{ink}', offsetX: px(0), offsetY: px(1), blur: px(4), spread: px(0),
  }, { name: 'Elevation/Popup', bindings: { 'effects.0.color': { role: 'colors-light', path: 'ink' } } })

  const before = await env.run(snapshotCode(names))
  const plan = createPlan(profile, before, docs)
  const result = await env.run(pushCode(plan, before, names))
  assert.equal(result.created, 4)
  assert.equal(result.styles.created, 2)
  const byName = new Map(env.variables.map(v => [v.name, v]))
  assert.deepEqual(byName.get('ink').valuesByMode.m, alias(byName.get('brand')))
  assert.deepEqual(byName.get('brand').valuesByMode.m, alias(env.published))
  assert.deepEqual(byName.get('bodySize').valuesByMode.m, alias(byName.get('size')))
  assert.deepEqual(byName.get('size').valuesByMode.m, alias(metric))
  assert.equal(env.texts[0].boundVariables.fontSize.id, byName.get('bodySize').id)
  assert.equal(env.shadows[0].effects[0].boundVariables.color.id, byName.get('ink').id)

  const after = decodeSnapshot(recordedSnapshot(await env.run(snapshotCode(names))))
  verifyReadback(profile, after, docs, plan)
  const refreshed = refreshStyleFallbacks(profile, docs, after)
  assert.deepEqual(refreshed.typography.body.$value.fontSize, px(18))
  assert.equal(refreshed['colors-light'].ink.$value, '{brand}')
  assert.deepEqual(refreshed['colors-light'].brand.$extensions[ns].externalVariable, ref)
  assert.deepEqual(refreshed.primitives.size.$extensions[ns].externalVariable, sizeRef)
  const projected = fromSnapshot(profile, after, refreshed).docs
  assert.deepEqual(projected, refreshed)
  const { css, typescript } = compileTokens(profile, projected)
  assert.match(css, /--ink: var\(--brand\)/)
  assert.match(css, /--popup: .*var\(--ink\)/)
  assert.match(typescript, /18px/)
  assert.match(typescript, /#00ff00/)
  const again = await env.run(pushCode(createPlan(profile, after, projected), after, names))
  assert.equal(again.unchanged, 4)
  assert.equal(again.styles.unchanged, 2)
  assert.deepEqual(env.imports.sort(), [metric.key, ref.key].sort())
})

test('code-first push materializes library-backed composite fields from the actual library and detects late changes', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'library-style-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  cpSync(profile.projectRoot, dir, { recursive: true })
  const local = loadProfile(dir)
  const docs = blank()
  const ns = local.figma.figmaExtension
  const zero = { unit: 'px', value: 0 }
  docs['colors-light'].brand = {
    $type: 'color', $description: '', $value: { colorSpace: 'srgb', components: [0, 0, 0] },
    $extensions: { [ns]: { externalVariable: ref } },
  }
  docs['colors-light'].semantic = { $type: 'color', $description: '', $value: '{brand}' }
  docs.effects.popup = { $type: 'shadow', $description: '', $extensions: { [ns]: { name: 'Elevation/Popup' } },
    $value: { color: '{semantic}', offsetX: zero, offsetY: zero, blur: zero, spread: zero } }
  for (const [role, file] of Object.entries(local.files)) writeFileSync(join(dir, file), JSON.stringify(docs[role]))
  const env = withLocalStyles(consumer('new-file'))
  const snapshot = () => env.run(snapshotCode(names))
  const bridge = {
    status: { connected: true }, snapshot,
    libraryStyleInputs: (plan, before) => env.run(libraryStyleInputsCode(plan, before)),
    apply: (plan, before) => env.run(pushCode(plan, before, names)),
  }
  const originalApply = bridge.apply
  bridge.apply = (plan, before) => {
    env.base.valuesByMode.day = { r: 0, g: 0, b: 1, a: 1 }
    return originalApply(plan, before)
  }
  await assert.rejects(syncProject('push', local, bridge), /Published value changed after style preflight/)
  assert.equal(env.variables.length + env.shadows.length, 0)
  bridge.apply = originalApply
  env.base.valuesByMode.day = color
  env.imports.length = 0
  const pushed = await syncProject('push', local, bridge)
  assert.deepEqual(pushed.refreshedLibraryFallbacks, ['colors-light'])
  assert.deepEqual(env.imports, [ref.key])
  assert.deepEqual(JSON.parse(JSON.stringify(env.shadows[0].effects[0].color)), color)
  assert.equal(env.shadows[0].effects[0].boundVariables, undefined)
  assert.deepEqual(readCanonical(local).effects.popup.$value.color, '{semantic}')
  const next = await syncProject('sync', local, bridge, 'code')
  assert.equal(next.status, 'equal')
})
