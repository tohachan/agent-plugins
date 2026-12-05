// Serialized into one Plugin API execution. Collect every dependency again immediately
// before the single native mutation. Removing a variable cannot preserve its ID on rollback.
async function inspectOrApply(figma, request, reviewed) {
  if (figma.fileKey !== request.fileKey) throw Error('Active lifecycle file differs from reviewed file')
  const previousSkip = figma.skipInvisibleInstanceChildren
  figma.skipInvisibleInstanceChildren = false
  try {
    await figma.loadAllPagesAsync()
    const [collections, variables, text, effects, paints, grids, animationStyles] = await Promise.all([
      figma.variables.getLocalVariableCollectionsAsync(), figma.variables.getLocalVariablesAsync(),
      figma.getLocalTextStylesAsync(), figma.getLocalEffectStylesAsync(),
      figma.getLocalPaintStylesAsync(), figma.getLocalGridStylesAsync(),
      figma.getLocalCustomAnimationStylesAsync?.() ?? [],
    ])
    const collection = collections.find(item => item.id === request.collectionId)
    if (!collection || collection.remote || collection.name !== request.collection ||
        collections.filter(item => item.name === request.collection).length !== 1) {
      throw Error('Managed collection identity changed')
    }
    const target = variables.find(item => item.id === request.id)
    const publishing = target ? await target.getPublishStatusAsync() : null
    const references = []
    const blockers = []
    const local = variables.filter(item => item.variableCollectionId === collection.id)
    if (target && (target.remote || target.variableCollectionId !== collection.id || target.resolvedType !== request.resolvedType)) {
      throw Error('Target is outside the reviewed local variable identity')
    }
    const sameName = local.filter(item => item.name === request.oldName && item.id !== request.id)
    if (sameName.length) blockers.push('Another variable occupies the original name')
    if (request.newName && local.some(item => item.name === request.newName && item.id !== request.id)) {
      blockers.push('Another variable occupies the destination name')
    }
    // Published variables can have consumers outside the current file.
    if (target && !request.newName && publishing !== 'UNPUBLISHED') blockers.push('Deletion requires an unpublished variable')
    if (collection.isExtension) blockers.push('Extended collections are outside lifecycle ownership')
    if (collection.modes.some(m => !request.modeIds.includes(m.modeId))) {
      blockers.push('Operation would affect an unmanaged mode')
    }
    const note = (owner, path) => references.push({ kind:owner.type, id:owner.id, name:owner.name, field:path })
    function scan(owner, value, path) {
      if (!value || typeof value !== 'object') return
      if (value.type === 'VARIABLE_ALIAS' && typeof value.id === 'string') {
        if (value.id === request.id) note(owner, path)
        return
      }
      if (value.type === 'SET_VARIABLE' && value.variableId === request.id) note(owner, path + '.variableId')
      for (const [key, item] of Object.entries(value)) scan(owner, item, path + '.' + key)
    }
    for (const v of variables) {
      if (v.id !== request.id) scan({type:'VARIABLE', id:v.id, name:v.name}, v.valuesByMode, 'valuesByMode')
    }
    for (const c of collections) {
      if (!c.isExtension) continue
      const owner = {type:'EXTENDED_COLLECTION', id:c.id, name:c.name}
      if (c.variableIds.includes(request.id)) note(owner, 'variableIds')
      scan(owner, c.variableOverrides, 'variableOverrides')
    }
    for (const style of [...text, ...effects, ...paints, ...grids, ...animationStyles]) {
      scan(style, style.boundVariables, 'boundVariables')
      for (const key of ['effects','paints','layoutGrids','animationEntries']) if (key in style) scan(style, style[key], key)
    }
    function visit(node) {
      for (const field of ['boundVariables','reactions','fills','strokes','effects','layoutGrids','animationStyles','animations','manualKeyframeTracks']) {
        if (field in node) scan(node, node[field], field)
      }
      if (node.type === 'INSTANCE') scan(node, node.componentProperties, 'componentProperties')
      if (node.type === 'COMPONENT_SET' || (node.type === 'COMPONENT' && node.parent?.type !== 'COMPONENT_SET')) {
        scan(node, node.componentPropertyDefinitions, 'componentPropertyDefinitions')
      }
      if (typeof node.getStyledTextSegments === 'function') {
        for (const s of node.getStyledTextSegments(['boundVariables','fills'])) {
          scan(node, s.boundVariables, 'text[' + s.start + ':' + s.end + '].boundVariables')
          scan(node, s.fills, 'text[' + s.start + ':' + s.end + '].fills')
        }
      }
    }
    for (const page of figma.root.children) {
      visit(page)
      for (const node of page.findAll()) visit(node)
    }
    if (!request.newName && references.length) blockers.push('Remove or reassign all references before deleting')
    references.sort((a,b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
    const current = { fileKey:figma.fileKey, collection:collection.name, collectionId:collection.id,
      target: target ? {id:target.id, key:target.key, name:target.name, resolvedType:target.resolvedType,
        valuesByMode:target.valuesByMode, description:target.description, scopes:target.scopes, publishing} : null,
      modes:collection.modes.map(m => ({modeId:m.modeId,name:m.name})), references, blockers }
    // The review file is serialized with deterministic object keys.
    const stable = data => JSON.stringify(data, (_, v) => {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return v
      const out = {}
      for (const k of Object.keys(v).sort()) out[k] = v[k]
      return out
    })
    if (!reviewed) return current
    if (blockers.length) throw Error('Lifecycle operation blocked: ' + blockers.join(', '))
    if (stable(current) !== stable(reviewed)) throw Error('Figma target or references changed after review. Plan again.')
    if (!target || target.name !== request.oldName) throw Error('Original variable changed after review')
    if (request.newName) target.name = request.newName
    else target.remove()
    return {fileKey:figma.fileKey, id:request.id, action: request.newName ? 'renamed' : 'deleted'}
  } finally { figma.skipInvisibleInstanceChildren = previousSkip }
}

export function lifecycleCode(request, reviewed) {
  return 'return await (' + inspectOrApply + ')(figma,' + JSON.stringify(request) + ',' + JSON.stringify(reviewed ?? null) + ')'
}
