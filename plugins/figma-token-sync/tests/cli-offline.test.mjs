import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('../scripts/cli.mjs', import.meta.url))
const fixture = fileURLToPath(new URL('./fixtures/replay/before.json', import.meta.url))
const json = path => JSON.parse(readFileSync(path, 'utf8'))
function project(t) {
  const dir = mkdtempSync(join(tmpdir(), 'figma-offline-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function run(dir, args, expected = 0) {
  const result = spawnSync(process.execPath, [cli, ...args, '--project', dir], { encoding: 'utf8' })
  assert.equal(result.status, expected, result.stderr + result.stdout)
  return [0, 3].includes(expected) ? JSON.parse(result.stdout) : result.stderr
}

test('init preserves partial and custom installations, suggests the existing Storybook, builds offline', t => {
  const dir = project(t)
  const existing = join(dir, 'tokens/canonical/primitives.tokens.json')
  mkdirSync(join(dir, 'tokens/canonical'), { recursive: true })
  mkdirSync(join(dir, '.storybook'))
  writeFileSync(join(dir, 'storybook.config.cts'), 'throw Error("init must not execute Storybook")')
  symlinkSync('../storybook.config.cts', join(dir, '.storybook/main.cts'))
  writeFileSync(existing, '{ "gap": { "$type":"number", "$value":2, "$description":"Existing" } }')
  const original = readFileSync(existing, 'utf8')
  const setup = ['init', '--profile', 'config/custom.json', '--bridge-entry', './tools/server.mjs']
  const first = run(dir, setup)
  assert.equal(first.created.length, 5)
  assert.equal(first.storybook.config, '.storybook/main.cts')
  assert.equal(readFileSync(existing, 'utf8'), original)
  const path = join(dir, 'config/custom.json')
  const profile = json(path)
  assert.equal(profile.bridge.args[0], './tools/server.mjs')
  profile.files.effects = 'other/shadows.json'
  const custom = JSON.stringify(profile)
  writeFileSync(path, custom)
  assert.deepEqual(run(dir, setup).created, ['other/shadows.json'])
  assert.deepEqual(run(dir, setup).created, [])
  assert.equal(readFileSync(path, 'utf8'), custom)
  for (const action of ['build', 'check']) run(dir, [action, '--profile', 'config/custom.json'])
  assert.equal(existsSync(join(dir, '.storybook/preview.ts')), false)
})

test('versioned and historical recordings yield repeatable pull, reports and checks without a bridge', t => {
  const dir = project(t)
  run(dir, ['init'])
  const profilePath = join(dir, 'figma-token-sync.json')
  const profile = json(profilePath)
  assert.equal(profile.bridge.args[0], '~/.mcp-servers/figma-console-mcp/dist/local.js')
  profile.bridge.command = 'unavailable-offline-bridge'
  profile.checks = [[process.execPath, '-e', "require('node:fs').appendFileSync('checked','1')"]]
  writeFileSync(profilePath, JSON.stringify(profile))
  const replay = (action, file = fixture, code = 0) =>
    run(dir, ['replay', action, '--snapshot', file, '--file-key', 'offline-example'], code)
  const legacy = join(dir, 'legacy.json')
  const { snapshotVersion, ...raw } = json(fixture)
  writeFileSync(legacy, JSON.stringify(raw))
  const diff = replay('diff', fixture, 3)
  assert.deepEqual(diff.added, ['primitives/space.inset', 'primitives/space.small'])
  assert.deepEqual(replay('diff', legacy, 3), diff)
  assert.deepEqual(replay('check', fixture, 3).staleOutputs, [profile.outputs.css, profile.outputs.typescript])
  assert.equal(existsSync(join(dir, '.figma-sync')), false)
  assert.equal(existsSync(join(dir, 'checked')), false)
  const imported = replay('import', legacy)
  assert.equal(json(join(dir, imported.record, 'before.json')).snapshotVersion, 1)
  assert.deepEqual(json(join(dir, imported.record, 'original/primitives.json')), {})
  const canonical = join(dir, profile.files.primitives)
  const saved = readFileSync(canonical, 'utf8')
  assert.equal(JSON.parse(saved).space.inset.$value, '{space.small}')
  const css = join(dir, profile.outputs.css)
  assert.match(readFileSync(css, 'utf8'), /--space-inset: var\(--space-small\)/)
  assert.match(readFileSync(join(dir, profile.outputs.typescript), 'utf8'), /"space-inset": "8px"/)
  assert.equal(replay('check').status, 'equal')
  assert.deepEqual(replay('import').changed, [])
  assert.equal(readFileSync(canonical, 'utf8'), saved)
  writeFileSync(css, 'changed')
  assert.equal(replay('diff').status, 'equal')
  assert.deepEqual(replay('check', fixture, 3).staleOutputs, [profile.outputs.css])
  assert.equal(readFileSync(join(dir, 'checked'), 'utf8'), '11')
  const extra = JSON.parse(saved)
  extra.space.large = { $type: 'dimension', $description: '', $value: { value: 20, unit: 'px' } }
  writeFileSync(canonical, JSON.stringify(extra))
  assert.deepEqual(replay('diff', fixture, 3).codeOnly, ['primitives/space/large'])
})

test('replay rejects unexpected versions, incomplete data and wrong file before writing', t => {
  const dir = project(t)
  run(dir, ['init'])
  const bad = join(dir, 'bad.json')
  const source = json(fixture)
  for (const [record, diagnostic] of [
    [{ ...source, snapshotVersion: 2 }, /Unsupported token snapshotVersion 2/],
    [{ ...source, effectStyles: null }, /effectStyles/],
    [{ ...source, variables: [...source.variables, source.variables[0]] }, /unique IDs/],
    [{ ...source, variables: [{ ...source.variables[0], valuesByMode: {} }] }, /mode value/],
  ]) {
    writeFileSync(bad, JSON.stringify(record))
    assert.match(run(dir, ['replay', 'import', '--snapshot', bad], 1), diagnostic)
  }
  assert.match(run(dir, ['replay', 'import', '--snapshot', fixture, '--file-key', 'other'], 1), /expected file key/)
  assert.equal(existsSync(join(dir, '.figma-sync')), false)
  assert.equal(existsSync(join(dir, 'src')), false)
  assert.deepEqual(json(join(dir, 'tokens/canonical/primitives.tokens.json')), {})
})

test('offline import uses the configured modes of an archived shared palette', t => {
  const dir = project(t)
  run(dir, ['init'])
  const path = join(dir, 'figma-token-sync.json')
  const profile = json(path)
  profile.figma.collections['colors-light'] = 'Palette'
  profile.figma.collections['colors-dark'] = 'Palette'
  profile.figma.modes = { 'colors-light': 'Light', 'colors-dark': 'Dark' }
  writeFileSync(path, JSON.stringify(profile))
  const snapshot = fileURLToPath(new URL('./fixtures/multimode/before.json', import.meta.url))
  const args = ['--snapshot', snapshot, '--file-key', 'multimode-fixture']
  run(dir, ['replay', 'import', ...args])
  assert.deepEqual(json(join(dir, profile.files['colors-light'])).accent.$value.components, [0, 0.4, 1])
  assert.deepEqual(json(join(dir, profile.files['colors-dark'])).accent.$value.components, [1, 0.4, 0])
  assert.equal(json(join(dir, profile.files['colors-light'])).action.$value, '{accent}')
  assert.equal(run(dir, ['replay', 'check', ...args]).status, 'equal')
  const darkPath = join(dir, profile.files['colors-dark'])
  const dark = json(darkPath)
  dark.accent.$description = 'A local mode-specific description'
  writeFileSync(darkPath, JSON.stringify(dark))
  for (const action of ['diff', 'check']) {
    const preview = run(dir, ['replay', action, ...args], 3)
    assert.deepEqual(preview.updated, ['colors-dark/accent'])
    assert.deepEqual(json(darkPath), dark)
  }
  run(dir, ['replay', 'import', ...args])
  assert.equal(run(dir, ['replay', 'check', ...args]).status, 'equal')
})
