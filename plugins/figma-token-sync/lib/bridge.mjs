import { homedir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { libraryCatalog, libraryRequest } from './library-variables.mjs'
import { snapshotCode, pushCode, libraryStyleInputsCode } from './plugin-code.mjs'
import { withStdioServer } from './mcp-stdio.mjs'

export function diagnose(reply, expectedKey) {
  const ws = reply.transport?.websocket
  const files = ws?.connectedFiles?.length ?? 0
  const fileKey = reply.currentFileKey
  const fileName = reply.currentFileName || ws?.connectedFile?.fileName
  let reason
  if (files > 1) reason = 'Multiple files connected. Run Desktop Bridge only in the target file.'
  else if (!files || !ws.available || !reply.setup?.probeResult?.success || !fileKey) {
    reason = 'No responsive file. Open the design file and run Figma Desktop Bridge.'
  } else if (expectedKey && fileKey !== expectedKey) reason = 'Active Figma file differs from expected file key.'
  return { mode: reply.mode, port: ws?.port, files, fileKey, fileName, connected: !reason, reason }
}

export async function withBridge(profile, callback, expectedKey) {
  if (!profile.bridge) throw new Error('Configure bridge.command and bridge.args for Figma operations')
  const { command, args } = profile.bridge
  const serverArgs = command === 'node' && args[0]?.startsWith('~/')
    ? [join(homedir(), args[0].slice(2)), ...args.slice(1)]
    : args
  return withStdioServer(command, serverArgs, profile.projectRoot, async call => {
    async function status(key, discover) {
      const deadline = Date.now() + (discover ? 30000 : 0)
      do {
        const reply = await call('figma_get_status', { probe: true })
        const result = diagnose(reply, key)
        if (result.connected || result.files || !reply.transport?.websocket?.serverRunning || Date.now() >= deadline) return result
        await sleep(500)
      } while (true)
    }
    const initial = await status(expectedKey, true)
    async function execute(code) {
      if (!initial.connected) throw new Error(initial.reason)
      const current = await status(initial.fileKey, false)
      if (!current.connected) throw new Error(current.reason)
      const response = await call('figma_execute', { code, fileKey: initial.fileKey, timeout: 45000 })
      if (!response.success) throw new Error(response.error || 'Desktop Bridge execution failed')
      return response.result
    }
    return callback({
      status: initial,
      async lifecycle(request, reviewed) {
        if (!expectedKey || request.fileKey !== initial.fileKey) throw Error('Lifecycle requires a pinned file')
        const { lifecycleCode } = await import('./lifecycle-figma.mjs')
        return execute(lifecycleCode(request, reviewed))
      },
      async components(action, namespace, models, baseline) {
        if (!['compare', 'push'].includes(action)) throw new Error('Unknown component operation')
        if (action === 'push' && (!expectedKey || baseline == null)) throw new Error('Push requires a pinned file and comparison baseline')
        const { componentCode } = await import('./component-figma.mjs')
        const report = await execute(componentCode(action, namespace, models, initial.fileKey, baseline))
        if (report?.fileKey !== initial.fileKey) throw new Error('Component report differs from connected file')
        return report
      },
      async libraryStyleInputs(plan, baseline) {
        if (plan.fileKey !== initial.fileKey || baseline.fileKey !== initial.fileKey) throw Error('Library inputs require the same file')
        return execute(libraryStyleInputsCode(plan, baseline))
      },
      async libraries(collectionKey) {
        return execute(`return (${libraryCatalog})(figma, ${JSON.stringify(collectionKey)}, ${libraryRequest})`)
      },
      async snapshot() {
        const result = await execute(snapshotCode(Object.values(profile.figma?.collections ?? {}), profile.figma?.sampleNamespace))
        if (result?.fileKey !== initial.fileKey) throw new Error('Snapshot file differs from connected file')
        return result
      },
      async apply(plan, baseline) {
        if (!baseline?.fileKey || baseline.fileKey !== initial.fileKey || plan.fileKey !== initial.fileKey) {
          throw new Error('Batch and snapshot must target the connected file')
        }
        return execute(pushCode(plan, baseline, Object.values(profile.figma?.collections ?? {})))
      },
    })
  })
}
