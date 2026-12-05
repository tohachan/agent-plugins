// Keep every operation in the same probed file session, including the final read.
export async function syncComponents(bridge, action, namespace, models) {
  if (!['compare', 'push'].includes(action)) throw new Error('Unknown component operation: ' + action)
  if (!bridge.status.connected) throw new Error(bridge.status.reason)
  const read = () => bridge.components('compare', namespace, models)
  const before = await read()
  if (action === 'compare' || before.status !== 'different') return before
  const applied = await bridge.components('push', namespace, models, before.baseline)
  if (applied.status === 'conflict') return { ...applied, before }
  const after = await read()
  return { ...applied, before, after, status: after.status }
}
