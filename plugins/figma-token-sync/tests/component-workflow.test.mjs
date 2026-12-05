import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { loadComponentProfile } from '../lib/component-profile.mjs'
import { expandVariants } from '../lib/component-variants.mjs'
import { syncComponents } from '../lib/component-workflow.mjs'

const cli = fileURLToPath(new URL('../scripts/components.mjs', import.meta.url))
const model = { key: 'button', name: 'Button', storyId: 'button--primary', selector: 'button', font: { family: 'Inter', style: 'Medium' } }
const config = { version: 1, namespace: 'shop', storybookDir: 'storybook-static', components: [model] }

test('validates namespace, unique identity, bindings and safe consumer-owned paths', t => {
  const dir = mkdtempSync(join(tmpdir(), 'component-consumer-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  function read(value) {
    writeFileSync(join(dir, 'test.json'), JSON.stringify(value))
    return loadComponentProfile(dir, 'test.json')
  }
  assert.equal(read(config).components[0].name, 'Button')
  const configured = {...model, cssSelector: '.button', libraryModes: {'published-key': 'Day'}, variants: {
    themes: [{value: 'light', selector: '.light'}, {value: 'dark', selector: '.dark', libraryModes: {'published-key': 'Night'}}],
  }}
  assert.deepEqual(expandVariants(read({...config, components: [configured]}).components[0]).map(m => m.libraryModes),
    [{'published-key': 'Day'}, {'published-key': 'Night'}])
  assert.throws(() => read({ ...config, namespace: '' }), /namespace/)
  assert.throws(() => read({ ...config, components: [model, model] }), /Duplicate component/)
  assert.throws(() => read({ ...config, components: [{ ...model, bindings: { fill: ['name'] } }] }), /missing entries/)
  assert.throws(() => read({ ...config, components: [{ ...model, bindings: { radius: ['a', 'b', 'c'] } }] }), /too many entries/)
  const adopt = { demo: '42:1' }
  assert.throws(() => read({ ...config, components: [{ ...model, adopt }, { ...model, key: 'tag', name: 'Tag', adopt }] }), /Duplicate adopted/)
  symlinkSync(tmpdir(), join(dir, 'external'))
  assert.throws(() => read({ ...config, storybookDir: 'external' }), /leaves the consumer/)
  assert.throws(() => loadComponentProfile(dir, '../profile.json'), /project-relative/)
})

test('push and capture argument errors are reported before reading a consumer or connecting', () => {
  for (const [action, args, message] of [['push', [], /requires --file-key/], ['capture', ['--file-key', 'demo'], /bridge commands/]]) {
    const run = spawnSync(process.execPath, [cli, action, '--project', 'missing-project', ...args], { encoding: 'utf8' })
    assert.equal(run.status, 2)
    assert.match(run.stderr, message)
  }
})

function bridgeWith(...reports) {
  const calls = []
  return {
    calls,
    bridge: {
      status: { connected: true },
      async components(...args) {
        calls.push(args)
        assert.ok(reports.length, 'unexpected additional bridge call')
        return reports.shift()
      },
    },
  }
}

test('push uses a fresh baseline, checks read-back and exposes still-different fields', async () => {
  const initial = { status: 'different', baseline: { label: 'Old text' } }
  const result = { status: 'equal', updated: 1 }
  const drift = { status: 'different', components: [{ key: 'button', differences: ['fontSize'] }] }
  const { bridge, calls } = bridgeWith(initial, result, drift)
  assert.deepEqual(await syncComponents(bridge, 'push', 'shop', [model]), {
    ...result, before: initial, after: drift, status: 'different',
  })
  assert.deepEqual(calls.map(args => args[0]), ['compare', 'push', 'compare'])
  assert.deepEqual(calls[1], ['push', 'shop', [model], initial.baseline])
})

test('compare, clean push and preflight conflicts perform a single read', async () => {
  for (const [action, status] of [['compare', 'different'], ['push', 'equal'], ['push', 'conflict']]) {
    const { bridge, calls } = bridgeWith({ status })
    assert.deepEqual(await syncComponents(bridge, action, 'shop', [model]), { status })
    assert.deepEqual(calls.map(args => args[0]), ['compare'])
  }
})

test('a conflict at apply is surfaced without a write retry; unknown actions make no calls', async () => {
  const before = { status: 'different', baseline: {} }
  const { bridge, calls } = bridgeWith(before, { status: 'conflict' })
  await assert.rejects(syncComponents(bridge, 'unexpected', 'shop', [model]), /Unknown component/)
  assert.deepEqual(await syncComponents(bridge, 'push', 'shop', [model]), { status: 'conflict', before })
  assert.deepEqual(calls.map(args => args[0]), ['compare', 'push'])
})
