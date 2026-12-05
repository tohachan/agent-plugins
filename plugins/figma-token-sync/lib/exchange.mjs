import { isDeepStrictEqual } from 'node:util'
import { externalReference, libraryFallback } from './library-variables.mjs'
import { canvasTypes, compositeTypes } from './composite-values.mjs'
import { px, rgba, sameVariableValue } from './color.mjs'
import { normalizeFontWeight } from './compiler.mjs'
import { physicalStyleBindings, validateNativeLineHeight, validateStyleBinding, validateTextMetrics } from './style-bindings.mjs'
import { shadows, typography } from './style-values.mjs'

const resolvedTypes = { color: 'COLOR', dimension: 'FLOAT', number: 'FLOAT', duration: 'FLOAT', fontWeight: 'FLOAT', fontFamily: 'STRING' }
const styleKinds = { typography: 'typography', effects: 'shadow' }
const matchRef = value => typeof value === 'string' && value.match(/^\{([^{}]+)\}$/)?.[1]
const dim = (value, settings) => value.value * (value.unit === 'rem' ? settings.rootPixels : 1)
const time = value => value.value * (value.unit === 's' ? 1000 : 1)
const family = value => Array.isArray(value) ? value : [value]
const dimensions = new Set(['WIDTH_HEIGHT', 'GAP', 'CORNER_RADIUS', 'FONT_SIZE', 'STROKE_FLOAT', 'LETTER_SPACING'])
const skipCSS = (token, settings) => (compositeTypes.has(token?.$type) && !(settings.sampleNamespace && canvasTypes.has(token.$type))) || token?.$extensions?.[settings.cssExtension]?.expression
const names = (a, b) => JSON.stringify([a, b])
const dtColor = value => {
  if (value.colorSpace !== 'srgb') throw new Error('Figma sync requires sRGB')
  const [r, g, b] = value.components
  return { r, g, b, a: value.alpha ?? 1 }
}
function managedStyle(settings, section, name) {
  return settings.stylePrefixes[section].some(prefix => {
    const group = prefix.replace(/\/+$/, '')
    return name === group || name.startsWith(group + '/')
  })
}

function inventory(snapshot, settings) {
  const byRole = new Map()
  const byId = new Map()
  const byPath = new Map()
  const rolesByCollection = new Map()
  for (const [role, name] of Object.entries(settings.collections)) {
    const matches = snapshot.collections.filter(c => c.name === name)
    const collection = matches[0]
    const modeName = settings.modes?.[role]
    if (matches.length > 1) throw new Error('Duplicate collection ' + name)
    if (!collection) {
      if (modeName) throw new Error('Missing existing collection ' + name)
      continue
    }
    let modeId = collection.defaultModeId
    if (modeName) {
      const modes = collection.modes.filter(mode => mode.name === modeName)
      if (modes.length !== 1 || !modes[0].modeId || collection.modes.filter(m => m.modeId === modes[0].modeId).length !== 1) {
        throw new Error('Missing or ambiguous mode ' + name + '/' + modeName)
      }
      modeId = modes[0].modeId
    } else if (collection.modes.length !== 1 || collection.modes[0].modeId !== modeId) {
      throw new Error('Expected one mode in ' + name)
    }
    const entry = { collection, modeId, role }
    byRole.set(role, entry)
    const roles = rolesByCollection.get(collection.id) ?? []
    if (roles.some(row => row.collection !== collection)) throw new Error('Duplicate collection ID ' + collection.id)
    roles.push(entry)
    rolesByCollection.set(collection.id, roles)
  }
  for (const v of snapshot.variables) {
    const roles = rolesByCollection.get(v.variableCollectionId)
    if (!roles) continue
    if (byId.has(v.id)) throw new Error('Duplicate variable ID ' + v.id)
    byId.set(v.id, v)
    for (const {role, modeId} of roles) {
      if (byPath.has(names(role, v.name))) throw new Error('Duplicate variable ' + v.name)
      if (!Object.hasOwn(v.valuesByMode, modeId)) throw new Error('Missing mode value at ' + role + '/' + v.name)
      byPath.set(names(role, v.name), v)
    }
  }
  return { rolesByCollection, byRole, byId, byPath }
}

function entries(group, path = [], groupType) {
  return Object.entries(group).filter(([key]) => !key.startsWith('$')).flatMap(([key, val]) => {
    const parts = [...path, key]
    const type = val.$type ?? group.$type ?? groupType
    return Object.hasOwn(val, '$value') ? [[parts.join('.'), { ...val, $type: type }]] : entries(val, parts, type)
  })
}

function referenceSections(section) {
  return section === 'colors-dark' ? ['colors-dark', 'colors-light', 'primitives', 'typography', 'effects'] :
    ['colors-light', 'primitives', 'typography', 'effects']
}

function catalog(docs) {
  const all = new Map(Object.entries(docs).map(([section, doc]) => [section, new Map(entries(doc))]))
  function locate(section, path) {
    for (const group of referenceSections(section)) {
      const token = all.get(group)?.get(path)
      if (token) return { group, token }
    }
    throw new Error('Missing canonical reference ' + path)
  }
  return { all, locate }
}

function resolve(value, section, index, active = new Set()) {
  const ref = matchRef(value)
  if (ref) {
    if (active.has(ref)) throw new Error('Circular reference ' + ref)
    const { group, token } = index.locate(section, ref)
    return resolve(token.$value, group, index, new Set([...active, ref]))
  }
  if (Array.isArray(value)) return value.map(v => resolve(v, section, index, active))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolve(v, section, index, active)]))
  }
  return value
}

function scopes(name, type, settings) {
  const rule = settings.scopeRules.find(rule => rule.type === type &&
    (!rule.pattern || new RegExp(rule.pattern).test(name)))
  return rule?.scopes ?? []
}

