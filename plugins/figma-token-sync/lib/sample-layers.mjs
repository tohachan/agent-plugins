// Runs inside figma_execute. Discover by persisted ownership, including across pages.
export async function sampleLayers(figma, namespace, edits, rollback, expected) {
  if (!namespace) return []
  if (!edits) await figma.loadAllPagesAsync()
  const owner = 'design-token-sample', key = 'design-token-path', kindKey = 'design-token-kind'
  const byName = new Map()
  const rows = []
  function unknown(node) { throw Error('Unsupported paint, stroke or binding on token sample ' + node.name) }
  // Figma stores 32-bit channels and coordinates; retain the shortest decimal of that precision.
  function decimal(value) {
    if (!Number.isFinite(value)) throw Error('Invalid numeric sample value')
    for (let digits = 1; digits < 10; digits++) {
      const rounded = Number(value.toPrecision(digits))
      if (Math.fround(rounded) === Math.fround(value)) return rounded
    }
    return value
  }
  const colors = c => ({ colorSpace: 'srgb', components: [c.r, c.g, c.b].map(decimal), alpha: decimal(c.a ?? 1) })
  const nativeColor = c => ({ r: c.components[0], g: c.components[1], b: c.components[2], a: c.alpha ?? 1 })
  function close(a, b) {
    if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-6
    if (a === b) return true
    return a && b && typeof a === 'object' && typeof b === 'object' &&
      Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => close(a[k], b[k]))
  }
  function read(n, kind) {
    const gradient = kind === 'gradient'
    const paintField = gradient ? 'fills' : 'strokes'
    const paints = n[paintField]
    const p = paints?.[0]
    if (!Array.isArray(paints) || paints.length !== 1 || p.visible === false || p.blendMode && p.blendMode !== 'NORMAL' ||
        n[gradient ? 'fillStyleId' : 'strokeStyleId'] || Object.keys(p.boundVariables ?? {}).length ||
        n.boundVariables?.[paintField]?.length) unknown(n)
    if (gradient) {
      if (p.type !== 'GRADIENT_LINEAR' || (p.opacity ?? 1) !== 1 || !close(p.gradientTransform, [[1, 0, 0], [0, 1, 0]]) ||
          !Array.isArray(p.gradientStops) || p.gradientStops.length < 2) unknown(n)
      return p.gradientStops.map((s, i, all) => {
        if (Object.keys(s.boundVariables ?? {}).length || (i && s.position < all[i - 1].position)) unknown(n)
        return { color: colors(s.color), position: decimal(s.position) }
      })
    }
    if (kind !== 'border' || p.type !== 'SOLID' || n.dashPattern.length || n.strokeAlign !== 'INSIDE' ||
        !Number.isFinite(n.strokeWeight) || n.strokeWeight < 0 ||
        ['strokeWeight','strokeTopWeight','strokeRightWeight','strokeBottomWeight','strokeLeftWeight'].some(f => n.boundVariables?.[f])) unknown(n)
    return { color: colors({ ...p.color, a: p.opacity }), width: { value: decimal(n.strokeWeight), unit: 'px' }, style: 'solid' }
  }
  for (const page of figma.root.children) {
    for (const n of page.findAllWithCriteria({ types: ['RECTANGLE'], pluginData: { keys: [owner] } })) {
      if (n.getPluginData(owner) !== namespace) continue
      let parent = n.parent
      while (parent && parent.type !== 'INSTANCE') parent = parent.parent
      if (parent) continue
      const name = n.getPluginData(key), kind = n.getPluginData(kindKey)
      if (!name || byName.has(name)) throw Error('Ambiguous token sample ' + name)
      byName.set(name, n)
      rows.push({ name, kind, id: n.id, value: read(n, kind) })
    }
  }
  rows.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
  if (!edits) return rows
  if (expected && !close(rows, expected)) throw Error('Token sample changed after the scoped snapshot')
  const observed = new Map(rows.map(row => [row.name, row]))
  const counts = { created: 0, updated: 0, unchanged: 0 }
  for (const edit of edits) {
    const row = observed.get(edit.name)
    if ((row?.id ?? null) !== (edit.id ?? null) || (row && row.kind !== edit.kind)) throw Error('Changed token sample ' + edit.name)
  }
  for (const edit of edits) {
    let n = byName.get(edit.name)
    if (n && close(observed.get(edit.name).value, edit.value)) { counts.unchanged++; continue }
    const fresh = !n
    if (fresh) {
      // Position new specimens beside existing content. Existing geometry is consumer-owned.
      let x = 0
      for (const child of figma.currentPage.children) x = Math.max(x, child.x + child.width + 24)
      n = figma.createRectangle()
      rollback.push(() => n.remove())
      n.name = edit.name
      n.x = x
      n.resize(160, 64)
      n.fills = []
      n.setPluginData(owner, namespace)
      n.setPluginData(key, edit.name)
      n.setPluginData(kindKey, edit.kind)
      counts.created++
    } else counts.updated++
    function write(field, value) {
      if (!fresh) { const old = n[field]; rollback.push(() => { n[field] = old }) }
      n[field] = value
    }
    if (edit.kind === 'gradient') {
      write('fills', [{ type: 'GRADIENT_LINEAR', gradientTransform: [[1, 0, 0], [0, 1, 0]],
        gradientStops: edit.value.map(s => ({ position: s.position, color: nativeColor(s.color) })) }])
    } else {
      const { r, g, b, a } = nativeColor(edit.value.color)
      write('strokes', [{ type: 'SOLID', color: { r, g, b }, opacity: a }])
      write('strokeWeight', edit.value.width.value)
      if (fresh) n.strokeAlign = 'INSIDE'
    }
  }
  return counts
}
