import { readFileSync } from 'node:fs'
import { externalReference } from './library-variables.mjs'
import { compositeCSS, compositeTypes } from './composite-values.mjs'
import { cssColor } from './color.mjs'
import { validateStyleBinding, validateTextMetrics } from './style-bindings.mjs'
import { canonicalNames, projectPath } from './profile.mjs'
import { writeProjectFiles } from './files.mjs'

const sharedNames = ['primitives', 'typography', 'effects']
const reference = /^\{([^{}]+)\}$/
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)

export function sortedStringify(value) {
  return JSON.stringify(value, (_, item) => object(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]))
    : item, 2) + '\n'
}

export function readCanonical(profile) {
  return Object.fromEntries(canonicalNames.map(name => [
    name, JSON.parse(readFileSync(projectPath(profile, profile.files[name]), 'utf8')),
  ]))
}

function collect(group, prefix, entries, groupType, expectedType) {
  if (!object(group)) throw new Error('Invalid token group ' + prefix)
  for (const key of Object.keys(group).sort()) {
    if (key === '$root' || key === '$extends' || key === '$ref') {
      throw new Error('Unsupported DTCG construct ' + key + ' at ' + (prefix || 'document root'))
    }
    if (key.startsWith('$')) continue
    const path = prefix ? prefix + '.' + key : key
    if (!/^[a-zA-Z0-9][\w-]*$/.test(key)) throw new Error('Expected a CSS-compatible token name at ' + path)
    const node = group[key]
    if (!object(node)) throw new Error('Expected a token or group at ' + path)
    const type = node.$type ?? group.$type ?? groupType
    if (Object.hasOwn(node, '$value')) {
      if (entries.has(path)) throw new Error('Duplicate token ' + path)
      if (!type || typeof node.$description !== 'string') throw new Error('Missing token type or description at ' + path)
      if (expectedType && type !== expectedType) throw new Error('Expected ' + expectedType + ' token at ' + path)
      entries.set(path, { ...node, $type: type })
    } else collect(node, path, entries, type, expectedType)
  }
}

function number(value) {
  if (!Number.isFinite(value)) throw new Error('Expected a finite number')
  return value
}

function length(value, units) {
  if (!object(value) || !units.includes(value.unit)) throw new Error('Expected a value in ' + units.join(' or '))
  return String(number(value.value)) + value.unit
}

function families(value) {
  const names = Array.isArray(value) ? value : [value]
  if (!names.length || names.some(name => typeof name !== 'string' || !name.trim() || /[\n\r\f]/.test(name))) {
    throw new Error('Expected at least one font family')
  }
  return names.map(name => /^[a-z][\w-]*$/i.test(name) ? name : JSON.stringify(name)).join(', ')
}

const namedWeight = {
  thin: 100, hairline: 100, 'extra-light': 200, 'ultra-light': 200, light: 300,
  normal: 400, regular: 400, book: 400, medium: 500, 'semi-bold': 600, 'demi-bold': 600,
  bold: 700, 'extra-bold': 800, 'ultra-bold': 800, black: 900, heavy: 900, 'extra-black': 950, 'ultra-black': 950,
}

export function normalizeFontWeight(value) {
  if (typeof value === 'string' && Object.hasOwn(namedWeight, value)) return namedWeight[value]
  if (number(value) < 1 || value > 1000) throw new Error('Expected a CSS font weight between 1 and 1000')
  return value
}

function render(type, value, component) {
  if (compositeTypes.has(type)) return compositeCSS(type, value, component)
  switch (type) {
    case 'color': return cssColor(value)
    case 'fontFamily': return families(value)
    case 'number': return number(value)
    case 'dimension': return length(value, ['px', 'rem'])
    case 'duration': return length(value, ['ms', 's'])
    case 'fontWeight': return normalizeFontWeight(value)
    case 'typography': {
      const part = (name, fieldType) => component(fieldType, value[name], name)
      // CSS font shorthand cannot contain letter-spacing. Expose the tracking separately.
      const font = part('fontWeight', 'fontWeight') + ' ' + part('fontSize', 'dimension') + '/' +
        part('lineHeight', 'number') + ' ' + part('fontFamily', 'fontFamily')
      return { font, letterSpacing: part('letterSpacing', 'dimension') }
    }
    case 'shadow': {
      const layers = Array.isArray(value) ? value : [value]
      if (!layers.length) throw new Error('Expected at least one shadow layer')
      return layers.map((layer, index) => {
        if (typeof layer === 'string' && reference.test(layer)) return component('shadow', layer)
        if (!object(layer) || (layer.inset !== undefined && typeof layer.inset !== 'boolean')) {
          throw new Error('Invalid shadow layer')
        }
        const dimensions = ['offsetX', 'offsetY', 'blur', 'spread'].map(key => component('dimension', layer[key]))
        return [...(layer.inset ? ['inset'] : []), ...dimensions, component('color', layer.color, 'effects.' + index + '.color')].join(' ')
      }).join(', ')
    }
    default: throw new Error('Unsupported token type ' + type)
  }
}

