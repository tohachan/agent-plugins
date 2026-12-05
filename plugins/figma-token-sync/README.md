# Figma Token Sync

Build CSS and TypeScript from DTCG tokens, exchange local Figma variables and styles, and publish editable components from selected Storybook stories. Requires Node 24.15 or later. The build and drift check use Node built-ins and work offline.

## Quick start with a standalone token project

From the root of an `agent-plugins` checkout, initialize a project and verify its generated outputs.

```sh
plugin_dir="$PWD/plugins/figma-token-sync"
demo_dir=$(mktemp -d)
node "$plugin_dir/scripts/cli.mjs" init --project "$demo_dir"
node "$plugin_dir/scripts/cli.mjs" build --project "$demo_dir"
node "$plugin_dir/scripts/cli.mjs" check --project "$demo_dir"
```

`init` creates the missing token profile and five empty DTCG documents. Edit those documents under `tokens/canonical/` and rerun `build` to produce `src/styles/tokens.css` and `src/tokens/index.ts`. For a populated example with custom paths, see the [minimal fixture](tests/fixtures/minimal).

In an existing project, pass its root as `--project` and optionally a project-relative `--profile config/tokens.json`. Rerunning `init` preserves existing files byte for byte and creates missing documents at the paths in the existing profile. If it finds `.storybook/main.*`, the report suggests the token CSS import and component capture setup. The consumer owns its Storybook preview, package scripts and theme global.

For consumer variables linked to a published library, see [discovering published keys, syncing aliases and choosing fallback modes](docs/external-variables.md).

For timing curves, gradients, borders and italic type, see the [token formats and editable canvas samples](docs/composite-tokens.md).

Use the [managed variable lifecycle workflow](docs/token-lifecycle.md) to review and apply an ID-preserving rename or a reference-checked deletion.

Use the [common baseline workflow](docs/common-baseline.md) to distinguish a new token from a removal, review delete/edit conflicts and propagate confirmed deletions.

## Connect the example to Figma Desktop

