# Changelog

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
