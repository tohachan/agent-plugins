import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { lifecycleCode } from '../lib/lifecycle-figma.mjs'
import { applyLifecycle, planLifecycle } from '../lib/lifecycle.mjs'
import { loadProfile } from '../lib/profile.mjs'
import { syncProject } from '../lib/workflow.mjs'

const runScript = Object.getPrototypeOf(async function () {}).constructor
const fileKey = 'disposable'
const id = 'VariableID:1:2'
const alias = {type:'VARIABLE_ALIAS', id}
const dimension = { $type:'dimension', $value:{value:20,unit:'px'}, $description:'Managed' }
const readJson = file => JSON.parse(readFileSync(file,'utf8'))
const write = (file,data) => writeFileSync(file, JSON.stringify(data))

// Snapshot/read-back and native mutations use the same mutable Figma objects.
// Only token(s) in the completed public push are eligible, even though its snapshot
// also records the foreign variable in the same collection.
async function setup(t) {
  const project = mkdtempSync(join(tmpdir(),'lifecycle-test-'))
  t.after(() => rmSync(project,{recursive:true,force:true}))
  cpSync(new URL('fixtures/minimal/',import.meta.url),project,{recursive:true})
  const profile = loadProfile(project)
  for (const file of Object.values(profile.files)) write(join(project,file),{})
  const source = join(project,profile.files.primitives)
  write(source,{space:dimension})
  const collection = {id:'g',name:'Scale',defaultModeId:'m',modes:[{modeId:'m',name:'Base'}]}
  const target = {id,key:'immutable',name:'space',resolvedType:'FLOAT',variableCollectionId:collection.id,
    valuesByMode:{m:20},scopes:['GAP'],description:'Managed',getPublishStatusAsync:async () => 'UNPUBLISHED'}
  const foreign = {...target,id:'foreign',key:'foreign-key',name:'foreign'}
  const variables = [target, foreign]
  target.remove = () => variables.splice(variables.indexOf(target),1)
  const nodes = []
  const page = {id:'page',type:'PAGE',name:'Page',findAll() { assert.equal(figma.skipInvisibleInstanceChildren,false); return nodes }}
  const figma = {
    fileKey, skipInvisibleInstanceChildren:true, root:{children:[page]}, loadAllPagesAsync:async () => {},
    variables:{getLocalVariableCollectionsAsync:async () => [collection],getLocalVariablesAsync:async () => variables},
    getLocalTextStylesAsync:async () => [],getLocalEffectStylesAsync:async () => [],
    getLocalPaintStylesAsync:async () => [],getLocalGridStylesAsync:async () => [],
  }
  const bridge = {
    status:{connected:true},
    snapshot:async () => JSON.parse(JSON.stringify({fileKey,fileName:'QA',collections:[collection],variables,textStyles:[],effectStyles:[]})),
    apply:async () => ({fileKey}),
    lifecycle:async (request,reviewed) => JSON.parse(JSON.stringify(await new runScript('figma',lifecycleCode(request,reviewed))(figma))),
  }
  const {record:baseline} = await syncProject('push',profile,bridge)
  const plan = options => planLifecycle(profile,bridge,{fileKey,baseline,id,...options})
  const apply = report => applyLifecycle(profile,bridge,{fileKey,planFile:report.plan})
  return {profile,source,collection,target,foreign,variables,figma,nodes,bridge,baseline,plan,apply}
}

test('code-first rename retains canonical aliases and Figma IDs including foreign bindings', async t => {
  const {profile,source,target,foreign,figma,nodes,plan,apply} = await setup(t)
  write(source,{space:{...dimension,$extensions:{[profile.figma.figmaExtension]:{name:'space/large'}}},
    gap:{$type:'dimension',$value:'{space}',$description:''}})
  foreign.valuesByMode.m = alias
  nodes.push({id:'component',name:'Button',type:'COMPONENT',boundVariables:{itemSpacing:alias}})
  const report = await plan({newName:'space/large'})
  assert.equal(report.status,'ready',report.blockers.join(', '))
  assert.equal(report.action,'rename')
  assert.equal(target.name,'space')
  assert.deepEqual(report.review.references.map(r => r.id).sort(),['component','foreign'])
  assert.equal((await apply(report)).status,'applied')
  assert.equal((await apply(report)).status,'already-applied')
  assert.equal(target.name,'space/large')
  assert.equal(target.id,alias.id)
  assert.equal(foreign.valuesByMode.m.id,id)
  assert.equal(nodes[0].boundVariables.itemSpacing.id,id)
  assert.equal(readJson(source).gap.$value,'{space}')
  assert.match(readFileSync(join(profile.projectRoot,profile.outputs.css),'utf8'),/--gap: var\(--space\)/)
  assert.equal(figma.skipInvisibleInstanceChildren,true)
})

