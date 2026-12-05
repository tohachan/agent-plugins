# Consumer profile v1

Place `figma-token-sync.json` at the project root, or pass its project-relative path with `--profile`. The [schema](schema.json) describes required fields. Paths always start at the consumer root given to `--project`, including when the CLI is invoked from an installed plugin. Try the [minimal example](../tests/fixtures/minimal/figma-token-sync.json) with the [quick start](../README.md#quick-start-with-a-standalone-token-project). The [Factory Inspector profile](../examples/factory-inspector.json) shows a consumer with its own output paths and bridge launcher.

| Field | Meaning |
| --- | --- |
| `files` | Five DTCG JSON input paths. Keys identify roles (light/base colors, dark overrides, shared primitives, text styles, effect styles). File names are arbitrary. |
| `outputs` | Generated CSS custom properties and typed TypeScript exports. |
| `themes` | CSS selectors for the light/base and dark override blocks. |
| `figma.collections` | Exact local collection names for the three variable roles. By default each has a distinct, single-mode collection. |
| `figma.stylePrefixes` | Name prefixes identifying owned local text/effect styles of each kind. An empty list gives the project no prefix matches for that kind. |
| `figma.modes` | Optional names of the two existing modes in a shared color collection. See [theme collection mapping](theme-modes.md). |
| `figma.libraryModes` | Optional mapping from published collection key and local role to library mode name. See [published variable keys and fallbacks](../docs/external-variables.md). |
| `figma.rootPixels` | Positive px-per-rem conversion in the Figma adapter. CSS keeps the source units. |
| `figma.fontFallbacks` | Preferred Figma faces for generic CSS family names. |
| `figma.scopeRules` | Ordered rules for a variable's type and optional name regular expression. The first match supplies its picker scopes. |
| `figma.cssExtension`, `figma.figmaExtension` | DTCG extension keys for browser-only dimension expressions and Figma names and style bindings. |
| `snapshots`, `checks` | Project-relative snapshot directory and ordered check commands as argv arrays. Use an empty list for consumers with no additional checks. |
| `bridge` | Optional executable and args for a local stdio MCP server. Offline build and check work independently of the bridge. |
| `generatedNotice` | Optional single-line generated comment for compatibility with existing output files. |

## Canonical documents

A token has a `$value`, a string `$description` and a `$type` (possibly inherited from its group). A reference such as `{brand.accent}` resolves to a token of the same type. Groups flatten into hyphen-separated CSS names; a clash is reported. Light colors supply defaults for missing dark overrides. Aliases preserve CSS `var()` references, while the TypeScript export resolves values for each theme. Shared primitives and composites are available to both themes.

The offline compiler accepts sRGB colors with numeric components and optional alpha, dimensions (px/rem), durations (ms/s), unitless numbers, font families and weights, typography composites and shadow composites/lists. Typography emits CSS font shorthand plus a separate tracking property. A dimension can carry a browser-only length or three-length `clamp()` in `$extensions[figma.cssExtension].expression` and a concrete DTCG reference size. Supported Figma resources and CSS/TS output are intentionally bounded to this format.

Run `build` to regenerate both artifacts, and `check` to compare their contents without writing them. Both commands validate reference types, unresolved references, cycles and conflicting public names. Run from a normal Node installation (>=24.15) with no MCP connection.

## Local style variable bindings

For text styles, the exchange supports bindings on `fontSize` and `lineHeight`. For drop shadows and inner shadows, `effects.0.color` addresses the first layer's color, `effects.1.color` the second, and so on. Run `pull` to import bindings from a managed style. The token retains a portable DTCG `$value` and records the physical variable targets in `$extensions`, under the key configured by `figma.figmaExtension`. For example, a typography token could contain this extension:

```json
{
  "$extensions": {
    "example.design": {
      "bindings": {
        "fontSize": { "role": "primitives", "path": "size.body" },
        "lineHeight": { "role": "primitives", "path": "leading.body", "unit": "PIXELS" }
      }
    }
  }
}
```

Use the canonical dotted token path and the role of its Figma collection. In a shadow token, a binding such as `"effects.0.color": { "role": "colors-dark", "path": "surface.shadow" }` selects that variable even when the light collection has a different variable with the same name. On Starter the physical variable stays fixed across themes. In a shared multi-mode palette, the same variable follows the active theme. CSS and TypeScript resolve the bound fields accordingly.

A bound font size or pixel line height accepts a dimension or a number measured in pixels. The offline compiler can express a percentage binding using a number, such as `150` for 150%, and the unit `PERCENT`. Figma Desktop converts a bound text style line height to pixels. A live push rejects a percentage binding before writing. Use an unbound percentage line height in Figma to retain percentage behavior. A DTCG typography composite keeps a unitless `lineHeight` fallback, such as `1.5`. The compiler uses the binding to emit the actual pixel length or percentage. A plain DTCG alias without binding metadata retains its existing code-side meaning.

When a style binds its font size, an unbound line height in pixels and an unbound tracking value in percent retain their native units in the same extension. For example, `"textMetrics": { "lineHeight": { "unit": "PIXELS", "value": 24 }, "letterSpacing": { "unit": "PERCENT", "value": 10 } }` compiles to a 24px line height and 0.1em tracking. A font-size change from 20px to 30px therefore changes the effective tracking from 2px to 3px and keeps the line height at 24px. Edit these native values in `textMetrics` when publishing code-side changes.

After editing the bindings, run `build`, inspect `plan --file-key KEY`, then `push --file-key KEY` and check the read-back. For shadow layers, review the layer indices after reordering the composite. Keep field bindings on explicit composite fields. A pull materializes any composite alias that needs its own field bindings.

For component text layers, declare `bindings.lineHeight` on the control. For code import, map each selectable token in the component profile’s `appearance.dimensionVariables`. See [component geometry, states and bindings](../docs/component-sync.md).

Use the optional `figma.sampleNamespace` to exchange gradient and border specimens in the active file. The configured Figma extension on a typography token also accepts `fontStyle`. [Composite tokens and italic type](../docs/composite-tokens.md)
