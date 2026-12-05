import { finite, px, rgba } from './color.mjs'

// This function is also serialized into the Plugin API write script.
export function faceWeight(style) {
  if (typeof style !== 'string') return
  const weights = {
    thin: 100, hairline: 100, ultralight: 200, extralight: 200, light: 300,
    book: 400, roman: 400, regular: 400, normal: 400, medium: 500,
    semibold: 600, demibold: 600, bold: 700, extrabold: 800, ultrabold: 800,
    heavy: 900, black: 900, extrablack: 950, ultrablack: 950,
  }
  const face = style.toLowerCase().replace(/[ -]/g, '')
  const name = face === 'italic' ? 'regular' : face.replace(/italic$/, '')
  return Object.prototype.hasOwnProperty.call(weights, name) ? weights[name] : undefined
}

export function typography(style) {
  const size = style.fontSize
  const spacing = style.letterSpacing
  const line = style.lineHeight
  // Named italic faces can expose an equivalent ital axis. Preserve all other axis limits.
  const axes = style.fontName?.variationSettings ?? {}
  const customAxis = Object.entries(axes).some(([axis, value]) =>
    !(axis === 'ital' && value === (/italic$/i.test(style.fontName.style) ? 1 : 0) || axis === 'slnt' && value === 0 || axis === 'wght' && value === faceWeight(style.fontName.style)))
  if (customAxis ||
      style.textCase && style.textCase !== 'ORIGINAL' || style.textDecoration && style.textDecoration !== 'NONE' ||
      style.leadingTrim && style.leadingTrim !== 'NONE' || style.textWrapStyle && style.textWrapStyle !== 'AUTO' ||
      style.paragraphIndent || style.paragraphSpacing || style.hangingList || style.hangingPunctuation || style.listSpacing) return
  const face = style.fontName?.style?.toLowerCase().replace(/[ -]/g, '')
  if (!face || /oblique/.test(face)) return
  const weight = style.fontWeight ?? faceWeight(face)
  if (!style.fontName?.family || !(size > 0) || !Number.isFinite(weight)) return
  if (!['PERCENT', 'PIXELS'].includes(spacing?.unit) || !['PERCENT', 'PIXELS'].includes(line?.unit)) return
  return {
    fontFamily: style.fontName.family, fontSize: px(size), fontWeight: weight,
    letterSpacing: px(spacing.unit === 'PERCENT' ? spacing.value * size / 100 : spacing.value),
    lineHeight: finite(line.value / (line.unit === 'PERCENT' ? 100 : size)),
  }
}

export function shadows(style) {
  if (!style.effects.length || style.effects.some(effect =>
    !['DROP_SHADOW', 'INNER_SHADOW'].includes(effect.type) || effect.visible === false ||
    effect.blendMode && effect.blendMode !== 'NORMAL' || effect.showShadowBehindNode === false)) return
  return style.effects.map(effect => ({
    color: rgba(effect.color), offsetX: px(effect.offset.x), offsetY: px(effect.offset.y),
    blur: px(effect.radius), spread: px(effect.spread ?? 0), inset: effect.type === 'INNER_SHADOW',
  }))
}
