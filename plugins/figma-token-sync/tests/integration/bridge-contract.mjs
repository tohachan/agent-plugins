import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { diagnose } from '../../lib/bridge.mjs'
import { withStdioServer } from '../../lib/mcp-stdio.mjs'

if (process.argv.length !== 3) throw Error('Usage: node bridge-contract.mjs /path/to/upstream/dist/local.js')
const server = await realpath(process.argv[2])
const args = ['--import', new URL('./bridge-env.mjs', import.meta.url).href, server]
const scratch = await mkdtemp(join(tmpdir(), 'figma-bridge-contract-'))
try {
  await withStdioServer(process.execPath, args, scratch, async (call, listTools) => {
    const catalog = new Map()
    const cursors = new Set()
    let cursor
    do {
      const page = await listTools(cursor)
      for (const tool of page.tools) catalog.set(tool.name, tool.inputSchema)
      cursor = page.nextCursor
      assert.ok(!cursors.has(cursor), 'repeated tools/list cursor')
      cursors.add(cursor)
    } while (cursor)

    const inputs = {
      figma_get_status: { probe: 'boolean' },
      figma_execute: { code: 'string', timeout: 'number', fileKey: 'string' },
    }
    for (const [name, fields] of Object.entries(inputs)) {
      const schema = catalog.get(name)
      assert.equal(schema?.type, 'object', name)
      for (const [key, type] of Object.entries(fields)) assert.equal(schema.properties?.[key]?.type, type, name + '.' + key)
      for (const key of schema.required ?? []) assert.ok(Object.hasOwn(fields, key), 'unsupported required input: ' + key)
    }

    const reply = await call('figma_get_status', { probe: true })
    const ws = reply.transport?.websocket
    assert.equal(reply.mode, 'local')
    assert.equal(ws?.serverRunning, true)
    assert.equal(ws.available, false)
    assert.ok(Number(ws.port) >= 19223 && Number(ws.port) <= 19232, 'isolated listener port')
    assert.deepEqual(ws.connectedFiles ?? [], [])
    assert.equal(reply.setup?.probeResult?.success, false)
    const status = diagnose(reply)
    assert.equal(status.connected, false)
    assert.equal(status.files, 0)
    assert.ok(!status.fileKey)
    assert.match(status.reason, /No responsive file/)
    console.log('Bridge contract passed: initialize, tools/list, disconnected figma_get_status on port ' + ws.port)
  })
} finally { await rm(scratch, { recursive: true, force: true }) }
