import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { build, compileTokens, readCanonical, sortedStringify } from './compiler.mjs'
import { loadComponentProfile } from './component-profile.mjs'
import { expandVariants } from './component-variants.mjs'
import { applyBindingOverrides, readAppearance } from './appearance.mjs'
import { createPlan, fromSnapshot } from './exchange.mjs'
import { projectPath } from './profile.mjs'
import { decodeSnapshot, recordedSnapshot } from './recording.mjs'

const read = path => JSON.parse(readFileSync(path, 'utf8'))
const save = (path, data) => writeFileSync(path, sortedStringify(data), {flag:'wx', mode:0o600})
const hash = data => createHash('sha256').update(sortedStringify(data)).digest('hex')

function recordChild(profile, file, pattern) {
  const dir = projectPath(profile, profile.snapshots)
  const path = projectPath(profile, file)
  if (dirname(path) !== dir || !pattern.test(relative(dir, path))) throw Error('Expected a run record under ' + profile.snapshots)
  return path
}

// A completed push records only variables in the canonical allowlist, even though its
// after.json contains every local variable. A look-alike from the same collection fails here.
export function ownershipWitness(profile, fileKey, baseline, id) {
  const dir = recordChild(profile, baseline, /^(push|sync)-[\w-]+$/)
  if (existsSync(join(dir, 'failure.json'))) throw Error('Baseline push recorded a failure')
  const plan = read(join(dir, 'plan.json'))
  const after = decodeSnapshot(read(join(dir, 'after.json')), fileKey)
  if (plan.fileKey !== fileKey || read(join(dir, 'result.json')).fileKey !== fileKey) throw Error('Baseline file key differs')
  const target = after.variables.find(v => v.id === id)
  const group = target && after.collections.find(c => c.id === target.variableCollectionId)
  const roles = Object.entries(profile.figma.collections).filter(([,name]) => name === group?.name).map(([role]) => role)
  if (!group || !roles.length || after.collections.filter(c => c.name === group.name).length !== 1 ||
      after.variables.filter(v => v.variableCollectionId === group.id && v.name === target.name).length !== 1) {
    throw Error('Variable is outside a unique managed collection in the baseline')
  }
  const owned = plan.variables.filter(v => v.collection === group.name && v.name === target.name)
  if (!owned.length || owned.some(v => (v.id && v.id !== id) || (v.collectionId && v.collectionId !== group.id) ||
      v.resolvedType !== target.resolvedType)) throw Error('Push baseline does not prove ownership of ' + id)
  const modeIds = roles.map(role => {
    const mode = profile.figma.modes?.[role]
    const matches = group.modes.filter(m => mode ? m.name === mode : group.modes.length === 1 && m.modeId === group.defaultModeId)
    if (matches.length !== 1) throw Error('Ambiguous or changed mode in baseline ' + group.name)
    return matches[0].modeId
  })
  const witnessedModes = new Set(owned.map(v => v.modeId ?? group.defaultModeId))
  if (modeIds.some(modeId => !witnessedModes.has(modeId))) throw Error('Push baseline does not own every configured mode of ' + id)
  return {fileKey, id, collection:group.name, collectionId:group.id, oldName:target.name, resolvedType:target.resolvedType, modeIds}
}

export function componentUsage(profile, request, componentProfiles = defaultComponents(profile)) {
  const blockers = []
  const components = []
  for (const file of componentProfiles) {
    const config = loadComponentProfile(profile.projectRoot, file)
    const state = config.appearance ? readAppearance(config) : {}
    components.push({file, config:read(projectPath(profile, file)), state})
    for (const field of ['colorVariables', 'dimensionVariables', 'numberVariables']) {
      if (Object.hasOwn(config.appearance?.[field]?.[request.collection] ?? {}, request.oldName)) {
        blockers.push(file + ': appearance.' + field + ' still maps ' + request.collection + '/' + request.oldName)
      }
    }
    const models = applyBindingOverrides(config.components.flatMap(expandVariants), state)
    for (const model of models) {
      for (const [field, [collection,name]] of Object.entries(model.bindings)) {
        if (collection === request.collection && name === request.oldName) blockers.push(file + ': ' + model.key + '.' + field + ' still uses ' + name)
      }
    }
  }
  return {components, blockers}
}

function consumerState(profile, request, componentProfiles) {
  const docs = readCanonical(profile)
  const {components, blockers} = componentUsage(profile, request, componentProfiles)
  const {projectRoot, ...config} = profile
  return {docs, blockers, sourceHash:hash({config, docs, components})}
}

function desiredState(profile, snapshot, docs, request, blockers) {
  try {
    compileTokens(profile, docs)
    const plan = createPlan(profile, snapshot, docs)
    const inGroup = plan.variables.filter(v => v.collection === request.collection)
    if (inGroup.some(v => v.name === request.oldName)) blockers.push('Canonical source still owns the original Figma name: ' + request.oldName)
    if (request.newName) {
      const renamed = inGroup.filter(v => v.name === request.newName)
      if (!renamed.length || renamed.some(v => v.resolvedType !== request.resolvedType)) {
        blockers.push('Prepare a canonical token of the same type with Figma name ' + request.newName)
      }
    }
  } catch (error) { blockers.push('Canonical state: ' + error.message) }
}