function projected(type, value, settings) {
  switch (type) {
    case 'dimension': return dim(value, settings)
    case 'duration': return time(value)
    case 'color': return dtColor(value)
    case 'fontFamily': return family(value)[0]
    case 'fontWeight': return normalizeFontWeight(value)
    case 'number': return value
    default: throw new Error('Unsupported Figma variable type ' + type)
  }
}

function italicFace(token, index, settings) {
  // Resolve the face attached to a whole-typography alias alongside its composite value.
  if (!token) return false
  const seen = new Set()
  while (matchRef(token.$value)) {
    if (seen.has(token)) throw Error('Cyclic typography alias')
    seen.add(token)
    token = index.locate('typography', matchRef(token.$value)).token
  }
  return token.$extensions?.[settings.figmaExtension]?.fontStyle === 'italic'
}

function sampleValue(type, value, settings) {
  if (type === 'border') {
    if (value.style !== 'solid') throw Error('Figma token samples support solid borders')
    return { width: px(dim(value.width, settings)), style: 'solid', color: rgba(dtColor(value.color)) }
  }
  return value.map(stop => ({ color: rgba(dtColor(stop.color)), position: Math.max(0, Math.min(1, stop.position)) }))
}

function sampleRows(snapshot, settings) {
  if (!settings.sampleNamespace) return []
  if (snapshot.sampleNamespace !== settings.sampleNamespace || !Array.isArray(snapshot.samples)) {
    throw Error('Snapshot does not contain the configured sample namespace ' + settings.sampleNamespace)
  }
  return snapshot.samples
}

// Compare each editable field independently, preserving aliases and units whose native value survived.
function importSamples(docs, snapshot, settings, prior) {
  const rows = sampleRows(snapshot, settings)
  if (!rows.length) return
  for (const row of rows) {
    const keys = row.name.split('.')
    if (!keys.every(k => /^[a-zA-Z0-9][\w-]*$/.test(k) && !['__proto__', 'constructor', 'prototype'].includes(k))) {
      throw Error('Invalid sample token path ' + row.name)
    }
    let group = docs.primitives
    for (const k of keys.slice(0, -1)) {
      if (!Object.hasOwn(group, k)) group[k] = {}
      group = group[k]
      if (Object.hasOwn(group, '$value')) throw Error('Sample token/group collision at ' + row.name)
    }
    const leaf = keys.at(-1)
    if (!Object.hasOwn(group, leaf)) group[leaf] = { $type: row.kind, $value: structuredClone(row.value), $description: '' }
    if (!Object.hasOwn(group[leaf], '$value')) throw Error('Sample token/group collision at ' + row.name)
  }
  const index = catalog(docs)
  const observed = structuredClone(docs)
  const rowFor = (doc, name) => name.split('.').reduce((v, key) => v && Object.hasOwn(v, key) ? v[key] : undefined, doc.primitives)
  for (const row of rows) {
    const token = rowFor(observed, row.name)
    if (index.all.get('primitives').get(row.name)?.$type !== row.kind) throw Error('Sample type differs at ' + row.name)
    token.$value = row.value
  }
  const targets = catalog(observed)
  const source = catalog(prior)
  for (const row of rows) {
    const token = rowFor(docs, row.name)
    const raw = token.$value
    const materialized = resolve(raw, 'primitives', targets)
    // A referenced variable may have changed since this rectangle was last painted.
    // Trust both the pre-import projection and the freshly observed upstream targets.
    const alternatives = [sampleValue(row.kind, materialized, settings)]
    const previous = rowFor(prior, row.name)
    if (previous) alternatives.push(sampleValue(row.kind, resolve(raw, 'primitives', source), settings))
    const saved = previous?.$extensions?.[settings.figmaExtension]?.sampleFallback
    if (saved?.fileKey === snapshot.fileKey && saved.nodeId === row.id && isDeepStrictEqual(saved.template, raw)) {
      alternatives.push(saved.value)
    }
    if (alternatives.some(value => equivalent(value, row.value))) continue
    const template = matchRef(raw) ? materialized : raw
    const fields = (original, choices, actual) => Object.fromEntries(Object.entries(actual).map(([key, value]) => {
      const keep = original && choices.some(choice => choice && equivalent(choice[key], value))
      return [key, keep ? original[key] : value]
    }))
    token.$value = row.kind === 'border' ? fields(template, alternatives, row.value) :
      row.value.map((stop, i) => fields(template[i], alternatives.map(stops => stops?.[i]), stop))
  }
  const result = catalog(docs)
  for (const row of rows) {
    const token = rowFor(docs, row.name)
    const current = sampleValue(row.kind, resolve(token.$value, 'primitives', result), settings)
    const fallback = equivalent(current, row.value) ? {} : { fileKey: snapshot.fileKey, nodeId: row.id, template: token.$value, value: row.value }
    setStyleExtension(token, settings, 'sampleFallback', fallback)
  }
}

// Only materializations left stale by imported aliases are eligible. Never create a sample here.
export function pendingSamplePlan(profile, snapshot, docs) {
  const settings = profile.figma
  const index = catalog(docs)
  const styles = []
  for (const row of sampleRows(snapshot, settings)) {
    const token = index.all.get('primitives').get(row.name)
    const fallback = token?.$extensions?.[settings.figmaExtension]?.sampleFallback
    if (!fallback || fallback.fileKey !== snapshot.fileKey || fallback.nodeId !== row.id || !equivalent(fallback.value, row.value)) continue
    const value = sampleValue(row.kind, resolve(token.$value, 'primitives', index), settings)
    if (!equivalent(row.value, value)) styles.push({ kind: row.kind, name: row.name, id: row.id, value })
  }
  return { fileKey: snapshot.fileKey, sampleNamespace: settings.sampleNamespace, styles, variables: [] }
}

