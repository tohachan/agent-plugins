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
| `figma.rootPixels` | Positive px-per-rem conversion in the Figma adapter. CSS keeps the source units. |
| `figma.fontFallbacks` | Preferred Figma faces for generic CSS family names. |
| `figma.scopeRules` | Ordered rules for a variable's type and optional name regular expression. The first match supplies its picker scopes. |
| `figma.cssExtension`, `figma.figmaExtension` | DTCG extension keys for browser-only dimension expressions and Figma naming metadata. |
| `snapshots`, `checks` | Project-relative snapshot directory and ordered check commands as argv arrays. Use an empty list for consumers with no additional checks. |
| `bridge` | Optional executable and args for a local stdio MCP server. Offline build and check work independently of the bridge. |
| `generatedNotice` | Optional single-line generated comment for compatibility with existing output files. |

## Canonical documents

A token has a `$value`, a string `$description` and a `$type` (possibly inherited from its group). A reference such as `{brand.accent}` resolves to a token of the same type. Groups flatten into hyphen-separated CSS names; a clash is reported. Light colors supply defaults for missing dark overrides. Aliases preserve CSS `var()` references, while the TypeScript export resolves values for each theme. Shared primitives and composites are available to both themes.

The offline compiler accepts sRGB colors with numeric components and optional alpha, dimensions (px/rem), durations (ms/s), unitless numbers, font families and weights, typography composites and shadow composites/lists. Typography emits CSS font shorthand plus a separate tracking property. A dimension can carry a browser-only length or three-length `clamp()` in `$extensions[figma.cssExtension].expression` and a concrete DTCG reference size. Supported Figma resources and CSS/TS output are intentionally bounded to this format.

Run `build` to regenerate both artifacts, and `check` to compare their contents without writing them. Both commands validate reference types, unresolved references, cycles and conflicting public names. Run from a normal Node installation (>=24.15) with no MCP connection.
