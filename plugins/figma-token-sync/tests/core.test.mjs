import assert from 'node:assert/strict'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build, compileTokens, readCanonical, sortedStringify } from '../lib/compiler.mjs'
import { writeProjectFiles } from '../lib/files.mjs'
import { loadProfile, projectPath } from '../lib/profile.mjs'

const example = fileURLToPath(new URL('./fixtures/minimal/', import.meta.url))
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'token-consumer-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  cpSync(example, dir, { recursive: true })
  return loadProfile(dir)
}
const read = (profile, relative) => readFileSync(projectPath(profile, relative), 'utf8')

test('independent consumer builds offline; check compares both artifacts without rewriting', t => {
  const p = fixture(t)
  build(p)
  const css = read(p, p.outputs.css)
  const types = read(p, p.outputs.typescript)
  assert.match(css, /--action: var\(--accent\)/)
  assert.match(css, /\[data-scheme="night"\] \{[\s\S]*--action: var\(--accent\)/)
  assert.match(types, /"dark": \{[\s\S]*"action": "#ff6600"/)
  assert.match(types, /"gutter": "1rem"/)
  const before = statSync(projectPath(p, p.outputs.css)).mtimeMs
  build(p)
  build(p, true)
  assert.equal(statSync(projectPath(p, p.outputs.css)).mtimeMs, before)
  writeFileSync(projectPath(p, p.outputs.typescript), 'old')
  assert.throws(() => build(p, true), /Stale token output: build\/theme.ts/)
  assert.equal(read(p, p.outputs.typescript), 'old')
})

test('shared token profile requires two distinct, named modes and a separate primitives collection', t => {
  const p = fixture(t), file = projectPath(p, 'figma-token-sync.json')
  const config = JSON.parse(readFileSync(file))
  const load = () => {
    writeFileSync(file, JSON.stringify(config))
    return loadProfile(p.projectRoot)
  }
  config.figma.modes = {'colors-light': 'Light', 'colors-dark': 'Dark'}
  assert.throws(load, /figma.modes/)
  config.figma.collections['colors-dark'] = config.figma.collections['colors-light']
  assert.deepEqual(load().figma.modes, config.figma.modes)
  config.figma.modes['colors-dark'] = 'Light'
  assert.throws(load, /distinct modes/)
  delete config.figma.modes['colors-dark']
  assert.throws(load, /missing colors-dark/)
})

test('compiler validates alias graph and group types before writing', t => {
  const p = fixture(t)
  const before = readCanonical(p)
  for (const [reference, error] of [['{action}', /cycle/], ['{missing}', /Missing alias/], ['{gutter}', /type mismatch/]]) {
    const docs = structuredClone(before)
    docs['colors-light'].action.$value = reference
    assert.throws(() => compileTokens(p, docs), error)
  }
  const docs = structuredClone(before)
  docs.primitives = { a: { $type: 'dimension', b: { $value: { value: 8, unit: 'px' }, $description: '' } } }
  assert.match(compileTokens(p, docs).css, /--a-b: 8px/)
  docs.primitives['a-b'] = { $type: 'number', $value: 1, $description: '' }
  assert.throws(() => compileTokens(p, docs), /CSS name collision/)
  assert.ok(!existsSync(projectPath(p, p.outputs.css)))
  const withUnsupportedGroup = structuredClone(before)
  withUnsupportedGroup.primitives.nested = { $root: before.primitives.gutter }
  assert.throws(() => compileTokens(p, withUnsupportedGroup), /Unsupported DTCG construct/)
  const misplaced = structuredClone(before)
  misplaced.typography.spacing = before.primitives.gutter
  assert.throws(() => compileTokens(p, misplaced), /Expected typography token at spacing/)
})

test('custom responsive extension and composite references compile against the selected theme', t => {
  const p = fixture(t)
  const docs = readCanonical(p)
  docs.primitives.gutter.$extensions = { 'example.styles': { expression: 'clamp(1rem, 2vw, 3rem)' } }
  docs.typography = { small: { $type: 'typography', $description: '', $value: {
    fontFamily: ['Open Sans', 'sans-serif'], fontWeight: 'medium', fontSize: { value: 16, unit: 'px' },
    letterSpacing: { value: 1, unit: 'px' }, lineHeight: 1.2,
  } } }
  const px = value => ({ unit: 'px', value })
  docs.effects = { raised: { $type: 'shadow', $description: '', $value: [
    { color: '{action}', offsetX: px(1), offsetY: px(2), blur: px(3), spread: px(4), inset: true },
  ] } }
  const { css, typescript } = compileTokens(p, docs)
  assert.match(css, /--gutter: clamp\(1rem, 2vw, 3rem\)/)
  assert.match(css, /--small: 500 16px\/1.2 "Open Sans", sans-serif/)
  assert.match(css, /--small-letter-spacing: 1px/)
  assert.match(typescript, /inset 1px 2px 3px 4px #ff6600/)
  assert.equal(sortedStringify({ foo: { z: 2, a: 1 }, bar: [] }), JSON.stringify({ bar: [], foo: { a: 1, z: 2 } }, null, 2) + '\n')
})

test('profile validation names the malformed field and prevents overlapping inputs or destinations', t => {
  const p = fixture(t)
  const name = projectPath(p, 'figma-token-sync.json')
  const original = JSON.parse(readFileSync(name, 'utf8'))
  for (const [edit, message] of [
    [v => { v.extra = true }, /unknown field extra/],
    [v => { v.outputs.css = v.files['colors-light'] }, /outputs.css: path overlaps/],
    [v => { v.outputs.css = '../foreign.css' }, /outputs.css: Expected a project-relative path/],
    [v => { v.outputs.css = 'figma-token-sync.json' }, /outputs.css: path overlaps profile/],
    [v => { v.snapshots = 'design' }, /snapshots: path overlaps/],
    [v => { v.figma.collections.primitives = v.figma.collections['colors-dark'] }, /figma.collections/],
    [v => { v.figma.scopeRules[0].pattern = '[' }, /scopeRules\[0\].pattern/],
    [v => { v.figma.scopeRules[0].scopes = ['NO_SUCH_SCOPE'] }, /scopes\[0\]/],
    [v => { v.checks = [[]] }, /checks\[0\]/],
    [v => { v.themes.dark = '.dark }' }, /themes.dark/],
  ]) {
    const invalid = structuredClone(original)
    edit(invalid)
    writeFileSync(name, JSON.stringify(invalid))
    assert.throws(() => loadProfile(p.projectRoot), message)
  }
})

test('destinations are checked against symlink redirects, including at write time', t => {
  const p = fixture(t)
  const foreign = mkdtempSync(join(tmpdir(), 'token-foreign-'))
  t.after(() => rmSync(foreign, { force: true, recursive: true }))
  symlinkSync(foreign, join(p.projectRoot, 'build'), 'dir')
  assert.throws(() => build(p), /leaves the consumer project/)
  assert.throws(() => loadProfile(p.projectRoot), /outputs.css/)
  assert.equal(existsSync(join(foreign, 'theme.css')), false)
})

test('file batches stage all outputs before replacement and retain file permissions', t => {
  const p = fixture(t)
  mkdirSync(join(p.projectRoot, 'build'))
  const first = projectPath(p, p.outputs.css)
  writeFileSync(first, 'old')
  chmodSync(first, 0o600)
  assert.throws(() => writeProjectFiles(p, [[p.outputs.css, 'new'], ['../outside', 'no']]))
  assert.equal(readFileSync(first, 'utf8'), 'old')
  writeProjectFiles(p, [[p.outputs.css, 'new']])
  assert.equal(statSync(first).mode & 0o777, 0o600)
})

test('a changed destination restores previously installed outputs and preserves the concurrent edit', t => {
  const p = fixture(t)
  build(p)
  const before = read(p, p.outputs.css)
  function* candidates() {
    yield [p.outputs.css, 'planned CSS']
    yield [p.outputs.typescript, 'planned TS']
    writeFileSync(projectPath(p, p.outputs.typescript), 'user edit during staging')
  }
  assert.throws(() => writeProjectFiles(p, candidates()), /Destination changed/)
  assert.equal(read(p, p.outputs.css), before)
  assert.equal(read(p, p.outputs.typescript), 'user edit during staging')
})
