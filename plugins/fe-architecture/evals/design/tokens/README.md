# Token ownership experiment

The example has three named semantic colors, light and dark modes and an intra-mode color alias. [profile.json](profile.json) binds its [guide](DESIGN.md) and [theme](theme.css). The two ownership choices apply to the same theme. Select one per project.

| Owner | Review and edit | Regenerate |
| --- | --- | --- |
| Design guide | The fenced YAML token map in the guide | The dedicated generated CSS file |
| CSS | The selected CSS custom properties | The fenced YAML block in the guide, preserving other prose |

Set `FE_CHECK_DEPENDENCIES` to the absolute directory containing the project's reviewed `js-yaml` and `postcss` installations. Run these commands from this example directory. The CLI prints the derived file; direct output to a temporary file before replacing an existing input.

```sh
node project.mjs --owner guide --tailwind --check
node project.mjs --owner css --tailwind --check
```

Without `--check` the output is the regenerated downstream artifact. Only enable `--tailwind` where the consumer maps those semantic variables to Tailwind v4 colors. It emits or validates the corresponding `@theme inline` declarations. Try changing the dark ink value in the selected source, regenerating, and checking again. Removing a token, changing a mapped alias, creating a cycle or redirecting a Tailwind mapping is covered by the [regression tests](../../../checks/tests/design-projection.test.mjs).

The supported subset is deliberately small: six-digit hex colors, named `:root` and `.dark` rules, and references within one mode. It retains the alias rather than flattening equal color values. Select another adapter for a different CSS cascade, composite tokens, additional modes or another token schema. The prototype emits the entire dedicated CSS output in guide-owned mode. Keep unrelated hand-authored styles in a separate stylesheet.

### What the upstream CLI covers

The Google DESIGN.md specification accepts YAML front matter and fenced YAML and currently identifies its schema as alpha. The official CLI implements lint, diff, DTCG output and Tailwind exports. [Format](https://github.com/google-labs-code/design.md/blob/main/docs/spec.md) · [CLI](https://github.com/google-labs-code/design.md/tree/main/packages/cli)

We inspected the published `@google/design.md@0.4.0` manifest and integrity, then exercised its bundled CLI on the example outside the plugin's dependency tree. Its diff detected both a change to dark ink and the affected action color. DTCG export produced JSON, and a flat-palette control produced a v4 `@theme` block. For nested mode colors in this example, v4 CSS export instead rejected the derived dotted name `light.ink`. The scoped projection maps mode selectors and semantic aliases explicitly. Static lint reported a 1:1 foreground/background pair as a warning; it cannot inspect the computed browser cascade, focus states or overlays.

Projects adopting the upstream CLI should review the exact artifact and dependency lock, pin it and decide which findings fail CI. There is no automatic CLI invocation on ordinary profile validation or agent installation.
