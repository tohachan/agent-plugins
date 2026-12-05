import { decodeSnapshot, recordedSnapshot } from './recording.mjs'
import { commonState, compareBase, comparePolicy, deletionReview, isAgreed, pullReceipt, readBase, recordPendingPull, reviewedRemoval, writeBase } from './three-way.mjs'
import { preference } from './preference.mjs'
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { build, compileTokens, readCanonical, sortedStringify } from './compiler.mjs'
import { canonicalNames, projectPath } from './profile.mjs'
import { writeProjectFiles } from './files.mjs'
import { verifySampleRefresh, createPlan, fromSnapshot, inspectResources, pendingSamplePlan, planWithLibraryStyles, refreshStyleFallbacks, tokenChanges, verifyReadback } from './exchange.mjs'

function save(directory, name, value) {
  writeFileSync(join(directory, name), sortedStringify(value), { flag: 'wx', mode: 0o600 })
}

function checkSource(profile, source) {
  if (!isDeepStrictEqual(readCanonical(profile), source)) {
    throw Error('Canonical tokens changed during sync. Reconcile the edits and retry.')
  }
}

function runChecks(profile) {
  for (const [command, ...args] of profile.checks) {
    execFileSync(command, args, { cwd: profile.projectRoot, stdio: ['ignore', 2, 2] })
  }
}

function codeOnlyItems(plan) {
  const names = [
    ...plan.variables.filter(item => !item.id).map(item => item.collection + '/' + item.name),
    ...plan.styles.filter(item => !item.id).map(item => item.kind + '/' + item.name),
  ]
  return [...new Set(names)].sort()
}

function pull(profile, directory, source, projection, compiled = compileTokens(profile, projection.docs)) {
  const { docs, skippedStyles } = projection
  const changed = canonicalNames.filter(name => !isDeepStrictEqual(docs[name], source[name]))
  const changes = { changed, ...tokenChanges(source, docs), skippedStyles }
  save(directory, 'changes.json', changes)
  const original = join(directory, 'original')
  mkdirSync(original, { mode: 0o700 })
  const entries = []
  for (const role of changed) {
    const backup = join(original, role + '.json')
    copyFileSync(projectPath(profile, profile.files[role]), backup)
    chmodSync(backup, 0o600)
    entries.push([profile.files[role], sortedStringify(docs[role])])
  }
  for (const [type, path] of Object.entries(profile.outputs)) entries.push([path, compiled[type]])
  checkSource(profile, source)
  writeProjectFiles(profile, entries)
  runChecks(profile)
  return changes
}