export function verifySampleRefresh(before, after, refresh) {
  if (!isDeepStrictEqual({ ...after, samples: before.samples }, before) || before.samples.length !== after.samples?.length) {
    throw Error('Figma changed while refreshing token samples. Retry sync.')
  }
  const observed = new Map(after.samples.map(row => [row.id, row]))
  const edits = new Map(refresh.styles.map(row => [row.id, row]))
  for (const original of before.samples) {
    const row = observed.get(original.id), edit = edits.get(original.id)
    if (!row || row.name !== original.name || row.kind !== original.kind ||
        (edit ? !equivalent(row.value, edit.value) : !isDeepStrictEqual(row, original))) {
      throw Error('Figma read-back differs at token sample ' + original.name)
    }
  }
}

function stylePlan(section, value, settings) {
  if (section === 'typography') {
    return {
      families: [...new Set(family(value.fontFamily).flatMap(f => settings.fontFallbacks[f] ?? [f]))], weight: normalizeFontWeight(value.fontWeight),
      fields: { fontSize: dim(value.fontSize, settings), letterSpacing: { value: dim(value.letterSpacing, settings), unit: 'PIXELS' },
        lineHeight: { value: value.lineHeight * 100, unit: 'PERCENT' } },
    }
  }
  const layers = [value].flat(Infinity)
  return { fields: { effects: layers.map(layer => ({
    type: layer.inset ? 'INNER_SHADOW' : 'DROP_SHADOW', visible: true, blendMode: 'NORMAL',
    radius: dim(layer.blur, settings), spread: dim(layer.spread, settings), color: dtColor(layer.color),
    offset: { x: dim(layer.offsetX, settings), y: dim(layer.offsetY, settings) },
  })) } }
}

function sourceName(path, token, settings) {
  return token.$extensions?.[settings.figmaExtension]?.name ?? path.replaceAll('.', '/')
}

// Translate exact collection/variable identities into the canonical path selected by the profile.
function captureStyleBindings(style, kind, raw, positions, previous, settings) {
  const records = {}
  for (const [field, id] of Object.entries(raw)) {
    const preferred = previous?.[field]?.role
    const target = [preferred, 'primitives', 'colors-light', 'colors-dark'].map(role => positions.get(names(id, role))).find(Boolean)
    if (!target) throw new Error(style.name + '.' + field + ': external or unmanaged variable ' + id)
    const role = settings.modes && preferred === 'colors-dark' && target.section === 'colors-light' ? preferred : target.section
    const record = { role, path: target.path }
    if (field === 'lineHeight') record.unit = style.lineHeight?.unit
    validateStyleBinding(kind, field, record, style.effects?.length, target.type, style.name)
    records[field] = record
  }
  return records
}

function projectStyleBindings(plan, token, section, index, settings, byPath, label) {
  const extension = token.$extensions?.[settings.figmaExtension]
  const records = extension?.bindings
  validateTextMetrics(extension?.textMetrics, records, label)
  Object.assign(plan.fields, extension?.textMetrics)
  if (records === undefined) return
  if (!records || typeof records !== 'object' || Array.isArray(records)) throw new Error(label + ': expected style binding map')
  for (const [field, record] of Object.entries(records)) {
    const target = index.all.get(record?.role)?.get(record?.path)
    validateStyleBinding(styleKinds[section], field, record, plan.fields.effects?.length, target?.$type, label)
    if (skipCSS(target, settings)) throw new Error(label + '.' + field + ': CSS-only binding target ' + record.path)
    const name = sourceName(record.path, target, settings)
    if (field === 'lineHeight') validateNativeLineHeight(record.unit, label)
    const value = projected(target.$type, resolve(target.$value, record.role, index), settings)
    if (field === 'lineHeight') plan.fields.lineHeight = { unit: record.unit, value }
    else if (field === 'fontSize') plan.fields.fontSize = value
    else plan.fields.effects[Number(field.split('.')[1])].color = value
    plan.bindings ??= {}
    plan.bindings[field] = { collection: settings.collections[record.role], name, id: byPath.get(names(record.role, name))?.id }
  }
}

function setStyleExtension(token, settings, key, data) {
  if (Object.keys(data).length) {
    token.$extensions ??= {}
    token.$extensions[settings.figmaExtension] ??= {}
    token.$extensions[settings.figmaExtension][key] = data
  } else if (token.$extensions?.[settings.figmaExtension]?.[key] !== undefined) {
    const extension = token.$extensions[settings.figmaExtension]
    delete extension[key]
    if (!Object.keys(extension).length) delete token.$extensions[settings.figmaExtension]
    if (!Object.keys(token.$extensions).length) delete token.$extensions
  }
}

// Composite DTCG fields use aliases when their target is visible and has the required DTCG type.
// Keep a portable literal for fields which require an explicit role or a unit conversion.
function mergeStyleBindings(token, observed, records, section, index, settings) {
  const previous = token.$extensions?.[settings.figmaExtension]?.bindings ?? {}
  const fields = new Set([...Object.keys(records), ...Object.keys(previous)])
  if (!fields.size) return
  if (matchRef(token.$value)) token.$value = structuredClone(resolve(token.$value, section, index))
  for (const field of fields) {
    if (field.startsWith('effects.')) {
      const i = Number(field.split('.')[1])
      const layers = Array.isArray(token.$value) ? token.$value : [token.$value]
      if (i >= layers.length) continue
      if (matchRef(layers[i])) layers[i] = structuredClone(resolve(layers[i], section, index))
      layers[i].color = observed[i].color
      if (!Array.isArray(token.$value)) token.$value = layers[0]
    } else token.$value[field] = observed[field]
  }
  setStyleExtension(token, settings, 'bindings', records)
  refreshStyleValue(token, index, settings)
}

