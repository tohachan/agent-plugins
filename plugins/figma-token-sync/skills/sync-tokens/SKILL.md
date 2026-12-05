---
name: sync-tokens
description: Synchronize profiled DTCG tokens and local Figma styles with the project's conflict preference, preview writes and verify generated CSS and TypeScript.
---

# Sync project tokens

Read the consumer's README and token profile. Use its documented npm wrappers when present, including its pre-write snapshot and validation steps. For a direct installation, invoke the [token CLI](../../scripts/cli.mjs) with `--project <root>`.

For a new consumer, run `init --project <root>`, review the generated profile, and run `build` and `check`. Use `replay diff --snapshot FILE --project <root>` or the corresponding `replay check` for an offline token recording. To apply it locally, run `replay import` with the same options and inspect the run record. Review the consumer's configured checks before importing.

1. Open the target Figma Design file and keep Desktop Bridge running. Run `status`, confirm the design file and use its key on all subsequent commands.
2. After changing code tokens, run `build` then `check`. For a deliberate publication, inspect `plan --file-key KEY`, then run `sync --file-key KEY --prefer code`. Bootstrap an empty Figma file this way. Read back the creations and updates.
3. For normal reconciliation use `sync --file-key KEY`. The default `figma` preference imports supported Figma changes and runs consumer checks. The optional project-root `figma-sync.json` sets `preference` to `figma`, `code` or `decision` for both domains. A token profile setting overrides the shared file, followed by the invocation's `--prefer`. In `decision` mode report the differences and await the caller's explicit choice before retrying with a side. Directional `pull` and `push` deliberately select Figma or code.
4. Review the scoped record, skipped values, code-only items, canonical diff and generated outputs. Rebuild the real Storybook, compare components and use the component skill with the same intended side. Run the consumer's full checks after pulling.

For gradients and solid border samples, verify the configured sample namespace, plan entries and recorded node IDs. For italic text, verify the installed family, weight and face. See [composite tokens and italic type](../../docs/composite-tokens.md).

Use the profile's collection strategy. For shared palettes verify that both configured mode names already exist and check the per-mode plan against the intended local collection. See [theme collection mapping](../../profiles/theme-modes.md).

For a published variable, run `libraries` on the consumer file and select its collection with `--collection-key`. Match the published collection and variable keys in the canonical extension and the read-back. Check the fallback against the intended library mode. See [external variable workflows](../../docs/external-variables.md).

When a managed text or effect style uses variables, inspect the binding entries in its canonical extension and compare the variable IDs in the snapshot and read-back. Check that a bound line height uses pixels before pushing to Figma. Review the layer index for each bound shadow color. See [local style variable bindings](../../profiles/README.md#local-style-variable-bindings).

See the [ordered workflows and recovery guide](../../README.md#on-demand-sync-and-conflict-preference).

For an intentional rename or deletion, use the dedicated `scripts/lifecycle.mjs` command and review the plan for the pinned file before applying it. See [token lifecycle](../../docs/token-lifecycle.md).

For a tracked project, inspect the live plan’s `threeWay.changes` before picking a direction. Review `deleted-figma` against its canonical paths and pass the recorded plan to `accept-deletions`. Use the native lifecycle procedure for `deleted-code` and reconcile identity or delete/edit conflicts explicitly. [Common baseline workflow](../../docs/common-baseline.md)
