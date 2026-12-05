import { libraryCatalog, libraryFallback, libraryRequest, readLibraryGraph, prepareExternalVariables, readExternalVariables } from './library-variables.mjs'
import { sampleLayers } from './sample-layers.mjs'
import { validateNativeLineHeight } from './style-bindings.mjs'
import { sameVariableValue } from './color.mjs'
import { faceWeight } from './style-values.mjs'
import { applyStyles, prepareStyles } from './plugin-styles.mjs'

// These functions run inside Desktop Bridge. Pass all inputs as data to figma_execute.
async function snapshot(figma, ownedNames, readExternal, request, catalog, graph, sampleNamespace, samples) {
  const [collections, variables, textStyles, effectStyles] = await Promise.all([
    figma.variables.getLocalVariableCollectionsAsync(),
    figma.variables.getLocalVariablesAsync(),
    figma.getLocalTextStylesAsync(),
    figma.getLocalEffectStylesAsync(),
  ])
  // Figma exposes many properties through getters. Copy them before crossing the bridge.
  const pick = (object, keys) => {
    const result = {}
    for (const key of keys) result[key] = object[key]
    return result
  }
  const localCollections = collections.filter(c => !c.remote)
  const localVariables = variables.filter(v => !v.remote)
  const externalVariables = await readExternal(figma, localVariables, localCollections, ownedNames, request, catalog, graph)
  const styleKeys = ['id', 'name', 'description', 'boundVariables']
  return {
    fileKey: figma.fileKey || null,
    fileName: figma.root.name,
    ...(sampleNamespace && { sampleNamespace, samples: await samples(figma, sampleNamespace) }),
    ...(externalVariables.length && { externalVariables }),
    collections: localCollections.map(c => pick(c, ['id', 'name', 'defaultModeId', 'modes'])),
    variables: localVariables.map(v => pick(v, [
      'id', 'name', 'variableCollectionId', 'resolvedType', 'description', 'scopes', 'valuesByMode',
    ])),
    textStyles: textStyles.map(s => pick(s, styleKeys.concat([
      'fontName', 'fontSize', 'lineHeight', 'letterSpacing', 'textCase', 'textDecoration',
      'paragraphIndent', 'paragraphSpacing', 'hangingPunctuation', 'hangingList', 'listSpacing',
      'leadingTrim', 'textWrapStyle',
    ]))),
    effectStyles: effectStyles.map(s => pick(s, styleKeys.concat(['effects']))),
  }
}

export function snapshotCode(ownedNames, sampleNamespace) {
  return `return (${snapshot})(figma, ${JSON.stringify(ownedNames)}, ${readExternalVariables}, ${libraryRequest}, ${libraryCatalog}, ${readLibraryGraph}, ${JSON.stringify(sampleNamespace)}, ${sampleLayers})`
}

function orderedVariables(variables) {
  if (!Array.isArray(variables)) throw new Error('Expected an array of variables')
  const key = ({ collection, name, modeId }) => JSON.stringify([collection, name, modeId])
  const metadata = new Map()
  const entries = new Map()
  const validName = name => typeof name === 'string' && name.trim().length > 0
  const rgba = value => value && ['r', 'g', 'b', 'a'].every(
    part => Number.isFinite(value[part]) && value[part] >= 0 && value[part] <= 1,
  )
  const types = new Map([
    ['COLOR', rgba], ['FLOAT', Number.isFinite],
    ['STRING', value => typeof value === 'string'], ['BOOLEAN', value => typeof value === 'boolean'],
  ])
  for (const item of variables) {
    if (!validName(item.name) || !validName(item.collection)) throw new Error('Missing token or collection name')
    if (item.modeId !== undefined || item.modeName !== undefined) {
      if (![item.modeName, item.modeId, item.collectionId].every(validName)) throw new Error('Expected an existing collection and named mode')
    }
    const path = key(item)
    if (entries.has(path)) throw new Error(`Duplicate token ${path}`)
    if (typeof item.description !== 'string' || !Array.isArray(item.scopes) ||
        !item.scopes.every(validName) || new Set(item.scopes).size !== item.scopes.length) {
      throw new Error(`Expected a description and explicit scopes for ${path}`)
    }
    const check = types.get(item.resolvedType)
    const external = item.value?.external
    if (external && (![external.key, external.collectionKey].every(validName) || item.value.alias)) throw Error('Invalid library reference at ' + path)
    if (!check || !(external || item.value?.alias || check(item.value))) throw new Error(`Invalid value for ${path}`)
    const physicalKey = JSON.stringify([item.collection, item.name])
    const shared = JSON.stringify([item.id, item.collectionId, item.resolvedType, item.description, [...item.scopes].sort(), Boolean(item.modeId)])
    if (metadata.has(physicalKey) && metadata.get(physicalKey) !== shared) throw new Error('Inconsistent shared variable metadata: ' + physicalKey)
    metadata.set(physicalKey, shared)
    entries.set(path, item)
  }
  const visiting = new Set()
  const sorted = new Set()
  function visit(item) {
    if (sorted.has(item)) return
    if (visiting.has(item)) throw new Error(`Alias cycle at ${key(item)}`)
    visiting.add(item)
    if (item.value?.alias) {
      const target = entries.get(key(item.value.alias))
      if (!target || target.resolvedType !== item.resolvedType) throw new Error(`Invalid alias at ${key(item)}`)
      visit(target)
    }
    visiting.delete(item)
    sorted.add(item)
  }
  for (const item of variables) visit(item)
  return [...sorted]
}

