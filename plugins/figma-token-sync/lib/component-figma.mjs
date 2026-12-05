// Serialized into figma_execute. Keep this function independent of Node and module state.
async function synchronize(figma, action, namespace, models, fileKey, baseline) {
  if (figma.fileKey !== fileKey) throw new Error('Active Figma file changed')
  await figma.loadAllPagesAsync()
  function loadTokens() {
    return Promise.all([figma.variables.getLocalVariableCollectionsAsync(), figma.variables.getLocalVariablesAsync()])
  }
  let [collections, variables] = await loadTokens()
  const owner = 'designSyncOwner', role = 'designSyncRole'
  let masters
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
  function paintsMatch(paints, color, variable) {
    if (!Array.isArray(paints) || paints.length !== 1) return false
    const p = paints[0]
    if (p.type !== 'SOLID' || p.visible === false || (p.opacity !== undefined && p.opacity !== 1)) return false
    const bound = p.boundVariables && p.boundVariables.color
    if (variable) return bound && bound.id === variable.id
    const c = rgb(color)
    return !bound && ['r', 'g', 'b'].every(k => Math.round(p.color[k] * 255) === Math.round(c[k] * 255))
  }
  function paint(color, variable) {
    const p = { type: 'SOLID', color: rgb(color) }
    return variable ? figma.variables.setBoundVariableForPaint(p, 'color', variable) : p
  }
  function marked(model) { return JSON.stringify([namespace, model.key]) }
  function inspect(model) {
    const differences = [], details = [], conflicts = [], observed = [], tokens = {}
    function check(field, actual, expected, numeric) {
      observed.push([field, actual])
      if (numeric ? !close(actual, expected) : actual !== expected) {
        differences.push(field)
        details.push({ field, figma: actual, storybook: expected })
      }
    }
    for (const [field, path] of Object.entries(model.bindings || {})) {
      const groups = collections.filter(c => c.name === path[0])
      const found = variables.filter(v => groups.length === 1 && v.variableCollectionId === groups[0].id && v.name === path[1])
      const type = field === 'fill' || field === 'ink' ? 'COLOR' : 'FLOAT'
      if (groups.length !== 1 || groups[0].modes.length !== 1 || found.length !== 1 || found[0].resolvedType !== type) {
        conflicts.push('Unresolved or ambiguous single-mode binding ' + field + ': ' + path.join('/'))
      } else {
        tokens[field] = found[0]
        // Starter collections have a single mode. Follow local aliases even on first push,
        // when a corresponding master does not exist yet to resolveForConsumer().
        let variable = found[0], value
        const seen = new Set()
        while (variable && !seen.has(variable.id)) {
          seen.add(variable.id)
          const group = collections.find(c => c.id === variable.variableCollectionId)
          if (!group || group.modes.length !== 1) break
          value = variable.valuesByMode[group.defaultModeId]
          if (!value || value.type !== 'VARIABLE_ALIAS') break
          variable = variables.find(v => v.id === value.id)
        }
        observed.push([field, found[0].id, value])
        const color = type === 'COLOR' && rgb(model[field])
        const matches = color ? value && (value.a === 1 || value.a === undefined) &&
          ['r', 'g', 'b'].every(k => Math.round(value[k] * 255) === Math.round(color[k] * 255))
          : close(value, model[field])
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
    if (masters.some(n => n !== c && n.name === model.name)) conflicts.push('Another master has the requested name')
    const s = { model, c, differences, details, conflicts, observed, tokens, identity }
    if (!c) { differences.push('master'); return s }
    if (c.parent.type === 'COMPONENT_SET') conflicts.push('Variant masters require a component-set profile')
    if (!owned.length) differences.push('ownership')
    observed.push(c.id, c.getPluginData(owner), c.children.map(n => [n.id, n.type, n.name, n.getPluginData(role)]))
    const labels = c.children.filter(n => n.type === 'TEXT' &&
      (n.getPluginData(role) === 'label' || (!owned.length && n.name === 'Label')))
    if (labels.length !== 1) conflicts.push('Expected exactly one managed label')
    const label = s.label = labels[0]
    const other = c.children.filter(n => !label || n.id !== label.id)
    const icon = s.icon = other.find(n => n.getPluginData(role) === 'icon') ||
      (!owned.length && model.icon && other.length === 1 && other[0].type === 'FRAME' ? other[0] : null)
    if (other.some(n => !icon || n.id !== icon.id)) conflicts.push('Unmanaged children: ' + other.filter(n => !icon || n.id !== icon.id).map(n => n.name).join(', '))
    if (icon && !model.icon) conflicts.push('Removing an existing icon requires explicit reconciliation')
    if (c.effects.length || c.strokes.length || c.opacity !== 1 || c.rotation !== 0) conflicts.push('Unsupported master effects, stroke, rotation or opacity')
    function bound(n, field, key) {
      const variable = tokens[key], binds = n.boundVariables || {}
      const binding = field === 'fontSize' && n.characters.length
        ? n.getRangeBoundVariable(0, n.characters.length, field)
        : binds[field] || (key === 'radius' && binds.cornerRadius)
      if (binding === figma.mixed) {
        conflicts.push('Mixed font size bindings require explicit reconciliation')
        return
      }
      const ids = Array.isArray(binding) ? [...new Set(binding.map(alias => alias.id))] : binding ? [binding.id] : []
      const actualId = ids.length ? ids.join(',') : null
      check(field + '.binding', actualId, variable ? variable.id : null)
      if (variable && actualId !== variable.id) {
        details[details.length - 1].binding = model.bindings[key]
        const linked = variables.find(v => v.id === actualId)
        const group = linked && collections.find(c => c.id === linked.variableCollectionId)
        if (group) details[details.length - 1].figmaBinding = [group.name, linked.name]
      }
      check(field, n[field], model[key], true)
    }
    function inspectPaints(n, field, key, prefix) {
      observed.push([prefix, n[field]])
      if (!paintsMatch(n[field], model[key], tokens[key])) {
        differences.push(prefix)
        details.push({field: prefix, figma: n[field], storybook: {color: model[key], binding: (model.bindings || {})[key]}})
      }
    }
    check('name', c.name, model.name)
    check('layoutMode', c.layoutMode, 'HORIZONTAL')
    check('primaryAxisAlignItems', c.primaryAxisAlignItems, 'CENTER')
    check('counterAxisAlignItems', c.counterAxisAlignItems, 'CENTER')
    check('primaryAxisSizingMode', c.primaryAxisSizingMode, 'AUTO')
    check('counterAxisSizingMode', c.counterAxisSizingMode, 'FIXED')
    check('minWidth', c.minWidth, model.width, true)
    check('height', c.height, model.height, true)
    if (Math.abs(c.width - model.width) > 1) {
      differences.push('width')
      details.push({field: 'width', figma: c.width, storybook: model.width})
    }
    aliases.forEach(([field, key]) => bound(c, field, key))
    inspectPaints(c, 'fills', 'fill', 'fill')
    const definitions = c.componentPropertyDefinitions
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
      if (label.fontName === figma.mixed || label.fontSize === figma.mixed || label.fills === figma.mixed) {
        conflicts.push('Mixed text styling requires explicit reconciliation'); return s
      }
      check('label', label.characters, model.label)
      check('fontFamily', label.fontName.family, model.font.family)
      check('fontStyle', label.fontName.style, model.font.style)
      bound(label, 'fontSize', 'fontSize')
      check('lineHeight.unit', label.lineHeight.unit, 'PIXELS')
      check('lineHeight', label.lineHeight.value, model.lineHeight, true)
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
    return models.map(inspect)
  }
  function result(states, actions) {
    const components = states.map((s, i) => ({
      key: s.model.key, name: s.model.name, nodeId: s.c ? s.c.id : null,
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
  const before = inventory()
  const report = result(before)
  if (action === 'compare' || report.status === 'conflict') return report
  if (baseline && report.baseline !== baseline) throw new Error('Figma components changed after comparison')
  const changes = before.filter(s => s.differences.length)
  // Load both old and requested faces before editing any text node.
  for (const s of changes) {
    await figma.loadFontAsync(s.model.font)
    if (s.label) await figma.loadFontAsync(s.label.fontName)
  }
  if (changes.length) [collections, variables] = await loadTokens()
  const ready = result(inventory())
  if (ready.baseline !== report.baseline || figma.fileKey !== fileKey) throw new Error('Figma changed during preflight')
  const drafts = [], createdMasters = []
  try {
    // Compare native geometry before claiming a legacy icon or replacing known generated contents.
    for (const s of changes) {
      const { icon, model } = s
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
        const instances = figma.root.findAllWithCriteria({types: ['INSTANCE']})
        if (instances.some(n => n.overrides.some(o => o.id.split(';').some(id => descendants.has(id.replace(/^I/, '')))))) {
          s.conflicts.push('Replacing the SVG would remove overridden instance layers')
        }
      }
      s.replacePaths = !same
    }
    if (before.some(s => s.conflicts.length)) return result(before)
    const page = figma.currentPage
    let right = page.children.filter(n => !drafts.some(d => d.id === n.id)).reduce((x, n) => Math.max(x, n.x + n.width + 40), 0)
    for (const s of changes) {
      const m = s.model, t = s.tokens
      const c = s.c || figma.createComponent()
      if (!s.c) {
        createdMasters.push(c)
        c.x = right; c.y = 0; right += m.width + 40
      }
      c.name = m.name; c.layoutMode = 'HORIZONTAL'
      c.primaryAxisAlignItems = 'CENTER'; c.counterAxisAlignItems = 'CENTER'
      c.resize(m.width, m.height)
      c.primaryAxisSizingMode = 'AUTO'; c.counterAxisSizingMode = 'FIXED'; c.minWidth = m.width
      function setNumber(node, field, key) {
        const bindings = node.boundVariables || {}
        if (t[key]) node.setBoundVariable(field, t[key])
        else {
          if (bindings[field] || (key === 'radius' && bindings.cornerRadius)) node.setBoundVariable(field, null)
          node[field] = m[key]
        }
      }
      aliases.forEach(([field, key]) => setNumber(c, field, key))
      c.fills = [paint(m.fill, t.fill)]
      const label = s.label || figma.createText()
      if (!s.label) c.appendChild(label)
      label.setPluginData(role, 'label'); label.name = 'Label'
      label.fontName = m.font; label.characters = m.label
      setNumber(label, 'fontSize', 'fontSize')
      label.lineHeight = {unit: 'PIXELS', value: m.lineHeight}
      label.fills = [paint(m.ink, t.ink)]
      function bindProperty(node, field, key, name, type, value) {
        const property = key || c.addComponentProperty(name, type, value)
        if (key && c.componentPropertyDefinitions[key].defaultValue !== value) c.editComponentProperty(key, {defaultValue: value})
        node.componentPropertyReferences = Object.assign({}, node.componentPropertyReferences, { [field]: property })
      }
      bindProperty(label, 'characters', s.labelProp, 'Label', 'TEXT', m.label)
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
    return result(inventory(), before.map(s => !s.c ? 'created' : s.differences.length ? 'updated' : 'unchanged'))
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
  return 'return (' + synchronize + ')(figma, ' + args + ')'
}
