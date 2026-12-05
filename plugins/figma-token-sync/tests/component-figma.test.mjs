import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { componentCode } from '../lib/component-figma.mjs'

const button = {
  key: 'action', name: 'Action', label: 'OK', font: {family: 'Inter', style: 'Regular'},
  width: 40, height: 24, padX: 8, padY: 4, radius: 3, gap: 4, fontSize: 12, lineHeight: 16,
  fill: '#112233', ink: '#ffffff', bindings: {fontSize: ['scale', 'body']},
}
const withIcon = {...button, icon: {svg: '<svg/>', width: 10, height: 10, optional: true, position: 'leading'}}

function fixture() {
  let serial = 0
  function node(type, parent) {
    const data = {}
    const n = {
      type, id: String(++serial), name: type, children: [], x: 0, y: 0, width: 10, height: 10,
      effects: [], fills: [], strokes: [], opacity: 1, rotation: 0, visible: true,
      textAutoResize: 'WIDTH_AND_HEIGHT', textCase: 'ORIGINAL', textDecoration: 'NONE', letterSpacing: {value: 0},
      componentPropertyDefinitions: {}, componentPropertyReferences: {}, boundVariables: {},
      fontName: {family: 'Inter', style: 'Regular'}, lineHeight: {unit: 'AUTO'},
      getPluginData: key => data[key] || '', setPluginData: (key, value) => { data[key] = value },
      explicitVariableModes: {},
      setExplicitVariableModeForCollection(group, modeId) { this.explicitVariableModes[group.id] = modeId },
      setBoundVariable(field, v) {
        if (!v) { delete this.boundVariables[field]; return }
        this[field] = v.valuesByMode.base
        const a = {type: 'VARIABLE_ALIAS', id: v.id}
        this.boundVariables[field] = field === 'fontSize' ? [a] : a
      },
      getRangeBoundVariable(start, end, field) { return this.boundVariables[field]?.[0] || null },
      addComponentProperty(name, type, defaultValue) {
        const id = name + '#' + (++serial)
        this.componentPropertyDefinitions[id] = {type, defaultValue}
        return id
      },
      editComponentProperty(id, update) { Object.assign(this.componentPropertyDefinitions[id], update); return id },
      insertChild(index, child) {
        if (child.parent) child.parent.children.splice(child.parent.children.indexOf(child), 1)
        this.children.splice(index, 0, child)
        child.parent = this
      },
      appendChild(child) { this.insertChild(this.children.length, child) },
      findAll(pred) { return this.children.flatMap(c => [...(pred(c) ? [c] : []), ...c.findAll(pred)]) },
      remove() { this.parent.children.splice(this.parent.children.indexOf(this), 1); this.removed = true },
      resize(w, h) { this.width = w; this.height = h },
      rescale(factor) { this.resize(this.width * factor, this.height * factor) },
    }
    parent?.appendChild(n)
    return n
  }
  const document = node('DOCUMENT')
  document.findAllWithCriteria = ({types}) => document.findAll(n => types.includes(n.type))
  const page = node('PAGE', document)
  const variable = {id: 'body', name: 'body', resolvedType: 'FLOAT', variableCollectionId: 'g', valuesByMode: {base: 12}}
  const figma = {
    mixed: Symbol(), fileKey: 'file', root: document, currentPage: page,
    loadAllPagesAsync: async () => {}, loadFontAsync: async () => {},
    variables: {
      getLocalVariableCollectionsAsync: async () => [{id: 'g', name: 'scale', modes: [{}], defaultModeId: 'base'}],
      getLocalVariablesAsync: async () => [variable],
      setBoundVariableForPaint(p, field, v) { return {...p, boundVariables: {[field]: {id: v.id}}} },
    },
    createText: () => node('TEXT', figma.currentPage), createComponent: () => node('COMPONENT', figma.currentPage),
    combineAsVariants(nodes, parent) {
      const set = node('COMPONENT_SET', parent)
      for (const c of nodes) {
        Object.assign(set.componentPropertyDefinitions, c.componentPropertyDefinitions)
        set.appendChild(c)
      }
      return set
    },
    createNodeFromSvg(svg) {
      const frame = node('FRAME', figma.currentPage)
      frame.fills = [{type: 'SOLID', color: {r: 1, g: 1, b: 1}, visible: false}]
      const vector = node('VECTOR', frame)
      vector.strokes = [{type: 'SOLID', color: {r: 1, g: 1, b: 1}}]
      vector.vectorPaths = [{data: svg}]
      return frame
    },
  }
  async function run(action, models, baseline, namespace = 'demo') {
    const code = componentCode(action, namespace, models, 'file', baseline)
    return JSON.parse(JSON.stringify(await runInNewContext('(async () => {' + code + '})()', {figma})))
  }
  return {figma, page, variable, node, run}
}