async function perform(action, profile, bridge, directory, side, options, tracked) {
  const source = readCanonical(profile)
  compileTokens(profile, source)
  const before = await bridge.snapshot()
  save(directory, 'before.json', recordedSnapshot(before))
  const projection = fromSnapshot(profile, before, source)
  save(directory, 'before.dtcg.json', projection.docs)
  const base = readBase(profile,before.fileKey)
  tracked.active = Boolean(base)
  let threeWay
  if (base || action === 'baseline' || action === 'accept-deletions') {
    const state = commonState(profile,before,source,projection)
    const agreed = isAgreed(profile,before,source,projection,state)
    // A successful read-only import can leave precisely its materialized sample updates
    // pending. Any later local or native edit invalidates this continuation.
    const pending = base?.pendingPull && isDeepStrictEqual(base.pendingPull,pullReceipt(source,before))
    if (base) {
      threeWay = deletionReview(profile,compareBase(base,state),before,source,state,options.componentProfiles)
      if (pending) threeWay.pendingSampleRefresh = pendingSamplePlan(profile,before,source).styles.map(({id,kind,name}) => ({id,kind,name}))
      save(directory,'three-way.json',threeWay)
    }
    const policy = pending ? 'figma' : base ? comparePolicy(threeWay,agreed) : 'default'
    if (action === 'baseline') {
      if (!agreed || policy === 'conflict') throw Error('Establish the common baseline from matching managed tokens and stable identities. Review the plan and reconcile first.')
      if (!isDeepStrictEqual(await bridge.snapshot(),before)) throw Error('Figma changed while establishing the baseline')
      checkSource(profile,source)
      writeBase(profile,before,state)
      return {status:'baselined',fileKey:before.fileKey,resources:Object.keys(state.rows).length}
    }
    if (action === 'accept-deletions') {
      if (!base) throw Error('A common baseline and a reviewed deletion plan are required')
      const {docs,removed} = reviewedRemoval(profile,options.review,threeWay,state,source)
      const compiled = compileTokens(profile,docs)
      if (!isDeepStrictEqual(await bridge.snapshot(),before)) throw Error('Figma changed after the reviewed deletion plan')
      const changes = pull(profile,directory,source,{docs,skippedStyles:[]},compiled)
      return {...changes,removed,status:'applied',fileKey:before.fileKey}
    }
    if (action !== 'plan') {
      if (policy === 'conflict' || policy === 'decision' || (policy === 'code' && action === 'pull') ||
          (policy === 'figma' && action === 'push') ||
          (action === 'sync' && options.explicitSide && ['code','figma'].includes(policy) &&
            options.explicitSide !== 'decision' && options.explicitSide !== policy)) {
        return {fileKey:before.fileKey,status:policy === 'conflict' ? 'conflict' : 'decision',threeWay}
      }
      if (action === 'sync' && side !== 'decision' && (policy === 'code' || policy === 'figma')) side = policy
    }
  }
  if (action === 'pull') {
    const changes = pull(profile, directory, source, projection)
    if (base && profile.figma.sampleNamespace) tracked.pull = pullReceipt(projection.docs,before)
    return changes
  }

  let plan
  let pushError
  try { plan = createPlan(profile, before, source) }
  catch (error) {
    if (action !== 'sync' || side === 'code') throw error
    pushError = error.message
  }
  if (plan) save(directory, 'plan.json', plan)
  else save(directory, 'plan-error.json', { error: pushError })
  const { codeOnly, ...counts } = plan
    ? { variables: plan.variables.length, styles: plan.styles.length, cssOnly: plan.skipped, codeOnly: codeOnlyItems(plan) }
    : inspectResources(profile, before, source)
  const summary = { fileKey: before.fileKey, fileName: before.fileName, ...counts }
  if (action === 'plan') return { ...summary, ...(threeWay && {threeWay}) }
  if (action === 'sync') {
    const incoming = tokenChanges(source, projection.docs)
    const report = { ...summary, preference: side, incoming, codeOnly }
    let mismatch = pushError
    let staleOutput
    if (!mismatch) {
      try { verifyReadback(profile, before, source) }
      catch (error) { mismatch = error.message }
    }
    try { build(profile, true) }
    catch (error) { staleOutput = error.message }
    const incomingChanges = Boolean(incoming.added.length || incoming.updated.length)
    if (!mismatch && !incomingChanges && !staleOutput) return { ...report, status: 'equal' }
    if (side === 'decision') return { ...report, status: 'decision', mismatch, staleOutput }
    if (!mismatch && !incomingChanges) {
      build(profile)
      runChecks(profile)
      return { ...report, status: 'rebuilt', staleOutput }
    }
    if (side === 'figma') {
      if (!isDeepStrictEqual(await bridge.snapshot(), before)) throw Error('Figma changed before import. Retry sync.')
      let current = before, incoming = projection
      const refresh = pendingSamplePlan(profile, before, projection.docs)
      if (refresh.styles.length) {
        compileTokens(profile, projection.docs)
        save(directory, 'sample-refresh-plan.json', refresh)
        checkSource(profile, source)
        await bridge.apply(refresh, before)
        current = await bridge.snapshot()
        save(directory, 'after.json', recordedSnapshot(current))
        verifySampleRefresh(before, current, refresh)
        incoming = fromSnapshot(profile, current, projection.docs)
      }
      const changes = pull(profile, directory, source, incoming)
      let remaining
      try { verifyReadback(profile, current, incoming.docs) }
      catch (error) { remaining = error.message }
      return { ...report, ...changes, remaining, status: codeOnly.length ? 'code-only' : remaining ? 'conflict' : 'imported' }
    }
    summary.preference = side
    summary.figmaOnly = incoming.added
  }

  checkSource(profile, source)
  build(profile)
  const latest = await bridge.snapshot()
  checkSource(profile, source)
  if (!isDeepStrictEqual(latest, before)) throw Error('The Figma snapshot changed during planning. Run plan again.')
  let plannedDocs = source
  if (plan.styles.length && plan.variables.some(v => v.value?.external)) {
    const rows = await bridge.libraryStyleInputs(plan, before)
    const prepared = planWithLibraryStyles(profile, before, source, rows)
    plannedDocs = prepared.docs
    plan = prepared.plan
    compileTokens(profile, plannedDocs)
    save(directory, 'style-input-plan.json', plan)
    checkSource(profile, source)
  }
  const result = await bridge.apply(plan, before)
  save(directory, 'result.json', result)
  const after = await bridge.snapshot()
  save(directory, 'after.json', recordedSnapshot(after))
  verifyReadback(profile, after, plannedDocs, plan)
  const refreshed = refreshStyleFallbacks(profile, source, after)
  if (plannedDocs !== source) verifyReadback(profile, after, refreshed, plan)
  const changed = canonicalNames.filter(role => !isDeepStrictEqual(refreshed[role], source[role]))
  if (changed.length) {
    const compiled = compileTokens(profile, refreshed)
    const entries = changed.map(role => [profile.files[role], sortedStringify(refreshed[role])])
    for (const [type, path] of Object.entries(profile.outputs)) entries.push([path, compiled[type]])
    checkSource(profile, source)
    writeProjectFiles(profile, entries)
    const styles = changed.filter(role => role === 'typography' || role === 'effects')
    if (styles.length) summary.refreshedStyleFallbacks = styles
    const aliases = changed.filter(role => !styles.includes(role))
    if (aliases.length) summary.refreshedLibraryFallbacks = aliases
  }
  return { ...summary, result, ...(action === 'sync' ? {status: summary.figmaOnly.length ? 'figma-only' : 'applied'} : {}) }
}