async function apply(figma, fileKey, variables, styles, prepare, writeStyles, baseline, read, fontWeight, equalValue, ownedNames, readExternal, prepareExternal, catalog, request, graph, fallback, libraryModes, sampleNamespace, samples) {
  if (figma.fileKey !== fileKey) throw new Error('Active file differs from the snapshot')
  const [collections, existing] = await Promise.all([
    figma.variables.getLocalVariableCollectionsAsync(),
    figma.variables.getLocalVariablesAsync(),
  ])
  const paths = new Map()
  const groups = new Map()
  const path = item => JSON.stringify([item.collection, item.name])
  for (const item of variables) {
    const matches = collections.filter(c => !c.remote && c.name === item.collection)
    const collection = matches[0]
    const modes = item.modeId && collection && collection.modes.filter(m => m.name === item.modeName)
    if (matches.length > 1 || (item.modeId ? !modes || modes.length !== 1 || modes[0].modeId !== item.modeId :
        collection && collection.modes.length !== 1) ||
        (item.collectionId && (!collection || collection.id !== item.collectionId))) {
      throw new Error('Ambiguous, changed or multi-mode collection: ' + item.collection)
    }
    groups.set(item.collection, collection)
    const found = collection ? existing.filter(v => !v.remote && v.variableCollectionId === collection.id && v.name === item.name) : []
    const variable = found[0]
    if (found.length > 1 || (variable && variable.resolvedType !== item.resolvedType) ||
        (item.id && (!variable || variable.id !== item.id)) ||
        (variable && variable.valuesByMode[item.modeId || collection.defaultModeId] === undefined)) {
      throw new Error('Ambiguous or changed variable: ' + path(item))
    }
    paths.set(path(item), variable)
  }
  const variableFor = binding => paths.get(path(binding))
  const existingById = new Map(existing.map(variable => [variable.id, variable]))
  const specimen = item => item.kind === 'border' || item.kind === 'gradient'
  const sampleEdits = styles.filter(specimen)
  const styleEdits = await prepare(figma, styles.filter(item => !specimen(item)), fontWeight, variableFor, existingById)
  const { imported: external } = await prepareExternal(figma, variables, catalog, baseline, request, graph, fallback, libraryModes, equalValue)
  if (baseline) {
    const current = await read(figma, ownedNames, readExternal, request, catalog, graph, sampleNamespace, samples)
    // Perform the final snapshot check inside the same bridge call as the writes.
    const normalize = value => JSON.stringify(value, (_, v) => {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return v
      const object = {}
      for (const key of Object.keys(v).sort()) object[key] = v[key]
      return object
    })
    if (normalize(current) !== normalize(baseline)) throw new Error('Figma changed after the snapshot. Take a fresh snapshot.')
  }
  let result
  const created = new Set()
  const updated = new Set()
  const rollback = []
  try {
    for (const item of variables) {
      let collection = groups.get(item.collection)
      if (!collection) {
        collection = figma.variables.createVariableCollection(item.collection)
        groups.set(item.collection, collection)
        rollback.push(() => collection.remove())
      }
      const mode = item.modeId || collection.defaultModeId
      let variable = paths.get(path(item))
      const wasExisting = Boolean(variable) && !created.has(variable.id)
      if (!variable) {
        variable = figma.variables.createVariable(item.name, collection, item.resolvedType)
        paths.set(path(item), variable)
        rollback.push(() => variable.remove())
        created.add(variable.id)
      }
      let value = item.value
      if (value?.alias) value = figma.variables.createVariableAlias(paths.get(path(value.alias)))
      else if (value?.external) value = figma.variables.createVariableAlias(external.get(value.external.key))
      const previous = variable.valuesByMode[mode]
      const oldScopes = variable.scopes
      const oldDescription = variable.description
      const changeValue = !equalValue(previous, value)
      const changeScopes = oldScopes.length !== item.scopes.length || oldScopes.some(s => !item.scopes.includes(s))
      const changeDescription = oldDescription !== item.description
      if (changeValue) {
        variable.setValueForMode(mode, value)
        if (wasExisting) rollback.push(() => variable.setValueForMode(mode, previous))
      }
      if (changeScopes) {
        variable.scopes = item.scopes
        if (wasExisting) rollback.push(() => { variable.scopes = oldScopes })
      }
      if (changeDescription) {
        variable.description = item.description
        if (wasExisting) rollback.push(() => { variable.description = oldDescription })
      }
      if (wasExisting && (changeValue || changeScopes || changeDescription)) updated.add(variable.id)
    }
    result = await writeStyles(figma, styleEdits, rollback, variableFor)
    if (sampleEdits.length) {
      const counts = await samples(figma, sampleNamespace, sampleEdits, rollback, baseline.samples)
      for (const key of Object.keys(counts)) result[key] += counts[key]
    }
  } catch (error) {
    const failures = []
    for (const undo of rollback.reverse()) {
      try { undo() } catch (undoError) { failures.push(String(undoError)) }
    }
    if (failures.length) throw new Error(String(error) + '; rollback incomplete: ' + failures.join(', '))
    throw error
  }
  return { fileKey, created: created.size, updated: updated.size, unchanged: paths.size - created.size - updated.size, styles: result }
}

