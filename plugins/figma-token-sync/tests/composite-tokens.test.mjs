import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build, compileTokens, readCanonical } from '../lib/compiler.mjs'
import { createPlan, fromSnapshot, verifyReadback } from '../lib/exchange.mjs'
import { loadProfile } from '../lib/profile.mjs'
import { prepareStyles } from '../lib/plugin-styles.mjs'
import { faceWeight } from '../lib/style-values.mjs'
import { sampleLayers } from '../lib/sample-layers.mjs'
import { syncProject, replaySnapshot } from '../lib/workflow.mjs'
import { decodeSnapshot } from '../lib/recording.mjs'

const profile = loadProfile(fileURLToPath(new URL('./fixtures/minimal', import.meta.url)))
const enabled = { ...profile, figma: { ...profile.figma, sampleNamespace: 'specimens' } }
const color = { colorSpace: 'srgb', components: [0, 0.5, 1], alpha: 0.25 }
const length = { value: 0.1, unit: 'rem' }
const token = ($type, $value) => ({ $type, $value, $description: '' })
const empty = { fileKey: 'demo', fileName: 'Consumer', collections: [], variables: [], textStyles: [], effectStyles: [] }
const snapshot = { ...empty, sampleNamespace: 'specimens', samples: [] }
const docs = {
  'colors-light': { accent: token('color', color) }, 'colors-dark': {}, effects: {}, typography: {},
  primitives: {
    curve: token('cubicBezier', [0, -2.5, 0.3, 1.5]), alias: token('cubicBezier', '{curve}'),
    weight: token('dimension', length), stroke: token('strokeStyle', 'solid'), midpoint: token('number', 0.25),
    edge: token('border', { width: '{weight}', style: '{stroke}', color: '{accent}' }),
    ribbon: token('gradient', [{ color: '{accent}', position: '{midpoint}' }, { color, position: 1 }]),
  },
}