function refreshStyleValue(token, index, settings) {
  const records = token.$extensions?.[settings.figmaExtension]?.bindings
  if (!records) return
  const value = token.$value
  let line
  for (const [field, record] of Object.entries(records)) {
    const target = index.all.get(record.role)?.get(record.path) ??
      (settings.modes && record.role === 'colors-dark' ? index.all.get('colors-light').get(record.path) : undefined)
    const concrete = resolve(target.$value, record.role, index)
    if (field === 'fontSize') value.fontSize = target.$type === 'dimension' ? '{' + record.path + '}' : px(concrete)
    else if (field === 'lineHeight') line = { unit: record.unit, value: projected(target.$type, concrete, settings) }
    else {
      const layer = (Array.isArray(value) ? value : [value])[Number(field.split('.')[1])]
      layer.color = record.role === 'colors-dark' ? rgba(dtColor(concrete)) : '{' + record.path + '}'
    }
  }
  const metrics = token.$extensions[settings.figmaExtension].textMetrics
  line ??= metrics?.lineHeight
  if (line || metrics?.letterSpacing) {
    const size = dim(resolve(value.fontSize, 'typography', index), settings)
    if (!(size > 0)) throw new Error('Expected a positive bound fontSize')
    if (line) value.lineHeight = line.value / (line.unit === 'PIXELS' ? size : 100)
    if (metrics?.letterSpacing) value.letterSpacing = px(metrics.letterSpacing.value * size / 100)
  }
}

// Refresh only standard DTCG fallbacks after publishing the source. No unrelated incoming
// Figma change becomes part of a code-preferred write.
export function refreshStyleFallbacks(profile, source, snapshot) {
  const docs = structuredClone(source)
  if (snapshot?.externalVariables?.length) {
    const settings = profile.figma
    const rows = new Map(snapshot.externalVariables.map(row => [row.id, row]))
    const published = new Map(snapshot.externalVariables.filter(r => !r.error).map(r => [names(r.collectionKey, r.key), r]))
    const index = mappedCatalog(docs, settings)
    for (const role of ['primitives', 'colors-light', 'colors-dark']) {
      const explicit = new Map(entries(docs[role]))
      for (const [path, token] of index.all.get(role)) {
        const ref = externalReference(token, settings, path)
        if (!ref) continue
        const external = published.get(names(ref.collectionKey, ref.key))
        if (!external) throw Error('Missing published library fallback for ' + path)
        const value = libraryFallback(rows, external, settings, role)
        if (!explicit.has(path) && sameVariableValue(value, libraryFallback(rows, external, settings, 'colors-light'))) continue
        const name = sourceName(path, token, settings)
        const target = location(docs[role], name, index.all.get(role), settings).token
        if (!explicit.has(path)) Object.assign(target, structuredClone(token))
        target.$value = importValue(token.$type, value, token.$value, settings)
      }
    }
  }
  const index = mappedCatalog(docs, profile.figma)
  for (const section of Object.keys(styleKinds)) {
    for (const token of index.all.get(section).values()) refreshStyleValue(token, index, profile.figma)
  }
  if (snapshot?.samples) {
    for (const row of sampleRows(snapshot, profile.figma)) {
      const token = row.name.split('.').reduce((v, key) => v?.[key], docs.primitives)
      if (token?.$extensions?.[profile.figma.figmaExtension]?.sampleFallback &&
          equivalent(row.value, sampleValue(row.kind, resolve(token.$value, 'primitives', index), profile.figma))) {
        setStyleExtension(token, profile.figma, 'sampleFallback', {})
      }
    }
  }
  return docs
}

// Guard materialized style fields against published values changing between the host
// projection and the final write batch. The bridge checks these before any local mutation.
export function planWithLibraryStyles(profile, snapshot, source, rows) {
  const docs = refreshStyleFallbacks(profile, source, { externalVariables: rows })
  const plan = createPlan(profile, snapshot, docs)
  const byId = new Map(rows.map(r => [r.id, r]))
  const byKey = new Map(rows.filter(r => !r.error).map(r => [names(r.collectionKey, r.key), r]))
  for (const variable of plan.variables) {
    const ref = variable.value?.external
    if (!ref) continue
    const row = byKey.get(names(ref.collectionKey, ref.key))
    if (!row) throw Error('Cannot prepare library input for ' + ref.key)
    variable.libraryInputId = row.id
    variable.expectedLibraryValue = libraryFallback(byId, row, profile.figma, variable.libraryRole)
  }
  return { docs, plan }
}

function mappedCatalog(docs, settings) {
  const index = catalog(docs)
  if (settings.modes) {
    const dark = new Map([...index.all.get('colors-light'), ...index.all.get('colors-dark')])
    index.all.set('colors-dark', dark)
  }
  return index
}

// A pull can restore local metadata that would be invalid to publish to a shared variable.
export function inspectResources({ figma: settings }, snapshot, docs) {
  const { byPath } = inventory(snapshot, settings)
  const index = mappedCatalog(docs, settings)
  const skipped = []
  const missing = new Set()
  let variables = 0
  let styles = 0
  for (const [section, tokens] of index.all) {
    for (const [path, token] of tokens) {
      if (skipCSS(token, settings)) {
        skipped.push(path)
        continue
      }
      const name = sourceName(path, token, settings)
      if (canvasTypes.has(token.$type)) {
        styles++
        if (!sampleRows(snapshot, settings).some(row => row.name === path && row.kind === token.$type)) missing.add(token.$type + '/' + path)
      } else if (Object.hasOwn(styleKinds, section)) {
        if (!managedStyle(settings, section, name)) continue
        styles++
        const local = section === 'typography' ? snapshot.textStyles : snapshot.effectStyles
        if (!local.some(style => style.name === name)) missing.add(styleKinds[section] + '/' + name)
      } else {
        variables++
        if (!byPath.has(names(section, name))) missing.add(settings.collections[section] + '/' + name)
      }
    }
  }
  return { variables, styles, cssOnly: skipped, codeOnly: [...missing].sort() }
}