// Resolve pending imports before computing literal style fields on the host. Importing a
// published handle does not create an editable variable or modify the published library.
export function libraryStyleInputsCode(plan, baseline) {
  const encode = data => 'JSON.parse(' + JSON.stringify(JSON.stringify(data)) + ')'
  const refs = plan.variables.filter(v => v.value?.external)
  return `if (figma.fileKey !== ${JSON.stringify(plan.fileKey)}) throw Error('Active file differs from the plan')
    return (await (${prepareExternalVariables})(figma, ${encode(refs)}, ${libraryCatalog}, ${encode(baseline)},
      ${libraryRequest}, ${readLibraryGraph}, ${libraryFallback}, ${encode(plan.libraryModes ?? {})}, ${sameVariableValue})).rows`
}

export function pushCode({ fileKey, variables, styles = [], libraryModes = {}, sampleNamespace }, baseline = null, ownedNames) {
  if (typeof fileKey !== 'string' || !fileKey.trim()) throw new Error('Missing snapshot file key')
  const sorted = orderedVariables(variables)
  // Parse JSON as data in the plugin, including names, descriptions and string values.
  const names = new Set()
  const byPath = new Map(sorted.map(v => [JSON.stringify([v.collection, v.name]), v]))
  for (const style of styles) {
    const key = JSON.stringify([style.kind, style.name])
    if (['gradient', 'border'].includes(style.kind) && (!sampleNamespace || baseline?.sampleNamespace !== sampleNamespace)) {
      throw Error('Token sample writes require a snapshot of the same sample namespace')
    }
    if (!['typography', 'shadow', 'gradient', 'border'].includes(style.kind) || !style.name || names.has(key)) {
      throw new Error('Invalid or duplicate local style ' + key)
    }
    names.add(key)
    for (const [field, binding] of Object.entries(style.bindings ?? {})) {
      const layer = /^effects\.(0|[1-9]\d*)\.color$/.exec(field)
      if (style.kind === 'typography' && field === 'lineHeight') validateNativeLineHeight(style.fields.lineHeight?.unit, style.name)
      let expectedType
      if (style.kind === 'typography' && ['fontSize', 'lineHeight'].includes(field)) expectedType = 'FLOAT'
      if (style.kind === 'shadow' && layer && style.fields.effects?.[Number(layer[1])]) expectedType = 'COLOR'
      const variable = binding && byPath.get(JSON.stringify([binding.collection, binding.name]))
      if (!expectedType || !variable || variable.resolvedType !== expectedType || (binding.id && binding.id !== variable.id)) {
        throw new Error('Invalid style binding at ' + style.name + '.' + field)
      }
    }
  }
  const encode = data => 'JSON.parse(' + JSON.stringify(JSON.stringify(data)) + ')'
  return `return (${apply})(figma, ${JSON.stringify(fileKey)}, ${encode(sorted)}, ${encode(styles)}, ${prepareStyles}, ${applyStyles}, ${encode(baseline)}, ${snapshot}, ${faceWeight}, ${sameVariableValue}, ${JSON.stringify(ownedNames)}, ${readExternalVariables}, ${prepareExternalVariables}, ${libraryCatalog}, ${libraryRequest}, ${readLibraryGraph}, ${libraryFallback}, ${encode(libraryModes)}, ${JSON.stringify(sampleNamespace)}, ${sampleLayers})`
}
