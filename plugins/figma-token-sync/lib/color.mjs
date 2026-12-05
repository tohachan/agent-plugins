export function finite(value) {
  if (!Number.isFinite(value)) throw new Error('Expected a finite number')
  return value
}

export function rgba({ r, g, b, a = 1 }) {
  for (const component of [r, g, b, a]) {
    if (finite(component) < 0 || component > 1) throw new Error('Invalid sRGB component')
  }
  return { colorSpace: 'srgb', components: [r, g, b], alpha: a }
}

export const px = value => ({ value: finite(value), unit: 'px' })

export function cssColor(color) {
  if (color.colorSpace !== 'srgb' || color.components?.length !== 3) throw new Error('Expected sRGB')
  const [r, g, b] = color.components
  const { components, alpha } = rgba({ r, g, b, a: color.alpha })
  const channels = [...components, ...(alpha === 1 ? [] : [alpha])]
  const bytes = channels.map(value => Math.round(value * 255))
  if (channels.every((v, i) => Math.abs(v * 255 - bytes[i]) < 0.00002)) {
    return '#' + bytes.map(v => v.toString(16).padStart(2, '0')).join('')
  }
  return `color(srgb ${components.join(' ')} / ${alpha})`
}

// Also serialized into the Desktop Bridge write batch. Compare variable channels and
// scalar values at Figma's storage precision so a clean pull is a clean push.
export function sameVariableValue(current, value) {
  if (current === value) return true
  if (typeof current === 'number' && typeof value === 'number') return Math.fround(current) === Math.fround(value)
  if (!current || !value || typeof current !== 'object' || typeof value !== 'object') return false
  if (current.type === 'VARIABLE_ALIAS' || value.type === 'VARIABLE_ALIAS') {
    return current.type === value.type && current.id === value.id
  }
  const channel = (color, key) => key === 'a' && color.a === undefined ? 1 : color[key]
  return ['r', 'g', 'b', 'a'].every(key => Math.fround(channel(current, key)) === Math.fround(channel(value, key)))
}