export function createPlan({ figma: settings }, snapshot, docs) {
  if (!snapshot.fileKey) throw new Error('A snapshot of the active Figma file is required')
  const { byPath, byRole, byId } = inventory(snapshot, settings)
  const index = mappedCatalog(docs, settings)
  const variables = []
  const styles = []
  const skipped = []
  for (const [section, tokens] of index.all) {
    const owned = new Set()
    for (const [path, token] of tokens) {
      const name = sourceName(path, token, settings)
      if (skipCSS(token, settings)) { skipped.push(path); continue }
      if (canvasTypes.has(token.$type)) {
        if (section !== 'primitives' || token.$extensions?.[settings.figmaExtension]?.name) throw Error('Canvas samples use their primitives token path: ' + path)
        const row = sampleRows(snapshot, settings).find(r => r.name === path)
        if (row && row.kind !== token.$type) throw Error('Sample type differs at ' + path)
        styles.push({ kind: token.$type, name: path, id: row?.id, value: sampleValue(token.$type, resolve(token.$value, section, index), settings) })
        continue
      }
      if (typeof name !== 'string' || !name.trim() || owned.has(name)) throw new Error('Invalid or duplicate Figma name in ' + section + ': ' + name)
      owned.add(name)
      if (Object.hasOwn(styleKinds, section)) {
        if (!managedStyle(settings, section, name)) throw new Error('Canonical style outside configured ownership: ' + name)
        const local = section === 'typography' ? snapshot.textStyles : snapshot.effectStyles
        const matches = local.filter(s => s.name === name)
        if (matches.length > 1) throw new Error('Duplicate Figma style ' + name)
        if (matches[0]) {
          for (const [field, id] of Object.entries(physicalStyleBindings(matches[0], styleKinds[section]))) {
            if (!byId.has(id)) throw new Error(name + '.' + field + ': external or unmanaged variable ' + id)
          }
        }
        if (matches[0] && !(section === 'typography' ? typography(matches[0]) : shadows(matches[0]))) {
          throw new Error('Unsupported fields in managed style ' + name)
        }
        const plan = stylePlan(section, resolve(token.$value, section, index), settings)
        if (section === 'typography' && italicFace(token, index, settings)) plan.italic = true
        projectStyleBindings(plan, token, section, index, settings, byPath, name)
        plan.fields.description = token.$description ?? ''
        styles.push({ name, kind: styleKinds[section], id: matches[0]?.id, ...plan })
        continue
      }
      const previous = byPath.get(names(section, name))
      const type = token.$type
      const resolvedType = resolvedTypes[type]
      if (!resolvedType || previous && previous.resolvedType !== resolvedType) throw new Error('Type conflict at ' + path)
      const ref = matchRef(token.$value)
      let value
      const external = externalReference(token, settings, path)
      if (external) value = { external }
      else if (ref) {
        const target = index.locate(section, ref)
        if (skipCSS(target.token, settings)) throw new Error('Figma alias targets a CSS expression: ' + ref)
        value = { alias: { collection: settings.collections[target.group], name: sourceName(ref, target.token, settings),
          ...(settings.modes?.[target.group] && { modeId: byRole.get(target.group).modeId }) } }
      } else value = projected(type, token.$value, settings)
      variables.push({ name, collection: settings.collections[section], description: token.$description ?? '',
        collectionId: byRole.get(section)?.collection.id,
        ...(settings.modes?.[section] && { modeId: byRole.get(section).modeId, modeName: settings.modes[section] }), id: previous?.id, resolvedType,
        ...(external && { libraryRole: section, canonicalType: type }), scopes: scopes(name, type, settings), value })
    }
  }
  if (settings.modes) {
    const modeRows = variables.filter(row => row.modeId)
    const siblings = new Map()
    for (const row of modeRows) {
      const previous = siblings.get(row.name)
      if (previous && (previous.resolvedType !== row.resolvedType || previous.description !== row.description ||
          !isDeepStrictEqual(previous.scopes, row.scopes))) throw new Error('Shared variable metadata differs between modes: ' + row.name)
      siblings.set(row.name, row)
    }
    if (siblings.size * 2 !== modeRows.length) {
      throw new Error('Shared collection requires matching Figma variable names in both color documents')
    }
  }
  return { fileKey: snapshot.fileKey, variables, styles, skipped, ...(settings.sampleNamespace && { sampleNamespace: settings.sampleNamespace }), ...(settings.libraryModes && { libraryModes: settings.libraryModes }) }
}

// Composite styles can involve conversions such as percent line heights and unit scaling.
function equivalent(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(a), Math.abs(b))
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => equivalent(a[k], b[k]))
}

function importValue(type, raw, value, settings) {
  if (value !== undefined && sameVariableValue(projected(type, value, settings), raw)) return value
  if (type === 'color') return rgba(raw)
  if (type === 'duration') return value?.unit === 's' ? { unit: 's', value: raw / 1000 } : { unit: 'ms', value: raw }
  if (type === 'dimension') return value?.unit === 'rem' ? { unit: 'rem', value: raw / settings.rootPixels } : px(raw)
  if (type === 'fontFamily' && Array.isArray(value)) return [raw, ...value.slice(1).filter(f => f !== raw)]
  return raw
}