export async function syncProject(action, profile, bridge, override, options = {}) {
  if (!['plan', 'pull', 'push', 'sync', 'baseline', 'accept-deletions'].includes(action)) throw Error('Unknown sync action: ' + action)
  if (!bridge.status.connected) throw Error(bridge.status.reason || 'Desktop Bridge is disconnected')
  return withRecord(action, profile, async directory => {
    const tracked = {active:false}
    const result = await perform(action, profile, bridge, directory, preference(override, profile.preference), {...options,explicitSide:override}, tracked)
    if (!tracked.active || ['plan','baseline'].includes(action) || ['decision','conflict'].includes(result.status)) return result
    // Only an independently observed agreement advances the next comparison's ancestor.
    const source = readCanonical(profile)
    const snapshot = await bridge.snapshot()
    const base = readBase(profile,snapshot.fileKey)
    const projection = fromSnapshot(profile,snapshot,source)
    const state = commonState(profile,snapshot,source,projection)
    if (isAgreed(profile,snapshot,source,projection,state) && comparePolicy(compareBase(base,state),true) === 'equal') {
      checkSource(profile,source)
      writeBase(profile,snapshot,state)
    } else if (tracked.pull && isDeepStrictEqual(tracked.pull,pullReceipt(source,snapshot))) {
      const refresh = pendingSamplePlan(profile,snapshot,source)
      const edits = new Map(refresh.styles.map(edit => [edit.id,edit.value]))
      if (edits.size) {
        const refreshed = {...snapshot,samples:snapshot.samples.map(row =>
          edits.has(row.id) ? {...row,value:edits.get(row.id)} : row)}
        // All other native values and all canonical paths must already match.
        if (isAgreed(profile,refreshed,source,projection,state)) {
          checkSource(profile,source)
          recordPendingPull(profile,base,tracked.pull)
        }
      }
    }
    return result
  })
}

async function withRecord(action, profile, operation) {
  const path = projectPath(profile, profile.snapshots)
  mkdirSync(path, { recursive: true, mode: 0o700 })
  const lock = join(path, '.active')
  const editing = action !== 'plan'
  if (editing) {
    try {
      writeFileSync(lock, JSON.stringify({ action, pid: process.pid }), { flag: 'wx', mode: 0o600 })
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      throw Error('Another sync holds ' + lock + '. Check its recorded process before retrying.')
    }
  }
  let directory
  try {
    directory = mkdtempSync(join(path, action + '-'))
    const record = relative(profile.projectRoot, directory)
    console.error('Sync record: ' + directory)
    return { record, ...await operation(directory) }
  } catch (error) {
    if (directory) save(directory, 'failure.json', { action, error: error.message })
    throw error
  } finally {
    if (editing) unlinkSync(lock)
  }
}

export async function replaySnapshot(action, profile, record, expectedKey) {
  const snapshot = decodeSnapshot(record, expectedKey)
  const source = readCanonical(profile)
  compileTokens(profile, source)
  const projection = fromSnapshot(profile, snapshot, source)
  const compiled = compileTokens(profile, projection.docs)
  const file = { fileKey: snapshot.fileKey, fileName: snapshot.fileName }
  if (action === 'import') {
    return withRecord('replay-import', profile, directory => {
      if (readBase(profile,snapshot.fileKey)) throw Error('Tracked projects require a live pull before modifying canonical tokens. Use replay diff or check offline.')
      save(directory, 'before.json', recordedSnapshot(snapshot))
      save(directory, 'before.dtcg.json', projection.docs)
      return { ...file, ...pull(profile, directory, source, projection, compiled) }
    })
  }
  if (action !== 'check' && action !== 'diff') throw Error('Unknown replay action: ' + action)
  const changes = tokenChanges(source, projection.docs)
  const { codeOnly } = inspectResources(profile, snapshot, source)
  const staleOutputs = []
  if (action === 'check') {
    for (const [kind, path] of Object.entries(profile.outputs)) {
      try {
        if (readFileSync(projectPath(profile, path), 'utf8') === compiled[kind]) continue
      } catch (error) { if (error.code !== 'ENOENT') throw error }
      staleOutputs.push(path)
    }
  }
  const drift = changes.added.length || changes.updated.length || codeOnly.length || staleOutputs.length
  return { ...file, ...changes, codeOnly, skippedStyles: projection.skippedStyles.sort(),
    ...(action === 'check' && { staleOutputs }), status: drift ? 'drift' : 'equal' }
}
