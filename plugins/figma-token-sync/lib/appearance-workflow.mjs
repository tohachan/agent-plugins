import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { projectPath } from './profile.mjs'
import { writeProjectFiles } from './files.mjs'
import { applyBindingOverrides, importAppearance, readAppearance, renderAppearance } from './appearance.mjs'
import { syncComponents } from './component-workflow.mjs'
import { preference } from './preference.mjs'

const content = path => existsSync(path) ? readFileSync(path, 'utf8') : null

export async function reconcileAppearance(bridge, action, profile, models, capture, override) {
  const side = action === 'pull' ? 'figma' : preference(override, profile.preference)
  const read = current => syncComponents(bridge, 'compare', profile.namespace, current)
  const previous = profile.appearance ? readAppearance(profile) : {}
  const beforeModels = applyBindingOverrides(models, previous)
  if (action === 'push' || (action === 'sync' && side === 'code')) {
    return syncComponents(bridge, 'push', profile.namespace, beforeModels)
  }
  const before = await read(beforeModels)
  if (action === 'compare' || before.status === 'equal') return before
  if (side === 'decision') return { ...before, status: 'decision', preference: side }
  if (before.status === 'conflict' || !profile.appearance) return {
    ...before, status: 'conflict', preference: side,
    reason: before.status === 'conflict' ? 'Resolve ownership, structure or token conflicts first' : 'Configure appearance paths and build command to import Figma changes',
  }
  const { state, unresolved } = importAppearance(before, beforeModels, previous, profile.appearance.colorVariables, profile.appearance.dimensionVariables, profile.appearance.numberVariables)
  if (unresolved.length) return { ...before, preference: side, status: 'conflict', unresolved }
  const { css, state: stateFile, build } = profile.appearance
  const statePath = projectPath(profile, stateFile), cssPath = projectPath(profile, css)
  const generated = renderAppearance(models, state)
  const lock = statePath + '.sync-lock'
  mkdirSync(dirname(statePath), { recursive: true })
  writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 })
  try {
    const original = [[stateFile, content(statePath)], [css, content(cssPath)]]
    const oldCSS = renderAppearance(models, previous)
    if (!isDeepStrictEqual(readAppearance(profile), previous) ||
        (original[1][1] !== null && original[1][1] !== oldCSS)) {
      throw Error('Appearance inputs changed. Regenerate CSS from the reviewed appearance state before syncing.')
    }
    if ((await read(beforeModels)).baseline !== before.baseline) throw Error('Figma changed during import. Retry sync.')
    const outputs = [[stateFile, JSON.stringify(state, null, 2) + '\n'], [css, generated]]
    writeProjectFiles(profile, outputs)
    const rebuild = () => execFileSync(build[0], build.slice(1), { cwd: profile.projectRoot, stdio: ['ignore', 2, 2] })
    let after
    try {
      rebuild()
      after = await read(applyBindingOverrides(await capture(), state))
      if (after.status === 'equal') return { ...after, preference: side, imported: outputs.map(([file]) => file), before }
    } catch (error) { after = { error: error.message } }
    if (outputs.some(([file, value]) => content(projectPath(profile, file)) !== value)) {
      throw Error('Concurrent edit after import. Inspect appearance state and CSS before retrying.')
    }
    writeProjectFiles(profile, original.filter(([, value]) => value !== null))
    for (const [file, value] of original) if (value === null) unlinkSync(projectPath(profile, file))
    rebuild()
    return { ...before, status: 'conflict', preference: side, after, reason: 'Imported appearance did not verify. Restored previous files.' }
  } finally { unlinkSync(lock) }
}