function location(doc, name, table, settings) {
  const original = [...table].find(([p, t]) => sourceName(p, t, settings) === name)
  const path = original?.[0] ?? name.split('/').map(s =>
    s.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '')).join('.')
  const keys = path.split('.')
  if (keys.some(k => !k || ['__proto__', 'constructor', 'prototype'].includes(k))) throw new Error('Invalid Figma token path ' + name)
  let group = doc
  for (const k of keys.slice(0, -1)) {
    if (!Object.hasOwn(group, k)) group[k] = {}
    group = group[k]
    if (Object.hasOwn(group, '$value')) throw new Error('Token/group collision at ' + path)
  }
  const key = keys.at(-1)
  let token = group[key]
  if (token && (!Object.hasOwn(token, '$value') || sourceName(path, token, settings) !== name)) throw new Error('Ambiguous Figma path ' + path)
  if (!token) {
    token = {}
    if (sourceName(path, token, settings) !== name) token.$extensions = { [settings.figmaExtension]: { name } }
    group[key] = token
  }
  return { path, token }
}

function infer(v) {
  if (v.resolvedType === 'COLOR') return 'color'
  if (v.resolvedType === 'FLOAT') {
    if (v.scopes.includes('FONT_WEIGHT')) return 'fontWeight'
    return v.scopes.some(s => dimensions.has(s)) ? 'dimension' : 'number'
  }
  if (v.resolvedType === 'STRING' && v.scopes.includes('FONT_FAMILY')) return 'fontFamily'
}

// Figma materializes composite styles. A primitive edit may leave a style showing either
// the old or the new value. Keep the reference in both cases and import independent edits.
const normalizedFamily = name => name.toLowerCase().replace(/[ -]/g, '')
const dimensionFields = new Set(['fontSize', 'letterSpacing', 'offsetX', 'offsetY', 'blur', 'spread'])
function sameField(key, expected, actual, settings) {
  if (key === 'inset') return Boolean(expected) === Boolean(actual)
  if (expected === undefined) return false
  if (key === 'fontFamily') {
    return family(expected).flatMap(f => settings.fontFallbacks[f] ?? [f])
      .some(f => normalizedFamily(f) === normalizedFamily(actual))
  }
  if (dimensionFields.has(key)) return equivalent(dim(expected, settings), dim(actual, settings))
  if (key === 'color') return equivalent(dtColor(expected), dtColor(actual))
  if (key === 'fontWeight') return normalizeFontWeight(expected) === normalizeFontWeight(actual)
  return equivalent(expected, actual)
}

function mergeFields(template, observed, alternatives, settings) {
  const fields = { ...template }
  let unchanged = true
  for (const [key, value] of Object.entries(observed)) {
    if (alternatives.some(expected => sameField(key, expected[key], value, settings))) continue
    unchanged = false
    if (dimensionFields.has(key) && template[key]?.unit === 'rem') {
      fields[key] = { value: dim(value, settings) / settings.rootPixels, unit: 'rem' }
    } else if (key === 'fontFamily' && Array.isArray(alternatives[0][key])) {
      fields[key] = [value, ...alternatives[0][key].slice(1).filter(f => normalizedFamily(f) !== normalizedFamily(value))]
    } else fields[key] = value
  }
  return { fields, unchanged }
}

// One Figma layer can acquire a binding inside a canonical reference to one or more
// shadows. Expand that group to physical layers before addressing the bound color by index.
function bindingShadowLayers(raw, index, fields) {
  const layers = Array.isArray(raw) ? raw : [raw]
  let position = 0
  const expanded = layers.flatMap(layer => {
    const resolved = matchRef(layer) ? [resolve(layer, 'effects', index)].flat(Infinity) : [layer]
    const materialize = resolved.length > 1 || fields.has('effects.' + position + '.color')
    position += resolved.length
    return materialize ? resolved : [layer]
  })
  return Array.isArray(raw) || expanded.length > 1 ? expanded : expanded[0]
}

function mergeStyle(section, raw, observed, alternatives, settings) {
  if (raw === undefined) return observed
  const template = matchRef(raw) ? alternatives[0] : raw
  if (section === 'typography') {
    const { fields, unchanged } = mergeFields(template, observed, alternatives, settings)
    return unchanged ? raw : fields
  }
  const layers = v => [v].flat(Infinity)
  const shapes = alternatives.map(layers)
  const templateLayers = layers(template)
  let unchanged = templateLayers.length === observed.length
  const merged = observed.map((layer, i) => {
    const options = shapes.map(a => a[i]).filter(Boolean)
    if (!options.length) return layer
    const prior = templateLayers[i]
    const { fields, unchanged: same } = mergeFields(matchRef(prior) ? options[0] : prior, layer, options, settings)
    if (!same) unchanged = false
    return same ? prior : fields
  })
  return unchanged ? raw : merged.length === 1 && !Array.isArray(template) ? merged[0] : merged
}

