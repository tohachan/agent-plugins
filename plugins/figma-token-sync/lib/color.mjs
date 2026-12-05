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
