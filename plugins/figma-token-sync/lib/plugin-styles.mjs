// Serialized into the Desktop Bridge sandbox along with the variable batch.
export async function prepareStyles(figma, plans, fontWeight, variableFor, existingById) {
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
        face = candidates.find(f => fontWeight(f.style) === plan.weight && /italic$/i.test(f.style) === Boolean(plan.italic))
        if (face) break
      }
      if (!face) throw new Error('Missing font for ' + plan.name + ': ' + plan.families.join(', ') + ' at weight ' + plan.weight + (plan.italic ? ' italic' : ' upright'))
      fields.fontName = face
      await figma.loadFontAsync(face)
      if (style && !equal(style.fontName, face)) await figma.loadFontAsync(style.fontName)
    }
    const bindings = plan.bindings ?? {}
    // Compare the alias identity, not its current materialized value. A shared palette
    // can resolve differently on another node, and this batch may update the variable.
    function bindingMatches(alias, target) {
      return target ? Boolean(alias) && alias.id === variableFor(target)?.id : !alias
    }
    function effectsMatch(current, desired) {
      if (current.length !== desired.length) return false
      return desired.every((layer, i) => {
        const original = current[i]
        const target = bindings['effects.' + i + '.color']
        if (!bindingMatches(original.boundVariables?.color, target)) return false
        return Object.keys(layer).every(field =>
          (field === 'color' && target) || equal(original[field], layer[field]))
      })
    }
    const previousBindings = {}
    for (const [field, alias] of Object.entries(style?.boundVariables ?? {})) {
      // EffectStyle's "effects" list is an aggregate of the per-layer aliases.
      if (!text && field === 'effects') continue
      if (!text || !['lineHeight', 'fontSize'].includes(field)) {
        throw new Error('Unsupported variable binding at ' + plan.name + '.' + field)
      }
      const previous = existingById.get(alias.id)
      if (!previous) throw new Error('Unknown variable binding at ' + plan.name + '.' + field)
      previousBindings[field] = previous
    }
    for (const [i, layer] of (style?.effects ?? []).entries()) {
      for (const field of Object.keys(layer.boundVariables ?? {})) {
        if (field !== 'color' || !['DROP_SHADOW', 'INNER_SHADOW'].includes(layer.type)) {
          throw new Error('Unsupported variable binding at ' + plan.name + '.effects.' + i + '.' + field)
        }
      }
    }
    const changes = Object.keys(fields).filter(key => {
      if (!style) return true
      if (key === 'effects') return !effectsMatch(style.effects, fields.effects)
      if (key === 'fontSize' || key === 'lineHeight') {
        if (!bindingMatches(style.boundVariables?.[key], bindings[key])) return true
        if (bindings[key]) return key === 'lineHeight' && style.lineHeight.unit !== fields.lineHeight.unit
      }
      return !equal(style[key], fields[key])
    })
    edits.push({ style, name: plan.name, text, fields, changes, bindings, previousBindings })
  }
  return edits
}

export async function applyStyles(figma, edits, rollback, variableFor) {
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
      const target = edit.bindings[key]
      const previous = edit.previousBindings[key]
      if (target || previous) {
        // Save both pieces before the first mutation; setting a literal can clear its binding.
        if (edit.style) rollback.push(() => {
          if (style.boundVariables?.[key]) style.setBoundVariable(key, null)
          style[key] = before
          if (previous) style.setBoundVariable(key, previous)
        })
        if (previous) style.setBoundVariable(key, null)
        style[key] = edit.fields[key]
        if (target) style.setBoundVariable(key, variableFor(target))
      } else {
        let value = edit.fields[key]
        if (key === 'effects') {
          value = value.map((effect, i) => {
            const binding = edit.bindings['effects.' + i + '.color']
            // DTCG shadows render behind the node. Figma exposes this flag only on DROP_SHADOW.
            const layer = effect.type === 'DROP_SHADOW' ? { ...effect, showShadowBehindNode: true } : effect
            return binding ? figma.variables.setBoundVariableForEffect(layer, 'color', variableFor(binding)) : layer
          })
        }
        style[key] = value
        if (edit.style) rollback.push(() => { style[key] = before })
      }
    }
  }
  return counts
}
