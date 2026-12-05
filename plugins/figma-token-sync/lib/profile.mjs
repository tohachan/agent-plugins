import { sharedPreference } from './preference.mjs'
import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep, win32 } from 'node:path'
import schema from '../profiles/schema.json' with { type: 'json' }

export const canonicalNames = Object.freeze(Object.keys(schema.properties.files.properties))

// This validator implements the keywords used by the bundled editor schema.
export function check(value, rule, field, document = schema) {
  const fail = message => { throw new TypeError(field + ': ' + message) }
  if (rule.$ref) return check(value, document.$defs[rule.$ref.split('/').pop()], field, document)
  if (Object.hasOwn(rule, 'const') && value !== rule.const) fail('expected ' + rule.const)
  if (rule.enum && !rule.enum.includes(value)) fail('expected one of ' + rule.enum.join(', '))
  const kind = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
  if (rule.type && kind !== rule.type) fail('expected ' + rule.type)
  if (kind === 'string') {
    if (value.length < (rule.minLength ?? 0) || (rule.pattern && !new RegExp(rule.pattern).test(value))) fail('invalid string')
  }
  if (kind === 'number' && (!Number.isFinite(value) || value <= (rule.exclusiveMinimum ?? -Infinity))) fail('out of range')
  if (kind === 'array') {
    if (value.length < (rule.minItems ?? 0)) fail('missing entries')
    if (value.length > (rule.maxItems ?? Infinity)) fail('too many entries')
    if (rule.uniqueItems && new Set(value).size !== value.length) fail('duplicate entries')
    value.forEach((item, i) => check(item, rule.items, field + '[' + i + ']', document))
  }
  if (kind === 'object') {
    for (const k of rule.required ?? []) if (!Object.hasOwn(value, k)) fail('missing ' + k)
    for (const [k, item] of Object.entries(value)) {
      const child = Object.hasOwn(rule.properties ?? {}, k) ? rule.properties[k] : rule.additionalProperties
      if (!child) fail('unknown field ' + k)
      check(item, child, field + '.' + k, document)
    }
  }
}

function contains(parent, path) {
  const rel = relative(parent, path)
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep))
}

export function projectPath({ projectRoot }, file) {
  if (typeof file !== 'string' || !file.trim() || isAbsolute(file) || win32.isAbsolute(file) ||
      file.includes('\\') || file.includes('\0') || file.split('/').includes('..')) {
    throw new Error('Expected a project-relative path: ' + file)
  }
  let path = projectRoot
  // Resolve existing ancestors, including symlinks, before appending missing output directories.
  for (const part of file.split('/').filter(part => part && part !== '.')) {
    path = join(path, part)
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
      path = realpathSync(path)
      if (!contains(projectRoot, path)) throw new Error('Path leaves the consumer project: ' + file)
    }
  }
  if (path === projectRoot) throw new Error('Expected a path below the project root: ' + file)
  return path
}

function validatePaths(profile, profileFile) {
  const paths = [
    ['profile', profileFile], ...Object.entries(profile.files).map(([k, v]) => ['files.' + k, v]),
    ...Object.entries(profile.outputs).map(([k, v]) => ['outputs.' + k, v]), ['snapshots', profile.snapshots],
  ]
  const used = new Map()
  for (const [field, filename] of paths) {
    try {
      const path = projectPath(profile, filename)
      const info = statSync(path, { throwIfNoEntry: false })
      if (info && !(field === 'snapshots' ? info.isDirectory() : info.isFile())) throw new Error('unexpected file type: ' + filename)
      for (const [previous, other] of used) {
        if (contains(previous, path) || contains(path, previous)) throw new Error('path overlaps ' + other)
      }
      used.set(path, field)
    } catch (error) { throw new Error(field + ': ' + error.message, { cause: error }) }
  }
}

export function loadProfile(projectRoot, profileFile = 'figma-token-sync.json') {
  const root = realpathSync(resolve(projectRoot))
  if (!statSync(root).isDirectory()) throw new Error('Expected a project directory: ' + projectRoot)
  const filename = projectPath({ projectRoot: root }, profileFile)
  const config = JSON.parse(readFileSync(filename, 'utf8'))
  return validateProfile(root, profileFile, config)
}

export function validateProfile(root, profileFile, config) {
  check(config, schema, 'profile')
  const common = sharedPreference(root)
  const profile = { ...config, projectRoot: root, preference: config.preference ?? common }
  validatePaths(profile, profileFile)
  const collections = Object.values(profile.figma.collections)
  const modes = profile.figma.modes
  if (modes) {
    const { 'colors-light': light, 'colors-dark': dark, primitives } = profile.figma.collections
    if (light !== dark || light === primitives || modes['colors-light'] === modes['colors-dark']) {
      throw new Error('figma.modes: choose distinct modes in one shared color collection, separate from primitives')
    }
  } else if (new Set(collections).size !== collections.length) throw new Error('figma.collections: each role needs its own collection')
  for (const [role, selector] of Object.entries(profile.themes)) {
    if (/[{};\r\n]/.test(selector) || selector.includes('/*') || selector.split(',').some(s => !s.trim())) {
      throw new Error('themes.' + role + ': expected CSS selector list')
    }
  }
  if (profile.themes.light.trim() === profile.themes.dark.trim()) throw new Error('themes: selectors must be distinct')
  if (profile.generatedNotice && /\*\/|[\r\n\u2028\u2029]/.test(profile.generatedNotice)) throw new Error('generatedNotice: expected a single comment line')
  for (const [i, rule] of profile.figma.scopeRules.entries()) {
    if (rule.pattern) {
      try { new RegExp(rule.pattern) }
      catch (cause) { throw new Error('figma.scopeRules[' + i + '].pattern: ' + cause.message, { cause }) }
    }
  }
  return profile
}