Use the same shell as the quick start. Install the tested [southleft/figma-console-mcp](https://github.com/southleft/figma-console-mcp) revision in a permanent directory so Figma can keep using the imported development plugin. If you already have this revision built, set `bridge_dir` to that checkout and skip the installation commands.

```sh
bridge_dir="$HOME/.mcp-servers/figma-console-mcp"
mkdir -p "$HOME/.mcp-servers"
git clone https://github.com/southleft/figma-console-mcp.git "$bridge_dir"
git -C "$bridge_dir" checkout --detach d06223f3a9e45763bfd9abcf53c25b47b3519939
(cd "$bridge_dir" && npm ci && npm run build:local)
```

Open your target design file in Figma Desktop. In **Plugins → Development → Import plugin from manifest…**, select `figma-desktop-bridge/manifest.json` inside `$bridge_dir`. Run **Figma Desktop Bridge** and keep its panel open in that file. The Local Mode server uses loopback WebSockets, normally on port 9223. This sync uses the Plugin API and works without a REST credential.

Push and pull request CI builds that revision and tests the MCP handshake, the inputs for the two tools used by this plugin, and the disconnected Desktop response. To check another upstream revision, run the **Figma token sync** workflow manually with its upstream ref, or run the same check locally after building the server:

```sh
node "$plugin_dir/tests/integration/bridge-contract.mjs" "$bridge_dir/dist/local.js"
```

The check runs the server in a temporary home on a separate loopback port outside the Desktop Bridge discovery range. Live document acceptance uses the Desktop panel.

The initialized profile launches the upstream server directly over stdio. With the default installation path, check the responding file name and key.

```sh
node "$plugin_dir/scripts/cli.mjs" status --project "$demo_dir"
```

For a different checkout, pass `--bridge-entry "$bridge_dir/dist/local.js"` on the first `init`, or edit `bridge.args[0]` in the existing profile. With `bridge.command` set to `node`, a leading `~/` in its first argument resolves to the current user's home directory. Relative entry paths resolve from the consumer root.

To preview a write, use `plan --project "$demo_dir" --file-key KEY` with the same CLI and the key returned by `status`. See [on-demand sync](#on-demand-sync-and-conflict-preference) for the first write and subsequent updates.

## Adopt the plugin in your project

From the marketplace checkout, run `scripts/install.sh --local --plugin figma-token-sync` to install the skills for Claude Code and Codex. For local npm scripts and CI, use a pinned checkout or vendor the entire plugin directory, including its license.

1. Run `init --project /path/to/project` to create the consumer profile and canonical documents. Adjust its input paths, generated CSS and TypeScript paths, collection names, scopes, local style prefixes and validation commands. The [profile reference](profiles/README.md) describes the fields. For live sync, configure the server entry point as above.
2. Run `build` and `check` against the project's canonical files in an isolated copy. For an existing token system, save the current artifacts first and compare them with the generated files. Verify that the project's existing imports and theme selectors work with both themes.
3. Point the project's build and sync commands at the pinned CLI. Keep Storybook imports, stories, toolbar and project checks in the consumer. Record the canonical location, skill names and checks in the project's agent instructions.
4. For a live pilot, use a separate design file, pin its key, push twice, then pull. The second push should report zero changes. Compare canonical files before and after the pull. Change one managed variable in the pilot file and pull again to verify the reported path and CSS value.

The [second-consumer acceptance report](docs/second-consumer-acceptance.md) records a live token and Toggle round trip in an independent application and gives the steps for repeating it.

**Factory Inspector integration example.** The [Factory Inspector profile](examples/factory-inspector.json) shows how an existing project preserves its CSS/TypeScript output paths, typography and local validation commands. Its `tooling/figma/server.mjs` launcher belongs to that project. Other projects can use the upstream server directly as shown above. To roll back a migration, restore the original npm bindings and the pre-pilot canonical files, then rebuild. Use the saved Figma snapshot to review and reconcile any changes already written to the file.

### Trust the local consumer profile

Review profile changes before running a workflow in a checkout. Live commands start the configured `bridge.command` with `bridge.args`. Token imports (including offline imports) and syncs that rebuild or import local tokens run the configured `checks`. Component reconciliation can run `appearance.build` to rebuild Storybook. These are executable argument arrays launched from the consumer root with the invoking user's permissions. Recorded Figma data supplies token values. Executable paths and commands come from the consumer configuration.

## Replay a saved token exchange offline

Each live token plan or sync saves a raw `before.json` in its run record. A completed push also saves `after.json`. Copy one of these files into a reviewed CI fixture to reproduce what a pull would import. Snapshots contain local variable values, styles and file identity, so select fixtures appropriate for the repository's audience. The recording carries `snapshotVersion: 1`; unversioned raw token snapshots from plugin 0.3.0 are also supported. An unknown explicit version fails validation.

```sh
snapshot="$plugin_dir/tests/fixtures/replay/before.json"
node "$plugin_dir/scripts/cli.mjs" replay diff --snapshot "$snapshot" --project "$demo_dir" --file-key offline-example
node "$plugin_dir/scripts/cli.mjs" replay import --snapshot "$snapshot" --project "$demo_dir" --file-key offline-example
node "$plugin_dir/scripts/cli.mjs" replay check --snapshot "$snapshot" --project "$demo_dir" --file-key offline-example
```

The sample's first `diff` returns 3 and lists two incoming tokens in a newly initialized project. Choose `import` to apply them. The final `check` returns 0. In CI, run `replay check` against the canonical files and both generated outputs committed with the fixture. Paths passed to `--snapshot` resolve from the current working directory. Supply the optional `--file-key` to reject a recording from another file.

- `diff` computes incoming DTCG additions and updates against the current project and lists representable tokens present only in code. It preserves pull semantics for scoped names, aliases, units and browser-only expressions. The report compares token content within the profile's ownership.
- `check` also compares CSS and TypeScript on disk to a build of the projected canonical documents. Both read-only commands print JSON, return 3 on drift and 0 on equality, and skip the bridge, consumer commands and run-record writes.
- `import` applies the recorded pull, preserves code-only tokens, writes the generated outputs, saves a local run record with canonical backups, and executes the consumer's configured local checks. Replaying the same recording against the same baseline reproduces the token documents and generated outputs. Checks supplied by a consumer can have their own runtime or network requirements.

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

The compiler supports sRGB colors, dimensions, durations, numbers, font families/weights, typography and shadow composites with DTCG references. By default each variable collection has one mode. A profile can select two existing modes in a shared local color collection. See [theme collection mapping](profiles/theme-modes.md). Managed styles use the configured prefixes and representable Plugin API properties. Unrepresentable styles are reported on pull; conflicts in managed styles stop the operation. The profile controls font substitutions, pixel conversion and CSS-only expressions. Verify the run's skipped items when moving between consumers.

A pull preserves local variable bindings on text style font size, pixel line height and each shadow layer’s color. The compiler resolves these fields for both themes. A push reuses the physical variable identity. See [local style variable bindings](profiles/README.md#local-style-variable-bindings) for supported units and a canonical example.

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

The optional top-level `themeGlobal` identifies the Storybook global your preview decorator reads. It defaults to `theme`. For example, if the decorator reads `globals.colorScheme`, set `"themeGlobal": "colorScheme"` in `figma-components.json`. Use the global’s actual values in `variants.themes[].value`, such as `light` and `dark`. Capture sends `globals=colorScheme:light` or `globals=colorScheme:dark` to each story. The variant selector must match how the decorator marks the themed page.

Build the consumer’s Storybook. Capture uses the consumer’s `@playwright/test` or `playwright` installation to launch Chromium and render each profiled theme and state from the local static build. Install the configured font faces on the capture host and enable them in Figma. Capture checks the family and PostScript face actually used to render the label and reports a mismatch if Chromium substitutes a different face. Run the component CLI from any working directory.

```sh
node /path/to/figma-token-sync/scripts/components.mjs capture --project /path/to/consumer
node /path/to/figma-token-sync/scripts/components.mjs compare --project /path/to/consumer
node /path/to/figma-token-sync/scripts/components.mjs push --project /path/to/consumer --file-key TARGET_KEY
```

`capture` emits the desired models from rendered stories, including resolved label, geometry, colors and optional SVG. Its input is the configured static Storybook build, so rebuild after changing the component, theme or story. `compare` reports component node IDs, field differences and ownership conflicts from the active file. Use that report when reviewing Figma-side edits for changes to the consumer's component code. `push` captures again, takes a fresh comparison as its baseline, applies a scoped update and compares again. All three commands support `--profile relative/path.json`. The stdout payload is JSON. Exit 0 means success, 3 means a read-only comparison found differences, 1 indicates a conflict or failed operation and 2 indicates invalid arguments.

For an existing master, explicitly set `adopt` to a map from its Figma file key to its node ID, for example `{"TargetFileKey":"12:34"}`. Otherwise an unmanaged component with the requested name blocks the write. Component properties and managed layers are reconciled in place. Use the report to resolve competing edits or ambiguous children. After an interrupted write, compare the live file again. The capture model covers horizontal and vertical Auto Layout controls with one unwrapped text label, one optional flat monochrome inline SVG, a uniform border, a simple outer shadow and a solid focus ring. Keyboard focus and held-pointer active states are measured in the rendered stories. See [component geometry, states and bindings](docs/component-sync.md). A variant matrix captures themes, interactive states and sizes from real stories. Figma groups the resulting masters in a local component set. Theme variants can remap collection names or select an existing Figma mode for the master. Interactive behaviour, screen composition and other component structures remain consumer-owned. See the [component profile schema](profiles/components.schema.json).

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

The import supports measured dimensions, flex direction and alignment, gap, padding, corner radius, a solid border and outline, a simple outer shadow, text size, pixel line height, opacity and representable solid colors. A translucent background bound to its original Figma token preserves the CSS variable through `color-mix`. Configure the qualified mapping under `appearance.colorVariables`, for example `{"colors-dark":{"primary":"--primary"}}`. Rebinding a fill or label to another mapped local color imports its CSS variable and Figma binding together. Unknown mappings, non-normal blends and incompatible label/icon edits require review. Detached bindings are recorded per variant along with their literal values. Map a line-height rebind through `appearance.dimensionVariables` to retain the CSS variable and native Figma binding. Other dimension rebinds need a profile edit. Labels, icons, unsupported geometry and other structural changes remain visible in the conflict report. Imported values are written only after preflight, then the configured Storybook build runs, the actual story is captured again and compared with the live master. If the import fails verification the previous appearance files are restored and the build is retried. After a process interruption, inspect the PID in the adjacent `.sync-lock` before clearing an abandoned lock.

When a code change should replace an earlier imported override, edit or remove its entry in the configured appearance JSON. Remove the associated null binding override to restore its profile token. Regenerate the stylesheet with `node /path/to/figma-token-sync/scripts/components.mjs build --project .`, then rebuild Storybook and follow the code publication sequence. The application and Storybook share the committed state and stylesheet.

## Checks

From this plugin directory, run `node --test tests/*.test.mjs`. From the marketplace root run `scripts/test_install.sh` to exercise both local installers using isolated configuration directories.
