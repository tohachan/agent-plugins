---
name: sync-components
description: Capture profiled Storybook controls, compare them with editable Figma Desktop component masters, or push code-side design changes into those masters.
---

# Sync Storybook components

Use the consumer's `figma-components.json`, or an explicitly supplied profile. Rebuild its static Storybook after a code, token or story change. Run the installed [component CLI](../../scripts/components.mjs) with `--project <consumer-root>`.

- **Capture.** Run `node <cli> capture --project <root>` to inspect the rendered story, dimensions, text, colors and SVG before connecting to Figma.
- **Compare or review Figma changes.** With Desktop Bridge running in the target design file, run `node <cli> compare --project <root>`. Read the per-component differences and file key. Exit 3 signals drift. For a Figma-to-code change, use this read-only report to identify the affected component or token. Apply requested edits in the consumer's normal source, rebuild Storybook and compare again.
- **Push.** For a requested code-to-Figma update, inspect the comparison and target file. Run `node <cli> push --project <root> --file-key <key>`. Report node IDs, changes, conflicts and the final read-back. For a failure or interruption, compare again before deciding which change to retry.

The namespace and component key bind a master to the consumer. An existing unowned master requires the correct file-specific adoption ID in the profile. Configured color and dimension bindings refer to existing local variables. Resolve missing tokens via the project's token workflow. See the [component setup and profile](../../README.md#storybook-components).
