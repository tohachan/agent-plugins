// The supported canvas sample is a horizontal sRGB gradient or a uniform solid border.
export const canvasTypes = new Set(['gradient', 'border'])
export const compositeTypes = new Set(['gradient', 'border', 'strokeStyle', 'cubicBezier'])
const strokeStyles = ['solid', 'dashed', 'dotted', 'double', 'groove', 'ridge', 'outset', 'inset']

function fields(value, keys) {
  if (!value || Array.isArray(value) || typeof value !== 'object' ||
      Object.keys(value).length !== keys.length || !keys.every(key => Object.hasOwn(value, key))) {
    throw Error('Expected fields ' + keys.join(', '))
  }
}

export function compositeCSS(type, value, component) {
  if (type === 'cubicBezier') {
    if (!Array.isArray(value) || value.length !== 4 || !value.every(Number.isFinite) ||
        ![value[0], value[2]].every(x => x >= 0 && x <= 1)) throw Error('Expected four cubicBezier coordinates, with x in [0, 1]')
    return 'cubic-bezier(' + value.join(', ') + ')'
  }
  if (type === 'strokeStyle') {
    if (!strokeStyles.includes(value)) throw Error('Unsupported strokeStyle; expected a CSS line style')
    return value
  }
  if (type === 'border') {
    fields(value, ['width', 'style', 'color'])
    if (parseFloat(component('dimension', value.width, undefined, true)) < 0) throw Error('Negative border width')
    return [component('dimension', value.width), component('strokeStyle', value.style), component('color', value.color)].join(' ')
  }
  if (!Array.isArray(value) || value.length < 2) throw Error('Expected at least two linear gradient stops')
  let previous = 0
  const stops = value.map(stop => {
    fields(stop, ['position', 'color'])
    const n = Math.max(0, Math.min(1, component('number', stop.position, undefined, true)))
    if (n < previous) throw Error('Expected nondecreasing gradient positions')
    previous = n
    const position = component('number', stop.position)
    const percent = typeof position === 'number' ? (n * 100) + '%' : 'calc(clamp(0, ' + position + ', 1) * 100%)'
    return component('color', stop.color) + ' ' + percent
  })
  return 'linear-gradient(90deg in srgb, ' + stops.join(', ') + ')'
}
