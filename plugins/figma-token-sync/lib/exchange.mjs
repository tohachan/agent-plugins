import { isDeepStrictEqual } from 'node:util'
import { px, rgba, sameVariableValue } from './color.mjs'
import { normalizeFontWeight } from './compiler.mjs'
import { shadows, typography } from './style-values.mjs'

const resolvedTypes = { color: 'COLOR', dimension: 'FLOAT', number: 'FLOAT', duration: 'FLOAT', fontWeight: 'FLOAT', fontFamily: 'STRING' }
const styleKinds = { typography: 'typography', effects: 'shadow' }
const matchRef = value => typeof value === 'string' && value.match(/^\{([^{}]+)\}$/)?.[1]
const dim = (value, settings) => value.value * (value.unit === 'rem' ? settings.rootPixels : 1)
const time = value => value.value * (value.unit === 's' ? 1000 : 1)
const family = value => Array.isArray(value) ? value : [value]
const dimensions = new Set(['WIDTH_HEIGHT', 'GAP', 'CORNER_RADIUS', 'FONT_SIZE', 'STROKE_FLOAT', 'LETTER_SPACING'])
const skipCSS = (token, settings) => token?.$extensions?.[settings.cssExtension]?.expression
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

function stylePlan(section, value, settings) {
  if (section === 'typography') {
    return {
      families: [...new Set(family(value.fontFamily).flatMap(f => settings.fontFallbacks[f] ?? [f]))], weight: normalizeFontWeight(value.fontWeight),
      fields: { fontSize: dim(value.fontSize, settings), letterSpacing: { value: dim(value.letterSpacing, settings), unit: 'PIXELS' },
        lineHeight: { value: value.lineHeight * 100, unit: 'PERCENT' } },
    }
  }
  const layers = Array.isArray(value) ? value : [value]
  return { fields: { effects: layers.map(layer => ({
    type: layer.inset ? 'INNER_SHADOW' : 'DROP_SHADOW', visible: true, blendMode: 'NORMAL',
    radius: dim(layer.blur, settings), spread: dim(layer.spread, settings), color: dtColor(layer.color),
    offset: { x: dim(layer.offsetX, settings), y: dim(layer.offsetY, settings) },
  })) } }
}

