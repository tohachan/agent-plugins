# Local operations for an enabled operations module

Read the consumer's manifest, lockfile, runtime pin, package-manager configuration and CI workflow. Resolve command names from its profile. The following is a worked example of a Node/npm consumer. Use its commands only where the checkout provides the equivalent scripts and bindings.

## Set up and run

Use the declared runtime and package-manager versions from the project root. An npm consumer with a committed lockfile installs with `npm ci`. Respect engine enforcement and the project's lifecycle-script policy. Before changing a dependency, verify package identity, lockfile/transitive changes, install scripts and compatibility of generator and linter peer ranges. Preserve a supported toolchain combination when the latest major version exceeds those ranges. Review lockfile changes together with the manifest.

A development command such as `npm run dev` should start the local application and the project's hot-reload middleware. Verify production behavior separately by building and starting the production server (`npm run build`, then `npm start` in this example). Keep optional demonstrations in the designated catalog or separate project. Start the story explorer through its own command. For browser-based tests, provision the browser revision expected by the installed runner, for example `npm exec -- playwright install chromium`. Installation is a setup step. Test execution uses local fixtures and assets.

## Inspect each active check

| Check | Example command | Outcome |
| --- | --- | --- |
| Types | `npm run type-check` | Generate router types if used, then type-check callers. |
| Lint | `npm run lint` | Enforce the consumer's architecture, contracts and UI conventions. |
| Unit and service | `npm test` | Run colocated tests, platform rules and ephemeral loopback API tests. |
| Contract regeneration | `npm run gen:api` | Regenerate schema types and endpoints; compare the configured generated paths with the committed files for drift. |
| Route E2E | `npm run test:e2e` | Build production code, apply its client budgets if enabled, then start a dedicated loopback application/fixture and drive public URLs. |
| Bundle budget | `npm run check:bundle` | Use the existing production build; include every emitted client asset, including lazy chunks. |
| Bundle analysis | `npm run build:analyze` | Build with analysis enabled to attribute growth before revising a reviewed budget. |
| Story explorer | `npm run storybook` | Open the shared primitive's real example locally. |
| Static catalog | `npm run build-storybook` | Build the catalog and check its published index covers every public module with a matching testable story. |
| Component behavior | `npm run test:storybook` | Run keyboard, focus, primary-action and accessibility checks in the configured browser. |
| Aggregate | `npm run check` | Execute the project's component checks, reporting the first failed stage and any unexecuted gates. |
| Staged lint | `npm run lint:staged` | Where supported, lint the staged contents including partially staged files. |

Use the configured local pre-commit hook if the consumer opts in. In a project providing `.githooks`, one possible per-checkout setting is `git config --local core.hooksPath .githooks`. Preserve the user's existing hook setup. Keep the staged-lint command callable independently.

## Local fixtures and CI

An end-to-end test owns its fixture and production server, binds loopback on a valid available port, checks fixture readiness and releases resources on exit. Reject remote targets and explicit runtime upstream overrides before serving a request. A production upstream opt-in can mutate data on that service; the test suite starts with its own configuration. Keep all browser and catalog traffic local, including fonts, images and other assets.

When updating a configured CI gate, preserve the intended events, bounded timeout, read-only checkout permissions, pinned actions, non-persisted credentials, repository runtime pin and package cache. Install from the committed lockfile, provision Chromium and host dependencies when required (`npm exec -- playwright install --with-deps chromium` for this example), regenerate and verify a clean generated diff, and run the aggregate check. A successful partial run only establishes the stages that actually executed.

## Production packaging and serving

Where the consumer deploys a container, pin the runtime base by version and digest. Install build dependencies in a separate stage from production dependencies. Use the committed lockfile and configured install-script restrictions in both. Build once and copy the client/server outputs, runtime entry and production dependencies into a minimal final stage. Run the server as a non-root user. Exclude local credentials, environment overrides, package caches, development artifacts, tests outputs and agent state from the build context. Check local production startup, rendered HTML and CSS, and a fixture-backed write/read through its public route with outside network access disabled.

Keep development middleware with hot reload in development. In production serve the built client and server. Apply immutable long-lived caching only to content-hashed assets (one year in the full example). Respect a graceful termination signal, stop accepting new connections and expose the fixture readiness endpoint only in fixture mode.

With server-rendered routes, stream the HTML response with its supplied status and headers; include the HTML content type and charset. HEAD returns the same status and headers with an empty body. For locale negotiated via cookies, preserve appropriate private cache control and `Vary: Cookie`. Provide the negotiated locale to the document even for missing routes or errors before loader data exists. Combine the client's abort signal with a bounded rendering deadline, terminate abandoned work, return the appropriate error status while headers can still be set and avoid logging expected disconnects as server failures. Exercise public SSR with concurrent languages, malformed cookies and a localized 404 leading back to a working route.

[Coverage by module and code generation drift](../../../checks/coverage.md) maps each selected skill to executable evidence and the consumer command that supplies it.
