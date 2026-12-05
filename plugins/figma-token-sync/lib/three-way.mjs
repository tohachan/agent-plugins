import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { compileTokens, sortedStringify } from './compiler.mjs'
import { createPlan, tokenChanges, verifyReadback } from './exchange.mjs'
import { writeProjectFiles } from './files.mjs'
import { componentUsage } from './lifecycle.mjs'
import { projectPath } from './profile.mjs'

const digest = value => createHash('sha256').update(sortedStringify(value)).digest('hex')
const key = (kind, scope, name) => JSON.stringify([kind, scope, name])
const baselinePath = profile => join(profile.snapshots, 'common-base.json')

export function readBase(profile, fileKey) {
  let base
  try { base = JSON.parse(readFileSync(projectPath(profile, baselinePath(profile)), 'utf8')) }
  catch (error) { if (error.code === 'ENOENT') return null; throw error }
  if (base.version !== 1 || base.fileKey !== fileKey) throw Error('Common baseline belongs to a different Figma file or version. Use separate snapshot directories.')
  if (base.mapping !== digest({files:profile.files,figma:profile.figma})) throw Error('Profile mapping differs from the common baseline. Review it before establishing a new baseline in a separate snapshot directory.')
  return base
}

function tokenPaths(profile, docs, managed) {
  const resources = new Map()
  function walk(role, group, path, type) {
    for (const [part, entry] of Object.entries(group)) {
      if (part.startsWith('$')) continue
      const parts = [...path,part]
      const inherited = entry.$type ?? group.$type ?? type
      if (!Object.hasOwn(entry,'$value')) { walk(role, entry, parts, inherited); continue }
      const dotPath = parts.join('.')
      const name = entry.$extensions?.[profile.figma.figmaExtension]?.name ?? parts.join('/')
      const kind = role === 'typography' ? 'typography' : role === 'effects' ? 'shadow' : 'variable'
      let id = key(kind, profile.figma.collections[role] ?? '', name)
      if (role === 'primitives' && ['gradient','border'].includes(inherited)) id = key(inherited, '', dotPath)
      if (!managed.has(id)) continue
      if (!resources.has(id)) resources.set(id, [])
      resources.get(id).push({role,parts,token:{...entry,$type:inherited}})
    }
  }
  for (const [role,group] of Object.entries(docs)) walk(role,group,[],undefined)
  return resources
}

function planKeys(plan) {
  return new Set([
    ...plan.variables.map(v => key('variable',v.collection,v.name)),
    ...plan.styles.map(s => key(s.kind,'',s.name)),
  ])
}

export function commonState(profile, snapshot, docs, projection) {
  const plan = createPlan(profile, snapshot, docs)
  const projected = createPlan(profile, snapshot, projection.docs)
  const paths = tokenPaths(profile, docs, planKeys(plan))
  const raw = new Map([...snapshot.variables,...snapshot.textStyles,...snapshot.effectStyles,...(snapshot.samples ?? [])].map(row => [row.id,row]))
  const figma = new Map()
  function add(k,id) {
    if (id) {
      const value = raw.get(id)
      if (!value) throw Error('Missing native resource in snapshot: ' + id)
      figma.set(k,{id,hash:digest(value)})
    }
  }
  for (const v of projected.variables) add(key('variable',v.collection,v.name),v.id)
  for (const s of projected.styles) add(key(s.kind,'',s.name),s.id)
  const rows = {}
  for (const k of [...new Set([...paths.keys(),...figma.keys()])].sort()) {
    const group = paths.get(k)
    // Canonical insertion order is editorial. Compare group members by role and path.
    if (group) group.sort((a,b) => JSON.stringify([a.role,...a.parts]).localeCompare(JSON.stringify([b.role,...b.parts])))
    rows[k] = {code:group ? digest(group) : null,figma:figma.get(k) ?? null,
      sources:(group ?? []).map(x => x.role + '/' + x.parts.join('.'))}
  }
  return {rows,paths,raw}
}

