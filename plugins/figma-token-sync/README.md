# Figma Token Sync

Build CSS and TypeScript from DTCG tokens, exchange local Figma variables and styles, and publish editable components from selected Storybook stories. Requires Node 24.15 or later. The build and drift check use Node built-ins and work offline.

## Install and connect

From the local marketplace checkout, run `scripts/install.sh --local --plugin figma-token-sync`. Claude Code and Codex load the `sync-tokens` and `sync-components` skills from their installed plugin. The same CLI runs directly from a pinned checkout or a copy of this plugin directory under consumer tooling. Vendor the whole plugin directory, including `scripts/`, `lib/`, `profiles/schema.json` and the license. This gives local npm scripts and CI a versioned executable independent of an agent cache.

Bridge commands use the separate [southleft/figma-console-mcp](https://github.com/southleft/figma-console-mcp) Local Mode server and its Figma Desktop Bridge development plugin. The tested upstream revision is `d06223f3a9e45763bfd9abcf53c25b47b3519939` (2.5.1, MIT). Use the manifest in the permanent upstream checkout. Open the target Figma Design file, run the plugin and leave its panel open. Set the profile's `bridge.command` and `bridge.args` to launch the upstream local stdio server from the consumer directory. For example, `{"command":"node","args":["/absolute/path/to/figma-console-mcp/dist/local.js"]}`. The bridge uses loopback WebSockets, normally on port 9223. The Plugin API operations used here work without a REST credential.

## Adopt a profile

1. Choose a matching [example profile](examples/factory-inspector.json) or the [minimal fixture](tests/fixtures/minimal/figma-token-sync.json). Save it under the consumer root as `figma-token-sync.json`. The [JSON Schema](profiles/schema.json) describes every field. Name canonical files and generated outputs relative to that root. Give the light and dark palettes distinct real collection names, declare primitive scopes, and list the text/effect style namespaces the project owns. Configure the commands that should validate a pull as arrays of executable and arguments.
2. Keep the consumer's canonical design tokens and existing CSS/TS import paths. As a pilot, copy the current consumer tree into an isolated working directory including relevant uncommitted sources. Exclude local credentials and previous sync records. Run the new build there and compare its CSS, typed exports, both themes and application checks with the originals.
3. Point existing npm scripts at this CLI. For example, with the pinned plugin at `tooling/figma-token-sync`, set `tokens:build` to `node tooling/figma-token-sync/scripts/cli.mjs build --project .`. Configure `tokens:check`, `tokens:plan`, `tokens:pull` and `tokens:push` similarly. Retain the consumer's Storybook imports, stories, toolbar, and commands such as `npm run check`. Record the canonical location, skill name and consumer checks in its agent instructions.
4. For rollback, restore the previous npm command bindings and the pre-pilot canonical files, then rebuild with the original consumer tooling. A code rollback only affects the checkout. Use the saved raw Figma snapshot to review and reconcile a previous Figma write before another push.

For the Factory Inspector pilot, start in an isolated copy with the working tree's canonical files, generated artifacts, package lock and tests. Save their current outputs before changing npm bindings. After installing dependencies using the consumer's lockfile and copying this plugin into `tooling/figma-token-sync/`, run:

```sh
cp tooling/figma-token-sync/examples/factory-inspector.json figma-token-sync.json
node tooling/figma-token-sync/scripts/cli.mjs check --project .
npm run tokens:build
npm run check
```

The first check compares the old generated files against the new compiler before overwriting them. Verify that the npm scripts call the vendored CLI and that the consumer gate covers both Storybook themes. Repeat build/check using the minimal fixture to exercise different names and paths without Storybook. For a live pilot, use a separate Figma Design file, pin its key, push twice and pull. The second push should report zero changes; compare the canonical files byte-for-byte after that pull. Change one managed variable in the test file and pull again to verify its reported path and CSS value.

## Commands

The CLI path resolves inside the plugin installation. Pass the project's path explicitly, including when invoking it from a different working directory.

```sh
node /path/to/figma-token-sync/scripts/cli.mjs build --project /path/to/consumer
node /path/to/figma-token-sync/scripts/cli.mjs check --project /path/to/consumer
node /path/to/figma-token-sync/scripts/cli.mjs status --project /path/to/consumer
```

| Action | Result |
| --- | --- |
| `build` | Regenerate CSS and typed theme values from the profile's five DTCG documents. |
| `check` | Compare both generated files with an offline compile and report stale output. |
| `status` | Probe Desktop Bridge and report connection, port, file count, key and name. |
| `plan` | Read the open file, produce a scoped write plan in the run directory, and report managed variable/style counts. |
| `push` | Compile, snapshot, save raw and canonical projections, recheck state, apply one Plugin API batch and verify read-back. |
| `pull` | Merge managed Figma data into canonical documents, rebuild outputs and execute consumer checks. Report added and changed token paths and skipped styles. |

Use `--profile relative/path.json` to choose another profile. Use `--file-key KEY` to pin bridge commands to a named Figma file. For a push, take the intended file key from `status`, inspect `plan` with that key, then use the same key with `push`. The CLI prints its JSON summary to stdout. Diagnostics and both output streams of configured checks go to stderr. Exit status 0 indicates success, 1 indicates an operation failed or the requested file is disconnected, and 2 indicates malformed CLI arguments.

Each bridge sync stores its raw input and derived files under the profile's snapshot directory. Ignore this directory in the consumer's Git configuration. The raw `before.json` holds Figma's inventory. The DTCG projection keeps existing code-only values alongside mapped Figma values. A failed check after a pull leaves the new canonical files, their generated outputs, a per-token diff and pre-pull copies of changed canonical files in the run record for review. Restore changed roles from `original/<role>.json` to the matching `files` entries and rebuild to undo that pull. Reconcile competing value edits before running either direction; a pull imports Figma values and a push applies code values. Both preserve unmatched resources. A rename or intentional deletion requires reconciling both sides. Overlapping pull/push processes in one consumer are rejected. Following an interrupted process, check the PID recorded in `<snapshots>/.active` and inspect the latest snapshot before clearing an abandoned lock.

## Supported data

The compiler supports sRGB colors, dimensions, durations, numbers, font families/weights, typography and shadow composites with DTCG references. Local Figma variables use one mode per managed collection. Managed styles use the configured prefixes and representable Plugin API properties. Unrepresentable styles are reported on pull; conflicts in managed styles stop the operation. The profile controls font substitutions, pixel conversion and CSS-only expressions. Verify the run's skipped items when moving between consumers.

Original compiler and sync adapter extracted from Factory Inspector. Upstream Desktop Bridge, its MCP server and the companion skills have independent releases. UI components, stories, palettes and consumer checks belong to each consumer.

## Storybook components

Use a separate consumer profile, `figma-components.json`. A consumer owns its stories, selectors, font faces, Figma bindings, adoption IDs and verification commands. Keep the namespace and per-component keys stable across renames. The minimal profile below captures one horizontal control. Add an `iconStoryId` with the same selector to capture an optional icon. A visible SVG in the base story represents a default icon.

```json
{
  "version": 1,
  "namespace": "sample-app",
  "storybookDir": "storybook-static",
  "bridge": { "command": "node", "args": ["tooling/figma/server.mjs"] },
  "components": [{
    "key": "primary-button",
    "name": "Button / Primary",
    "storyId": "controls-button--primary",
    "selector": "button",
    "font": { "family": "Inter", "style": "Medium" },
    "bindings": { "fill": ["colors-light", "primary"] }
  }]
}
```

Build the consumer’s Storybook. Capture uses the consumer’s `@playwright/test` or `playwright` installation to launch Chromium and render each profiled theme and state from the local static build. Install the configured font faces on the capture host and enable them in Figma. Capture checks the family and PostScript face actually used to render the label and reports a mismatch if Chromium substitutes a different face. Run the component CLI from any working directory.

```sh
node /path/to/figma-token-sync/scripts/components.mjs capture --project /path/to/consumer
node /path/to/figma-token-sync/scripts/components.mjs compare --project /path/to/consumer
node /path/to/figma-token-sync/scripts/components.mjs push --project /path/to/consumer --file-key TARGET_KEY
```

`capture` emits the desired models from rendered stories, including resolved label, geometry, colors and optional SVG. Its input is the configured static Storybook build, so rebuild after changing the component, theme or story. `compare` reports component node IDs, field differences and ownership conflicts from the active file. Use that report when reviewing Figma-side edits for changes to the consumer's component code. `push` captures again, takes a fresh comparison as its baseline, applies a scoped update and compares again. All three commands support `--profile relative/path.json`. The stdout payload is JSON. Exit 0 means success, 3 means a read-only comparison found differences, 1 indicates a conflict or failed operation and 2 indicates invalid arguments.

For an existing master, explicitly set `adopt` to a map from its Figma file key to its node ID, for example `{"TargetFileKey":"12:34"}`. Otherwise an unmanaged component with the requested name blocks the write. Component properties and managed layers are reconciled in place. Use the report to resolve competing edits or ambiguous children. After an interrupted write, compare the live file again. The capture model covers a centered horizontal control with an unwrapped text label and up to one flat, monochrome inline SVG. A variant matrix captures themes, interactive states and sizes from real stories. Figma groups the resulting masters in a local component set. Theme tokens remain in separate single-mode collections. Interactive behaviour, screen composition and other component structures remain consumer-owned. See the [component profile schema](profiles/components.schema.json).

## On-demand sync and conflict preference

Open the target design file, start Desktop Bridge and keep its window open. Read the file key from its URL and pin every sync to that key. If the project wraps the plugin with npm scripts, use those scripts for the entire sequence. They may run a required per-write token/style snapshot and DTCG plan. In Factory Inspector the commands are `tokens:sync`, `components:sync`, `components:compare` and `build-storybook`. From an installation without wrappers, use the two CLI paths shown below.

Create an optional `figma-sync.json` at the consumer root with `{"preference":"figma"}`. The choice applies to both domains. Precedence is `--prefer`, then the domain profile's optional `preference`, then the shared file, then the built-in `figma` default.

| Preference for `sync` | Outcome when designs differ |
| --- | --- |
| `figma` | Import supported Figma values. Rebuild and validate the code. Missing masters, unsupported design changes or changed ownership are reported for reconciliation. |
| `code` | Apply current canonical tokens or rendered stories to the pinned file. Create missing owned resources and verify read-back. |
| `decision` | Return the differences without updating either source. Exit 3 requests a choice. Rerun the same command with `--prefer figma` or `--prefer code`. |

A matching run succeeds without a design update. Token sync saves its local snapshot/plan and detects stale generated CSS/TypeScript. Directional `pull` and `push` explicitly select the source for that operation. Component `compare` is always read-only. Token-only entries absent from the other side are preserved and reported by `sync`; reconcile additions and removals explicitly. A structural conflict requires fixing the source or ownership even when a preference has been selected.

| Change | Sequence |
| --- | --- |
| Figma tokens or component appearance | Run token `sync --file-key KEY` with Figma priority, rebuild Storybook, compare components, then run component `sync --file-key KEY`. Inspect changed source, run consumer checks, and compare again. |
| Code tokens or React/stories | Run the token build and checks. For intentional code publication run token `sync --file-key KEY --prefer code`, build Storybook, compare components, then run component `sync --file-key KEY --prefer code`. Inspect the final read-back. |
| Empty file or newly added variants | Use the code publication sequence once to create the required collections, styles and masters. Subsequent calls can use the normal Figma-first default. |
| Review before choosing | Build Storybook. Run each domain's `sync --file-key KEY --prefer decision`, inspect the reports and repeat the affected command with the chosen preference. |

```sh
node /path/to/figma-token-sync/scripts/cli.mjs sync --project . --file-key KEY
node /path/to/figma-token-sync/scripts/components.mjs compare --project . --file-key KEY
node /path/to/figma-token-sync/scripts/components.mjs sync --project . --file-key KEY
```

For Figma-to-code component sync, configure `appearance` in the component profile. Set `state` to a dedicated project-relative JSON path, `css` to its dedicated generated stylesheet, and `build` to an argv array such as `["npm","run","build-storybook"]`. Initialize the stylesheet with component `build --project .` and import it in both the running application and Storybook. Keep the generated header when committing it. Each variant needs a selector for the real application control that distinguishes its theme, size and state. In the component profile use `cssSelector` for the control and the variant axes' `selector` for the theme, size and state refinements.

The import supports height, gap, padding, corner radius, text size, pixel line height, opacity and representable solid colors. A translucent background bound to its original Figma token preserves the CSS variable through `color-mix`. Configure the qualified mapping under `appearance.colorVariables`, for example `{"colors-dark":{"primary":"--primary"}}`. Rebinding a fill or label to another mapped local color imports its CSS variable and Figma binding together. Unknown mappings, non-normal blends and incompatible label/icon edits require review. Detached bindings are recorded per variant along with their literal values. Switching a dimension to a different token needs an updated profile mapping. Labels, icons, unsupported geometry and other structural changes remain visible in the conflict report. Imported values are written only after preflight, then the configured Storybook build runs, the actual story is captured again and compared with the live master. If the import fails verification the previous appearance files are restored and the build is retried. After a process interruption, inspect the PID in the adjacent `.sync-lock` before clearing an abandoned lock.

When a code change should replace an earlier imported override, edit or remove its entry in the configured appearance JSON. Remove the associated null binding override to restore its profile token. Regenerate the stylesheet with `node /path/to/figma-token-sync/scripts/components.mjs build --project .`, then rebuild Storybook and follow the code publication sequence. The application and Storybook share the committed state and stylesheet.

## Checks

From this plugin directory, run `node --test tests/*.test.mjs`. From the marketplace root run `scripts/test_install.sh` to exercise both local installers using isolated configuration directories.
