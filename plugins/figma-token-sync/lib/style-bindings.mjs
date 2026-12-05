// Binding keys mirror the Plugin API field. An effects index identifies one shadow layer.
export function styleBindingKind(type, field, layerCount) {
  if (type === 'typography' && (field === 'fontSize' || field === 'lineHeight')) return field
  const layer = /^effects\.(0|[1-9]\d*)\.color$/.exec(field)
  if (type === 'shadow' && layer && Number(layer[1]) < layerCount) return 'color'
}

export function validateStyleBinding(type, field, record, layerCount, targetType, label) {
  const kind = styleBindingKind(type, field, layerCount)
  const fail = reason => { throw new Error(label + '.' + field + ': ' + reason) }
  if (!kind) fail('unsupported style binding field')
  if (!record || typeof record !== 'object' || Array.isArray(record) ||
      !['primitives', 'colors-light', 'colors-dark'].includes(record.role) ||
      typeof record.path !== 'string' || !record.path ||
      Object.keys(record).some(key => !['role', 'path', ...(kind === 'lineHeight' ? ['unit'] : [])].includes(key))) {
    fail('expected a binding with a collection role and canonical token path')
  }
  if (kind === 'lineHeight' && !['PIXELS', 'PERCENT'].includes(record.unit)) fail('unsupported lineHeight unit')
  const allowed = kind === 'color' ? ['color'] : record.unit === 'PERCENT' ? ['number'] : ['number', 'dimension']
  if (!allowed.includes(targetType)) fail('expected ' + allowed.join(' or ') + ' target at ' + record.role + '/' + record.path)
}

export function physicalStyleBindings(style, type) {
  const fields = {}
  function add(key, alias) {
    if (!styleBindingKind(type, key, style.effects?.length)) throw new Error(style.name + '.' + key + ': unsupported style binding field')
    if (!alias || alias.type !== 'VARIABLE_ALIAS' || typeof alias.id !== 'string' || !alias.id) {
      throw new Error(style.name + '.' + key + ': invalid variable alias')
    }
    fields[key] = alias.id
  }
  if (type === 'typography') {
    for (const [field, alias] of Object.entries(style.boundVariables ?? {})) add(field, alias)
  } else {
    for (const [i, effect] of style.effects.entries()) {
      for (const [field, alias] of Object.entries(effect.boundVariables ?? {})) add('effects.' + i + '.' + field, alias)
    }
    // EffectStyle also exposes a summary. The nested alias records which layer uses each ID.
    for (const [field, aliases] of Object.entries(style.boundVariables ?? {})) {
      if (field !== 'effects' || !Array.isArray(aliases) ||
          aliases.some(alias => alias?.type !== 'VARIABLE_ALIAS' || !Object.values(fields).includes(alias.id))) {
        throw new Error(style.name + '.' + field + ': unsupported or unmapped effect style binding')
      }
    }
  }
  return fields
}

export function validateTextMetrics(metrics, bindings, label) {
  if (metrics === undefined) return
  if (!metrics || typeof metrics !== 'object' || Array.isArray(metrics) || !bindings?.fontSize) {
    throw new Error(label + '.textMetrics: expected native text metrics on a fontSize-bound style')
  }
  for (const [field, metric] of Object.entries(metrics)) {
    const unit = field === 'lineHeight' ? 'PIXELS' : field === 'letterSpacing' ? 'PERCENT' : undefined
    if (!unit || !metric || metric.unit !== unit || !Number.isFinite(metric.value) || bindings[field] ||
        Object.keys(metric).some(key => !['unit', 'value'].includes(key))) {
      throw new Error(label + '.textMetrics.' + field + ': invalid or conflicting native text metric')
    }
  }
}

export function validateNativeLineHeight(unit, label) {
  if (unit !== 'PIXELS') throw new Error(label + '.lineHeight: Figma variable bindings require PIXELS')
}
