# Frontend Architecture

Use this plugin when changing a frontend's public imports, routes, UI, data contracts or verification. Choose the project's active modules in a versioned profile. The twelve skills read that profile in Claude Code and Codex. A consumer can also run the packaged lint and platform checks in its own CI.

For a new component, the UI skill checks the owning package for an applicable generator or template and uses it. A package without one receives a reusable local template derived from its stack, comparable components and their callers. Bind an existing generator with `commands.component`. The optional `settings.ui.componentFiles` policy enforces a physical line limit and one top-level component in supported React source. [Component creation](skills/ui/component-creation.md) · [Executable checks](checks/README.md#component-files)

## Install and select a profile

Run the installer from a checkout of this marketplace. Start a new agent session after installation.

```sh
scripts/install.sh --local . --plugin fe-architecture
```

Use `--codex` or `--claude` to select one host. To test a plugin checkout directly in Claude Code, run `claude --plugin-dir ./plugins/fe-architecture`. Use the name shown in Codex's skill picker or name the skill in the prompt, for example “Use fe-architecture:architecture to review this import.” In Claude Code use `/fe-architecture:architecture` followed by the request. [Marketplace installation options](../../README.md#install)

Copy [minimal.json](profiles/minimal.json) or [full.json](profiles/full.json) into the consumer as `frontend-architecture.json`. Adapt the paths, actual commands, component catalog and policy values before enabling the gates. Minimal describes a three-layer JavaScript client. Full shows a TypeScript application with a six-layer architecture, server-rendered routes, two locales, a shared UI catalog and a generated service client.

The nearest profile between each affected file and its workspace root owns that file. Profile paths are relative to the directory containing the profile. A nested profile replaces its parent for that package. For a change spanning packages, validate and run the appropriate checks in each package. Tools can use [findProfile](profiles/find.mjs) for the same lookup. With no profile, the skills follow the repository's existing conventions and report what they could verify.

| Profile field | Contract |
| --- | --- |
| `version` | Use the integer `1`. |
| `technologies` | Optional library bindings such as `{"view":"react","query":"tanstack-query"}` or `{"view":"vue"}`. Use `settings.state.library` when the project has a shared client store. |
| `modules` | Unique IDs select the applicable policy. An empty array selects no modules. Installing a skill does not enable its module. |
| `settings` | Optional bindings for people and agents, such as routes, locale sources, schema and generated paths, build outputs and budgets. The local test harness supplies these values to the relevant runtime checks. |
| `checks` | Optional executable adapter configuration. Layer names run from lowest to highest; paths such as `uiDir` are relative to `sourceDir`, while aliases, generated outputs and ignore globs are relative to the profile root. Match control mappings to the consumer's available components. |
| `commands` | Optional named commands that already exist in the consumer. Verify them in its scripts or CI. The validator reads configuration as data and executes no command strings. |

Validate a profile with Node.js from the marketplace checkout. Diagnostics identify invalid options. Machine-readable fields and allowed values are in [the JSON Schema](profiles/schema.json); the validator also checks references between layer lists and validates adapter options.

```sh
node plugins/fe-architecture/profiles/validate.mjs plugins/fe-architecture/profiles/minimal.json plugins/fe-architecture/profiles/full.json
node --test plugins/fe-architecture/profiles/profile.test.mjs
```

## Select modules independently

| Module | Project decision |
| --- | --- |
| `architecture` | Ordered layers, slice and service/primitive public entries, ownership and composition. |
| `typescript` | Strict caller checks, explicit boundary types and reasoned line-scoped exceptions. |
| `ui` | Discover and use component scaffolds, keep components focused, and exercise public control, keyboard and focus contracts. |
| `tokens` | Semantic colors, typography and spacing, theme modes and data-derived geometry. |
| `i18n` | Matching locale resources, accessible copy and language selection. |
| `routes` | Registered public pages, metadata, navigation, errors and coverage. |
| `ssr` | First-response metadata, request isolation, hydration and response behavior. |
| `api` | Typed services and data transformations, cache consistency, validation and fixture isolation. |
| `codegen` | Versioned schema, reproducible client generation and drift checks. |
| `state` | Store ownership and stable selection across related and unrelated updates. |
| `storybook` | Colocated catalog entries, index coverage, interactions and accessibility. |
| `slice-docs` | Current slice-root guides with actual consumers, invariants and verification. |
| `testing` | Behavioral helper coverage, isolated scenarios, public routes and local fixtures. |
| `performance` | Production assets, interaction budgets and repeated lifecycle measurements. |
| `workflow` | Optional specification, clarification, planning, tasks, review, implementation and policy amendment. |
| `operations` | Pinned runtime and lockfile, development and production entry points, local and CI gates. |

For a localized SPA, enable `routes` and `i18n` and test client navigation and locale changes. For single-language SSR, enable `routes` and `ssr` and check server HTML, hydration and request isolation in that language. Enabling all three adds parallel locale requests, localized server metadata and persistence through navigation and reload. The `api` module can cover a handwritten service without `codegen`. A project with no shared store, catalog or router can leave those modules out. Select `workflow` only if the team wants the seven delivery procedures.

With an explicit `technologies` object, `view: "react"` selects hook checks independently of `ui` and the React JSX accessibility rules when `ui` is active. An explicit `checks.reactHooks` switch wins. Other view libraries can use the JS/TS checks alongside their own template and accessibility adapters. `query: "rtk-query"` enables the RTK endpoint-builder type convention when the API module checks TypeScript; `"tanstack-query"` keeps the shared TypeScript service checks and uses project tests to exercise query keys and cache updates. Existing profiles without `technologies` keep their previous lint defaults. Library identifiers use lowercase names; other names select the common checks.

For visual decisions, `settings.ui.designGuide` can point to a package-relative Markdown handbook such as `DESIGN.md`. Set it on projects with maintained guidance. The UI skill traces a choice from the relevant section to public component props and a runnable example. A [matched dense-table evaluation](evals/design/README.md) illustrates the distinction between a supported prop and a project-specific choice. See the [token ownership experiment](evals/design/tokens/README.md) for independently reproducible theme projections.

The full profile enables four optional policies for skill-guided implementation and review. Set a field to `true` to apply it when its module is active. When a field is absent or false, follow the project’s established convention for that decision.

| Setting | What to verify |
| --- | --- |
| `settings.routes.pageOwnsNavigation` | The page owns route parameters, cross-page destinations and route-level recovery. Reusable UI can receive a link, destination or action from its caller. |
| `settings.ui.formOwnsDraft` | The feature shell coordinates the action and selection. Input values and transient validation stay in the form. |
| `settings.ui.narrowFirst` | Design the narrow layout first and exercise the same action at wider widths. |
| `settings.testing.colocateComponentTests` | Each new or changed exported form or component has a behavioral spec beside its implementation. Verify rendering or interaction through the public UI. |

## Activate ordinary edits

To generate project instructions explicitly, run the CLI from the consumer with the path to the pinned plugin checkout. First adapt the profile's commands to that project.

```sh
plugin=./tools/agent-plugins/plugins/fe-architecture
node "$plugin/profiles/init.mjs" --claude
node "$plugin/profiles/init.mjs" --claude --write
node "$plugin/profiles/init.mjs" --claude --check
```

Preview prints a Git diff. Apply creates or updates a checksummed block in `AGENTS.md` beside the nearest profile, selects skills for the enabled modules and lists the configured commands. `--claude` adds a single `@AGENTS.md` import while preserving an existing import or symlink to the same local file. Text outside the managed block stays byte-for-byte intact. The check exits 0 when current, 1 for drift and 2 for conflicting input or a command error. If someone edited a managed block, move the local guidance outside it and restore the previous generated text, or remove that entire block before regenerating. The installer only installs the plugin.

Pass a package directory as the positional argument. The default lookup boundary is its containing Git checkout (the given directory outside Git); use `--workspace DIR` to supply an explicit boundary. The CLI uses Node and Git for the diff, and treats commands as data. Writers serialize in `.fe-architecture-init.lock` beside the profile. After an interrupted process, check that no initializer is running before removing a stale lock directory and retrying.

For projects maintaining instructions by hand, adapt the following policy to the enabled modules. Use `@AGENTS.md` in the corresponding `CLAUDE.md` and keep the profile's commands in sync with CI.

```markdown
Read the nearest frontend-architecture.json for each affected file. For an enabled
module, apply its engineering skill during ordinary changes as well as explicit
reviews. Follow a real caller through the public entry before editing its owner.
Use architecture for placement, api for service changes, ui for controls and
tokens, testing for verification, and slice-docs for new or changed slice guides.
With architecture enabled, pages and widgets compose public UI or delegate to
typed feature/entity operations. Features own actions and form drafts, entities
own reusable domain concepts, and shared services own transport contracts.
Use named public imports across slice boundaries and relative imports within a
slice. With routes and SSR enabled, pages own their server-rendered metadata.
With ui enabled, use the matching shared component through its public primitive
path whenever it supports the required behavior and accessibility, including
when refactoring an existing control. Keep semantic structure and hidden form
inputs native. For a necessary visible native control, document the missing
capability at its use site and preserve keyboard, focus and form behavior.
With tokens or i18n enabled, use the configured semantic tokens or localized
visible and accessible names. With storybook enabled, give each public primitive
a colocated, indexed example and test its primary interaction. With api enabled,
type operation inputs and results and narrow external values. With codegen
enabled, regenerate and review committed outputs together with the schema.
With testing enabled, cover business decisions and exported helpers near their
implementation. Exercise registered public routes, narrow-screen actions and
SSR in each configured locale when those capabilities are enabled.
For a regression or changed contract, demonstrate the intended failure against
the old behavior and rerun the same assertion after the edit. Run the affected
checks during the change and the configured full gate before handoff. Report
the commands, results and any unverified behavior.
Use delivery workflow commands when the workflow module is enabled.
```

With `workflow` disabled the five engineering skills and configured checks still govern everyday edits. A task that changes an interface still needs caller evidence, documentation and the applicable regression check.

## Available skills

| Skill | Use |
| --- | --- |
| [architecture](skills/architecture/SKILL.md) | Place changes, trace callers and review routes, state and imports. |
| [api](skills/api/SKILL.md) | Change a service, adapter, schema, generated client or mutation. |
| [ui](skills/ui/SKILL.md) | Review components, shared controls, tokens, accessible behavior and localized copy. |
| [testing](skills/testing/SKILL.md) | Verify a public behavior, rendered route, catalog interaction or performance change. |
| [slice-docs](skills/slice-docs/SKILL.md) | Write or update a colocated guide to a real slice. |
| [specify](skills/specify/SKILL.md) | State an outcome and observable acceptance scenarios. |
| [clarify](skills/clarify/SKILL.md) | Resolve a consequential requirement and update the scenario. |
| [plan](skills/plan/SKILL.md) | Connect accepted outcomes to boundaries, callers, tasks and evidence. |
| [tasks](skills/tasks/SKILL.md) | Order independently verifiable work and its prerequisites. |
| [analyze](skills/analyze/SKILL.md) | Review specification, plan and task coverage without modifying them. |
| [implement](skills/implement/SKILL.md) | Execute ready work and verify the agreed behavior. |
| [constitution](skills/constitution/SKILL.md) | Review or amend a standing rule and its enforcement. |

## Run checks in the consumer

Pin the marketplace as a Git submodule at `tools/agent-plugins` at a reviewed commit, or vendor the plugin subtree at the corresponding path and record its revision. Keep the pin in the consumer's review history and check for adapter changes on upgrade. This gives CI the same source on a fresh checkout as a local gate, independently of agent installation.

For a JavaScript/TypeScript consumer using ESLint flat config, compose the adapter from the pinned checkout in the consumer's root `eslint.config.mjs`. Keep its other existing configuration and project-specific rules. The plugin's adapter resolves lint peers from the consumer lockfile. [Adapter options and platform checks](checks/README.md)

```js
import { fileURLToPath } from 'node:url';
import profile from './frontend-architecture.json' with { type: 'json' };
import { createLintConfig } from './tools/agent-plugins/plugins/fe-architecture/checks/eslint.mjs';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));
export default [
  { ignores: ['tools/agent-plugins/**'] },
  ...createLintConfig(profile, { projectRoot }),
];
```

Limit the consumer test runner’s discovery to its own test roots or exclude the pinned marketplace tree. Plugin self-tests can run separately on an upgrade.

A Node/npm CI job can initialize the pinned submodule, install the committed lockfile and validate the profile before running the consumer's full gate. The full example uses Node 26.14.0, npm 11.21.3 and ESLint 9 flat config. Use the consumer's verified runtime, parser and lint peers. When browser tests are enabled, provision the browser revision from the consumer lockfile before running the gate.

```sh
git submodule update --init tools/agent-plugins
npm ci
node tools/agent-plugins/plugins/fe-architecture/profiles/validate.mjs frontend-architecture.json
npm run check
```

Connect the enabled platform checks to that gate. Discover actual page modules from the router registry and supply representative public URLs; supply expected localized metadata and load real loopback SSR responses. Supply the built catalog index for story coverage and the built asset directory and measured budgets for bundle coverage. Exercise user journeys, mutation readback, resource cleanup and performance in the consumer's browser and service suites. For generated contracts, have CI regenerate and compare the tracked outputs before the full gate. The [operations guide](skills/implement/references/local-operations.md) describes toolchain, staging, CI and production checks.

The shipped ESLint rules analyze JS/JSX and optionally TS/TSX. Consumers using other templates or an unsupported router structure must supply equivalent parser and route adapters and verify both permitted and rejected cases. Behavioral tests and review cover responsibilities, indirect runtime calls, measured rendering, guide accuracy and user-visible effects.

## Verification and examples

Use the [coverage matrix](checks/coverage.md) to connect each selected module to a consumer check. Reproduce the [React and Vue architecture comparison](evals/architecture/README.md), the [mounted cache subscriber scenario](evals/query-cache/README.md), or the [design guide comparison](evals/design/README.md) when changing the corresponding guidance. The marketplace's frontend CI builds the evaluation seeds and runs the deterministic checks independently of an agent installation.