function sourceName(path, token, settings) {
  return token.$extensions?.[settings.figmaExtension]?.name ?? path.replaceAll('.', '/')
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
      if (Object.hasOwn(styleKinds, section)) {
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
  const { byPath, byRole } = inventory(snapshot, settings)
  const index = mappedCatalog(docs, settings)
  const variables = []
  const styles = []
  const skipped = []
  for (const [section, tokens] of index.all) {
    const owned = new Set()
    for (const [path, token] of tokens) {
      const name = sourceName(path, token, settings)
      if (skipCSS(token, settings)) { skipped.push(path); continue }
      if (typeof name !== 'string' || !name.trim() || owned.has(name)) throw new Error('Invalid or duplicate Figma name in ' + section + ': ' + name)
      owned.add(name)
      if (Object.hasOwn(styleKinds, section)) {
        if (!managedStyle(settings, section, name)) throw new Error('Canonical style outside configured ownership: ' + name)
        const local = section === 'typography' ? snapshot.textStyles : snapshot.effectStyles
        const matches = local.filter(s => s.name === name)
        if (matches.length > 1) throw new Error('Duplicate Figma style ' + name)
        if (matches[0] && !(section === 'typography' ? typography(matches[0]) : shadows(matches[0]))) {
          throw new Error('Unsupported fields in managed style ' + name)
        }
        const plan = stylePlan(section, resolve(token.$value, section, index), settings)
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
      if (ref) {
        const target = index.locate(section, ref)
        if (skipCSS(target.token, settings)) throw new Error('Figma alias targets a CSS expression: ' + ref)
        value = { alias: { collection: settings.collections[target.group], name: sourceName(ref, target.token, settings),
          ...(settings.modes?.[target.group] && { modeId: byRole.get(target.group).modeId }) } }
      } else value = projected(type, token.$value, settings)
      variables.push({ name, collection: settings.collections[section], description: token.$description ?? '',
        collectionId: byRole.get(section)?.collection.id,
        ...(settings.modes?.[section] && { modeId: byRole.get(section).modeId, modeName: settings.modes[section] }), id: previous?.id, resolvedType,
        scopes: scopes(name, type, settings), value })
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
  return { fileKey: snapshot.fileKey, variables, styles, skipped }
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

function mergeStyle(section, raw, observed, alternatives, settings) {
  if (raw === undefined) return observed
  const template = matchRef(raw) ? alternatives[0] : raw
  if (section === 'typography') {
    const { fields, unchanged } = mergeFields(template, observed, alternatives, settings)
    return unchanged ? raw : fields
  }
  const layers = v => Array.isArray(v) ? v : [v]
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
  const lightByName = new Map([...index.all.get('colors-light')].map(([path, token]) => [sourceName(path, token, settings), [path, token]]))
  const darkByName = new Set([...index.all.get('colors-dark')].map(([path, token]) => sourceName(path, token, settings)))
  const positions = new Map()
  for (const v of byId.values()) {
    for (const {role: section, modeId} of rolesByCollection.get(v.variableCollectionId)) {
      let table = index.all.get(section)
      const inherited = settings.modes && section === 'colors-dark' && !darkByName.has(v.name) && lightByName.get(v.name)
      if (inherited) {
        // A sparse override inherits the same literal or the same variable alias through CSS.
        if (sameVariableValue(v.valuesByMode[modeId], v.valuesByMode[byRole.get('colors-light').modeId])) continue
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
    if (raw?.type === 'VARIABLE_ALIAS') {
      const target = referenceSections(section).map(role => positions.get(names(raw.id, role))).find(Boolean)
      const resolvedGroup = target && referenceSections(section).find(group =>
        incoming.has(names(group, target.path)) || index.all.get(group).has(target.path))
      if (!target || target.type !== type || resolvedGroup !== target.section) {
        throw new Error('Unrepresentable cross-theme or external alias at ' + v.name)
      }
      token.$value = '{' + target.path + '}'
    } else token.$value = importValue(type, raw, matchRef(token.$value) ? undefined : token.$value, settings)
    token.$description = v.description ?? ''
  }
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
      const observed = text ? typography(style) : shadows(style)
      if (!observed) {
        if ([...current.all.get(section)].some(([p, t]) => sourceName(p, t, settings) === style.name)) throw new Error('Unsupported fields in managed style ' + style.name)
        skippedStyles.push(style.name)
        continue
      }
      const { token } = location(docs[section], style.name, current.all.get(section), settings)
      const { token: observedToken } = location(observedDocs[section], style.name, observedIndex.all.get(section), settings)
      observedToken.$value = observed
      imports.push({ token, section, style, observed })
    }
  }
  const withObservedStyles = catalog(observedDocs)
  for (const { token, section, style, observed } of imports) {
    const raw = token.$value
    const options = raw === undefined ? [] : [index, current, withObservedStyles].map(idx => resolve(raw, section, idx))
    token.$value = mergeStyle(section, raw, observed, options, settings)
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
    if (value?.alias) {
      const target = variables.get(key(value.alias))
      value = { type: 'VARIABLE_ALIAS', id: target.id }
    }
    if (!sameVariableValue(actual.valuesByMode[mode], value) || actual.description !== expected.description ||
        !isDeepStrictEqual([...actual.scopes].sort(), [...expected.scopes].sort())) {
      throw new Error('Figma read-back differs at ' + expected.collection + '/' + expected.name)
    }
  }
  for (const style of plan.styles) {
    const text = style.kind === 'typography'
    const row = (text ? snapshot.textStyles : snapshot.effectStyles).find(s => s.id === style.id)
    const actual = row && (text ? typography(row) : shadows(row))
    if (!actual) throw new Error('Figma read-back missing style ' + style.name)
    const projected = stylePlan(text ? 'typography' : 'effects', actual, profile.figma)
    projected.fields.description = row.description ?? ''
    const matchingFont = !text || (style.weight === projected.weight &&
      style.families.some(f => normalizedFamily(f) === normalizedFamily(actual.fontFamily)))
    if (!matchingFont || !equivalent(style.fields, projected.fields)) throw new Error('Figma read-back differs at style ' + style.name)
  }
}