function tokenGroups(documents, settings) {
  const groups = new Map()
  for (const [role, doc] of Object.entries(documents)) {
    const tokens = new Map()
    const expected = { 'colors-light': 'color', 'colors-dark': 'color', typography: 'typography', effects: 'shadow' }[role]
    collect(doc, '', tokens, undefined, expected)
    for (const [path, token] of tokens) externalReference(token, settings, path)
    groups.set(role, tokens)
  }
  return groups
}

// A Figma binding addresses a physical variable. Starter palettes with the same path
// can have different IDs. A shared Figma collection instead follows the active mode.
function physicalVariable(groups, sharedPalette, theme, role, path) {
  const lookup = (group, name) => {
    if (sharedPalette && group !== 'primitives') {
      const dark = theme === 'dark' && groups.get('colors-dark').get(name)
      return dark || groups.get('colors-light').get(name)
    }
    return groups.get(group)?.get(name)
  }
  const token = lookup(role, path)
  if (!token) return
  let current = token
  const visited = new Set()
  while (typeof current.$value === 'string' && reference.test(current.$value)) {
    if (visited.has(current)) throw new Error('Token alias cycle in bound variable ' + path)
    visited.add(current)
    const next = reference.exec(current.$value)[1]
    const roles = role === 'colors-dark' ? ['colors-dark', 'colors-light', 'primitives'] : ['colors-light', 'primitives']
    role = roles.find(candidate => lookup(candidate, next))
    current = role && lookup(role, next)
    if (!current || current.$type !== token.$type) throw new Error('Invalid bound variable alias ' + next)
  }
  return { token, value: current.$value }
}

function compileTheme(profile, groups, theme) {
  const entries = new Map(groups.get('colors-light'))
  const overrides = theme === 'dark' ? groups.get('colors-dark') : new Map()
  for (const [path, token] of overrides) entries.set(path, token)
  for (const group of sharedNames) {
    for (const [path, token] of groups.get(group)) {
      if (entries.has(path)) throw new Error('Duplicate token ' + path)
      entries.set(path, token)
    }
  }
  const cssName = path => path.replaceAll('.', '-')
  const resolved = new Map()
  const resolving = new Set()

  function boundFields(path, token, useReferences) {
    const extension = token.$extensions?.[profile.figma.figmaExtension]
    const bindings = extension?.bindings
    const metrics = extension?.textMetrics
    const bound = new Map()
    if (metrics !== undefined) {
      if (token.$type !== 'typography') throw new Error('textMetrics requires a typography token')
      validateTextMetrics(metrics, bindings, path)
      if (metrics.lineHeight) bound.set('lineHeight', metrics.lineHeight.value + 'px')
      if (metrics.letterSpacing) bound.set('letterSpacing', (metrics.letterSpacing.value / 100) + 'em')
    }
    if (bindings === undefined) return bound
    const layers = Array.isArray(token.$value) ? token.$value : [token.$value]
    if (!object(bindings)) throw new Error('Expected a style bindings object')
    for (const [field, record] of Object.entries(bindings)) {
      const target = physicalVariable(groups, profile.figma.modes, theme, record?.role, record?.path)
      validateStyleBinding(token.$type, field, record, layers.length, target?.token.$type, path)
      const layer = /^effects\.(\d+)\.color$/.exec(field)
      if (!object(layer ? layers[Number(layer[1])] : token.$value)) {
        throw new Error(field + ': a style binding requires explicit composite fields')
      }
      if (target.token.$extensions?.[profile.figma.cssExtension]?.expression !== undefined) {
        throw new Error(field + ': bound variable has a browser-only expression')
      }
      const type = target.token.$type
      const literal = render(type, target.value)
      const activeRole = record.role === 'primitives' || profile.figma.modes || record.role === 'colors-' + theme
      const useVar = useReferences && activeRole && formatted(record.path, false) === literal
      let css = useVar ? 'var(--' + cssName(record.path) + ')' : literal
      if (type === 'number') {
        const unit = record.unit === 'PERCENT' ? '%' : 'px'
        css = useVar ? 'calc(' + css + ' * 1' + unit + ')' : css + unit
      }
      bound.set(field, css)
    }
    return bound
  }

  function formatted(path, useReferences) {
    if (!useReferences && resolved.has(path)) return resolved.get(path)
    if (resolving.has(path)) throw new Error('Token alias cycle at ' + path)
    const token = entries.get(path)
    resolving.add(path)
    let bound
    function component(type, value, field, literal = false) {
      if (bound.has(field)) {
        component(type, value) // Validate the portable DTCG fallback as well.
        return bound.get(field)
      }
      const target = typeof value === 'string' && reference.exec(value)?.[1]
      if (!target) return render(type, value, component)
      if (!entries.has(target)) throw new Error('Missing alias target ' + target)
      if (entries.get(target).$type !== type) throw new Error('Alias type mismatch at ' + target)
      const concrete = formatted(target, false)
      if (literal || !useReferences) return concrete
      const name = cssName(target)
      return type === 'typography'
        ? { font: 'var(--' + name + ')', letterSpacing: 'var(--' + name + '-letter-spacing)' }
        : 'var(--' + name + ')'
    }
    try {
      bound = boundFields(path, token, useReferences)
      let result = component(token.$type, token.$value)
      const slant = token.$extensions?.[profile.figma.figmaExtension]?.fontStyle
      if (slant !== undefined) {
        if (token.$type !== 'typography' || !object(token.$value) || !['normal', 'italic'].includes(slant)) {
          throw Error('fontStyle requires an explicit typography composite and normal or italic')
        }
        if (slant === 'italic') result = { ...result, font: 'italic ' + result.font }
      }
      const expression = token.$extensions?.[profile.figma.cssExtension]?.expression
      if (expression !== undefined) {
        // CSS-only responsive dimensions preserve a valid DTCG reference size for other tools.
        const unit = '[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:rem|em|px|vw|vh)'
        const allowed = new RegExp('^(?:' + unit + '|clamp\\(\\s*' + unit + '\\s*,\\s*' + unit + '\\s*,\\s*' + unit + '\\s*\\))$')
        if (token.$type !== 'dimension' || !allowed.test(expression)) throw new Error('Invalid CSS dimension expression')
        result = expression
      }
      if (!useReferences) resolved.set(path, result)
      return result
    } catch (error) {
      throw new Error(path + ': ' + error.message, { cause: error })
    } finally {
      resolving.delete(path)
    }
  }

  const css = new Map()
  const values = new Map()
  function add(name, declaration, literal) {
    if (css.has(name)) throw new Error('CSS name collision at --' + name)
    css.set(name, declaration)
    values.set(name, literal)
  }
  for (const path of [...entries.keys()].sort()) {
    const name = cssName(path)
    const literal = formatted(path, false)
    const declaration = formatted(path, true)
    if (entries.get(path).$type === 'typography') {
      add(name, declaration.font, literal.font)
      add(name + '-letter-spacing', declaration.letterSpacing, literal.letterSpacing)
    } else add(name, declaration, literal)
  }
  const composites = Object.fromEntries([...entries].filter(([, token]) => compositeTypes.has(token.$type))
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([path, token]) => [path, { $type: token.$type, $value: token.$value }]))
  return { css, values, composites, overrides: new Set([...overrides.keys()].map(cssName)) }
}

