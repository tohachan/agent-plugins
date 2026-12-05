import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { withBridge } from '../lib/bridge.mjs'
import { withStdioServer } from '../lib/mcp-stdio.mjs'
import codex from '../.codex-plugin/plugin.json' with { type: 'json' }
import claude from '../.claude-plugin/plugin.json' with { type: 'json' }
const server = fileURLToPath(new URL('./helpers/status-server.mjs', import.meta.url))
const profile = state => ({ projectRoot: process.cwd(), bridge: { command: process.execPath, args: [server, state] } })

test('initialize reports the plugin identity from both published manifests', async () => {
  const info = await withStdioServer(process.execPath, [server], process.cwd(), call => call('client_info', {}))
  for (const manifest of [codex, claude]) assert.deepEqual(info, { name: manifest.name, version: manifest.version })
})

test('diagnostic reports responsive file and the actual fallback port', async () => {
  const s = await withBridge(profile('ready'), bridge => bridge.status, 'demo')
  assert.deepEqual([s.connected, s.port, s.files, s.fileKey], [true, 9225, 1, 'demo'])
})

for (const [state, key, message] of [
  ['missing', 'demo', /No responsive file/],
  ['multiple', 'demo', /Multiple files/],
  ['ready', 'other', /differs from expected file/],
]) {
  test('rejects snapshot before execute for ' + state + '/' + key, async () => {
    await withBridge(profile(state), async bridge => {
      assert.equal(bridge.status.connected, false)
      await assert.rejects(bridge.snapshot(), message)
    }, key)
  })
}
