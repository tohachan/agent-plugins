---
name: architecture
description: Place or review frontend routes, slices, state and public imports using the consumer’s architecture profile.
---

# Place a change and check its callers

Locate the nearest `frontend-architecture.json` from the affected code toward the repository root. Read its `modules`, `settings`, `checks` and `commands`. Apply guidance for enabled modules and resolve actual paths and commands in the consumer checkout. When a module is absent, leave that integration out. Without a profile, use established repository conventions and identify which project-specific rules you could verify.

Use each section only for an applicable active module (architecture, routes, ssr, state and typescript). If the profile enables none of these, continue the requested work using the consumer’s own conventions.

Trace a representative change through a real caller before choosing an owner. For a routed action, start at the route registry, follow its page module and the named public import to the feature that owns the action. Read the affected slice guide when `slice-docs` is active.

When adding a component with `ui` enabled, follow the [component creation procedure](../ui/component-creation.md) before writing its files.

## Ownership and public imports

For a layered `architecture` profile, read the configured layer order, aliases and slice roots. A full Feature-Sliced Design mapping uses the following ownership.

| Layer | Responsibility |
| --- | --- |
| app | Compose providers and store, application layout and global styles. |
| pages | Compose route content, own metadata and router-facing exports. |
| widgets | Compose reusable page sections from features and entities. |
| features | Own user actions, their UI, drafts and orchestration. |
| entities | Own reusable domain data, behavior and presentation. |
| shared | Own domain-independent primitives and utilities, and wire APIs grouped by service. |

Allow dependencies within a layer through another slice's public entry and downward in that order. Export capabilities and types explicitly by name from the public entry. For example, with a configured `@/` alias, a page can import `{ RecordEditor }` from `@/features/edit-record`. Reserve the router-facing default component for its route module. Keep sibling imports relative inside a slice to avoid cycles through its own entry. Import each shared primitive and service from its own public module. Apply boundaries to re-exports, relative paths, dynamic imports and type references as well as ordinary aliases.

## Data and state

Pages and widgets compose public UI and present data. A route loader or action may delegate to a typed feature or entity operation. Presentation-only hooks can cross a public entry. Keep fetch, runtime transport imports, query/mutation hooks and their re-exports out of composition code, including aliased and namespace access. A type-only dependency carries no runtime operation.

With `routes`, register each page in the configured registry and preserve code splitting, route parameters, navigation and error handling. When `settings.routes.pageOwnsNavigation` is true, the page owns its route parameters, cross-page destinations and route-level recovery. Put the destination in the calling page. It can render a link itself or pass a link, destination or navigation action to reusable UI. Trace a new transition from the source page and verify that the feature can be reused without knowing the other page’s URL. A feature still handles its own request errors. With `ssr`, the page owns its initial title and description. When `i18n` is also enabled, resolve both in the request's language.

Keep reusable domain types in their entity, wire DTOs in their service, form-only types and drafts in the feature. With `ui` and `settings.ui.formOwnsDraft` enabled, keep each editor’s draft fields and transient validation inside its form. The containing feature coordinates the user action and selection. Add a mapper for an actual transformation and test it. Create model, hooks or utilities segments when there is behavior to own. For bookmarkable state with a router, use URL search parameters and apply the same defaults and invalid-input rules on initial load, back/forward and client navigation.

With `state`, identify the existing state library in the profile and in its public caller. Keep shared client state in its configured owner and temporary UI state with the interaction. When that library is Redux, register genuinely shared reducers in the application store and preserve one store per mounted provider. Isolate request-specific state on the server. Select a primitive or existing reference where possible. Memoize derived arrays and objects when appropriate or supply the configured equality function. Verify that a related update refreshes the consumer and an unrelated update preserves the selection and render count.

With `typescript`, use the consumer's strict configuration, aliases and type-only imports. Narrow unknown inputs and nullable values. Give each necessary explicit `any` or non-null assertion a line-scoped exception explaining the external contract or invariant. Check both exports and existing callers. Run the configured lint and type gates, colocated behavioral checks for exported calculations/validators/selectors and the appropriate route SSR/navigation checks. With `slice-docs`, create or update the guide in the same change as a new slice or changed contract, owner or proof.

For a dependency that crosses workspace packages, check the owner's public [package exports and active resolver](references/package-boundaries.md). For rendering across a server/client boundary, check the [framework-specific acceptance cases](references/rendering-boundaries.md).