test('preview, create, add an optional editable icon in place, then find the same master across pages', async () => {
  const {run, page, node, figma} = fixture()
  const empty = await run('compare', [button])
  assert.equal(empty.status, 'different')
  assert.deepEqual(page.children, [])
  assert.equal((await run('push', [button], empty.baseline)).created, 1)
  const master = page.children[0], label = master.children[0]
  const textKey = label.componentPropertyReferences.characters
  const changed = {...withIcon, label: 'Done'}
  const report = await run('push', [changed])
  assert.equal(report.updated, 1, JSON.stringify(report))
  assert.equal(master.children.length, 2)
  const [icon, sameLabel] = master.children
  assert.equal(sameLabel.id, label.id)
  assert.equal(sameLabel.componentPropertyReferences.characters, textKey)
  assert.equal(master.componentPropertyDefinitions[textKey].defaultValue, 'Done')
  assert.equal(master.componentPropertyDefinitions[icon.componentPropertyReferences.visible].defaultValue, false)
  assert.equal(icon.visible, false)
  assert.equal(icon.fills[0].visible, false)
  figma.currentPage = node('PAGE', figma.root)
  assert.equal((await run('compare', [changed])).components[0].nodeId, master.id)
  assert.equal((await run('push', [changed])).unchanged, 1)
  assert.equal(figma.currentPage.children.length, 0)
  icon.children[0].vectorPaths = [{data: 'designer change'}]
  assert.match((await run('compare', [changed])).components[0].conflicts.join(), /geometry/)
  assert.equal((await run('push', [changed])).status, 'conflict')
})

test('wrong token values and mixed text bindings fail before mutation', async () => {
  const {run, variable, page, figma} = fixture()
  variable.valuesByMode.base = 16
  const report = await run('push', [button])
  assert.equal(report.status, 'conflict')
  assert.equal(report.components[0].details[0].figma, 16)
  assert.equal(page.children.length, 0)
  variable.valuesByMode.base = 12
  await run('push', [button])
  page.children[0].children[0].getRangeBoundVariable = () => figma.mixed
  assert.equal((await run('compare', [button])).status, 'conflict')
})

test('stale preview, overlapping names, unmanaged children and wrong-file adoption preserve both masters', async () => {
  const {run, page, node} = fixture()
  const badge = {...button, key: 'badge', name: 'Badge'}
  await run('push', [button, badge])
  const old = await run('compare', [button, badge])
  const [master, second] = page.children
  master.children[0].characters = 'Changed'
  await assert.rejects(run('push', [button, badge], old.baseline), /after comparison/)
  assert.equal(master.children[0].characters, 'Changed')
  const newLayer = node('FRAME', second)
  assert.equal((await run('push', [button, badge])).status, 'conflict')
  assert.equal(master.children[0].characters, 'Changed')
  assert.equal(newLayer.parent.id, second.id)
  assert.equal((await run('push', [button], null, 'another-consumer')).status, 'conflict')
  assert.equal((await run('push', [{...button, adopt: {file: second.id}}])).status, 'conflict')
})

test('adopts a compatible legacy icon and text by explicit file-local ID, preserving property keys', async () => {
  const {run, page} = fixture()
  await run('push', [withIcon])
  const master = page.children[0]
  master.setPluginData('designSyncOwner', '')
  for (const n of master.children) {
    for (const k of ['designSyncRole', 'designSyncSource', 'designSyncShape', 'designSyncPaintMask']) n.setPluginData(k, '')
  }
  const props = () => JSON.stringify(master.children.map(n => [n.id, n.componentPropertyReferences]))
  const before = props()
  const adopted = {...withIcon, adopt: {file: master.id}}
  assert.equal((await run('push', [adopted])).updated, 1)
  assert.equal(props(), before)
  assert.equal(page.children.length, 1)
  assert.equal((await run('compare', [adopted])).status, 'equal')
})