test('compiles typed composite aliases and fields with deterministic browser declarations', () => {
  const { css, typescript } = compileTokens(profile, docs)
  assert.match(css, /--curve: cubic-bezier\(0, -2.5, 0.3, 1.5\)/)
  assert.match(css, /--alias: var\(--curve\)/)
  assert.match(css, /--edge: var\(--weight\) var\(--stroke\) var\(--accent\)/)
  assert.match(css, /--ribbon: linear-gradient\(90deg in srgb, var\(--accent\) calc\(clamp\(0, var\(--midpoint\), 1\) \* 100%\)/)
  assert.match(typescript, /export const compositeTokens/)
  assert.match(typescript, /"width": "\{weight\}"/)
  assert.deepEqual(createPlan(profile, empty, docs).skipped.sort(), ['alias', 'curve', 'edge', 'ribbon', 'stroke'])
  for (const [key, val] of [
    ['curve', [-0.01, 0, 1, 1]], ['curve', [0, Infinity, 1, 1]],
    ['ribbon', [{ color, position: 0.5 }, { color, position: 0 }]],
    ['edge', { color, width: '{midpoint}', style: 'solid' }], ['stroke', 'inherit'],
  ]) {
    const other = structuredClone(docs)
    other.primitives[key].$value = val
    assert.throws(() => compileTokens(profile, other), /coordinates|positions|type mismatch|Unsupported strokeStyle/)
  }
})

function canvas() {
  const children = []
  const page = { type: 'PAGE', children, findAllWithCriteria: () => children }
  const figma = { root: { children: [page] }, currentPage: page, loadAllPagesAsync: async () => {}, createRectangle() {
    const data = new Map()
    const n = { id: 'node' + children.length, type: 'RECTANGLE', parent: page, strokes: [], fills: [], dashPattern: [],
      x: 0, width: 0, setPluginData: (k, v) => data.set(k, v), getPluginData: k => data.get(k) || '',
      resize(w) { this.width = w }, remove() { children.splice(children.indexOf(n), 1) } }
    children.push(n)
    return n
  } }
  return figma
}

test('round-trips editable sample IDs, changed fields, untouched aliases and native rejection paths', async () => {
  const figma = canvas()
  const foreign = figma.createRectangle()
  foreign.name = 'edge'
  const plan = createPlan(enabled, snapshot, docs)
  const publish = (items, edits = []) => sampleLayers(figma, 'specimens', items, edits)
  assert.equal((await publish(plan.styles)).created, 2)
  const next = { ...snapshot, samples: await sampleLayers(figma, 'specimens') }
  assert.deepEqual(fromSnapshot(enabled, next, docs).docs, docs)
  assert.equal((await publish(createPlan(enabled, next, docs).styles)).unchanged, 2)
  assert.deepEqual(foreign.strokes, [])
  const edge = figma.currentPage.children.find(n => n.getPluginData('design-token-path') === 'edge')
  const ribbon = figma.currentPage.children.find(n => n.getPluginData('design-token-path') === 'ribbon')
  edge.strokeWeight = 3
  ribbon.fills[0].gradientStops[0].position = Math.fround(0.45)
  const changed = { ...snapshot, samples: await sampleLayers(figma, 'specimens') }
  await assert.rejects(sampleLayers(figma, 'specimens', createPlan(enabled, next, docs).styles, [], next.samples), /changed after/)
  assert.equal(edge.strokeWeight, 3)
  assert.deepEqual(next.samples.map(r => r.id), changed.samples.map(r => r.id))
  const restored = fromSnapshot(enabled, decodeSnapshot(changed), docs).docs
  assert.deepEqual(restored.primitives.edge.$value, { width: { value: 3, unit: 'px' }, color: '{accent}', style: '{stroke}' })
  assert.deepEqual(restored.primitives.ribbon.$value[0], { color: '{accent}', position: 0.45 })
  const other = structuredClone(docs)
  delete other.primitives.ribbon
  assert.equal(fromSnapshot(enabled, changed, other).docs.primitives.ribbon.$type, 'gradient')
  assert.throws(() => fromSnapshot(enabled, empty, docs), /sample namespace/)
  assert.throws(() => decodeSnapshot({ ...changed, samples: [...changed.samples, changed.samples[0]] }), /duplicate/)
  const incompatible = structuredClone(docs)
  incompatible.primitives.stroke.$value = 'dashed'
  assert.throws(() => createPlan(enabled, next, incompatible), /solid borders/)
  ribbon.fills[0].gradientTransform[0][2] = 0.2
  await assert.rejects(sampleLayers(figma, 'specimens'), /Unsupported paint/)
})

test('selects the actual italic face, imports native changes and rejects a missing weight/slant', async () => {
  const native = { fontSize: 16, fontName: { family: 'Demo', style: 'Bold Italic' }, id: 'text1', name: 'Type/Note',
    lineHeight: { unit: 'PERCENT', value: 100 }, letterSpacing: { unit: 'PIXELS', value: 0 } }
  const snap = { ...empty, textStyles: [native] }
  const blank = { ...docs, 'colors-light': {}, primitives: {} }
  const pulled = fromSnapshot(profile, snap, blank).docs
  const note = pulled.typography.type.note
  assert.equal(note.$value.fontWeight, 700)
  assert.equal(note.$extensions[profile.figma.figmaExtension].fontStyle, 'italic')
  assert.match(compileTokens(profile, pulled).css, /italic 700 16px\/1 Demo/)
  const plan = createPlan(profile, snap, pulled)
  verifyReadback(profile, snap, pulled, plan)
  const fonts = ['Bold']
  const loaded = []
  const figma = { getLocalTextStylesAsync: async () => [native], getLocalEffectStylesAsync: async () => [],
    listAvailableFontsAsync: async () => fonts.map(style => ({ fontName: { family: 'Demo', style } })),
    loadFontAsync: async face => loaded.push(face.style) }
  await assert.rejects(prepareStyles(figma, plan.styles, faceWeight, () => {}, new Map()), /weight 700 italic/)
  assert.deepEqual(loaded, [])
  fonts.push('Bold Italic')
  await prepareStyles(figma, plan.styles, faceWeight, () => {}, new Map())
  assert.deepEqual(loaded, ['Bold Italic'])
  native.fontName.style = 'Bold'
  const straight = fromSnapshot(profile, snap, pulled).docs
  assert.equal(straight.typography.type.note.$extensions?.[profile.figma.figmaExtension]?.fontStyle, undefined)
  assert.doesNotMatch(compileTokens(profile, straight).css, /italic/)
})

for (const tracked of [false,true]) test((tracked ? 'tracked' : 'untracked') + ' read-only imports retain aliases and refresh only their owned native paint', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'sample-import-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  cpSync(enabled.projectRoot, dir, { recursive: true })
  const cfg = { ...enabled, projectRoot: dir }
  for (const [role, content] of Object.entries(docs)) writeFileSync(join(dir, cfg.files[role]), JSON.stringify(content))
  build(cfg)
  const plan = createPlan(cfg, snapshot, docs)
  const file = structuredClone(snapshot)
  for (const item of plan.variables) {
    const id = item.collection
    if (!file.collections.some(c => c.id === id)) file.collections.push({ id, name: id, defaultModeId: 'm', modes: [{ modeId: 'm', name: 'Only' }] })
    file.variables.push({ id: item.name, name: item.name, variableCollectionId: id, resolvedType: item.resolvedType,
      valuesByMode: { m: item.value }, description: item.description, scopes: item.scopes })
  }
  file.samples = plan.styles.map(({ kind, name, value }) => ({ kind, name, value, id: name + '-node' }))
  const edge = file.samples.find(s => s.kind === 'border')
  const ribbon = file.samples.find(s => s.kind === 'gradient')
  const writes = []
  const bridge = { status: { connected: true }, async snapshot() { return structuredClone(file) },
    async apply(batch) {
      assert.equal(batch.variables.length, 0)
      assert.deepEqual(batch.styles.map(s => s.name).sort(), ['edge', 'ribbon'])
      for (const edit of batch.styles) file.samples.find(s => s.id === edit.id).value = structuredClone(edit.value)
      writes.push(batch)
    } }
  if (tracked) assert.equal((await syncProject('baseline', cfg, bridge)).status,'baselined')
  file.variables.find(v => v.name === 'weight').valuesByMode.m = 8
  file.variables.find(v => v.name === 'accent').valuesByMode.m = { r: 0.75, g: 1, b: 0, a: 0.75 }
  // A simultaneous literal stop edit is independent of the stale accent on the first stop.
  ribbon.value[1].color.alpha = 0.5
  await syncProject('pull', cfg, bridge)
  const pulled = readCanonical(cfg)
  assert.equal(pulled.primitives.edge.$value.width, '{weight}')
  assert.equal(pulled.primitives.edge.$value.color, '{accent}')
  assert.equal(pulled.primitives.ribbon.$value[0].color, '{accent}')
  assert.equal(pulled.primitives.ribbon.$value[1].color.alpha, 0.5)
  if (tracked) {
    const path = join(dir,cfg.files.primitives)
    const unrelated = structuredClone(pulled.primitives)
    unrelated.weight.$description = 'Local discussion after import'
    writeFileSync(path,JSON.stringify(unrelated))
    assert.equal((await syncProject('sync',cfg,bridge,'figma')).status,'conflict')
    assert.equal(writes.length,0)
    writeFileSync(path,JSON.stringify(pulled.primitives))
    const oldId = edge.id
    edge.id = 'replacement-node'
    assert.equal((await syncProject('sync',cfg,bridge,'figma')).status,'conflict')
    assert.equal(writes.length,0)
    edge.id = oldId
  }
  assert.equal((await syncProject('pull', cfg, bridge)).changed.length, 0)
  assert.equal((await replaySnapshot('diff', cfg, file)).updated.length, 0)
  assert.equal(writes.length, 0)
  const cyclic = structuredClone(pulled)
  cyclic.primitives.edge.$value = '{edge}'
  assert.throws(() => fromSnapshot(cfg, file, cyclic), /Circular reference/)
  assert.equal((await syncProject('sync', cfg, bridge, 'figma')).status, 'imported')
  assert.equal((await syncProject('sync', cfg, bridge, 'decision')).status, 'equal')
  assert.equal(writes.length, 1)
  assert.equal(edge.value.width.value, 8)
  assert.equal(edge.value.color.alpha, 0.75)
  assert.equal(ribbon.value[0].color.alpha, 0.75)
  assert.equal(readCanonical(cfg).primitives.edge.$extensions, undefined)
})
