import { readFileSync } from 'node:fs'
import { cssColor } from './color.mjs'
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
  switch (type) {
    case 'color': return cssColor(value)
    case 'fontFamily': return families(value)
    case 'number': return number(value)
    case 'dimension': return length(value, ['px', 'rem'])
    case 'duration': return length(value, ['ms', 's'])
    case 'fontWeight': return normalizeFontWeight(value)
    case 'typography': {
      const part = (name, fieldType) => component(fieldType, value[name])
      // CSS font shorthand cannot contain letter-spacing. Expose the tracking separately.
      const font = part('fontWeight', 'fontWeight') + ' ' + part('fontSize', 'dimension') + '/' +
        part('lineHeight', 'number') + ' ' + part('fontFamily', 'fontFamily')
      return { font, letterSpacing: part('letterSpacing', 'dimension') }
    }
    case 'shadow': {
      const layers = Array.isArray(value) ? value : [value]
      if (!layers.length) throw new Error('Expected at least one shadow layer')
      return layers.map(layer => {
        if (typeof layer === 'string' && reference.test(layer)) return component('shadow', layer)
        if (!object(layer) || (layer.inset !== undefined && typeof layer.inset !== 'boolean')) {
          throw new Error('Invalid shadow layer')
        }
        const dimensions = ['offsetX', 'offsetY', 'blur', 'spread'].map(key => component('dimension', layer[key]))
        return [...(layer.inset ? ['inset'] : []), ...dimensions, component('color', layer.color)].join(' ')
      }).join(', ')
    }
    default: throw new Error('Unsupported token type ' + type)
  }
}

function compileTheme(profile, documents, theme) {
  const entries = new Map()
  collect(documents['colors-light'], '', entries)
  const overrides = new Map()
  if (theme === 'dark') {
    collect(documents['colors-dark'], '', overrides)
    for (const [path, token] of overrides) entries.set(path, token)
  }
  for (const [path, token] of entries) {
    if (token.$type !== 'color') throw new Error('Expected color token at ' + path)
  }
  for (const group of sharedNames) {
    const expected = { typography: 'typography', effects: 'shadow' }[group]
    collect(documents[group], '', entries, undefined, expected)
  }
  const cssName = path => path.replaceAll('.', '-')
  const resolved = new Map()
  const resolving = new Set()

  function formatted(path, useReferences) {
    if (!useReferences && resolved.has(path)) return resolved.get(path)
    if (resolving.has(path)) throw new Error('Token alias cycle at ' + path)
    const token = entries.get(path)
    resolving.add(path)
    function component(type, value) {
      const target = typeof value === 'string' && reference.exec(value)?.[1]
      if (!target) return render(type, value, component)
      if (!entries.has(target)) throw new Error('Missing alias target ' + target)
      if (entries.get(target).$type !== type) throw new Error('Alias type mismatch at ' + target)
      const concrete = formatted(target, false)
      if (!useReferences) return concrete
      const name = cssName(target)
      return type === 'typography'
        ? { font: 'var(--' + name + ')', letterSpacing: 'var(--' + name + '-letter-spacing)' }
        : 'var(--' + name + ')'
    }
    try {
      let result = component(token.$type, token.$value)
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
  return { css, values, overrides: new Set([...overrides.keys()].map(cssName)) }
}

export function compileTokens(profile, documents) {
  const light = compileTheme(profile, documents, 'light')
  const dark = compileTheme(profile, documents, 'dark')
  const rule = (selector, scheme, entries) => selector + ' {\n  color-scheme: ' + scheme + ';\n' +
    entries.map(([name, value]) => '  --' + name + ': ' + value + ';').join('\n') + '\n}\n'
  // Custom properties resolve inherited var() at the declaration site. Rebind affected aliases on a nested dark subtree.
  const overrides = [...dark.css].filter(([name]) => dark.overrides.has(name) || dark.values.get(name) !== light.values.get(name))
  const notice = profile.generatedNotice ?? 'Generated by figma-token-sync.'
  const css = '/* ' + notice + ' */\n' + rule(profile.themes.light, 'light', [...light.css]) + '\n' +
    rule(profile.themes.dark, 'dark', overrides)
  const resolved = { light: Object.fromEntries(light.values), dark: Object.fromEntries(dark.values) }
  const typescript = '// ' + notice + '\nexport const tokens = ' + JSON.stringify(resolved, null, 2) +
    ' as const\n\nexport type TokenTheme = keyof typeof tokens\nexport type TokenName<T extends TokenTheme = TokenTheme> = keyof (typeof tokens)[T]\n'
  return { css, typescript }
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