test('a detached numeric token reports the actual and expected values and named binding', async () => {
  const {run, page} = fixture()
  const model = {...button, gap: 12, bindings: {...button.bindings, gap: ['scale', 'body']}}
  await run('push', [model])
  const master = page.children[0]
  master.setBoundVariable('itemSpacing', null)
  master.itemSpacing = 11
  const report = await run('compare', [model])
  assert.deepEqual(report.components[0].details.filter(d => d.field.startsWith('itemSpacing')), [
    {field: 'itemSpacing.binding', figma: null, storybook: 'body', binding: ['scale', 'body']},
    {field: 'itemSpacing', figma: 11, storybook: 12},
  ])
})

test('a master created under the requested name during font loading blocks the batch', async () => {
  const {figma, run, page} = fixture()
  figma.loadFontAsync = async () => { figma.createComponent().name = button.name }
  await assert.rejects(run('push', [button]), /changed during preflight/)
  assert.equal(page.children.length, 1)
  assert.equal(page.children[0].getPluginData('designSyncOwner'), '')
})

test('changing an SVG cannot discard a designer override on a generated instance sublayer', async () => {
  const {run, page, node} = fixture()
  await run('push', [withIcon])
  const icon = page.children[0].children[0], geometry = icon.children[0]
  const instance = node('INSTANCE', page)
  instance.overrides = [{id: 'I' + instance.id + ';' + geometry.id, overriddenFields: ['strokes']}]
  const changed = {...withIcon, icon: {...withIcon.icon, svg: '<svg><rect/></svg>'}}
  const report = await run('push', [changed])
  assert.equal(report.status, 'conflict')
  assert.match(report.components[0].conflicts.join(), /overridden instance layers/)
  assert.equal(page.children.length, 2)
  assert.equal(icon.children[0].id, geometry.id)
})

test('migrates existing masters in place to an editable set and detects unowned members', async () => {
  const {run, page, node} = fixture()
  await run('push', [withIcon])
  const master = page.children[0], label = master.children.find(n => n.type === 'TEXT')
  const property = label.componentPropertyReferences.characters
  const source = {...withIcon, componentKey: button.key, setName: button.name}
  const light = {...source, name: 'Theme=light', variant: {Theme: 'light'}}
  const dark = {...source, key: 'action::dark', name: 'Theme=dark', variant: {Theme: 'dark'}, opacity: 0.5, fillOpacity: 0.9}
  const first = await run('push', [light, dark])
  assert.equal(first.status, 'equal', JSON.stringify(first))
  const set = page.children[0]
  assert.equal(set.type, 'COMPONENT_SET')
  assert.equal(set.children[0].id, master.id)
  assert.equal(set.componentPropertyDefinitions[property].defaultValue, 'OK')
  assert.equal(label.componentPropertyReferences.characters, property)
  assert.equal(set.children[1].children.find(n => n.type === 'TEXT').componentPropertyReferences.characters, property)
  assert.equal(set.children[1].opacity, 0.5)
  assert.equal(set.children[1].fills[0].opacity, 0.9)
  assert.equal((await run('push', [light, dark])).unchanged, 2)
  assert.equal((await run('compare', [withIcon])).status, 'conflict')
  const extra = node('COMPONENT', set)
  assert.equal((await run('push', [light, dark])).status, 'conflict')
  assert.equal(extra.parent.id, set.id)
})

