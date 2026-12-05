const currentVersion = 1
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const text = value => typeof value === 'string' && value.trim().length > 0

export function recordedSnapshot(snapshot) {
  return { ...snapshot, snapshotVersion: currentVersion }
}

export function decodeSnapshot(record, expectedKey) {
  if (!object(record)) throw Error('Expected a token snapshot object')
  // Version 0.3.0 wrote raw Desktop Bridge snapshots without a version field.
  if (Object.hasOwn(record, 'snapshotVersion') && record.snapshotVersion !== currentVersion) {
    throw Error('Unsupported token snapshotVersion ' + JSON.stringify(record.snapshotVersion) + ' (supported: 1 or unversioned 0.3.0)')
  }
  const { snapshotVersion, ...snapshot } = record
  if (!text(snapshot.fileKey) || typeof snapshot.fileName !== 'string') throw Error('Expected a snapshot fileKey and fileName')
  if (expectedKey && snapshot.fileKey !== expectedKey) throw Error('Snapshot file differs from expected file key')
  for (const field of ['collections', 'variables', 'textStyles', 'effectStyles']) {
    if (!Array.isArray(snapshot[field])) throw Error('Expected snapshot.' + field + ' array')
    const ids = new Set()
    for (const row of snapshot[field]) {
      if (!object(row) || !text(row.id) || !text(row.name) || ids.has(row.id)) {
        throw Error('Expected unique IDs and named entries in snapshot.' + field)
      }
      ids.add(row.id)
    }
  }
  const collectionModes = new Map()
  for (const collection of snapshot.collections) {
    if (!Array.isArray(collection.modes)) throw Error('Expected modes for collection ' + collection.name)
    const modes = new Set(collection.modes.map(mode => mode?.modeId))
    if (![...modes].every(text) || modes.size !== collection.modes.length || !modes.has(collection.defaultModeId)) {
      throw Error('Invalid modes for collection ' + collection.name)
    }
    collectionModes.set(collection.id, modes)
  }
  for (const variable of snapshot.variables) {
    const modes = collectionModes.get(variable.variableCollectionId)
    if (!modes || !object(variable.valuesByMode) || !Array.isArray(variable.scopes) || !variable.scopes.every(text) ||
        !['BOOLEAN', 'COLOR', 'FLOAT', 'STRING'].includes(variable.resolvedType) ||
        Object.keys(variable.valuesByMode).some(mode => !modes.has(mode))) {
      throw Error('Invalid recorded variable ' + variable.name)
    }
  }
  if (snapshot.samples !== undefined || snapshot.sampleNamespace !== undefined) {
    if (!text(snapshot.sampleNamespace) || !Array.isArray(snapshot.samples)) throw Error('Invalid recorded canvas sample namespace')
    const ids = new Set(), paths = new Set()
    for (const row of snapshot.samples) {
      if (!object(row) || !text(row.id) || ids.has(row.id) || !text(row.name) || paths.has(row.name) ||
          !['gradient', 'border'].includes(row.kind) || row.value == null) throw Error('Invalid or duplicate recorded token sample')
      ids.add(row.id)
      paths.add(row.name)
    }
  }
  if (snapshot.externalVariables !== undefined) {
    if (!Array.isArray(snapshot.externalVariables)) throw Error('Expected snapshot.externalVariables array')
    const ids = new Set(snapshot.variables.map(v => v.id))
    for (const row of snapshot.externalVariables) {
      if (!object(row) || !text(row.id) || ids.has(row.id)) throw Error('Invalid external variable ID')
      ids.add(row.id)
      if (text(row.error)) continue
      if (![row.key, row.collectionKey, row.name].every(text) || !['FLOAT','COLOR','STRING','BOOLEAN'].includes(row.resolvedType) ||
          !Array.isArray(row.modes) || !row.modes.every(m => object(m) && text(m.modeId) && text(m.name)) ||
          !row.modes.some(m => m.modeId === row.defaultModeId) || !object(row.valuesByMode)) {
        throw Error('Invalid recorded library variable ' + row.id)
      }
    }
  }
  return snapshot
}
