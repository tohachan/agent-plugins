// Isolated MCP peer exposing only figma_get_status; a target failure must precede figma_execute.
import { createInterface } from 'node:readline'
const [state] = process.argv.slice(2)
let clientInfo
for await (const line of createInterface({ input: process.stdin })) {
  const req = JSON.parse(line)
  let result
  if (req.method === 'initialize') {
    clientInfo = req.params.clientInfo
    result = { protocolVersion: req.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } }
  } else if (req.method === 'notifications/initialized') continue
  else if (req.params.name === 'client_info') result = { content: [{ type: 'text', text: JSON.stringify(clientInfo) }] }
  else if (req.params.name === 'figma_get_status') {
    const files = state === 'multiple' ? [{}, {}] : state === 'missing' ? [] : [{}]
    const status = { mode: 'local', currentFileKey: 'demo', currentFileName: 'Demo', setup: { probeResult: { success: true } },
      transport: { websocket: { port: 9225, connectedFiles: files, available: true, serverRunning: false } } }
    result = { content: [{ type: 'text', text: JSON.stringify(status) }] }
  } else {
    result = { isError: true, content: [{ type: 'text', text: 'Unexpected method' }] }
  }
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id, result }) + '\n')
}
