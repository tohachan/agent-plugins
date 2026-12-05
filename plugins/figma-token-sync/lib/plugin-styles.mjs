// Serialized into the Desktop Bridge sandbox along with the variable batch.
export async function prepareStyles(figma, plans, fontWeight) {
  if (!plans.length) return []
  const [textStyles, effectStyles, fonts] = await Promise.all([
    figma.getLocalTextStylesAsync(), figma.getLocalEffectStylesAsync(),
    plans.some(p => p.kind === 'typography') ? figma.listAvailableFontsAsync() : [],
  ])
  const edits = []
  function equal(a, b) {
    if (a === b) return true
    if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 0.00001
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
    return Object.keys(b).every(key => equal(a[key], b[key])) &&
      (!Array.isArray(b) || a.length === b.length)
  }
  for (const plan of plans) {
    const text = plan.kind === 'typography'
    const matches = (text ? textStyles : effectStyles).filter(s => s.name === plan.name)
    const style = matches[0]
    if (matches.length > 1 || (plan.id && (!style || style.id !== plan.id))) {
      throw new Error('Ambiguous or changed local style ' + plan.name)
    }
    const fields = Object.assign({}, plan.fields)
    if (text) {
      let face
      for (const family of plan.families) {
        const candidates = fonts.map(f => f.fontName).filter(f =>
          f.family.toLowerCase().replace(/[ -]/g, '') === family.toLowerCase().replace(/[ -]/g, ''))
        face = candidates.find(f => fontWeight(f.style) === plan.weight)
        if (face) break
      }
      if (!face) throw new Error('Missing font for ' + plan.name + ': ' + plan.families.join(', ') + ' at weight ' + plan.weight)
      fields.fontName = face
      await figma.loadFontAsync(face)
      if (style && !equal(style.fontName, face)) await figma.loadFontAsync(style.fontName)
    }
    const changes = Object.keys(fields).filter(key => !style || !equal(style[key], fields[key]))
    if (style && changes.some(key => style.boundVariables && style.boundVariables[key])) {
      throw new Error('Resolve the existing variable binding before updating ' + plan.name)
    }
    edits.push({ style, name: plan.name, text, fields, changes })
  }
  return edits
}

export async function applyStyles(figma, edits, rollback) {
  const counts = { created: 0, updated: 0, unchanged: 0 }
  for (const edit of edits) {
    let style = edit.style
    if (!style) {
      style = edit.text ? figma.createTextStyle() : figma.createEffectStyle()
      rollback.push(() => style.remove())
      if (edit.text) await figma.loadFontAsync(style.fontName)
      style.name = edit.name
      counts.created++
    } else if (edit.changes.length) counts.updated++
    else counts.unchanged++
    for (const key of edit.changes) {
      const before = style[key]
      style[key] = edit.fields[key]
      if (edit.style) rollback.push(() => { style[key] = before })
    }
  }
  return counts
}