test('standalone and variant profiles cannot take masters from an unrelated component set', async () => {
  for (const explicitAdoption of [false, true]) {
    const {run, page, node, figma} = fixture()
    await run('push', [withIcon])
    const master = page.children[0]
    const sibling = node('COMPONENT', page)
    const foreign = figma.combineAsVariants([master, sibling], page)
    foreign.name = 'Designer-owned component set'
    sibling.name = 'State=Busy'
    if (explicitAdoption) master.setPluginData('designSyncOwner', '')
    const base = {...withIcon, adopt: explicitAdoption ? {file: master.id} : {}}
    const source = {...base, componentKey: base.key, setName: 'Requested component set'}
    const light = {...source, name: 'Theme=light', variant: {Theme: 'light'}}
    const dark = {...source, key: 'action::dark', name: 'Theme=dark', variant: {Theme: 'dark'}, adopt: {}}
    const snapshot = n => ({
      id: n.id, name: n.name, owner: n.getPluginData('designSyncOwner'), setOwner: n.getPluginData('designSyncSet'),
      definitions: structuredClone(n.componentPropertyDefinitions), references: {...n.componentPropertyReferences},
      children: n.children.map(snapshot),
    })
    const before = snapshot(page)
    for (const models of [[base], [light, dark]]) {
      const preview = await run('compare', models)
      assert.equal(preview.status, 'conflict')
      assert.match(preview.components[0].conflicts.join(), /component[ -]set/)
      assert.equal((await run('push', models, preview.baseline)).status, 'conflict')
      assert.deepEqual(snapshot(page), before)
    }
  }
})

test('a bound hover-opacity-only edit reports the original variable identity', async () => {
  const {run, page, figma} = fixture()
  const fill = {id: 'fill', name: 'primary', resolvedType: 'COLOR', variableCollectionId: 'g',
    valuesByMode: {base: {r: 1, g: 1, b: 1, a: 1}}}
  figma.variables.getLocalVariablesAsync = async () => [fill]
  const model = {...button, bindings: {fill: ['scale', 'primary']}, fill: '#ffffff', fillOpacity: 0.9}
  assert.equal((await run('push', [model])).status, 'equal')
  const node = page.children[0]
  node.fills = [{...node.fills[0], opacity: 0.8}]
  const report = await run('compare', [model])
  assert.equal(report.components[0].details[0].sameBinding, true)
  assert.deepEqual(report.components[0].details[0].figmaBinding, ['scale', 'primary'])
  node.fills = [{...node.fills[0], boundVariables: {}}]
  const unbound = await run('compare', [model])
  assert.equal(unbound.components[0].details[0].sameBinding, false)
  assert.equal(unbound.components[0].details[0].figmaBinding, null)
})

test('multi-mode color bindings follow local aliases and store the selected mode on each master', async () => {
  const {figma, run, page} = fixture()
  const collection = {id: 'palette', name: 'Palette', defaultModeId: 'other',
    modes: [{modeId: 'day', name: 'Light'}, {modeId: 'night', name: 'Dark'}, {modeId: 'other', name: 'Contrast'}]}
  const palette = {id: 'brand', name: 'brand', resolvedType: 'COLOR', variableCollectionId: collection.id,
    valuesByMode: {day: {r: 1, g: 1, b: 1}, night: {r: 0, g: 0, b: 0}, other: {r: 1, g: 0, b: 0}}}
  const alias = {type: 'VARIABLE_ALIAS', id: 'brand'}
  figma.variables.getLocalVariableCollectionsAsync = async () => [collection]
  figma.variables.getLocalVariablesAsync = async () => [palette, {...palette, name: 'action', id: 'semantic', valuesByMode: {day: alias, night: alias, other: alias}}]
  const models = ['Light', 'Dark'].map((mode, i) => ({...button, key: mode, name: 'Theme=' + mode,
    componentKey: 'action', setName: 'Action', variant: {Theme: mode}, fill: i ? '#000000' : '#ffffff',
    modes: {Palette: mode}, bindings: {fill: ['Palette', 'action']}}))
  const result = await run('push', models)
  assert.equal(result.created, 2, JSON.stringify(result))
  const [light, dark] = page.children[0].children
  assert.deepEqual([light.explicitVariableModes.palette, dark.explicitVariableModes.palette], ['day', 'night'])
  assert.equal((await run('compare', models)).status, 'equal')
  dark.explicitVariableModes.palette = 'day'
  assert.deepEqual((await run('compare', models)).components[1].differences, ['mode.Palette'])
  assert.equal((await run('push', models)).updated, 1)
  dark.children[0].explicitVariableModes.palette = 'day'
  assert.equal((await run('push', models)).status, 'conflict')
  assert.equal((await run('compare', [{...models[0], modes: {Palette: 'Unknown'}}])).status, 'conflict')
})
