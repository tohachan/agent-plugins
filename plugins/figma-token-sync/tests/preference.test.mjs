import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { build } from '../lib/compiler.mjs'
import { loadProfile } from '../lib/profile.mjs'
import { preference, sharedPreference } from '../lib/preference.mjs'
import { syncProject } from '../lib/workflow.mjs'
import { applyBindingOverrides, importAppearance, renderAppearance } from '../lib/appearance.mjs'
import { reconcileAppearance } from '../lib/appearance-workflow.mjs'

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'figma-policy-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

test('validates shared preference, domain override and per-run override', t => {
  const root = project(t)
  cpSync(new URL('fixtures/minimal/', import.meta.url), root, { recursive: true })
  const file = join(root, 'figma-sync.json')
  assert.equal(preference(undefined, sharedPreference(root)), 'figma')
  writeFileSync(file, '{"preference":"code"}')
  assert.equal(loadProfile(root).preference, 'code')
  const path = join(root, 'figma-token-sync.json')
  const config = JSON.parse(readFileSync(path))
  writeFileSync(path, JSON.stringify({ ...config, preference: 'decision' }))
  assert.equal(loadProfile(root).preference, 'decision')
  assert.equal(preference('figma', loadProfile(root).preference), 'figma')
  writeFileSync(file, '{"prefer":"figma"}')
  assert.throws(() => loadProfile(root), /figma-sync.json/)
})

test('token decision reports diff without writes; default imports edited values; equal runs skip checks and push', async t => {
  const root = project(t)
  cpSync(new URL('fixtures/minimal/', import.meta.url), root, { recursive: true })
  const p = loadProfile(root)
  for (const file of Object.values(p.files)) writeFileSync(join(root, file), '{}')
  const source = join(root, p.files.primitives)
  writeFileSync(source, JSON.stringify({gutter:{$type:'dimension',$value:{value:1,unit:'rem'},$description:'Gap'}}))
  const snapshot = {fileKey:'file',collections:[{id:'scale',name:'Scale',defaultModeId:'m',modes:[{modeId:'m'}]}],
    variables:[{id:'v',name:'gutter',variableCollectionId:'scale',valuesByMode:{m:40},resolvedType:'FLOAT',scopes:['GAP'],description:'Gap'}],textStyles:[],effectStyles:[]}
  const bridge = {status:{connected:true},snapshot:async()=>structuredClone(snapshot),apply:()=>assert.fail('unnecessary write')}
  const initial = readFileSync(source, 'utf8')
  assert.equal((await syncProject('sync', p, bridge, 'decision')).status,'decision')
  assert.equal(readFileSync(source, 'utf8'), initial)
  p.checks=[]
  assert.equal((await syncProject('sync', p, bridge)).status,'imported')
  assert.equal(JSON.parse(readFileSync(source)).gutter.$value.value, 2)
  p.checks=[[process.execPath,'-e','process.exit(2)']]
  for (const side of ['figma','code','decision']) assert.equal((await syncProject('sync', p, bridge, side)).status,'equal')
  writeFileSync(join(root,p.outputs.css), 'old')
  assert.equal((await syncProject('sync', p, bridge, 'decision')).status,'decision')
  p.checks=[]
  assert.equal((await syncProject('sync', p, bridge, 'figma')).status,'rebuilt')
  build(p,true)
})

const models = [{key:'primary',cssSelector:'[data-theme="dark"] .primary',height:36,bindings:{gap:['space','s']},gap:8}]
function edited(field = 'height', value = 40) {
  return {status:'different',baseline:'snapshot',components:[{key:'primary',nodeId:'2:1',status:'different',differences:[field],
    details:[{field,figma:value,storybook:36}],conflicts:[]}]}
}
const equal={status:'equal',baseline:'same'}
function config(t) {
  return {namespace:'sample',projectRoot:project(t),appearance:{state:'appearance.json',css:'appearance.css',build:[process.execPath,'-e','']}}
}
const mock=(...responses)=>({status:{connected:true},components:async(action)=>{
  assert.equal(action,'compare')
  assert.ok(responses.length)
  return responses.shift()
}})