export function fromSnapshot({ figma: settings }, snapshot, source) {
  const docs = structuredClone(source)
  const index = catalog(docs)
  const { rolesByCollection, byId, byRole } = inventory(snapshot, settings)
  const externalRows = new Map((snapshot.externalVariables ?? []).map(row => [row.id, row]))
  const lightByName = new Map([...index.all.get('colors-light')].map(([path, token]) => [sourceName(path, token, settings), [path, token]]))
  const darkByName = new Set([...index.all.get('colors-dark')].map(([path, token]) => sourceName(path, token, settings)))
  const positions = new Map()
  for (const v of byId.values()) {
    for (const {role: section, modeId} of rolesByCollection.get(v.variableCollectionId)) {
      let table = index.all.get(section)
      const inherited = settings.modes && section === 'colors-dark' && !darkByName.has(v.name) && lightByName.get(v.name)
      if (inherited) {
        // A sparse override inherits the same literal or the same variable alias through CSS.
        const raw = v.valuesByMode[modeId]
        if (sameVariableValue(raw, v.valuesByMode[byRole.get('colors-light').modeId])) {
          const external = externalRows.get(raw?.id)
          if (!external || sameVariableValue(libraryFallback(externalRows, external, settings, section),
            libraryFallback(externalRows, external, settings, 'colors-light'))) continue
        }
        table = new Map([inherited])
      }
      const { token, path } = location(docs[section], v.name, table, settings)
      if (inherited) Object.assign(token, structuredClone(inherited[1]))
      if (skipCSS(token, settings)) throw new Error('Figma name collides with browser-only expression ' + path)
      const type = token.$type ?? index.all.get(section).get(path)?.$type ?? infer(v)
      if (!type || resolvedTypes[type] !== v.resolvedType) throw new Error('Unsupported variable type at ' + v.name)
      if (!index.all.get(section).has(path)) token.$type = type
      positions.set(names(v.id, section), { v, section, modeId, token, path, type })
    }
  }
  // Index every name before decoding values. Newly observed targets may appear after their aliases.
  const incoming = new Set([...positions.values()].map(p => names(p.section, p.path)))
  for (const { v, section, modeId, token, type } of positions.values()) {
    const raw = v.valuesByMode[modeId]
    const external = raw?.type === 'VARIABLE_ALIAS' && externalRows.get(raw.id)
    const extension = token.$extensions?.[settings.figmaExtension]
    if (external) {
      if (external.error) throw Error(v.name + ': unavailable library variable ' + raw.id + ': ' + external.error)
      if (external.resolvedType !== v.resolvedType) throw Error('Library variable type mismatch at ' + v.name)
      const fallback = libraryFallback(externalRows, external, settings, section)
      token.$value = importValue(type, fallback, matchRef(token.$value) ? undefined : token.$value, settings)
      token.$extensions ??= {}
      token.$extensions[settings.figmaExtension] ??= {}
      token.$extensions[settings.figmaExtension].externalVariable = { key: external.key, collectionKey: external.collectionKey }
    } else if (raw?.type === 'VARIABLE_ALIAS') {
      const target = referenceSections(section).map(role => positions.get(names(raw.id, role))).find(Boolean)
      const resolvedGroup = target && referenceSections(section).find(group =>
        incoming.has(names(group, target.path)) || index.all.get(group).has(target.path))
      if (!target || target.type !== type || resolvedGroup !== target.section) {
        throw new Error('Unrepresentable cross-theme or external alias at ' + v.name)
      }
      token.$value = '{' + target.path + '}'
    } else token.$value = importValue(type, raw, matchRef(token.$value) ? undefined : token.$value, settings)
    if (!external && extension && Object.hasOwn(extension, 'externalVariable')) {
      delete extension.externalVariable
      if (!Object.keys(extension).length) delete token.$extensions[settings.figmaExtension]
      if (!Object.keys(token.$extensions).length) delete token.$extensions
    }
    token.$description = v.description ?? ''
  }
  importSamples(docs, snapshot, settings, source)
  const current = catalog(docs)
  const skippedStyles = []
  const imports = []
  // Also compare aliases to other styles after their Figma-side edits, independent of list order.
  const observedDocs = structuredClone(docs)
  const observedIndex = catalog(observedDocs)

  for (const section of Object.keys(styleKinds)) {
    const text = section === 'typography'
    const seen = new Set()
    for (const style of (text ? snapshot.textStyles : snapshot.effectStyles)) {
      if (!managedStyle(settings, section, style.name)) continue
      if (seen.has(style.name)) throw new Error('Duplicate local style ' + style.name)
      seen.add(style.name)
      const known = [...current.all.get(section)].find(([p, t]) => sourceName(p, t, settings) === style.name)?.[1]
      let records
      try {
        const kind = styleKinds[section]
        records = captureStyleBindings(style, kind, physicalStyleBindings(style, kind), positions,
          known?.$extensions?.[settings.figmaExtension]?.bindings, settings)
      } catch (error) {
        if (known) throw error
        skippedStyles.push(error.message)
        continue
      }
      const observed = text ? typography(style) : shadows(style)
      if (!observed) {
        if (known) throw new Error('Unsupported fields in managed style ' + style.name)
        skippedStyles.push(style.name)
        continue
      }
      const { token } = location(docs[section], style.name, current.all.get(section), settings)
      const { token: observedToken } = location(observedDocs[section], style.name, observedIndex.all.get(section), settings)
      observedToken.$value = observed
      if (text) setStyleExtension(observedToken, settings, 'fontStyle', /italic$/i.test(style.fontName.style) ? 'italic' : {})
      imports.push({ token, section, style, observed, records })
    }
  }
  const withObservedStyles = catalog(observedDocs)
  for (const { token, section, style, observed, records } of imports) {
    let raw = token.$value
    if (section === 'effects' && raw !== undefined) {
      const fields = new Set([...Object.keys(records), ...Object.keys(token.$extensions?.[settings.figmaExtension]?.bindings ?? {})])
      if (fields.size) raw = bindingShadowLayers(raw, current, fields)
    }
    const metrics = {}
    if (records.fontSize) {
      if (!records.lineHeight && style.lineHeight.unit === 'PIXELS') metrics.lineHeight = style.lineHeight
      if (style.letterSpacing.unit === 'PERCENT') metrics.letterSpacing = style.letterSpacing
    }
    setStyleExtension(token, settings, 'textMetrics', metrics)
    const options = raw === undefined ? [] : [index, current, withObservedStyles].map(idx => resolve(raw, section, idx))
    token.$value = mergeStyle(section, raw, observed, options, settings)
    mergeStyleBindings(token, observed, records, section, withObservedStyles, settings)
    if (section === 'typography') {
      const italic = /italic$/i.test(style.fontName.style)
      if (matchRef(token.$value) && italic !== italicFace(token, withObservedStyles, settings)) {
        token.$value = structuredClone(observed)
      }
      if (!matchRef(token.$value)) {
        const normal = token.$extensions?.[settings.figmaExtension]?.fontStyle === 'normal'
        setStyleExtension(token, settings, 'fontStyle', italic ? 'italic' : normal ? 'normal' : {})
      }
    }
    if (raw === undefined) token.$type = styleKinds[section]
    token.$description = style.description ?? ''
  }
  return { docs, skippedStyles }
}

