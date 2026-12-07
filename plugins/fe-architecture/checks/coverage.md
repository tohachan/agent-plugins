# Evidence by module

Profile validation checks configuration as data. The commands in a profile describe existing consumer entry points. Installing the agent plugin does not connect any executable check to CI.

| Module | Packaged evidence | Consumer evidence |
| --- | --- | --- |
| architecture | Static layer direction, public entries and composition in supported JS/TS source | Trace a real caller and ownership; explicitly map workspace packages and other source formats. |
| typescript | Explicit boundary types and scoped type exceptions | Run the compiler against all supported callers. |
| ui | Configured JSX primitives, labeled controls and selected lint plugins; opt-in [React component count and physical line budgets](README.md#component-files) | Exercise keyboard, focus, submitted values and supported catalog variants, optionally using the [rendered example](../skills/testing/references/rendered-states/README.md). |
| tokens | Fixed values in supported JSX styles/classes; opt-in [CSS declarations](styles.mjs) | Validate actual themes, CSS and computed contrast on rendered states. |
| i18n | Literal JSX copy and accessible names; opt-in [JSON key, interpolation, cardinal plural and rendered RTL direction checks](dictionaries.mjs) | Exercise dictionaries, interpolation and any supported plural or RTL behavior using the locale engine. |
| routes | Registry-to-case coverage for the supported route entry shape | Adapt the real router and verify navigation including dynamic URLs. |
| ssr | Concurrent raw document status, language, title and description | Exercise isolation, hydration, failures and cache behavior in the actual runtime. |
| api | Typed handwritten TS service boundaries and applicable endpoint checks | Inspect requests at a local service and verify writes, cancellation and cache readback. See the [form/service example](../skills/api/references/form-validation.md) and [mounted cache scenario](../evals/query-cache/README.md). |
| codegen | Output drift guard after running the project's generator | Own the schema, generator invocation, dependencies and complete output directories. |
| state | Selected React hook checks where configured | Exercise update propagation, identity, lifetime and request scope for the actual store. |
| storybook | Testable indexed stories for public modules | Build the supported index; run interactions and rendered accessibility tests. |
| slice-docs | Colocated guide discovery | Check actual callers and public contracts described by each guide. |
| testing | Colocated helper spec discovery; reusable local browser probes | Run the suites and demonstrate a behavioral failure before accepting coverage. |
| performance | Gzip budget, controlled render/interaction samples and detached controls | Establish budgets and field observations appropriate to the product. |
| workflow | Skills for specification, planning and handoff | Choose which artifacts to persist and verify decisions against their consumers. |
| operations | Profile and command bindings | Own install, build, CI, deployment and runtime settings. |

The syntax adapter handles JS, JSX, TS and TSX. Template compilers, server/client environments and remote telemetry need their own evidence. Use the table to decide which project command to wire up for a module.

## Generated output in CI

On a clean checkout for a project with the codegen module, run its reviewed generation command, then guard the complete output directories, including files which are new. For example:

```sh
npm run gen:api
node tools/agent-plugins/plugins/fe-architecture/checks/generated.mjs src/shared/api/generated
```

Tracked modifications, deletions, staged changes and new untracked output files fail the check. Generated sources that should ship must be visible to Git. A profile with codegen disabled omits both steps and has no generator dependency. A project that generates outside version control should verify its build artifacts separately.