test('a default component import verifies rebuilt output and stores scoped CSS with detached bindings',async t=>{
  const p=config(t)
  const drift=edited()
  drift.components[0].differences.push('itemSpacing.binding')
  drift.components[0].details.push({field:'itemSpacing.binding',figma:null,storybook:'id'})
  const bridge={status:{connected:true},components:async(action,namespace,observed)=>{
    assert.equal(action,'compare')
    return observed[0].height===40 && !observed[0].bindings.gap ? equal:drift
  }}
  const capture=async()=>{
    const css=readFileSync(join(p.projectRoot,p.appearance.css),'utf8')
    assert.match(css,/\[data-theme="dark"\] .primary \{\n  column-gap: 8px;\n  height: 40px;/)
    return [{...models[0],height:40}]
  }
  assert.equal((await reconcileAppearance(bridge,'sync',p,models,capture)).status,'equal')
  assert.deepEqual(JSON.parse(readFileSync(join(p.projectRoot,p.appearance.state))).primary.bindings,{gap:null})
})

test('decision, missing masters and named binding changes preserve the project',async t=>{
  const p=config(t)
  const drift=edited()
  assert.equal((await reconcileAppearance(mock(drift),'sync',p,models,null,'decision')).status,'decision')
  const changed=edited('itemSpacing.binding','new-id')
  assert.equal((await reconcileAppearance(mock(changed),'sync',p,models,null)).status,'conflict')
  drift.components[0].nodeId=null
  assert.equal((await reconcileAppearance(mock(drift),'sync',p,models,null)).status,'conflict')
  assert.equal(existsSync(join(p.projectRoot,p.appearance.state)),false)
})

test('failed read-back restores old state/stylesheet; Figma changes before import block the write',async t=>{
  const p=config(t)
  const diff=edited()
  const original=renderAppearance(models,{})
  writeFileSync(join(p.projectRoot,p.appearance.css),original)
  const res=await reconcileAppearance(mock(diff,diff,diff),'sync',p,models,async()=>models)
  assert.equal(res.status,'conflict')
  assert.equal(readFileSync(join(p.projectRoot,p.appearance.css),'utf8'),original)
  assert.equal(existsSync(join(p.projectRoot,p.appearance.state)),false)
  await assert.rejects(reconcileAppearance(mock(diff,equal),'sync',p,models,async()=>models),/changed during import/)
  assert.equal(existsSync(join(p.projectRoot,p.appearance.state)),false)
})

test('untrusted paints and inconsistent declarations never enter application CSS',()=>{
  const malicious=edited('fill',[{type:'SOLID',color:{r:1,g:1,b:1},boundVariables:{color:{id:'other'}}}])
  assert.equal(importAppearance(malicious,models,{}).unresolved.length,1)
  assert.throws(()=>renderAppearance(models,{primary:{bindings:{},css:{height:'10px; content: ""'}}}),/Unsupported/)
})

test('changing opacity on the same bound fill retains its CSS custom property, including after a theme token update', () => {
  const colorModel = [{ ...models[0], bindings: {fill:['night','brand']} }]
  const paint = {type:'SOLID',color:{r:0.1,g:0.2,b:0.3},opacity:0.8,boundVariables:{color:{id:'original'}}}
  const report=edited('fill',[paint])
  const detail=report.components[0].details[0]
  detail.sameBinding=true
  detail.figmaBinding=['night','brand']
  const mapping={night:{brand:'--brand'}}
  const {state,unresolved}=importAppearance(report,colorModel,{},mapping)
  assert.deepEqual(unresolved,[])
  assert.deepEqual(state.primary.bindings,{})
  assert.match(renderAppearance(colorModel,state), /background-color: color-mix\(in srgb, var\(--brand\) 80%, transparent\);/)
  assert.match(importAppearance(report,colorModel,{},{}).unresolved[0].reason,/Configure appearance.colorVariables/)
  paint.blendMode='MULTIPLY'
  assert.match(importAppearance(report,colorModel,{},mapping).unresolved[0].reason,/visible solid paint/)
  paint.blendMode='NORMAL'
  detail.sameBinding=false
  detail.figmaBinding=['night','accent']
  assert.match(importAppearance(report,colorModel,{},mapping).unresolved[0].reason,/Configure appearance.colorVariables/)
  const rebound=importAppearance(report,colorModel,{},{night:{accent:'--accent'}})
  assert.deepEqual(rebound.unresolved,[])
  assert.deepEqual(applyBindingOverrides(colorModel,rebound.state)[0].bindings.fill,['night','accent'])
  assert.match(renderAppearance(colorModel,rebound.state),/var\(--accent\)/)
})

test('imports a changed border, shadow, focus ring, column alignment and line-height binding as typed CSS',()=>{
  const row=edited().components[0]
  const changes={border:{width:2,color:'#123456',opacity:1},shadow:{x:0,y:2,blur:4,spread:1,color:'#abcdef',opacity:0.25},
    outline:{width:3,offset:2,color:'#345678',opacity:1},layoutMode:'VERTICAL',counterAxisAlignItems:'MAX',itemSpacing:9,lineHeight:22}
  row.differences=[...Object.keys(changes),'lineHeight.binding']
  row.details=[...Object.entries(changes).map(([field,figma])=>({field,figma})),{field:'lineHeight.binding',figma:'new',figmaBinding:['Scale','leading']}]
  const {state,unresolved}=importAppearance({components:[row]},models,{},{},{Scale:{leading:'--leading'}})
  assert.deepEqual(unresolved,[])
  const css=renderAppearance(models,state)
  for(const declaration of ['border: 2px solid #123456','box-shadow: 0px 2px 4px 1px rgb(from #abcdef r g b / 0.25)',
    'outline: 3px solid #345678','outline-offset: 2px','flex-direction: column','align-items: flex-end',
    'line-height: var(--leading)','row-gap: 9px']) assert.ok(css.includes(declaration),css)
})

test('imports composition copy and local numeric opacity independently of selectors from the design document', () => {
  const model={key:'header',cssSelector:'.header',opacity:.72,layers:[{key:'description',kind:'text',selector:'.hint'}]}
  const badge={key:'badge',cssSelector:'.badge',opacity:.72}
  const rows=[{key:'header',nodeId:'master',status:'different',differences:['layer.description.text','layer.description.ink'],
    details:[{field:'layer.description.text',layerKey:'description',property:'text',figma:'Changed <b>copy</b>'},
      {field:'layer.description.ink',layerKey:'description',property:'ink',figma:'#332211'}]},
    {key:'badge',nodeId:'child',status:'different',differences:['opacity.binding','opacity'],
      details:[{field:'opacity.binding',figma:'ID',figmaBinding:['Alpha','muted']},{field:'opacity',figma:.54}]}]
  const {state,unresolved}=importAppearance({components:rows},[model,badge],{},undefined,undefined,{Alpha:{muted:'--alpha-muted'}})
  assert.deepEqual(unresolved,[])
  assert.equal(state.header.layers.description.text,'Changed <b>copy</b>')
  assert.deepEqual(state.badge.bindings.opacity,['Alpha','muted'])
  const css=renderAppearance([model,badge],state)
  assert.match(css,/\.header \.hint \{\n  color: #332211;/)
  assert.match(css,/opacity: calc\(var\(--alpha-muted\) \/ 100\)/)
  assert.ok(!css.includes('<b>'))
})
