import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { build, compileTokens, readCanonical, sortedStringify } from './compiler.mjs'
import { canonicalNames, projectPath } from './profile.mjs'
import { writeProjectFiles } from './files.mjs'
import { createPlan, fromSnapshot, tokenChanges, verifyReadback } from './exchange.mjs'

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

function pull(profile, directory, source, projection) {
  const { docs, skippedStyles } = projection
  const compiled = compileTokens(profile, docs)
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

async function perform(action, profile, bridge, directory) {
  const source = readCanonical(profile)
  compileTokens(profile, source)
  const before = await bridge.snapshot()
  save(directory, 'before.json', before)
  const projection = fromSnapshot(profile, before, source)
  save(directory, 'before.dtcg.json', projection.docs)
  if (action === 'pull') return pull(profile, directory, source, projection)

  const plan = createPlan(profile, before, source)
  save(directory, 'plan.json', plan)
  const summary = { fileKey: before.fileKey, fileName: before.fileName,
    variables: plan.variables.length, styles: plan.styles.length, cssOnly: plan.skipped }
  if (action === 'plan') return summary

  checkSource(profile, source)
  build(profile)
  const latest = await bridge.snapshot()
  checkSource(profile, source)
  if (!isDeepStrictEqual(latest, before)) throw Error('The Figma snapshot changed during planning. Run plan again.')
  const result = await bridge.apply(plan, before)
  save(directory, 'result.json', result)
  const after = await bridge.snapshot()
  save(directory, 'after.json', after)
  verifyReadback(profile, after, source, plan)
  return { ...summary, result }
}

export async function syncProject(action, profile, bridge) {
  if (!['plan', 'pull', 'push'].includes(action)) throw Error('Unknown sync action: ' + action)
  if (!bridge.status.connected) throw Error(bridge.status.reason || 'Desktop Bridge is disconnected')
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
    return { record, ...await perform(action, profile, bridge, directory) }
  } catch (error) {
    if (directory) save(directory, 'failure.json', { action, error: error.message })
    throw error
  } finally {
    if (editing) unlinkSync(lock)
  }
}