export function compareBase(base, state) {
  const changes = []
  const keys = new Set([...Object.keys(base.rows),...Object.keys(state.rows)])
  for (const k of [...keys].sort()) {
    const old = base.rows[k]
    const {code,figma} = state.rows[k] ?? {}
    const [kind,collection,name] = JSON.parse(k)
    let change
    if (!old) change = code && figma ? 'added-both' : code ? 'added-code' : 'added-figma'
    else if ((!figma && state.raw.has(old.figma.id)) || (figma && figma.id !== old.figma.id)) change = 'identity-conflict'
    else if (!code && !figma) change = 'deleted-both'
    else if (!code) change = figma.hash === old.figma.hash ? 'deleted-code' : 'delete-edit-conflict'
    else if (!figma) change = code === old.code ? 'deleted-figma' : 'delete-edit-conflict'
    else {
      const editedCode = code !== old.code
      const editedFigma = figma.hash !== old.figma.hash
      if (editedCode || editedFigma) change = editedCode && editedFigma ? 'edited-both' : editedCode ? 'edited-code' : 'edited-figma'
    }
    if (change) changes.push({kind,collection,name,id:figma?.id ?? old?.figma?.id ?? null,change,
      sources:code ? state.rows[k].sources : old?.sources ?? []})
  }
  return {fileKey:base.fileKey,base:digest(base),changes}
}

export function isAgreed(profile,snapshot,source,projection,state) {
  if (Object.values(state.rows).some(row=>!row.code || !row.figma)) return false
  const diff = tokenChanges(source,projection.docs)
  if (diff.added.length || diff.updated.length) return false
  try { verifyReadback(profile,snapshot,source); return true }
  catch { return false }
}

export function pullReceipt(source,snapshot) {
  return {sourceHash:digest(source),figmaHash:digest(snapshot)}
}

export function recordPendingPull(profile,base,receipt) {
  writeProjectFiles(profile,[[baselinePath(profile),sortedStringify({...base,pendingPull:receipt})]])
}

export function writeBase(profile,snapshot,state) {
  const base = {version:1,fileKey:snapshot.fileKey,mapping:digest({files:profile.files,figma:profile.figma}),rows:state.rows}
  writeProjectFiles(profile,[[baselinePath(profile),sortedStringify(base)]])
}

export function comparePolicy(report, agreed) {
  const changes = report.changes.map(c=>c.change)
  if (changes.includes('identity-conflict')) return 'conflict'
  if (agreed) return 'equal'
  if (changes.some(c=>['delete-edit-conflict','edited-both','added-both'].includes(c))) return 'conflict'
  if (changes.some(c=>['deleted-code','deleted-figma'].includes(c))) return 'decision'
  const code = changes.some(c=>['added-code','edited-code'].includes(c))
  const figma = changes.some(c=>['added-figma','edited-figma'].includes(c))
  if (code && figma) return 'decision'
  return code ? 'code' : figma ? 'figma' : 'default'
}

export function deletionReview(profile,report,snapshot,source,state,componentProfiles) {
  const blockers = []
  const deletions = report.changes.filter(c => c.change === 'deleted-figma')
  for (const item of deletions) {
    if (item.kind !== 'variable') continue
    const usage = componentUsage(profile,{collection:item.collection,oldName:item.name},componentProfiles)
    blockers.push(...usage.blockers)
  }
  if (deletions.length) {
    try { compileTokens(profile, removeFromSource(source,state,deletions).docs) }
    catch (error) { blockers.push(error.message) }
  }
  return {...report,blockers,componentProfiles:componentProfiles ?? null,figmaHash:digest(snapshot),sourceHash:digest(source)}
}

export function reviewedRemoval(profile,review,report,state,source) {
  const path = projectPath(profile,review)
  const recordDir = dirname(path)
  const snapshotsDir = projectPath(profile,profile.snapshots)
  if (dirname(recordDir) !== snapshotsDir || !/^plan-[\w-]+$/.test(relative(snapshotsDir,recordDir)) ||
      path !== join(recordDir,'three-way.json')) throw Error('Expected a three-way.json from the live plan command')
  const previous = JSON.parse(readFileSync(path,'utf8'))
  if (!isDeepStrictEqual(report,previous)) throw Error('Reviewed Figma snapshot, canonical files or baseline changed. Generate a fresh plan.')
  if (report.blockers.length) throw Error('Deletion is blocked: ' + report.blockers.join(', '))
  if (!report.changes.some(c=>c.change==='deleted-figma') || report.changes.some(c=>!['deleted-figma','deleted-both'].includes(c.change))) {
    throw Error('Only a reviewed group of uncontested Figma deletions is eligible. Resolve other changes before applying.')
  }
  return removeFromSource(source,state,report.changes.filter(c=>c.change==='deleted-figma'))
}

function removeFromSource(source,state,deletions) {
  const docs = structuredClone(source)
  const removed = []
  for (const item of deletions) {
    for (const {role,parts} of state.paths.get(key(item.kind,item.collection,item.name))) {
      let parent=docs[role]
      for (const segment of parts.slice(0,-1)) parent=parent[segment]
      delete parent[parts.at(-1)]
      removed.push(role+'/'+parts.join('.'))
    }
  }
  return {docs,removed:removed.sort()}
}
