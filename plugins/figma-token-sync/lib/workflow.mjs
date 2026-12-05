import { decodeSnapshot, recordedSnapshot } from './recording.mjs'
import { preference } from './preference.mjs'
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { build, compileTokens, readCanonical, sortedStringify } from './compiler.mjs'
import { canonicalNames, projectPath } from './profile.mjs'
import { writeProjectFiles } from './files.mjs'
import { createPlan, fromSnapshot, inspectResources, planWithLibraryStyles, refreshStyleFallbacks, tokenChanges, verifyReadback } from './exchange.mjs'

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

async function perform(action, profile, bridge, directory, side) {
  const source = readCanonical(profile)
  compileTokens(profile, source)
  const before = await bridge.snapshot()
  save(directory, 'before.json', recordedSnapshot(before))
  const projection = fromSnapshot(profile, before, source)
  save(directory, 'before.dtcg.json', projection.docs)
  if (action === 'pull') return pull(profile, directory, source, projection)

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
  if (action === 'plan') return summary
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
      const changes = pull(profile, directory, source, projection)
      let remaining
      try { verifyReadback(profile, before, projection.docs) }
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

export async function syncProject(action, profile, bridge, override) {
  if (!['plan', 'pull', 'push', 'sync'].includes(action)) throw Error('Unknown sync action: ' + action)
  if (!bridge.status.connected) throw Error(bridge.status.reason || 'Desktop Bridge is disconnected')
  return withRecord(action, profile, directory => perform(action, profile, bridge, directory, preference(override, profile.preference)))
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
