import assert from 'node:assert/strict'

export function withLocalStyles(state) {
  const { figma } = state
  const texts = [], shadows = []
  const fontName = { family: 'Inter', style: 'Regular' }
  figma.getLocalTextStylesAsync = async () => texts
  figma.getLocalEffectStylesAsync = async () => shadows
  figma.listAvailableFontsAsync = async () => [{ fontName }]
  figma.loadFontAsync = async () => {}
  figma.createTextStyle = () => {
    const style = {
      id: 'style-' + texts.length, fontName, fontSize: 12, lineHeight: { unit: 'AUTO' }, boundVariables: {},
      setBoundVariable(field, variable) {
        if (variable) {
          assert.equal(variable.resolvedType, 'FLOAT')
          this.boundVariables[field] = figma.variables.createVariableAlias(variable)
        } else delete this.boundVariables[field]
      },
      remove: () => texts.splice(texts.indexOf(style), 1),
    }
    texts.push(style)
    return style
  }
  figma.createEffectStyle = () => {
    const style = {
      id: 'effect-' + shadows.length, effects: [],
      get boundVariables() { return { effects: this.effects.flatMap(e => e.boundVariables?.color ?? []) } },
      remove: () => shadows.splice(shadows.indexOf(style), 1),
    }
    shadows.push(style)
    return style
  }
  figma.variables.setBoundVariableForEffect = (effect, field, variable) => {
    assert.equal(variable.resolvedType, 'COLOR')
    assert.equal(field, 'color')
    if (effect.type === 'INNER_SHADOW') assert.equal('showShadowBehindNode' in effect, false)
    return { ...effect, boundVariables: { color: figma.variables.createVariableAlias(variable) } }
  }
  return { ...state, texts, shadows }
}
