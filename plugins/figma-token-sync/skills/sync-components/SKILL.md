---
name: sync-components
description: Capture Storybook themes, sizes and interaction states, compare Figma masters and synchronize editable components using the consumer's conflict preference.
---

# Sync Storybook components

Read the consumer's component profile and README. Use its documented wrappers for build, comparison and sync, including any required token/style snapshot and DTCG plan before writing to Figma. With a direct installation, use the [component CLI](../../scripts/components.mjs) with `--project <root>` and `--file-key <target-key>` for sync, pull and push.

1. Open the target Figma Design file and keep its Desktop Bridge panel open. If tokens changed, synchronize them first using the token skill. Build the consumer's static Storybook after source, theme, token or story changes.
2. Run `capture` to inspect computed story values or `compare` to inspect the active file's masters, variants, ownership, values and bindings. An initial read-only comparison can report missing masters.
3. Run `sync` with the intended file key. The default `figma` preference imports supported appearance changes into the consumer's tracked state and CSS, rebuilds Storybook and verifies the live result. `code` publishes the rendered stories as local Figma masters. Use `--prefer code` for a deliberate code-side edit or the initial creation of component sets. `decision` returns differences (exit 3) until the user chooses `--prefer figma` or `--prefer code`. A structural conflict requires source reconciliation. Explicit `pull` or `push` selects the corresponding direction.
4. Review changes and node IDs, run the consumer's checks and compare again. To change or remove an imported override in code, edit the configured appearance JSON, run component `build` to generate its CSS, rebuild Storybook, compare and sync with code priority.

Match the component profile’s `themeGlobal` to the global read by the Storybook preview decorator. The default is `theme`. Verify both theme selectors against the rendered control with `capture`.

A shared palette uses the mode selections in the component profile. Compare the master's explicit mode and follow bound colors under that mode. See [theme collection mapping](../../profiles/theme-modes.md).

The optional shared `figma-sync.json` accepts `{"preference":"figma"}`, `"code"` or `"decision"` as the preference value. A domain profile overrides the shared setting; a `sync --prefer` argument overrides both. See the [README and supported appearance fields](../../README.md#on-demand-sync-and-conflict-preference).

For vertical Auto Layout, stroke, shadow, keyboard focus, held-pointer active states or line-height rebinds, read [component geometry, states and bindings](../../docs/component-sync.md). Compare the actual variant in each configured theme and inspect a second push for unchanged IDs and properties.

For a multi-text card, inspect the profile’s keyed text and instance layers, their child master story, and the consumer’s use of appearance JSON in its runtime copy. Verify the same child IDs and any designer-owned overrides after both directions. For an opacity binding, compare the percentage token (0–100) with the computed CSS/native value (0–1) and use `appearance.numberVariables` for rebindings. [Composition and opacity workflows](../../docs/component-sync.md)