test('deletion inspects styles, gradients, prototype actions and expressions, hidden instances and mixed text', async t => {
  const {source,target,figma,nodes,plan,apply} = await setup(t)
  write(source,{})
  figma.getLocalGridStylesAsync = async () => [{type:'GRID',id:'style',name:'Grid',
    layoutGrids:[{boundVariables:{gutterSize:alias}}]}]
  nodes.push({id:'proto',type:'FRAME',name:'Flow',reactions:[{actions:[{type:'SET_VARIABLE',variableId:id},
    {type:'CONDITIONAL',conditionalBlocks:[{condition:{type:'VARIABLE_ALIAS',value:alias}}]}]}]},
  {id:'icon',name:'Symbol',type:'INSTANCE',componentProperties:{width:{boundVariables:{value:alias}}}},
  {id:'text',name:'Mixed',type:'TEXT',getStyledTextSegments:() => [{start:0,end:3,boundVariables:{fontSize:alias}}]},
  {id:'gradient',name:'Gradient',type:'RECTANGLE',fills:[{gradientStops:[{boundVariables:{color:alias}}]}]})
  const report = await plan({})
  assert.deepEqual(report.review.references.map(r => r.id).sort(),['gradient','icon','proto','proto','style','text'])
  assert.equal(report.status,'blocked')
  await assert.rejects(apply(report),/ready plan/)
  assert.equal(target.name,'space')
})

test('a stale review, unproven ID, published delete, name collision, and unmanaged modes cannot mutate', async t => {
  const {source,target,foreign,collection,figma,plan,apply} = await setup(t)
  write(source,{})
  await assert.rejects(plan({id:foreign.id}),/prove ownership/)
  const collision = await plan({newName:foreign.name})
  assert.match(collision.blockers.join(' '),/occupies the destination/)
  const ready = await plan({})
  assert.equal(ready.status,'ready')
  target.valuesByMode.m++
  await assert.rejects(apply(ready),/changed after review/)
  target.getPublishStatusAsync = async () => 'CURRENT'
  assert.match((await plan({})).blockers.join(' '),/unpublished/)
  collection.modes.push({modeId:'spare',name:'spare'})
  assert.match((await plan({})).blockers.join(' '),/unmanaged mode/)
  assert.equal(figma.skipInvisibleInstanceChildren,true)
})

test('delete validates canonical state, rechecks native references inside apply, then reads back and supports retry', async t => {
  const {profile,source,foreign,variables,nodes,bridge,plan,apply} = await setup(t)
  assert.match((await plan({})).blockers.join(' '),/still owns the original/)
  write(source,{broken:{$type:'dimension',$value:'{space}',$description:''}})
  assert.match((await plan({})).blockers.join(' '),/Canonical state/)
  write(source,{})
  const report = await plan({})
  write(source,{extra:dimension})
  await assert.rejects(apply(report),/Consumer changed/)
  write(source,{})
  const inspect = bridge.lifecycle
  bridge.lifecycle = async (request,reviewed) => {
    if (reviewed) nodes.push({id:'late',name:'Roaming',type:'FRAME',boundVariables:{width:alias}})
    return inspect(request,reviewed)
  }
  await assert.rejects(apply(report),/blocked/)
  assert.equal(variables.length,2)
  bridge.lifecycle = inspect
  nodes.length = 0
  assert.equal((await apply(report)).status,'applied')
  assert.equal((await apply(report)).status,'already-applied')
  assert.deepEqual(variables,[foreign])
  assert.doesNotMatch(readFileSync(join(profile.projectRoot,profile.outputs.css),'utf8'),/--space:/)
})

test('component color and dimension lookups and text line-height overrides block obsolete Figma names', async t => {
  const {profile,source,plan} = await setup(t)
  write(source,{})
  const config = {version:1, namespace:'demo', storybookDir:'dist',
    components:[{key:'label',name:'Label',storyId:'label--base',selector:'label',font:{family:'Inter',style:'Regular'}}],
    appearance:{state:'appearance.json',css:'appearance.css',build:['build'],
      dimensionVariables:{Scale:{space:'--space'}},colorVariables:{Scale:{space:'--color'}}}}
  write(join(profile.projectRoot,'figma-components.json'),config)
  const statePath = join(profile.projectRoot,'appearance.json')
  write(statePath,{label:{css:{},bindings:{lineHeight:['Scale','space']}}})
  const report = await plan({})
  assert.deepEqual(report.blockers,[
    'figma-components.json: appearance.colorVariables still maps Scale/space',
    'figma-components.json: appearance.dimensionVariables still maps Scale/space',
    'figma-components.json: label.lineHeight still uses space',
  ])
  config.appearance.dimensionVariables = {Other:{space:'--other'}}
  delete config.appearance.colorVariables
  write(join(profile.projectRoot,'figma-components.json'),config)
  write(statePath,{label:{css:{},bindings:{lineHeight:null}}})
  assert.equal((await plan({})).status,'ready')
})
