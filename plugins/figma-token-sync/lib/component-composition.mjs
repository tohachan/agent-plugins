// Browser projection of a fixed-size composition. Selectors and keys belong to the local profile.
export function measureComposition(element, specs) {
  const fail = (message) => {
    throw Error('Unsupported composition: ' + message)
  }
  const bounds = element.getBoundingClientRect()
  function checkSurface(el, text) {
    const style = getComputedStyle(el)
    if (
      style.transform !== 'none' ||
      style.backgroundImage !== 'none' ||
      style.filter !== 'none' ||
      style.boxShadow !== 'none' ||
      style.opacity !== '1' ||
      style.visibility !== 'visible' ||
      style.clipPath !== 'none' ||
      style.outlineStyle !== 'none' ||
      style.mixBlendMode !== 'normal' ||
      ['Top', 'Right', 'Bottom', 'Left'].some((k) => parseFloat(style['border' + k + 'Width']))
    )
      fail('decorated layer ' + el.tagName)
    for (const pseudo of ['::before', '::after']) {
      const s = getComputedStyle(el, pseudo)
      if (s.display !== 'none' && !['none', 'normal'].includes(s.content)) fail('generated content')
    }
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
    function rgba(color) {
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = color
      ctx.fillRect(0, 0, 1, 1)
      return Array.from(ctx.getImageData(0, 0, 1, 1).data)
    }
    if (rgba(style.backgroundColor)[3]) fail('expected a transparent root, wrapper and text backgrounds')
    if (!text) return
    if (
      el.children.length ||
      !el.textContent.trim() ||
      style.textTransform !== 'none' ||
      style.direction !== 'ltr' ||
      style.writingMode !== 'horizontal-tb' ||
      !['left', 'start', '-webkit-left'].includes(style.textAlign) ||
      !['normal', '0px'].includes(style.letterSpacing) ||
      style.textDecorationLine !== 'none' ||
      ['Top', 'Right', 'Bottom', 'Left'].some((k) => parseFloat(style['padding' + k]))
    )
      fail('expected one flat unwrapped text layer')
    const range = document.createRange()
    range.selectNodeContents(el)
    const inkRect = range.getBoundingClientRect()
    const box = el.getBoundingClientRect()
    if (range.getClientRects().length !== 1 || inkRect.width > box.width + 0.02) fail('wrapped or clipped text')
    const channels = rgba(style.color)
    if (channels[3] !== 255 || !style.lineHeight.endsWith('px'))
      fail('expected opaque text and pixel line height')
    return {
      text: el.innerText,
      fontSize: parseFloat(style.fontSize),
      lineHeight: parseFloat(style.lineHeight),
      ink:
        '#' +
        channels
          .slice(0, 3)
          .map((n) => n.toString(16).padStart(2, '0'))
          .join(''),
    }
  }
  const nodes = new Set(),
    wrappers = new Set([element])
  const layers = specs.map((spec) => {
    const matches = element.querySelectorAll(spec.selector)
    if (matches.length !== 1 || nodes.has(matches[0])) fail('missing or ambiguous selector for ' + spec.key)
    const node = matches[0]
    nodes.add(node)
    for (let parent = node.parentElement; parent && parent !== element; parent = parent.parentElement)
      wrappers.add(parent)
    const box = node.getBoundingClientRect()
    if (
      !(box.width > 0 && box.height > 0) ||
      box.left < bounds.left - 0.02 ||
      box.top < bounds.top - 0.02 ||
      box.right > bounds.right + 0.02 ||
      box.bottom > bounds.bottom + 0.02
    )
      fail('layer outside root: ' + spec.key)
    const content = spec.kind === 'text' ? checkSurface(node, true) : { text: node.innerText }
    return {
      ...spec,
      x: box.left - bounds.left,
      y: box.top - bounds.top,
      width: box.width,
      height: box.height,
      ...content,
    }
  })
  for (let i = 0; i < layers.length; i++) {
    for (const other of layers.slice(i + 1)) {
      const layer = layers[i]
      if (Math.min(layer.x + layer.width, other.x + other.width) - Math.max(layer.x, other.x) > 0.02 &&
          Math.min(layer.y + layer.height, other.y + other.height) - Math.max(layer.y, other.y) > 0.02) {
        fail('overlapping layer boxes: ' + layer.key + ' and ' + other.key)
      }
    }
  }
  for (const wrapper of wrappers) {
    if (nodes.has(wrapper)) fail('layer selectors overlap')
    checkSurface(wrapper, false)
    for (const child of wrapper.childNodes) {
      if (
        (child.nodeType === Node.TEXT_NODE && child.textContent.trim()) ||
        (child.nodeType === Node.ELEMENT_NODE && !nodes.has(child) && !wrappers.has(child))
      )
        fail('unmapped child in ' + wrapper.tagName)
    }
  }
  return { width: bounds.width, height: bounds.height, layers }
}

