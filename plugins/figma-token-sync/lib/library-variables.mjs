// These functions run inside the Desktop Bridge sandbox. Stop waiting for an unavailable
// subscription before the outer figma_execute timeout. Only read/import calls use this helper.
export async function libraryRequest(operation, deadline) {
  const remaining = deadline - Date.now()
  const message = 'Library request timed out. Check access to the enabled Figma library.'
  if (remaining <= 0) throw Error(message)
  let timer
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error(message)), remaining)
    })
    return await Promise.race([operation(), timeout])
  } finally { clearTimeout(timer) }
}

export async function libraryCatalog(figma, collectionKey, request, deadline = Date.now() + 10000) {
  try {
    const collections = await request(() => figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync(), deadline)
    const byKey = (a, b) => a.key.localeCompare(b.key)
    if (collectionKey === undefined) {
      return collections.map(c => ({ key: c.key, name: c.name, libraryName: c.libraryName })).sort(byKey)
    }
    if (!collections.some(c => c.key === collectionKey)) throw Error('Collection is not enabled: ' + collectionKey)
    const variables = await request(() => figma.teamLibrary.getVariablesInLibraryCollectionAsync(collectionKey), deadline)
    return variables.map(v => ({ key: v.key, name: v.name, resolvedType: v.resolvedType })).sort(byKey)
  } catch (error) {
    throw Error('Cannot read enabled Figma libraries. Check file access, enabled libraries and the teamlibrary permission. ' + error.message)
  }
}

export async function readExternalVariables(figma, variables, collections, ownedNames, request, catalog, graph, deadline = Date.now() + 10000) {
  const localIds = new Set(variables.map(v => v.id))
  const owned = new Set(collections.filter(c => !ownedNames || ownedNames.includes(c.name)).map(c => c.id))
  const pending = new Set()
  function collect(values) {
    for (const value of Object.values(values)) {
      if (value?.type === 'VARIABLE_ALIAS' && !localIds.has(value.id)) pending.add(value.id)
    }
  }
  for (const v of variables) if (owned.has(v.variableCollectionId)) collect(v.valuesByMode)
  return graph(figma, pending, request, catalog, deadline)
}

export async function readLibraryGraph(figma, ids, request, catalog, deadline, known = new Map()) {
  const pending = new Set(ids)
  const direct = new Set(pending)
  const catalogs = new Map()
  const rows = []
  const collectionCache = new Map()
  for (const id of pending) {
    try {
      const v = known.get(id) || await request(() => figma.variables.getVariableByIdAsync(id), deadline)
      if (!v || !v.remote || !v.key) throw Error('Published library variable is unavailable')
      if (!collectionCache.has(v.variableCollectionId)) {
        collectionCache.set(v.variableCollectionId, await request(() => figma.variables.getVariableCollectionByIdAsync(v.variableCollectionId), deadline))
      }
      const c = collectionCache.get(v.variableCollectionId)
      if (!c?.key || !c.remote) throw Error('Published library collection is unavailable')
      if (direct.has(id)) {
        if (!catalogs.has(c.key)) catalogs.set(c.key, catalog(figma, c.key, request, deadline))
        const published = await catalogs.get(c.key)
        if (!published.some(entry => entry.key === v.key && entry.resolvedType === v.resolvedType)) {
          throw Error('Variable is unavailable in enabled library collection ' + c.key)
        }
      }
      rows.push({
        id, key: v.key, name: v.name, collectionKey: c.key, resolvedType: v.resolvedType,
        defaultModeId: c.defaultModeId, modes: c.modes.map(m => ({ modeId: m.modeId, name: m.name })),
        valuesByMode: v.valuesByMode,
      })
      for (const value of Object.values(v.valuesByMode)) {
        if (value?.type === 'VARIABLE_ALIAS') pending.add(value.id)
      }
    } catch (error) {
      rows.push({ id, error: error.message || String(error) })
    }
  }
  return rows.sort((a, b) => a.id.localeCompare(b.id))
}

