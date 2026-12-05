import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import test from 'node:test'
import { loadProfile } from '../lib/profile.mjs'
import { syncProject } from '../lib/workflow.mjs'

const read = file => JSON.parse(readFileSync(file,'utf8'))
const put = (file,data) => writeFileSync(file,JSON.stringify(data))
const token = { $type:'number', $description:'', $value:4 }
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(),'three-way-'))
  t.after(() => rmSync(dir,{recursive:true,force:true}))
  cpSync(new URL('fixtures/minimal/',import.meta.url),dir,{recursive:true})
  const profile = loadProfile(dir)
  for (const path of Object.values(profile.files)) put(join(dir,path),{})
  const file = join(dir,profile.files.primitives)
  put(file,{gap:token})
  const group = {id:'g',name:'Scale',defaultModeId:'m',modes:[{modeId:'m',name:'Base'}]}
  const gap = {id:'v',name:'gap',resolvedType:'FLOAT',variableCollectionId:'g',scopes:[],description:'',valuesByMode:{m:4}}
  const snapshot = {fileKey:'file-a',fileName:'Sandbox',collections:[group],variables:[gap],textStyles:[],effectStyles:[]}
  const bridge = {status:{connected:true},snapshot:async()=>structuredClone(snapshot),apply:async()=>assert.fail('unreviewed Figma write')}
  const run = (action, opts) => syncProject(action,profile,bridge,undefined,opts)
  const classes = result => result.threeWay.changes.map(x=>x.change).sort()
  return {profile,file,gap,snapshot,bridge,run,classes}
}
test('common baseline distinguishes additions, deletions, replacements and delete/edit without writing', async t=>{
  const {file,gap,snapshot,run,classes} = setup(t)
  const first=await run('plan')
  assert.equal(first.threeWay,undefined)
  assert.equal((await run('baseline')).status,'baselined')
  snapshot.variables.push({...gap,id:'new',name:'added'})
  put(file,{gap:token,local:token})
  assert.deepEqual(classes(await run('plan')),['added-code','added-figma'])
  snapshot.variables.pop()
  put(file,{})
  assert.deepEqual(classes(await run('plan')),['deleted-code'])
  assert.equal((await run('sync')).status,'decision')
  assert.deepEqual(read(file),{})
  gap.valuesByMode.m=6
  assert.deepEqual(classes(await run('plan')),['delete-edit-conflict'])
  assert.equal((await run('pull')).status,'conflict')
  put(file,{gap:token})
  gap.id='replacement'
  assert.deepEqual(classes(await run('plan')),['identity-conflict'])
  snapshot.fileKey='other'
  await assert.rejects(run('sync'),/different Figma file/)
})
test('only the reviewed Figma deletion removes canonical token; stale evidence retains it',async t=>{
  const {file,gap,snapshot,run,classes}=setup(t)
  await run('baseline')
  snapshot.variables=[]
  const preview=await run('plan')
  assert.deepEqual(classes(preview),['deleted-figma'])
  assert.equal((await run('push')).status,'decision')
  const review=preview.record+'/three-way.json'
  put(file,{gap:{...token,$description:'changed'}})
  assert.deepEqual(classes(await run('plan')),['delete-edit-conflict'])
  await assert.rejects(run('accept-deletions',{review}),/changed|eligible/)
  assert.ok(read(file).gap)
  put(file,{gap:token})
  snapshot.variables=[{...gap,name:'renamed'}]
  assert.ok(classes(await run('plan')).includes('identity-conflict'))
  snapshot.variables=[]
  assert.equal((await run('accept-deletions',{review})).status,'applied')
  assert.deepEqual(read(file),{})
  assert.equal((await run('sync')).status,'equal')
})

test('tracked sync carries one-sided edits in either direction and retains the last proven agreement',async t=>{
  const {file,gap,bridge,profile,run,classes}=setup(t)
  await run('baseline')
  put(file,{gap:{...token,$value:5}})
  let writes=0
  bridge.apply=async plan=>{
    writes++
    gap.valuesByMode.m=plan.variables[0].value
    return {fileKey:'file-a',updated:1}
  }
  assert.deepEqual(classes(await run('plan')),['edited-code'])
  assert.equal((await syncProject('sync',profile,bridge,'figma')).status,'decision')
  assert.equal(writes,0)
  assert.equal((await run('sync')).status,'applied')
  assert.equal(gap.valuesByMode.m,5)
  assert.deepEqual(classes(await run('plan')),[])
  gap.valuesByMode.m=6
  assert.deepEqual(classes(await run('plan')),['edited-figma'])
  assert.equal((await run('sync')).status,'imported')
  assert.equal(read(file).gap.$value,6)
  put(file,{gap:{...token,$value:7}})
  gap.valuesByMode.m=8
  assert.deepEqual(classes(await run('plan')),['edited-both'])
  assert.equal((await run('sync')).status,'conflict')
  assert.equal(read(file).gap.$value,7)
  assert.equal(gap.valuesByMode.m,8)
  assert.equal(writes,1)
  put(file,{gap:{...token,$value:8}})
  await run('sync')
  assert.deepEqual(classes(await run('plan')),[])
})

test('first run cannot establish agreement on a missing item or apply any deletion',async t=>{
  const {snapshot,run,file}=setup(t)
  snapshot.variables=[]
  await assert.rejects(run('baseline'),/matching managed/)
  await assert.rejects(run('accept-deletions',{review:'anything'}),/baseline/)
  await run('pull')
  assert.ok(read(file).gap)
})

test('deleting a native border sample leaves the canonical alias and unrelated variables intact until reviewed',async t=>{
  const {file,profile,snapshot,run,classes}=setup(t)
  profile.figma.sampleNamespace='example.samples'
  snapshot.sampleNamespace=profile.figma.sampleNamespace
  const color={colorSpace:'srgb',components:[0,0,0],alpha:1}
  const border={color,width:{value:2,unit:'px'},style:'solid'}
  const original={gap:token,edge:{$type:'border',$value:border,$description:''},
    copy:{$type:'border',$value:'{edge}',$description:''}}
  put(file,original)
  snapshot.samples=['edge','copy'].map(name=>({id:'node-'+name,kind:'border',name,value:border}))
  await run('baseline')
  snapshot.samples.pop()
  const plan=await run('plan')
  assert.deepEqual(classes(plan),['deleted-figma'])
  assert.deepEqual(plan.threeWay.changes[0].sources,['primitives/copy'])
  assert.equal((await run('sync')).status,'decision')
  assert.equal(read(file).copy.$value,'{edge}')
  await run('accept-deletions',{review:plan.record+'/three-way.json'})
  assert.deepEqual(read(file),{gap:token,edge:original.edge})
})