// Serialized into figma_execute. Captured text and the named Label instance property are
// the only content this projection owns. Other instance overrides and unmarked nodes stay local.
export function compositionAdapter(figma) {
  const marker = 'designSyncLayer'
  function color(hex) {
    return {
      r: parseInt(hex.slice(1, 3), 16) / 255,
      g: parseInt(hex.slice(3, 5), 16) / 255,
      b: parseInt(hex.slice(5, 7), 16) / 255,
    }
  }
  function labelKey(instance) {
    const keys = Object.keys(instance.componentProperties).filter(
      (k) => k.split('#')[0] === 'Label' && instance.componentProperties[k].type === 'TEXT',
    )
    if (keys.length !== 1) throw Error('Nested component requires one Label text property')
    return keys[0]
  }
  function changes(s, field, actual, wanted, layer) {
    s.observed.push([field, layer?.key, actual])
    if (
      typeof wanted === 'number'
        ? Math.abs(actual - wanted) < 0.02 && Number.isFinite(actual)
        : actual === wanted
    )
      return
    const name = layer ? 'layer.' + layer.key + '.' + field : field
    s.differences.push(name)
    s.details.push({
      field: name,
      figma: actual,
      storybook: wanted,
      ...(layer && { layerKey: layer.key, property: field }),
    })
  }
  async function inspect(s, models, identity) {
    const { c, model } = s
    const byKey = new Map()
    s.nodes = byKey
    for (const slot of model.layers.filter((l) => l.kind === 'instance')) {
      if (!models.some((m) => m.key === slot.componentKey && !m.layers && !m.variant))
        s.conflicts.push('Missing local child master ' + slot.componentKey)
    }
    if (!c) {
      s.differences.push('master')
      return
    }
    if (!c.getPluginData('designSyncComposition')) {
      s.conflicts.push('Master has a different composition contract')
      return
    }
    if (
      c.layoutMode !== 'NONE' ||
      c.rotation ||
      c.opacity !== 1 ||
      c.strokes.length ||
      c.fills.length ||
      c.effects.length
    )
      s.conflicts.push('Unsupported composition master surface')
    changes(s, 'name', c.name, model.name)
    for (const field of ['width', 'height']) changes(s, field, c[field], model[field])
    for (const n of c.children) {
      const k = n.getPluginData(marker)
      if (!k) continue
      if (byKey.has(k) || !model.layers.some((l) => l.key === k))
        s.conflicts.push('Duplicate or unconfigured managed layer: ' + k)
      byKey.set(k, n)
      s.observed.push([k, n.id, n.type])
    }
    // The parent keeps the original child IDs as a second identity witness. Dropping
    // a marker or copying it onto another layer must never create a duplicate on retry.
    const recorded = JSON.parse(c.getPluginData('designSyncLayerIds') || '{}')
    for (const [key, id] of Object.entries(recorded)) {
      if (byKey.get(key)?.id !== id) s.conflicts.push('Managed layer identity changed: ' + key)
    }
    for (const l of model.layers) {
      const n = byKey.get(l.key)
      if (!n) {
        s.differences.push('layer.' + l.key + '.missing')
        continue
      }
      if (n.type !== (l.kind === 'text' ? 'TEXT' : 'INSTANCE')) {
        s.conflicts.push('Layer kind changed: ' + l.key)
        continue
      }
      if (n.rotation || !n.visible || n.locked) s.conflicts.push('Hidden, rotated or locked layer: ' + l.key)
      for (const field of ['x', 'y', 'width', 'height']) changes(s, field, n[field], l[field], l)
      if (l.kind === 'instance') {
        const main = await n.getMainComponentAsync()
        if (!main || main.getPluginData('designSyncOwner') !== identity(l.componentKey)) {
          s.conflicts.push('Nested master was swapped: ' + l.key)
          continue
        }
        s.observed.push([l.key, main.id, n.overrides])
        try {
          changes(s, 'text', n.componentProperties[labelKey(n)].value, l.text, l)
        } catch (error) {
          s.conflicts.push(error.message)
        }
      } else {
        if (
          !n.fontName?.family ||
          n.textAutoResize !== 'NONE' ||
          n.textAlignHorizontal !== 'LEFT' ||
          n.textAlignVertical !== 'CENTER' ||
          n.textStyleId ||
          n.fillStyleId ||
          n.strokes.length ||
          n.effects.length ||
          n.opacity !== 1 ||
          Object.keys(n.boundVariables || {}).length ||
          Object.keys(n.componentPropertyReferences || {}).length ||
          n.textCase !== 'ORIGINAL' ||
          n.textDecoration !== 'NONE' ||
          n.letterSpacing?.value !== 0 ||
          n.lineHeight?.unit !== 'PIXELS' ||
          !Array.isArray(n.fills) ||
          n.fills.length !== 1 ||
          n.fills[0].type !== 'SOLID' ||
          n.fills[0].visible === false ||
          (n.fills[0].opacity ?? 1) !== 1 ||
          n.fills[0].boundVariables?.color
        ) {
          s.conflicts.push('Unsupported text styling or binding: ' + l.key)
          continue
        }
        const p = n.fills[0].color
        const ink =
          '#' +
          ['r', 'g', 'b']
            .map((k) =>
              Math.round(p[k] * 255)
                .toString(16)
                .padStart(2, '0'),
            )
            .join('')
        changes(s, 'text', n.characters, l.text, l)
        changes(s, 'ink', ink, l.ink, l)
        changes(s, 'fontSize', n.fontSize, l.fontSize, l)
        changes(s, 'lineHeight', n.lineHeight.value, l.lineHeight, l)
        changes(s, 'fontFamily', n.fontName.family, l.font.family, l)
        changes(s, 'fontStyle', n.fontName.style, l.font.style, l)
      }
    }
  }
  async function fonts(s) {
    for (const l of s.model.layers.filter((l) => l.kind === 'text')) {
      await figma.loadFontAsync(l.font)
      const old = s.nodes.get(l.key)
      if (old) await figma.loadFontAsync(old.fontName)
    }
  }
  function apply(s, c, states) {
    const m = s.model
    c.name = m.name
    if (!s.c) {
      c.fills = []
      c.clipsContent = false
    }
    c.resize(m.width, m.height)
    const ids = {}
    for (const l of m.layers) {
      let n = s.nodes.get(l.key)
      if (!n) {
        if (l.kind === 'text') n = figma.createText()
        else {
          const linked = states.find((state) => state.model.key === l.componentKey)
          n = (linked.target || linked.c).createInstance()
        }
        c.appendChild(n)
        n.name = l.key
        n.setPluginData(marker, l.key)
      }
      if (l.kind === 'text') {
        n.fontName = l.font
        n.fontSize = l.fontSize
        n.lineHeight = { unit: 'PIXELS', value: l.lineHeight }
        n.characters = l.text
        n.fills = [{ type: 'SOLID', color: color(l.ink) }]
        n.textAutoResize = 'NONE'
        n.textAlignVertical = 'CENTER'
        n.textAlignHorizontal = 'LEFT'
      } else {
        const k = labelKey(n)
        if (n.componentProperties[k].value !== l.text) n.setProperties({ [k]: l.text })
      }
      if (Math.abs(n.width - l.width) >= 0.02 || Math.abs(n.height - l.height) >= 0.02)
        n.resize(l.width, l.height)
      n.x = l.x
      n.y = l.y
      ids[l.key] = n.id
    }
    c.setPluginData('designSyncLayerIds', JSON.stringify(ids))
    c.setPluginData('designSyncComposition', '1')
    c.setPluginData('designSyncOwner', s.identity)
  }
  return { inspect, fonts, apply }
}
