import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { loadProfile } from '../lib/profile.mjs'
import { syncProject } from '../lib/workflow.mjs'

const cli = fileURLToPath(new URL('../scripts/cli.mjs', import.meta.url))
const minimal = fileURLToPath(new URL('fixtures/minimal/', import.meta.url))
const json = file => JSON.parse(readFileSync(file, 'utf8'))

function consumer(t) {
  const root = mkdtempSync(join(tmpdir(), 'token-workflow-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  cpSync(minimal, root, { recursive: true })
  return loadProfile(root)
}

const before = {
  fileKey: 'qa', fileName: 'Test',
  collections: [{ id: 'g', name: 'Scale', defaultModeId: 'm', modes: [{ modeId: 'm' }] }],
  variables: [{ id: 'v', name: 'gutter', variableCollectionId: 'g', resolvedType: 'FLOAT',
    valuesByMode: { m: 40 }, scopes: ['GAP'], description: 'Wider gutters' }],
  textStyles: [], effectStyles: [],
}
const readOnly = () => ({ status: { connected: true }, async snapshot() { return structuredClone(before) } })

test('CLI builds and checks a different project from outside its tree', t => {
  const profile = consumer(t)
  const run = action => execFileSync(process.execPath, [cli, action, '--project', profile.projectRoot], { cwd: tmpdir(), encoding: 'utf8' })
  assert.deepEqual(JSON.parse(run('build')).outputs, profile.outputs)
  assert.equal(JSON.parse(run('check')).action, 'check')
  writeFileSync(join(profile.projectRoot, profile.outputs.css), 'outdated')
  const drift = spawnSync(process.execPath, [cli, 'check', '--project', profile.projectRoot], { encoding: 'utf8' })
  assert.equal(drift.status, 1)
  assert.match(drift.stderr, /Stale token output/)
  assert.equal(spawnSync(process.execPath, [cli, 'unknown', '--project', profile.projectRoot]).status, 2)
})

test('plan records evidence, leaves source and outputs alone, and calls only snapshot', async t => {
  const profile = consumer(t)
  const plan = await syncProject('plan', profile, readOnly())
  const directory = join(profile.projectRoot, plan.record)
  assert.equal(json(join(directory, 'plan.json')).fileKey, before.fileKey)
  const recording = json(join(directory, 'before.json'))
  assert.equal(recording.variables.length, 1)
  assert.equal(recording.snapshotVersion, 1)
  assert.equal(json(join(directory, 'before.dtcg.json')).primitives.gutter.$value.value, 2)
  assert.equal(json(join(profile.projectRoot, profile.files.primitives)).gutter.$value.value, 1)
  assert.equal(existsSync(join(profile.projectRoot, profile.outputs.css)), false)
})

test('pull reports token path and runs configured check in consumer after generating outputs', async t => {
  const profile = consumer(t)
  const check = "const fs=require('node:fs'); if(!fs.readFileSync('build/theme.css','utf8').includes('--gutter: 2rem')) process.exit(7); fs.writeFileSync('ran',process.argv[1])"
  profile.checks = [[process.execPath, '-e', check, 'literal argument with spaces']]
  const pulled = await syncProject('pull', profile, readOnly())
  assert.deepEqual(pulled.updated, ['primitives/gutter'])
  assert.deepEqual(pulled.changed, ['primitives'])
  assert.equal(readFileSync(join(profile.projectRoot, 'ran'), 'utf8'), 'literal argument with spaces')
  const backup = join(profile.projectRoot, pulled.record, 'original/primitives.json')
  assert.equal(json(backup).gutter.$value.value, 1)
  assert.equal(json(join(profile.projectRoot, profile.files.primitives)).gutter.$value.value, 2)
  const retry = await syncProject('pull', profile, readOnly())
  assert.deepEqual(retry.changed, [])
})

test('post-pull check failure retains diff, backups and matching generated CSS, and releases lock', async t => {
  const profile = consumer(t)
  profile.checks = [[process.execPath, '-e', 'process.exit(2)']]
  await assert.rejects(syncProject('pull', profile, readOnly()), /Command failed/)
  const base = join(profile.projectRoot, profile.snapshots)
  const entries = readdirSync(base)
  assert.equal(entries.length, 1)
  const directory = join(base, entries[0])
  assert.deepEqual(json(join(directory, 'changes.json')).updated, ['primitives/gutter'])
  assert.equal(json(join(directory, 'failure.json')).action, 'pull')
  assert.equal(json(join(directory, 'original/primitives.json')).gutter.$value.value, 1)
  assert.match(readFileSync(join(profile.projectRoot, profile.outputs.css), 'utf8'), /--gutter: 2rem/)
})

test('push blocks canvas drift and local edits before apply', async t => {
  for (const change of ['snapshot', 'source']) {
    const profile = consumer(t)
    const bridge = readOnly()
    let calls = 0
    bridge.snapshot = async () => {
      calls++
      if (calls === 2 && change === 'source') {
        const path = join(profile.projectRoot, profile.files.primitives)
        const docs = json(path)
        docs.gutter.$description = 'Edited concurrently'
        writeFileSync(path, JSON.stringify(docs))
      }
      return calls === 2 && change === 'snapshot' ? { ...before, fileName: 'Edited live' } : before
    }
    bridge.apply = () => assert.fail('Unexpected write')
    await assert.rejects(syncProject('push', profile, bridge), /changed during/)
  }
})

test('an invalid target is rejected before any run is created', async t => {
  const profile = consumer(t)
  const bridge = { status: { connected: false, reason: 'Different active file' } }
  await assert.rejects(syncProject('push', profile, bridge), /Different active file/)
  assert.equal(existsSync(join(profile.projectRoot, profile.snapshots)), false)
})

test('overlapping writes leave the first owner in control of its lock', async t => {
  const profile = consumer(t)
  let announce
  const entered = new Promise(resolve => { announce = resolve })
  let finish
  const bridge = readOnly()
  bridge.snapshot = async () => { announce(); return new Promise(resolve => { finish = resolve }) }
  const first = syncProject('pull', profile, bridge)
  await entered
  try {
    await assert.rejects(syncProject('push', profile, readOnly()), /Another sync holds/)
  } finally {
    finish(before)
    await first
  }
})

test('Figma and decision preferences can reconcile metadata that is invalid to push to shared modes', async t => {
  const profile = consumer(t)
  profile.figma.collections['colors-light'] = 'Palette'
  profile.figma.collections['colors-dark'] = 'Palette'
  profile.figma.modes = { 'colors-light': 'Light', 'colors-dark': 'Dark' }
  for (const role of Object.keys(profile.files)) writeFileSync(join(profile.projectRoot, profile.files[role]), '{}')
  const snapshot = json(fileURLToPath(new URL('fixtures/multimode/before.json', import.meta.url)))
  const bridge = { status: { connected: true }, snapshot: async () => structuredClone(snapshot) }
  await syncProject('pull', profile, bridge)
  const darkPath = join(profile.projectRoot, profile.files['colors-dark'])
  const original = json(darkPath)
  const edited = structuredClone(original)
  edited.accent.$description = 'A local mode-specific description'
  writeFileSync(darkPath, JSON.stringify(edited))
  const decision = await syncProject('sync', profile, bridge, 'decision')
  assert.equal(decision.status, 'decision')
  assert.deepEqual(decision.incoming.updated, ['colors-dark/accent'])
  assert.match(decision.mismatch, /metadata differs/)
  assert.deepEqual(json(darkPath), edited)
  await assert.rejects(syncProject('sync', profile, bridge, 'code'), /metadata differs/)
  await assert.rejects(syncProject('push', profile, bridge), /metadata differs/)
  const imported = await syncProject('sync', profile, bridge, 'figma')
  assert.equal(imported.status, 'imported')
  assert.deepEqual(imported.updated, ['colors-dark/accent'])
  assert.deepEqual(json(darkPath), original)
  assert.equal((await syncProject('sync', profile, bridge, 'figma')).status, 'equal')
})

test('code-preferred sync refreshes bound line-height fallback and converges after a primitive edit', async t => {
  const profile = consumer(t)
  for (const file of Object.values(profile.files)) writeFileSync(join(profile.projectRoot, file), '{}')
  const live = structuredClone(before)
  live.textStyles.push({ name: 'Type/Body', id: 'body', fontName: {family:'Inter', style:'Regular'}, fontSize: 16,
    lineHeight: {unit:'PIXELS',value:40}, letterSpacing: {unit:'PIXELS',value:0},
    boundVariables: { lineHeight: {type:'VARIABLE_ALIAS',id:'v'} } })
  const bridge = {
    status: {connected:true},
    snapshot: async () => structuredClone(live),
    apply: async plan => {
      live.variables[0].valuesByMode.m = plan.variables[0].value
      return { updated: 1 }
    },
  }
  await syncProject('pull', profile, bridge)
  const path = join(profile.projectRoot, profile.files.primitives)
  const edited = json(path)
  edited.gutter.$value.value = 32
  writeFileSync(path, JSON.stringify(edited))
  const typePath = join(profile.projectRoot, profile.files.typography)
  const valid = json(typePath)
  const incompatible = structuredClone(valid)
  incompatible.type.body.$extensions[profile.figma.figmaExtension].bindings.lineHeight = {
    role: 'primitives', path: 'relative', unit: 'PERCENT',
  }
  writeFileSync(typePath, JSON.stringify(incompatible))
  writeFileSync(path, JSON.stringify({ ...edited, relative: { $type: 'number', $description: '', $value: 150 } }))
  await assert.rejects(syncProject('push', profile, bridge), /Type\/Body.lineHeight: Figma variable bindings require PIXELS/)
  assert.equal(live.variables[0].valuesByMode.m, 40)
  writeFileSync(path, JSON.stringify(edited))
  writeFileSync(typePath, JSON.stringify(valid))
  const sync = await syncProject('sync', profile, bridge, 'code')
  assert.deepEqual(sync.refreshedStyleFallbacks, ['typography'])
  assert.equal(json(join(profile.projectRoot, profile.files.typography)).type.body.$value.lineHeight, 2)
  assert.equal((await syncProject('sync', profile, bridge, 'code')).status, 'equal')
  assert.equal((await syncProject('sync', profile, bridge, 'figma')).status, 'equal')
})