export function tokenChanges(before, after) {
  const added = []
  const updated = []
  for (const [section, doc] of Object.entries(after)) {
    const previous = new Map(entries(before[section]))
    for (const [path, token] of entries(doc)) {
      const name = section + '/' + path
      if (!previous.has(path)) added.push(name)
      else if (!isDeepStrictEqual(previous.get(path), token)) updated.push(name)
    }
  }
  return { added: added.sort(), updated: updated.sort() }
}

// Verify observed properties, including picker scopes, which are projected from policy on push.
export function verifyReadback(profile, snapshot, source, originalPlan) {
  const plan = createPlan(profile, snapshot, source)
  const { byId, rolesByCollection } = inventory(snapshot, profile.figma)
  const key = item => JSON.stringify([item.collection, item.name, item.modeId])
  const variables = new Map(plan.variables.map(v => [key(v), v]))
  if (originalPlan) {
    const styles = new Map(plan.styles.map(s => [names(s.kind, s.name), s]))
    for (const item of originalPlan.variables) {
      const observed = variables.get(key(item))
      if (!observed || observed.modeName !== item.modeName || (item.id && observed.id !== item.id) ||
          (item.collectionId && observed.collectionId !== item.collectionId)) {
        throw new Error('Figma variable identity changed at ' + item.name)
      }
    }
    for (const item of originalPlan.styles) {
      const observed = styles.get(names(item.kind, item.name))
      if (!observed || (item.id && observed.id !== item.id)) throw new Error('Figma style identity changed at ' + item.name)
    }
  }
  for (const expected of plan.variables) {
    const actual = byId.get(expected.id)
    if (!actual) throw new Error('Figma read-back missing variable ' + expected.name)
    const mode = expected.modeId ?? rolesByCollection.get(actual.variableCollectionId)[0].modeId
    let value = expected.value
    if (value?.external) {
      const observed = snapshot.externalVariables?.find(row => row.id === actual.valuesByMode[mode]?.id)
      if (!observed || observed.key !== value.external.key || observed.collectionKey !== value.external.collectionKey ||
          observed.resolvedType !== expected.resolvedType) throw Error('Library alias identity differs at ' + expected.name)
      value = { type: 'VARIABLE_ALIAS', id: observed.id }
    } else if (value?.alias) {
      const target = variables.get(key(value.alias))
      value = { type: 'VARIABLE_ALIAS', id: target.id }
    }
    if (!sameVariableValue(actual.valuesByMode[mode], value) || actual.description !== expected.description ||
        !isDeepStrictEqual([...actual.scopes].sort(), [...expected.scopes].sort())) {
      throw new Error('Figma read-back differs at ' + expected.collection + '/' + expected.name)
    }
  }
  for (const style of plan.styles) {
    if (canvasTypes.has(style.kind)) {
      const row = sampleRows(snapshot, profile.figma).find(r => r.name === style.name)
      if (!row || row.kind !== style.kind || !equivalent(row.value, style.value)) throw Error('Figma read-back differs at token sample ' + style.name)
      continue
    }
    const text = style.kind === 'typography'
    const row = (text ? snapshot.textStyles : snapshot.effectStyles).find(s => s.id === style.id)
    const actual = row && (text ? typography(row) : shadows(row))
    if (!actual) throw new Error('Figma read-back missing style ' + style.name)
    const projected = stylePlan(text ? 'typography' : 'effects', actual, profile.figma)
    projected.fields.description = row.description ?? ''
    // Explicit mixed-unit text metrics remain in their native units as the bound size changes.
    if (style.bindings?.fontSize) {
      if (style.fields.letterSpacing.unit === 'PERCENT') projected.fields.letterSpacing = row.letterSpacing
      if (style.fields.lineHeight.unit === 'PIXELS') projected.fields.lineHeight = row.lineHeight
    }
    const actualBindings = physicalStyleBindings(row, style.kind)
    const expectedBindings = Object.fromEntries(Object.entries(style.bindings ?? {}).map(([field, binding]) => [field, binding.id]))
    if (!isDeepStrictEqual(actualBindings, expectedBindings)) throw new Error('Figma read-back differs at style bindings ' + style.name)
    // The alias ID governs bound properties; materialized values may reflect another mode or stale fallback.
    for (const field of Object.keys(actualBindings)) {
      if (field === 'lineHeight' && row.lineHeight.unit !== style.fields.lineHeight.unit) {
        throw new Error('Figma read-back differs at ' + style.name + '.lineHeight.unit')
      }
      if (field === 'fontSize' || field === 'lineHeight') projected.fields[field] = style.fields[field]
      else {
        const i = Number(field.split('.')[1])
        projected.fields.effects[i].color = style.fields.effects[i].color
      }
    }
    const matchingFont = !text || (Boolean(style.italic) === /italic$/i.test(row.fontName.style) && style.weight === projected.weight &&
      style.families.some(f => normalizedFamily(f) === normalizedFamily(actual.fontFamily)))
    if (!matchingFont || !equivalent(style.fields, projected.fields)) throw new Error('Figma read-back differs at style ' + style.name)
  }
}