export function compileTokens(profile, documents) {
  const groups = tokenGroups(documents, profile.figma)
  const light = compileTheme(profile, groups, 'light')
  const dark = compileTheme(profile, groups, 'dark')
  const rule = (selector, scheme, entries) => selector + ' {\n  color-scheme: ' + scheme + ';\n' +
    entries.map(([name, value]) => '  --' + name + ': ' + value + ';').join('\n') + '\n}\n'
  // Custom properties resolve inherited var() at the declaration site. Rebind affected aliases on a nested dark subtree.
  const overrides = [...dark.css].filter(([name]) => dark.overrides.has(name) || dark.css.get(name) !== light.css.get(name) || dark.values.get(name) !== light.values.get(name))
  const notice = profile.generatedNotice ?? 'Generated by figma-token-sync.'
  const css = '/* ' + notice + ' */\n' + rule(profile.themes.light, 'light', [...light.css]) + '\n' +
    rule(profile.themes.dark, 'dark', overrides)
  const resolved = { light: Object.fromEntries(light.values), dark: Object.fromEntries(dark.values) }
  const typescript = '// ' + notice + '\nexport const tokens = ' + JSON.stringify(resolved, null, 2) +
    ' as const\n\nexport type TokenTheme = keyof typeof tokens\nexport type TokenName<T extends TokenTheme = TokenTheme> = keyof (typeof tokens)[T]\n'
  const data = { light: light.composites, dark: dark.composites }
  const typed = Object.keys(light.composites).length ? '\nexport const compositeTokens = ' + sortedStringify(data).trimEnd() + ' as const\n' : ''
  return { css, typescript: typescript + typed }
}

export function build(profile, checkOnly = false) {
  const outputs = compileTokens(profile, readCanonical(profile))
  const entries = Object.entries(outputs).map(([kind, content]) => [profile.outputs[kind], content])
  if (checkOnly) {
    for (const [file, content] of entries) {
      if (readFileSync(projectPath(profile, file), 'utf8') !== content) throw new Error('Stale token output: ' + file)
    }
  } else writeProjectFiles(profile, entries)
  return outputs
}
