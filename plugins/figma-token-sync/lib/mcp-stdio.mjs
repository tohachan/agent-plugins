// MCP stdio uses newline-delimited JSON-RPC. A server process belongs to exactly one sync.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import manifest from '../.codex-plugin/plugin.json' with { type: 'json' }

export async function withStdioServer(command, args, cwd, callback) {
  const env = {}
  for (const key of ['HOME', 'USER', 'PATH', 'TMPDIR', 'TEMP', 'SystemRoot', 'APPDATA', 'LOCALAPPDATA']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  // The bridge-only tool path requires no REST or relay credentials.
  env.FIGMA_WS_HOST = 'localhost'
  const child = spawn(command, args, { cwd, env, stdio: ['pipe', 'pipe', 'ignore'] })
  const closed = new Promise(resolve => child.once('close', resolve))
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
  let sequence = 0
  let failure
  const requests = new Map()
  function fail(error) {
    failure = error
    for (const request of requests.values()) request.reject(error)
    requests.clear()
  }
  child.on('error', fail)
  child.stdin.on('error', fail)
  child.once('close', code => fail(new Error('Local MCP server closed (exit ' + code + ')')))
  lines.on('line', line => {
    let message
    try { message = JSON.parse(line) } catch {
      fail(new Error('Local MCP server sent invalid JSON on stdout'))
      return
    }
    if (message.method === 'ping' && message.id !== undefined) {
      send({ id: message.id, result: {} })
      return
    }
    const request = requests.get(message.id)
    if (!request) return
    if (message.error) request.reject(new Error(message.error.message || 'MCP request failed'))
    else request.resolve(message.result)
    requests.delete(message.id)
  })
  function send(message) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
  }
  async function rpc(method, params) {
    if (failure) throw failure
    const id = ++sequence
    let timer
    try {
      return await new Promise((resolve, reject) => {
        requests.set(id, { resolve, reject })
        timer = setTimeout(() => reject(new Error('Local MCP timeout during ' + method)), 60000)
        send({ id, method, params })
      })
    } finally {
      clearTimeout(timer)
      requests.delete(id)
    }
  }
  try {
    const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {},
      clientInfo: { name: manifest.name, version: manifest.version } })
    if (!init?.capabilities?.tools) throw new Error('Configured process does not offer MCP tools')
    send({ method: 'notifications/initialized' })
    return await callback(async (name, args) => {
      const result = await rpc('tools/call', { name, arguments: args })
      const item = result.content?.find(c => c.type === 'text')
      if (result.isError || !item) throw new Error('MCP ' + name + ': ' + (item?.text || 'missing result'))
      return JSON.parse(item.text)
    }, cursor => rpc('tools/list', cursor ? { cursor } : {}))
  } finally {
    lines.close()
    child.stdin.end()
    child.kill()
    const timer = setTimeout(() => child.kill('SIGKILL'), 1000)
    try { await closed } finally { clearTimeout(timer) }
  }
}
