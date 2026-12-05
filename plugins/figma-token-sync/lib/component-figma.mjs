import { compositionAdapter } from './component-composition.mjs'
import { libraryRequest } from './library-variables.mjs'

// Serialized into figma_execute. Keep this function independent of Node and module state.
async function synchronize(figma, action, namespace, models, fileKey, baseline, request, compositions) {
  const composition = compositions(figma)
  if (figma.fileKey !== fileKey) throw new Error('Active Figma file changed')
  await figma.loadAllPagesAsync()
  function loadTokens() {
    return Promise.all([figma.variables.getLocalVariableCollectionsAsync(), figma.variables.getLocalVariablesAsync()])
  }
  let [collections, variables] = await loadTokens()
  const owner = 'designSyncOwner', role = 'designSyncRole'
  let masters, sets
  const aliases = [
    ['paddingLeft', 'padX'], ['paddingRight', 'padX'], ['paddingTop', 'padY'],
    ['paddingBottom', 'padY'], ['itemSpacing', 'gap'], ['topLeftRadius', 'radius'],
    ['topRightRadius', 'radius'], ['bottomLeftRadius', 'radius'], ['bottomRightRadius', 'radius'],
  ]
  const close = (a, b) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 0.02
  const rgb = hex => ({ r: parseInt(hex.slice(1, 3), 16) / 255,
    g: parseInt(hex.slice(3, 5), 16) / 255, b: parseInt(hex.slice(5, 7), 16) / 255 })
  // Avoid storing large path strings in pluginData and returning them over stdio.
  function digest(value) {
    const text = JSON.stringify(value)
    let a = 2166136261, b = 5381
    for (let i = 0; i < text.length; i++) {
      a = Math.imul(a ^ text.charCodeAt(i), 16777619)
      b = Math.imul(b, 33) ^ text.charCodeAt(i)
    }
    return [text.length, a >>> 0, b >>> 0].join('-')
  }
  function shape(n, root) {
    const geometry = [n.type, n.width, n.height, n.strokeWeight, n.strokeCap, n.strokeJoin,
      n.vectorPaths, n.fills && n.fills.length, n.strokes && n.strokes.length]
    if (!root) geometry.push(n.relativeTransform, n.opacity, n.visible)
    if (n.children) geometry.push(n.children.map(child => shape(child, false)))
    return geometry
  }
  function sameGeometry(a, b, root = true) {
    // Importing at the target size or rescaling after import differs by subpixel rounding.
    if (a.type !== b.type || !close(a.width, b.width) || !close(a.height, b.height) ||
        JSON.stringify(a.vectorPaths) !== JSON.stringify(b.vectorPaths)) return false
    if (!root && (a.opacity !== b.opacity || a.visible !== b.visible ||
        (a.relativeTransform && a.relativeTransform.some((row, r) =>
          row.some((v, k) => !close(v, b.relativeTransform[r][k])))))) return false
    if (a.strokes && a.strokes.length && (!close(a.strokeWeight, b.strokeWeight) && a.strokeWeight !== b.strokeWeight ||
        a.strokeCap !== b.strokeCap || a.strokeJoin !== b.strokeJoin)) return false
    for (const field of ['fills', 'strokes']) if ((a[field] || []).length !== (b[field] || []).length) return false
    return (a.children || []).length === (b.children || []).length &&
      (a.children || []).every((child, i) => sameGeometry(child, b.children[i], false))
  }
  const fields = ['fills', 'strokes']
  const layers = icon => [icon, ...icon.findAll(() => true)]
  function paintMask(icon) {
    return layers(icon).map(n => fields.map(field => (n[field] || []).map(p => p.visible !== false)))
  }
  function paintsMatch(paints, color, variable, alpha = 1) {
    if (!Array.isArray(paints) || paints.length !== 1) return false
    const p = paints[0]
    if (p.type !== 'SOLID' || p.visible === false || !close(p.opacity === undefined ? 1 : p.opacity, alpha)) return false
    const bound = p.boundVariables && p.boundVariables.color
    if (variable) return bound && bound.id === variable.id
    const c = rgb(color)
    return !bound && ['r', 'g', 'b'].every(k => Math.round(p.color[k] * 255) === Math.round(c[k] * 255))
  }
  function paint(color, variable, opacity = 1) {
    const p = { type: 'SOLID', color: rgb(color), opacity }
    return variable ? figma.variables.setBoundVariableForPaint(p, 'color', variable) : p
  }
  function hex(c) {
    return '#' + ['r', 'g', 'b'].map(k => Math.round(c[k] * 255).toString(16).padStart(2, '0')).join('')
  }
  function stroke(node) {
    if (node.strokeStyleId || ['strokeWeight', 'strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight'].some(k => node.boundVariables && node.boundVariables[k])) {
      throw Error('A linked stroke style or weight requires explicit reconciliation')
    }
    if (!node.strokes.length) return null
    const p = node.strokes[0]
    if (node.strokes.length !== 1 || p.type !== 'SOLID' || p.visible === false || p.boundVariables?.color ||
        p.blendMode && p.blendMode !== 'NORMAL' || !Number.isFinite(node.strokeWeight) ||
        node.dashPattern?.length || ['strokeTopWeight','strokeBottomWeight','strokeLeftWeight','strokeRightWeight']
          .some(k => typeof node[k] === 'number' && node[k] !== node.strokeWeight)) throw Error('Expected a uniform solid stroke')
    return {width: node.strokeWeight, color: hex(p.color), opacity: p.opacity ?? 1}
  }
  function shadow(node) {
    if (node.effectStyleId) throw Error('A linked effect style requires explicit reconciliation')
    if (!node.effects.length) return null
    const e = node.effects[0]
    if (node.effects.length !== 1 || e.type !== 'DROP_SHADOW' || e.visible === false ||
        e.blendMode !== 'NORMAL' || e.showShadowBehindNode || Object.keys(e.boundVariables ?? {}).length) throw Error('Expected one unbound normal drop shadow')
    return {x: e.offset.x, y: e.offset.y, blur: e.radius, spread: e.spread ?? 0, color: hex(e.color), opacity: e.color.a}
  }
  function layout(model) {
    return {direction: model.layoutMode || 'HORIZONTAL', primary: model.primaryAlign || 'CENTER', counter: model.counterAlign || 'CENTER'}
  }
  function valueOf(model, field, key) {
    if (field === 'paddingRight') return model.padRight ?? model.padX
    if (field === 'paddingBottom') return model.padBottom ?? model.padY
    return key === 'opacity' ? model.opacity ?? 1 : model[key]
  }
  function marked(model) { return JSON.stringify([namespace, model.key]) }
  async function inspect(model, published) {
    const differences = [], details = [], conflicts = [], observed = [], tokens = {}
    function check(field, actual, expected, numeric) {
      observed.push([field, actual])
      const equal = numeric ? (field === 'opacity' ? Math.abs(actual - expected) < 0.00001 : close(actual, expected)) : actual === expected
      if (!equal) {
        differences.push(field)
        details.push({ field, figma: actual, storybook: expected })
      }
    }
    if (model.bindings?.padX && model.padRight !== undefined && !close(model.padX, model.padRight) ||
        model.bindings?.padY && model.padBottom !== undefined && !close(model.padY, model.padBottom)) {
      conflicts.push('Asymmetric padding cannot use one token for both sides')
    }
    if (model.shadow && model.shadow.spread && (model.outline || model.fillOpacity === 0)) {
      conflicts.push('Shadow spread requires a visible fill and a clipped master without an outside outline')
    }
    const modes = new Map()
    for (const [name, modeName] of Object.entries(model.modes || {})) {
      const matches = collections.filter(c => !c.remote && c.name === name)
      const available = matches.length === 1 ? matches[0].modes.filter(m => m.name === modeName) : []
      if (available.length !== 1) conflicts.push('Missing or ambiguous collection mode ' + name + '/' + modeName)
      else {
        const collection = matches[0], id = available[0].modeId
        modes.set(collection.id, {collection, id})
        observed.push(['mode', collection.id, id])
      }
    }
    function bindingMode(group) {
      if (!group) return
      const choice = modes.get(group.id)
      return choice ? choice.id : group.modes.length === 1 ? group.defaultModeId : undefined
    }
    for (const [field, path] of Object.entries(model.bindings || {})) {
      const groups = collections.filter(c => !c.remote && c.name === path[0])
      const found = variables.filter(v => !v.remote && groups.length === 1 && v.variableCollectionId === groups[0].id && v.name === path[1])
      const type = field === 'fill' || field === 'ink' ? 'COLOR' : 'FLOAT'
      if (groups.length !== 1 || !bindingMode(groups[0]) || found.length !== 1 || found[0].resolvedType !== type) {
        conflicts.push('Unresolved or ambiguous binding ' + field + ': ' + path.join('/'))
      } else {
        tokens[field] = found[0]
        // Resolve aliases under the same mode overrides the master will inherit.
        let variable = found[0], value
        const seen = new Set()
        try {
          for (;;) {
            if (seen.has(variable.id)) throw Error('Cyclic alias at ' + variable.id)
            if (variable.resolvedType !== type) throw Error('Alias type mismatch at ' + variable.id)
            seen.add(variable.id)
            let group, mode
            if (variable.remote) {
              group = await published.collection(variable.variableCollectionId)
              const name = model.libraryModes?.[group.key]
              const matches = name === undefined ? [] : group.modes.filter(m => m.name === name)
              if (name !== undefined && matches.length !== 1) throw Error('Unknown or ambiguous published mode ' + name + ' in ' + group.key)
              mode = name === undefined ? group.defaultModeId : matches[0].modeId
              modes.set(group.id, {collection: group, id: mode, inherited: name === undefined})
            } else {
              group = collections.find(c => c.id === variable.variableCollectionId)
              mode = bindingMode(group)
            }
            if (!mode) throw Error('Missing or ambiguous alias mode for ' + variable.id)
            value = variable.valuesByMode[mode]
            if (value === undefined) throw Error('Missing alias value at ' + variable.id + '/' + mode)
            observed.push(['alias', variable.id, mode, value])
            if (value?.type !== 'VARIABLE_ALIAS') break
            variable = variables.find(v => !v.remote && v.id === value.id) || await published.variable(value.id)
          }
        } catch (error) {
          conflicts.push('Cannot resolve ' + field + ' binding ' + path.join('/') + ': ' + error.message)
          continue
        }
        observed.push([field, found[0].id, value])
        const color = type === 'COLOR' && rgb(model[field])
        // Figma resolves a variable bound to opacity as a percentage (72 becomes 0.72).
        if (field === 'opacity') {
          if (!Number.isFinite(value) || value < 0 || value > 100) {
            conflicts.push('Opacity variable must be a percentage from 0 to 100: ' + path.join('/'))
            continue
          }
          value /= 100
        }
        const matches = color ? value && (value.a === 1 || value.a === undefined) &&
          ['r', 'g', 'b'].every(k => Math.round(value[k] * 255) === Math.round(color[k] * 255))
          : field === 'opacity' ? Math.abs(value-model.opacity)<=0.00001 : close(value, model[field])
        if (!matches) {
          conflicts.push('Token value differs for ' + field + ': ' + path.join('/'))
          details.push({field, figma: value, storybook: model[field], binding: path})
        }
      }
    }
    const identity = marked(model)
    const owned = masters.filter(n => n.getPluginData(owner) === identity)
    const adoptId = model.adopt && model.adopt[fileKey]
    const adopt = adoptId && masters.find(n => n.id === adoptId)
    const c = owned[0] || adopt
    if (owned.length > 1 || (adoptId && (!adopt || (owned.length && adopt !== c))) ||
        (adopt && adopt.getPluginData(owner) && adopt.getPluginData(owner) !== identity)) {
      conflicts.push('Duplicate ownership or invalid adoption ID')
    }
    let set
    if (model.variant) {
      const setId = JSON.stringify([namespace, model.componentKey])
      const matched = sets.filter(n => n.getPluginData('designSyncSet') === setId)
      set = matched[0]
      if (matched.length > 1 || sets.some(n => n !== set && n.name === model.setName)) conflicts.push('Duplicate or unmanaged component set')
      const members = models.filter(m => m.componentKey === model.componentKey)
      const identities = new Set(members.map(marked))
      if (set) {
        observed.push(set.id, set.name, set.children.map(n => [n.id, n.name, n.getPluginData(owner)]))
        if (set.name !== model.setName) differences.push('set.name')
        if (set.children.some(n => n.type !== 'COMPONENT' || !identities.has(n.getPluginData(owner)))) conflicts.push('Unmanaged or unprofiled component set member')
        if (c && c.parent !== set && c.parent.id !== set.id) conflicts.push('Variant master moved outside its managed set')
      } else if (c) {
        differences.push('set')
      }
      const oldIdentity = c && c.getPluginData('designSyncVariant')
      if (oldIdentity && oldIdentity !== JSON.stringify(model.variant)) conflicts.push('Variant identity changed; reconcile the profile mapping')
      if (masters.some(n => n.name === model.setName && !members.some(m => n.getPluginData(owner) === marked(m) || (m.adopt && m.adopt[fileKey] === n.id)))) conflicts.push('Another master has the requested set name')
    } else if (masters.some(n => n !== c && n.name === model.name)) conflicts.push('Another master has the requested name')
    const s = { model, c, set, differences, details, conflicts, observed, tokens, modes, identity }
    if (model.layers) {
      if (c && c.parent.type==='COMPONENT_SET') conflicts.push('Composition master belongs to a component set')
      await composition.inspect(s,models,key => marked({key}))
      return s
    }
    if (c?.getPluginData('designSyncComposition')) { conflicts.push('Master has a different composition contract');return s }
    if (!c) { differences.push('master'); return s }
    if (c.parent.type === 'COMPONENT_SET' && (!set || c.parent.id !== set.id)) {
      conflicts.push('Master belongs to a component set outside this profile')
      return s
    }
    function modeOn(node, collection, inherited) {
      const explicit = (node.explicitVariableModes || {})[collection.id]
      return explicit || (inherited && ((node.resolvedVariableModes || {})[collection.id] || collection.defaultModeId)) || undefined
    }
    for (const {collection, id, inherited} of modes.values()) {
      check('mode.' + (collection.remote ? collection.key : collection.name), modeOn(c, collection, inherited), id)
      for (const child of c.findAll(() => true)) {
        const override = (child.explicitVariableModes || {})[collection.id]
        if (override && override !== id) conflicts.push('Child mode override conflicts with master: ' + child.name + '/' + collection.name)
      }
    }
    if (!owned.length) differences.push('ownership')
    observed.push(c.id, c.getPluginData(owner), c.children.map(n => [n.id, n.type, n.name, n.getPluginData(role)]))
    const labels = c.children.filter(n => n.type === 'TEXT' &&
      (n.getPluginData(role) === 'label' || (!owned.length && n.name === 'Label')))
    if (labels.length !== 1) conflicts.push('Expected exactly one managed label')
    const label = s.label = labels[0]
    const rings = c.children.filter(n => n.getPluginData(role) === 'outline')
    const ring = s.ring = rings[0]
    if (rings.length > 1 || ring && ring.type !== 'RECTANGLE') conflicts.push('Expected a single managed outline rectangle')
    const other = c.children.filter(n => (!label || n.id !== label.id) && !rings.some(r => r.id === n.id))
    const icon = s.icon = other.find(n => n.getPluginData(role) === 'icon') ||
      (!owned.length && model.icon && other.length === 1 && other[0].type === 'FRAME' ? other[0] : null)
    if (other.some(n => !icon || n.id !== icon.id)) conflicts.push('Unmanaged children: ' + other.filter(n => !icon || n.id !== icon.id).map(n => n.name).join(', '))
    if (icon && !model.icon) conflicts.push('Removing an existing icon requires explicit reconciliation')
    if (c.rotation !== 0) conflicts.push('Unsupported master rotation')
    function decoration(field, actual, expected) {
      observed.push([field, actual])
      const equal = actual === expected || actual && expected &&
        Object.keys(expected).every(k => typeof expected[k] === 'number' ? close(actual[k], expected[k]) : actual[k] === expected[k])
      if (!equal) {
        differences.push(field); details.push({field, figma: actual, storybook: expected})
      }
    }
    try {
      const border = stroke(c)
      if (border && (c.strokeAlign !== 'INSIDE' || c.strokesIncludedInLayout !== true)) {
        conflicts.push('Expected inside border included in Auto Layout')
      }
      decoration('border', border, model.border || null)
      const effect = shadow(c)
      if (effect && effect.spread && (!c.clipsContent || !c.fills.length)) conflicts.push('Shadow spread requires a clipped master with a visible fill')
      decoration('shadow', effect, model.shadow || null)
      let outline = null
      if (ring && ring.type === 'RECTANGLE') {
        const offset = -ring.x
        if (!close(-ring.y, offset) || offset < 0 || !close(ring.width, c.width + 2 * offset) ||
            !close(ring.height, c.height + 2 * offset) || ring.strokeAlign !== 'OUTSIDE' || ring.layoutPositioning !== 'ABSOLUTE' ||
            ring.fills.length || ring.effects.length || !ring.visible || ring.rotation !== 0 || ring.opacity !== 1 ||
            !close(ring.cornerRadius, c.topLeftRadius === 0 ? 0 : c.topLeftRadius + offset) || c.clipsContent) {
          conflicts.push('Unsupported outline geometry or clipping')
        }
        const edge = stroke(ring)
        if (edge) outline = {...edge, offset}
      }
      decoration('outline', outline, model.outline || null)
    } catch (error) { conflicts.push(String(error.message || error)) }
    function bound(n, field, key) {
      const variable = tokens[key], binds = n.boundVariables || {}
      const binding = (field === 'fontSize' || field === 'lineHeight') && n.characters.length
        ? n.getRangeBoundVariable(0, n.characters.length, field)
        : binds[field] || (key === 'radius' && binds.cornerRadius)
      if (binding === figma.mixed) {
        conflicts.push('Mixed ' + field + ' bindings require explicit reconciliation')
        return
      }
      const ids = Array.isArray(binding) ? [...new Set(binding.map(alias => alias.id))] : binding ? [binding.id] : []
      const actualId = ids.length ? ids.join(',') : null
      check(field + '.binding', actualId, variable ? variable.id : null)
      if (actualId !== (variable?.id ?? null)) {
        details[details.length - 1].binding = model.bindings?.[key]
        const linked = variables.find(v => v.id === actualId)
        const group = linked && collections.find(c => c.id === linked.variableCollectionId)
        if (group) details[details.length - 1].figmaBinding = [group.name, linked.name]
      }
      const expected = valueOf(model, field, key)
      check(field, field === 'lineHeight' ? n.lineHeight.value : n[field], expected, true)
    }
    function inspectPaints(n, field, key, prefix) {
      observed.push([prefix, n[field]])
      const alpha = key === 'fill' && model.fillOpacity !== undefined ? model.fillOpacity : 1
      if (!paintsMatch(n[field], model[key], tokens[key], alpha)) {
        differences.push(prefix)
        const p = Array.isArray(n[field]) && n[field].length === 1 ? n[field][0] : null
        const id = p && p.boundVariables && p.boundVariables.color && p.boundVariables.color.id
        const variable = id && variables.find(v => v.id === id)
        const group = variable && collections.find(c => c.id === variable.variableCollectionId)
        details.push({field: prefix, figma: n[field], sameBinding: !!p && (id || null) === (tokens[key] ? tokens[key].id : null),
          figmaBinding: group ? [group.name, variable.name] : null,
          storybook: {color: model[key], opacity: alpha, binding: (model.bindings || {})[key]}})
      }
    }
    check('name', c.name, model.name)
    bound(c, 'opacity', 'opacity')
    const geometry = layout(model)
    check('layoutMode', c.layoutMode, geometry.direction)
    check('primaryAxisAlignItems', c.primaryAxisAlignItems, geometry.primary)
    check('counterAxisAlignItems', c.counterAxisAlignItems, geometry.counter)
    if (c.layoutMode !== geometry.direction) {
      const directionChange = details.find(d => d.field === 'layoutMode')
      directionChange.gap = c.itemSpacing
      directionChange.width = c.width
      directionChange.height = c.height
    }
    const vertical = c.layoutMode === 'VERTICAL'
    const optionalIcon = !!(model.icon && model.icon.optional)
    check('primaryAxisSizingMode', c.primaryAxisSizingMode, vertical && !optionalIcon ? 'FIXED' : 'AUTO')
    check('counterAxisSizingMode', c.counterAxisSizingMode, 'FIXED')
    if (!vertical) check('minWidth', c.minWidth, model.width, true)
    else if (optionalIcon) check('minHeight', c.minHeight, model.height, true)
    check('height', c.height, model.height, true)
    observed.push(['width', c.width])
    if (Math.abs(c.width - model.width) > (vertical ? 0.02 : 1)) {
      differences.push('width')
      details.push({field: 'width', figma: c.width, storybook: model.width})
    }
    aliases.forEach(([field, key]) => bound(c, field, key))
    inspectPaints(c, 'fills', 'fill', 'fill')
    const definitions = (c.parent.type === 'COMPONENT_SET' ? c.parent : c).componentPropertyDefinitions
    observed.push(definitions)
    function property(node, field, name, type, value) {
      const ref = node && node.componentPropertyReferences && node.componentPropertyReferences[field]
      const candidates = Object.keys(definitions).filter(k => k.split('#')[0] === name)
      const key = ref || candidates[0]
      if (key && (!definitions[key] || definitions[key].type !== type || (!ref && candidates.length > 1))) {
        conflicts.push('Incompatible component property ' + name); return
      }
      check(name + '.reference', ref || null, key || '(missing)')
      if (key) check(name + '.default', definitions[key].defaultValue, value)
      return key
    }
    if (label) {
      if (!label.visible || label.effects.length || label.strokes.length || label.opacity !== 1 || label.rotation !== 0 ||
          label.layoutPositioning === 'ABSOLUTE' || label.textAutoResize !== 'WIDTH_AND_HEIGHT' ||
          label.textCase !== 'ORIGINAL' || label.textDecoration !== 'NONE' || label.letterSpacing.value !== 0) conflicts.push('Unsupported label visibility, positioning or decoration')
      if (label.fontName === figma.mixed || label.fontSize === figma.mixed || label.fills === figma.mixed || label.lineHeight === figma.mixed) {
        conflicts.push('Mixed text styling requires explicit reconciliation'); return s
      }
      check('label', label.characters, model.label)
      check('fontFamily', label.fontName.family, model.font.family)
      check('fontStyle', label.fontName.style, model.font.style)
      bound(label, 'fontSize', 'fontSize')
      check('lineHeight.unit', label.lineHeight.unit, 'PIXELS')
      bound(label, 'lineHeight', 'lineHeight')
      inspectPaints(label, 'fills', 'ink', 'ink')
      s.labelProp = property(label, 'characters', 'Label', 'TEXT', model.label)
    }
    if (model.icon) {
      if (!icon) differences.push('icon')
      else {
        if (icon.opacity !== 1 || icon.rotation !== 0 || icon.layoutPositioning === 'ABSOLUTE') {
          conflicts.push('Unsupported icon opacity, rotation or positioning')
        }
        if (layers(icon).some(n => (n.effects && n.effects.length) ||
            (n.id !== icon.id && n.componentPropertyReferences && Object.keys(n.componentPropertyReferences).length))) {
          conflicts.push('Icon contains effects or property references outside the captured SVG')
        }
        const geometry = digest(shape(icon, true))
        observed.push(geometry, icon.getPluginData('designSyncSource'), icon.visible)
        const recorded = icon.getPluginData('designSyncShape')
        if (recorded && recorded !== geometry) conflicts.push('Icon geometry or its children changed in Figma')
        if (!recorded) differences.push('icon.adopt')
        if (icon.getPluginData('designSyncSource') !== digest(model.icon.svg)) differences.push('icon.source')
        check('icon.width', icon.width, model.icon.width, true)
        check('icon.height', icon.height, model.icon.height, true)
        check('icon.leading', c.children[0].id === icon.id, model.icon.position === 'leading')
        check('icon.visible', icon.visible, !model.icon.optional)
        if (!model.icon.optional && icon.componentPropertyReferences && icon.componentPropertyReferences.visible) {
          conflicts.push('Existing icon visibility property is in use')
        }
        const serialized = icon.getPluginData('designSyncPaintMask')
        if (!serialized) differences.push('icon.paintMask')
        else {
          const expected = JSON.parse(serialized)
          for (const [i, n] of layers(icon).entries()) {
            for (const [k, field] of fields.entries()) {
              for (const [j, p] of (n[field] || []).entries()) {
                const path = 'icon.' + n.id + '.' + field + '.' + j
                const visible = expected[i] && expected[i][k] && expected[i][k][j]
                check(path + '.visible', p.visible !== false, visible)
                if (visible && !paintsMatch([p], model.ink, tokens.ink)) {
                  differences.push(path)
                  details.push({field: path, figma: p, storybook: {color: model.ink, binding: (model.bindings || {}).ink}})
                }
              }
            }
          }
        }
      }
      if (model.icon.optional) s.iconProp = property(icon, 'visible', 'Show icon', 'BOOLEAN', false)
    }
    return s
  }
  function inventory() {
    masters = figma.root.findAllWithCriteria({ types: ['COMPONENT'] })
    sets = figma.root.findAllWithCriteria({types: ['COMPONENT_SET']})
    // A fresh cache per preflight pass detects changed published values before edits.
    const deadline = Date.now() + 10000
    function reader(kind, get) {
      const cache = new Map()
      return function read(id) {
        if (!cache.has(id)) cache.set(id, (async () => {
          try {
            const target = await request(() => get(id), deadline)
            if (!target || !target.remote || !target.key) throw Error('Published resource is unavailable')
            return target
          } catch (error) {
            throw Error('Cannot read published ' + kind + ' ' + id + '. Check library access. ' + error.message)
          }
        })())
        return cache.get(id)
      }
    }
    const published = {
      variable: reader('variable', id => figma.variables.getVariableByIdAsync(id)),
      collection: reader('collection', id => figma.variables.getVariableCollectionByIdAsync(id)),
    }
    return Promise.all(models.map(model => inspect(model, published)))
  }
  function result(states, actions) {
    const components = states.map((s, i) => ({
      key: s.model.key, name: s.model.name, componentKey: s.model.componentKey, variant: s.model.variant, setId: s.set && s.set.id, nodeId: s.c ? s.c.id : null,
      status: s.conflicts.length ? 'conflict' : s.differences.length ? (s.c ? 'different' : 'missing') : actions ? actions[i] : 'equal',
      differences: s.differences, details: s.details, conflicts: s.conflicts,
    }))
    return { fileKey, status: states.some(s => s.conflicts.length) ? 'conflict' :
      states.some(s => s.differences.length) ? 'different' : 'equal',
      baseline: digest(states.map(s => [s.model.key, s.observed, s.differences, s.details, s.conflicts])),
      created: components.filter(c => c.status === 'created').length,
      updated: components.filter(c => c.status === 'updated').length,
      unchanged: components.filter(c => ['equal', 'unchanged'].includes(c.status)).length, components }
  }
  const before = await inventory()
  const report = result(before)
  if (action === 'compare' || report.status === 'conflict') return report
  if (baseline && report.baseline !== baseline) throw new Error('Figma components changed after comparison')
  const changes = before.filter(s => s.differences.length).sort((a,b)=>Number(!!a.model.layers)-Number(!!b.model.layers))
  // Load both old and requested faces before editing any text node.
  for (const s of changes) {
    if (s.model.layers) {await composition.fonts(s); continue}
    await figma.loadFontAsync(s.model.font)
    if (s.label) await figma.loadFontAsync(s.label.fontName)
  }
  if (changes.length) [collections, variables] = await loadTokens()
  const ready = result(await inventory())
  if (ready.baseline !== report.baseline || figma.fileKey !== fileKey) throw new Error('Figma changed during preflight')
  const drafts = [], createdMasters = []
  let instances
  function hasInstanceOverrides(ids) {
    if (!instances) instances = figma.root.findAllWithCriteria({types: ['INSTANCE']})
    return instances.some(n => n.overrides.some(o => o.id.split(';').some(id => ids.has(id.replace(/^I/, '')))))
  }
  try {
    // Compare native geometry before claiming a legacy icon or replacing known generated contents.
    for (const s of changes) {
      const { icon, model } = s
      if (s.ring && !model.outline && hasInstanceOverrides(new Set([s.ring.id]))) {
        s.conflicts.push('Removing the focus outline would remove overridden instance layers')
      }
      if (!model.icon || (icon && !s.differences.some(k => ['icon.adopt', 'icon.source', 'icon.width', 'icon.height', 'icon.paintMask'].includes(k)))) continue
      const draft = figma.createNodeFromSvg(model.icon.svg.replace(/currentColor/gi, model.ink))
      drafts.push(draft)
      draft.rescale(model.icon.width / draft.width)
      if (!close(draft.height, model.icon.height)) throw new Error('SVG aspect ratio differs from Storybook for ' + model.key)
      s.draft = draft
      s.mask = paintMask(draft)
      if (!icon) continue
      const same = sameGeometry(icon, draft)
      if (!same && !icon.getPluginData('designSyncShape')) s.conflicts.push('Legacy icon differs from requested SVG')
      if (!same && icon.getPluginData('designSyncShape')) {
        const descendants = new Set(layers(icon).slice(1).map(n => n.id))
        if (hasInstanceOverrides(descendants)) {
          s.conflicts.push('Replacing the SVG would remove overridden instance layers')
        }
      }
      s.replacePaths = !same
    }
    if (before.some(s => s.conflicts.length)) return result(before)
    const page = figma.currentPage
    let right = page.children.filter(n => !drafts.some(d => d.id === n.id)).reduce((x, n) => Math.max(x, n.x + n.width + 40), 0)
    // Group the actual masters so existing instance links survive the upgrade.
    // Create shared Label/Show icon properties on the set, after Figma has moved
    // definitions belonging to the original standalone component into its parent.
    const targets = new Map()
    function freeColumn(parent, members) {
      const exclude = new Set(drafts.concat(members).map(n => n.id))
      return parent.children.reduce((x, n) => exclude.has(n.id) ? x : Math.max(x, n.x + n.width + 48), 0)
    }
    for (const s of before) {
      if (!s.model.variant || targets.has(s.model.componentKey)) continue
      const siblings = before.filter(x => x.model.componentKey === s.model.componentKey)
      if (!siblings.some(x => x.differences.length)) continue
      const origin = siblings.find(x => x.c)
      const parent = s.set ? s.set.parent : origin ? origin.c.parent : page
      const x0 = origin ? origin.c.x : right, y0 = origin ? origin.c.y : 0
      const cellWidth = Math.max.apply(null, siblings.map(x => x.model.width)) + 48
      const cellHeight = Math.max.apply(null, siblings.map(x => x.model.height)) + 36
      const nodes = siblings.map((item, i) => {
        const node = item.c || figma.createComponent()
        if (!item.c) {
          createdMasters.push(node)
          if (s.set) s.set.appendChild(node)
          else if (parent.id !== node.parent.id) parent.appendChild(node)
          node.resize(item.model.width, item.model.height)
          node.x = (s.set ? 24 : x0) + (i % 3) * cellWidth
          node.y = (s.set ? 24 : y0) + Math.floor(i / 3) * cellHeight
        }
        node.name = item.model.name
        item.target = node
        return node
      })
      // Combining turns individually placed masters into a much larger frame.
      // Allocate that new frame beside siblings, on the master's own page/section.
      const column = s.set ? null : freeColumn(parent, nodes)
      const set = s.set || figma.combineAsVariants(nodes, parent)
      if (!s.set) { set.x = column; set.y = y0 }
      set.name = s.model.setName
      set.setPluginData('designSyncSet', JSON.stringify([namespace, s.model.componentKey]))
      if (!s.set) right = Math.max(right, set.x + set.width + 48)
      targets.set(s.model.componentKey, set)
    }
    for (const s of changes) {
      const m = s.model, t = s.tokens
      const c = s.target || s.c || figma.createComponent()
      if (!s.c && !s.target) {
        createdMasters.push(c)
        c.x = right; c.y = 0; right += m.width + 40
      }
      s.target = c
      if (m.layers) { composition.apply(s,c,before);continue }
      for (const {collection, id, inherited} of s.modes.values()) {
        const current = (c.explicitVariableModes || {})[collection.id] ||
          (inherited && ((c.resolvedVariableModes || {})[collection.id] || collection.defaultModeId))
        if (current !== id) c.setExplicitVariableModeForCollection(collection, id)
      }
      c.name = m.name; c.layoutMode = layout(m).direction
      c.primaryAxisAlignItems = layout(m).primary; c.counterAxisAlignItems = layout(m).counter
      c.resize(m.width, m.height)
      c.primaryAxisSizingMode = c.layoutMode === 'VERTICAL' && !(m.icon && m.icon.optional) ? 'FIXED' : 'AUTO'
      c.counterAxisSizingMode = 'FIXED'; c.minWidth = c.layoutMode === 'VERTICAL' ? null : m.width
      if (c.layoutMode === 'VERTICAL' && m.icon && m.icon.optional) c.minHeight = m.height
      if (m.shadow && m.shadow.spread) c.clipsContent = true
      function setNumber(node, field, key) {
        const bindings = node.boundVariables || {}
        if (t[key]) node.setBoundVariable(field, t[key])
        else {
          if (bindings[field] || (key === 'radius' && bindings.cornerRadius)) node.setBoundVariable(field, null)
          node[field] = valueOf(m, field, key)
        }
      }
      setNumber(c, 'opacity', 'opacity')
      aliases.forEach(([field, key]) => setNumber(c, field, key))
      c.strokes = m.border ? [paint(m.border.color, null, m.border.opacity)] : []
      if (m.border) {
        c.strokeAlign = 'INSIDE'; c.strokeWeight = m.border.width; c.strokesIncludedInLayout = true
      }
      c.effects = m.shadow ? [{type: 'DROP_SHADOW', offset: {x: m.shadow.x, y: m.shadow.y}, radius: m.shadow.blur,
        spread: m.shadow.spread, color: {...rgb(m.shadow.color), a: m.shadow.opacity}, visible: true, blendMode: 'NORMAL',
        showShadowBehindNode: false}] : []
      c.fills = [paint(m.fill, t.fill, m.fillOpacity)]
      // The first assignment resolves a color variable and adopts its alpha.
      // Change paint opacity on the resolved paint to keep the variable link.
      if (t.fill && m.fillOpacity !== undefined && !close(c.fills[0].opacity, m.fillOpacity)) {
        c.fills = [Object.assign({}, c.fills[0], {opacity: m.fillOpacity})]
      }
      if (m.variant) c.setPluginData('designSyncVariant', JSON.stringify(m.variant))
      const label = s.label || figma.createText()
      if (!s.label) c.appendChild(label)
      label.setPluginData(role, 'label'); label.name = 'Label'
      label.fontName = m.font; label.characters = m.label
      setNumber(label, 'fontSize', 'fontSize')
      if (t.lineHeight) label.setBoundVariable('lineHeight', t.lineHeight)
      else {
        if (label.boundVariables?.lineHeight) label.setBoundVariable('lineHeight', null)
        label.lineHeight = {unit: 'PIXELS', value: m.lineHeight}
      }
      label.fills = [paint(m.ink, t.ink)]
      function bindProperty(node, field, key, name, type, value) {
        const target = targets.get(m.componentKey) || c
        const definitions = target.componentPropertyDefinitions
        const existing = (key && definitions[key] && key) || Object.keys(definitions).find(k =>
          k.split('#')[0] === name && definitions[k].type === type)
        const property = existing || target.addComponentProperty(name, type, value)
        if (existing && definitions[existing].defaultValue !== value) target.editComponentProperty(existing, {defaultValue: value})
        node.componentPropertyReferences = Object.assign({}, node.componentPropertyReferences, { [field]: property })
      }
      bindProperty(label, 'characters', s.labelProp, 'Label', 'TEXT', m.label)
      if (m.outline) {
        const edge = m.outline, ring = s.ring || figma.createRectangle()
        c.appendChild(ring)
        ring.name = 'Focus outline'; ring.setPluginData(role, 'outline')
        ring.layoutPositioning = 'ABSOLUTE'
        ring.resize(m.width + 2 * edge.offset, m.height + 2 * edge.offset)
        ring.x = -edge.offset; ring.y = -edge.offset
        ring.constraints = {horizontal: 'STRETCH', vertical: 'STRETCH'}
        ring.fills = []; ring.strokes = [paint(edge.color, null, edge.opacity)]
        ring.strokeAlign = 'OUTSIDE'; ring.strokeWeight = edge.width
        ring.cornerRadius = m.radius === 0 ? 0 : m.radius + edge.offset
        c.clipsContent = false
      } else if (s.ring) s.ring.remove()
      if (!m.icon) { c.setPluginData(owner, s.identity); continue }
      const icon = s.icon || s.draft
      if (s.replacePaths) {
        // Only generated subtrees with an intact geometry fingerprint are eligible.
        const old = [...icon.children]
        icon.resize(s.draft.width, s.draft.height)
        for (const child of [...s.draft.children]) icon.appendChild(child)
        for (const child of old) child.remove()
      }
      c.insertChild(m.icon.position === 'leading' ? 0 : 1, icon)
      icon.name = 'Icon'; icon.setPluginData(role, 'icon')
      const mask = s.mask || JSON.parse(icon.getPluginData('designSyncPaintMask'))
      for (const [i, n] of layers(icon).entries()) {
        for (const [k, field] of fields.entries()) {
          if (n[field] && n[field].length) n[field] = n[field].map((p, j) =>
            mask[i][k][j] ? paint(m.ink, t.ink) : Object.assign({}, p, {visible: false}))
        }
      }
      icon.setPluginData('designSyncPaintMask', JSON.stringify(mask))
      icon.visible = !m.icon.optional
      if (m.icon.optional) bindProperty(icon, 'visible', s.iconProp, 'Show icon', 'BOOLEAN', false)
      icon.setPluginData('designSyncSource', digest(m.icon.svg))
      icon.setPluginData('designSyncShape', digest(shape(icon, true)))
      c.setPluginData(owner, s.identity)
    }
    return result(await inventory(), before.map(s => !s.c ? 'created' : s.differences.length ? 'updated' : 'unchanged'))
  } catch (error) {
    for (const c of createdMasters) if (!c.removed) c.remove()
    throw error
  } finally {
    for (const d of drafts) if (!d.removed && d.getPluginData(role) !== 'icon') d.remove()
  }
}

export function componentCode(action, namespace, models, expectedKey, baseline = null) {
  if (!['compare', 'push'].includes(action) || !namespace || !Array.isArray(models) || !expectedKey) {
    throw new Error('Expected component action, namespace, models and active file key')
  }
  const args = [action, namespace, models, expectedKey, baseline].map(v => JSON.stringify(v)).join(', ')
  return 'return (' + synchronize + ')(figma, ' + args + ', ' + libraryRequest + ', ' + compositionAdapter + ')'
}