function defaultComponents(profile) {
  return existsSync(projectPath(profile, 'figma-components.json')) ? ['figma-components.json'] : []
}

export async function planLifecycle(profile, bridge, {fileKey, baseline, id, newName, componentProfiles = defaultComponents(profile)}) {
  const request = ownershipWitness(profile, fileKey, baseline, id)
  if (newName !== undefined) {
    if (typeof newName !== 'string' || !newName.trim() || newName !== newName.trim() || newName === request.oldName) throw Error('Expected a different, nonempty Figma name')
    request.newName = newName
  }
  const {docs, blockers, sourceHash} = consumerState(profile, request, componentProfiles)
  const before = await bridge.snapshot()
  if (before.fileKey !== request.fileKey) throw Error('Unexpected lifecycle snapshot file')
  desiredState(profile, before, docs, request, blockers)
  let projection
  try {
    // Project the pre-migration snapshot using the earlier ownership names. The desired
    // source may already reuse a canonical path under its new Figma name.
    const oldDocs = read(join(projectPath(profile, baseline), 'before.dtcg.json'))
    projection = fromSnapshot(profile, before, oldDocs).docs
  }
  catch (error) { blockers.push('Snapshot projection: ' + error.message) }
  const review = await bridge.lifecycle(request)
  if (review.target?.name !== request.oldName) blockers.push('Original name or ID differs from the ownership baseline')
  blockers.push(...review.blockers)
  const dir = mkdtempSync(join(projectPath(profile, profile.snapshots), 'lifecycle-plan-'))
  const record = relative(profile.projectRoot, dir)
  const plan = {version:1, action:newName ? 'rename' : 'delete', baseline, componentProfiles, request, sourceHash, review, blockers}
  save(join(dir, 'before.json'), recordedSnapshot(before))
  if (projection) save(join(dir, 'before.dtcg.json'), projection)
  save(join(dir, 'plan.json'), plan)
  return {status:blockers.length ? 'blocked' : 'ready', plan:record + '/plan.json', ...plan}
}

function applied(request, before, current) {
  if (current.blockers.length || before.collectionId !== current.collectionId) return false
  if (!request.newName) return current.target === null
  return current.target?.name === request.newName &&
    isDeepStrictEqual({...current, target:{...current.target, name:request.oldName}}, before)
}

export async function applyLifecycle(profile, bridge, {fileKey, planFile}) {
  const dir = recordChild(profile, dirname(planFile), /^lifecycle-plan-[\w-]+$/)
  if (projectPath(profile, planFile) !== join(dir, 'plan.json')) throw Error('Expected lifecycle plan.json')
  const plan = read(join(dir, 'plan.json'))
  if (plan.version !== 1 || plan.request?.fileKey !== fileKey || !Array.isArray(plan.blockers) ||
      plan.blockers.length || plan.review?.target?.id !== plan.request.id ||
      plan.review?.target?.name !== plan.request.oldName || plan.review?.blockers?.length) throw Error('Expected a ready plan for this file')
  const {newName, ...identity} = plan.request
  const witness = ownershipWitness(profile, fileKey, plan.baseline, identity.id)
  if (!isDeepStrictEqual(identity, witness) || (newName !== undefined && (!newName?.trim() || newName === identity.oldName))) {
    throw Error('Lifecycle plan disagrees with managed baseline')
  }
  // Share the public token sync lock. Two applies of the same record cannot interleave.
  const lock = join(projectPath(profile, profile.snapshots), '.active')
  writeFileSync(lock, JSON.stringify({action:'lifecycle', pid:process.pid}), {flag:'wx', mode:0o600})
  try {
    const checkSource = () => {
      const source = consumerState(profile, plan.request, plan.componentProfiles)
      if (source.sourceHash !== plan.sourceHash || source.blockers.length) throw Error('Consumer changed since review. Plan again.')
      return source.docs
    }
    const docs = checkSource()
    const before = await bridge.snapshot()
    const blockers = []
    desiredState(profile, before, docs, plan.request, blockers)
    if (blockers.length) throw Error(blockers.join('\n'))
    const current = await bridge.lifecycle(plan.request)
    const done = applied(plan.request, plan.review, current)
    if (!done && !isDeepStrictEqual(current, plan.review)) throw Error('Figma target or references changed after review. Plan again.')
    checkSource()
    if (!done) {
      await bridge.lifecycle(plan.request, plan.review)
      const after = await bridge.lifecycle(plan.request)
      if (!applied(plan.request, plan.review, after)) throw Error('Lifecycle read-back did not match the requested change')
    }
    checkSource()
    build(profile)
    const result = {status:done ? 'already-applied' : 'applied', fileKey, id:identity.id, action:newName ? 'rename' : 'delete'}
    if (!existsSync(join(dir,'result.json'))) save(join(dir,'result.json'), result)
    return result
  } finally { unlinkSync(lock) }
}
