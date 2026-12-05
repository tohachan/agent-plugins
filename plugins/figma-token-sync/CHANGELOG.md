# Changelog

## 0.7.0

- Compile cubic Bézier easing, linear gradients and borders. Project supported gradients and borders onto managed Figma samples and preserve italic text styles.
- Synchronize component opacity bindings and profiled multi-layer Storybook components with named text layers and nested native instances.
- Track additions, changes and deletions against a common baseline pinned to a Figma file. Review a native deletion before propagating it to canonical tokens.

## 0.6.0

- Preserve pixel line-height bindings on managed component text layers. Capture keyboard focus and held-pointer states, supported borders, shadows and focus outlines, and horizontal or vertical layouts from Storybook.
- Review and apply individual local variable renames or deletions with stable IDs, managed push records and a whole-file reference check.
- Discover variables from enabled libraries and preserve supported external aliases through pull, replay and push using their published keys.

## 0.5.0

- Retain local variable bindings for text style font size, pixel line height and individual inner or drop shadow colors through pull, replay and push. The canonical extension identifies the field, collection role and token path, plus the unit for line height.
- Generate CSS and TypeScript from bound variable values, including fixed colors in separate Starter collections and theme-dependent colors in a shared palette. Diagnostics identify the affected style and unsupported binding field.

## 0.4.0

- Initialize a consumer project with the token CLI and replay a recorded Desktop Bridge snapshot during offline validation.
- Map the light and dark roles to named modes in an existing shared color collection. The default layout still uses separate single-mode collections.
- Select the Storybook preview global with `themeGlobal` in the component profile. Existing profiles use `theme`.
- CI builds the pinned upstream server and checks MCP initialization, tool discovery and the disconnected status response. A manual workflow checks candidate upstream revisions. The client now reports the plugin’s manifest version.
- The second-consumer acceptance workflow covers onboarding, theme capture, replay and live synchronization. Live acceptance of the shared-collection layout requires a connected file with the configured modes.

## 0.3.0

Adds on-demand reconciliation with Figma, code or explicit decision preference. Component profiles can capture themes, sizes and interaction states into native component sets and import supported Figma appearance changes into consumer CSS with a verified Storybook rebuild.

## 0.2.0

Adds the `sync-components` skill, component profile and CLI for Storybook capture, read-only Figma comparisons and scoped updates of local editable component masters.

## 0.1.0

Initial local plugin. A profiled Node CLI compiles DTCG tokens to CSS and TypeScript, plans and synchronizes Figma variables and local text/effect styles, and runs consumer checks after pull.
