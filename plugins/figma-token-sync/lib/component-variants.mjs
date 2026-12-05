// Each expanded entry captures one real browser state and maps to one Figma master.
export function expandVariants(spec) {
  const {variants, key, name, bindings = {}, adopt = {}, cssSelector} = spec
  if (!variants) return [{key, name, bindings, adopt, cssSelector, ...(spec.layers && {layers: spec.layers}), ...(spec.libraryModes && {libraryModes: spec.libraryModes})}]
  if (!cssSelector) throw Error('A variant matrix requires a selector for the operational component: ' + key)
  const groups = []
  for (const axis of ['themes', 'states', 'sizes']) {
    const options = variants[axis] || []
    if (new Set(options.map(v => v.value)).size !== options.length) throw Error('Duplicate ' + axis + ' in ' + key)
  }
  for (const theme of variants.themes) {
    for (const state of variants.states || [null]) {
      for (const size of variants.sizes || [null]) {
        const variant = {Theme: theme.value}
        if (state) variant.State = state.value
        if (size) variant.Size = size.value
        const values = Object.values(variant)
        const base = groups.length === 0
        const mapped = {...bindings, ...size?.bindings}
        for (const k of size?.unbind || []) delete mapped[k]
        for (const [k, [collection, variable]] of Object.entries(mapped)) {
          mapped[k] = [theme.collections?.[collection] || collection, variable]
        }
        groups.push({
          key: base ? key : key + '::' + values.join(':'), componentKey: key, setName: name,
          variant, name: Object.entries(variant).map(([k,v]) => k + '=' + v).join(', '),
          cssSelector: theme.selector + ' ' + cssSelector + (size?.selector || '') + (state?.selector || ''),
          ...(theme.modes && {modes: theme.modes}),
          ...((spec.libraryModes || theme.libraryModes) && {libraryModes: {...spec.libraryModes, ...theme.libraryModes}}),
          theme: theme.value, interaction: state?.value || 'default',
          args: [size?.args, state?.args].filter(Boolean).join(';'),
          adopt: base ? adopt : {}, bindings: mapped,
        })
      }
    }
  }
  if (groups.length < 2) throw Error('A component set requires two or more variants: ' + key)
  return groups
}
