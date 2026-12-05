import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { pushCode, snapshotCode } from '../lib/plugin-code.mjs'

function fixture() {
  const collections = []
  const variables = []
  let id = 0
  const figma = {
    fileKey: 'test', root: { name: 'Design system' },
    getLocalTextStylesAsync: async () => [{ id: 'text', name: 'Body', fontSize: 14 }],
    getLocalEffectStylesAsync: async () => [{ id: 'effect', name: 'Elevation', effects: [] }],
    variables: {
      getLocalVariableCollectionsAsync: async () => collections,
      getLocalVariablesAsync: async () => variables,
      createVariableAlias: variable => ({ type: 'VARIABLE_ALIAS', id: variable.id }),
      createVariableCollection(name) {
        const collection = {
          id: String(++id), name, defaultModeId: 'single', modes: [{ name: 'Default', modeId: 'single' }],
          remove: () => collections.splice(collections.indexOf(collection), 1),
        }
        collections.push(collection)
        return collection
      },
      createVariable(name, collection, resolvedType) {
        const variable = {
          id: String(++id), name, variableCollectionId: collection.id, resolvedType,
          description: '', scopes: ['ALL_SCOPES'], valuesByMode: {},
          setValueForMode(mode, value) { this.valuesByMode[mode] = value },
          remove: () => variables.splice(variables.indexOf(variable), 1),
        }
        variables.push(variable)
        return variable
      },
    },
  }
  async function run(script) {
    const result = await runInNewContext('(async function(){' + script + '})()', { figma })
    return JSON.parse(JSON.stringify(result))
  }
  return { collections, variables, run }
}

const base = {
  collection: 'spacing-light', name: 'small', value: 4, resolvedType: 'FLOAT',
  scopes: ['GAP'], description: 'Compact spacing.',
}
const alias = {
  ...base, name: 'gap', collection: 'semantic-light',
  value: { alias: { name: base.name, collection: base.collection } },
}
const code = (variables, fileKey = 'test') => pushCode({ fileKey, variables })

test('reads styles and modes, creates an alias across collections, and repeats without duplicates', async () => {
  const { run } = fixture()
  const empty = await run(snapshotCode())
  assert.equal(empty.textStyles[0].fontSize, 14)
  assert.equal(empty.effectStyles[0].name, 'Elevation')
  assert.equal(empty.variables.length, 0)
  assert.equal((await run(code([alias, base]))).created, 2)
  const snapshot = await run(snapshotCode())
  const original = snapshot.variables.find(v => v.name === base.name)
  assert.deepEqual(snapshot.variables[1].valuesByMode.single, { type: 'VARIABLE_ALIAS', id: original.id })
  assert.equal(snapshot.collections[0].modes.length, 1)
  assert.equal((await run(code([alias, base]))).unchanged, 2)
  const changed = { ...base, id: original.id, collectionId: original.variableCollectionId, value: 6 }
  assert.equal((await run(code([alias, changed]))).updated, 1)
  assert.equal((await run(snapshotCode())).variables[0].valuesByMode.single, 6)
})

test('rejects stale identity, multiple modes, invalid references and wrong file before any writes', async () => {
  const { run, collections, variables } = fixture()
  assert.throws(() => code([alias]), /Invalid alias/)
  assert.throws(() => code([base, base]), /Duplicate/)
  assert.throws(() => code([base, { ...alias, value: { alias } }]), /cycle/)
  await assert.rejects(run(code([base], 'wrong')), /file/)
  assert.equal(collections.length, 0)
  await run(code([base]))
  await assert.rejects(run(code([alias, { ...base, id: 'stale' }])), /variable/)
  collections[0].modes.push({ modeId: 'unexpected' })
  await assert.rejects(run(code([alias, base])), /multi-mode/)
  assert.equal(collections.length, 1)
  assert.equal(variables.length, 1)
})

test('restores earlier values and removes newly created objects on a failed write', async () => {
  const { run, variables } = fixture()
  await run(code([base]))
  const original = variables[0]
  Object.defineProperty(original, 'scopes', {
    get: () => ['GAP'],
    set: () => { throw new Error('Unsupported scope') },
  })
  const before = await run(snapshotCode())
  await assert.rejects(run(code([
    { ...base, name: 'large', collection: 'another' }, { ...base, value: 5, scopes: ['INVALID'] },
  ])), /Unsupported scope/)
  assert.deepEqual(await run(snapshotCode()), before)
})

test('checks a fresh baseline inside the write batch before any mutation', async () => {
  const { run, variables } = fixture()
  await run(code([base]))
  const before = await run(snapshotCode())
  variables[0].description = 'Designer edited while planning'
  await assert.rejects(run(pushCode({ fileKey: 'test', variables: [base] }, before)), /changed after the snapshot/)
  assert.equal(variables[0].description, 'Designer edited while planning')
})