// Resolve all requested published keys before any local entity is created or changed.
export async function prepareExternalVariables(figma, variables, catalog, baseline, request, graph, fallback, libraryModes, equalValue) {
  const deadline = Date.now() + 10000
  const imported = new Map()
  const catalogs = new Map()
  async function cachedCatalog(api, key) {
    if (!catalogs.has(key)) catalogs.set(key, catalog(api, key, request, deadline))
    return catalogs.get(key)
  }
  for (const item of variables) {
    const reference = item.value?.external
    if (!reference) continue
    const published = await cachedCatalog(figma, reference.collectionKey)
    if (!published.some(v => v.key === reference.key && v.resolvedType === item.resolvedType)) {
      throw Error('Library variable is unavailable or has a different type: ' + reference.key)
    }
    if (imported.has(reference.key)) continue
    const row = baseline?.externalVariables?.find(r => r.key === reference.key && r.collectionKey === reference.collectionKey)
    let target
    try {
      const id = item.libraryInputId || row?.id
      target = id && await request(() => figma.variables.getVariableByIdAsync(id), deadline)
      if (!target) target = await request(() => figma.variables.importVariableByKeyAsync(reference.key), deadline)
    } catch (error) {
      throw Error('Cannot import library variable ' + reference.key + ': ' + error.message)
    }
    if (!target?.remote || target.key !== reference.key || target.resolvedType !== item.resolvedType) {
      throw Error('Unexpected published variable for key ' + reference.key)
    }
    imported.set(reference.key, target)
  }
  let rows = []
  if (imported.size) {
    const known = new Map([...imported.values()].map(v => [v.id, v]))
    rows = await graph(figma, known.keys(), request, cachedCatalog, deadline, known)
    const byId = new Map(rows.map(row => [row.id, row]))
    for (const item of variables) {
      const reference = item.value?.external
      if (!reference) continue
      const row = byId.get(imported.get(reference.key).id)
      const value = fallback(byId, row, { libraryModes }, item.libraryRole)
      if (item.expectedLibraryValue !== undefined && !equalValue(value, item.expectedLibraryValue)) {
        throw Error('Published value changed after style preflight: ' + reference.key + '. Retry sync.')
      }
      if (row.collectionKey !== reference.collectionKey) throw Error('Library collection differs for ' + reference.key)
      if (item.canonicalType === 'fontWeight' && (value < 1 || value > 1000) ||
          item.canonicalType === 'fontFamily' && (!value.trim() || /[\r\n\f]/.test(value))) {
        throw Error('Invalid published ' + item.canonicalType + ' for ' + reference.key)
      }
    }
  }
  return { imported, rows }
}

export function externalReference(token, settings, label) {
  const ref = token.$extensions?.[settings.figmaExtension]?.externalVariable
  if (ref === undefined) return
  if (!ref || typeof ref !== 'object' || Array.isArray(ref) ||
      Object.keys(ref).some(k => !['collectionKey', 'key'].includes(k)) ||
      ![ref.key, ref.collectionKey].every(k => typeof k === 'string' && k.trim()) ||
      !['number', 'dimension', 'duration', 'fontFamily', 'fontWeight', 'color'].includes(token.$type) ||
      (typeof token.$value === 'string' && /^\{[^{}]+\}$/.test(token.$value)) ||
      token.$extensions?.[settings.cssExtension]?.expression !== undefined) {
    throw Error(label + ': expected a published variable key, collectionKey and a literal DTCG fallback')
  }
  return ref
}

export function libraryFallback(rows, row, settings, role) {
  const seen = new Set()
  let current = row
  while (current && !seen.has(current.id)) {
    if (current.error) throw Error('Unavailable library variable ' + current.id + ': ' + current.error)
    if (current.resolvedType !== row.resolvedType) throw Error('Library variable type mismatch at ' + current.key)
    seen.add(current.id)
    const name = settings.libraryModes?.[current.collectionKey]?.[role]
    const mode = name === undefined ? current.defaultModeId : current.modes.find(m => m.name === name)?.modeId
    if (!mode || (name !== undefined && current.modes.filter(m => m.name === name).length !== 1)) {
      throw Error('Unknown or ambiguous library mode ' + name + ' for ' + current.collectionKey)
    }
    const value = current.valuesByMode[mode]
    if (value === undefined) throw Error('Missing published value at ' + current.key + '/' + mode)
    if (value?.type !== 'VARIABLE_ALIAS') {
      const channel = n => Number.isFinite(n) && n >= 0 && n <= 1
      if (current.resolvedType === 'FLOAT' && !Number.isFinite(value) ||
          current.resolvedType === 'COLOR' && ![value?.r, value?.g, value?.b, value?.a ?? 1].every(channel) ||
          current.resolvedType === 'STRING' && typeof value !== 'string' ||
          current.resolvedType === 'BOOLEAN' && typeof value !== 'boolean') {
        throw Error('Invalid published value for ' + current.key)
      }
      return value
    }
    current = rows.get(value.id)
  }
  throw Error('Missing or cyclic published variable dependency: ' + row.key)
}
