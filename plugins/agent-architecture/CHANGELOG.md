# Changelog

## 1.2.0

- Published in the marketplace for Claude Code and Codex as `agent-architecture` (previously the `agent-architecture-kit` archive).
- Updating a project works when a release adds or removes files. Files that are no longer shipped are listed in the plan under `removals` and deleted only if unmodified. An older plugin refuses to overwrite a newer installation.
- Links that stay inside the project are followed, including `.claude/skills` linked to `.agents/skills`. Links that leave it are still rejected.
- Paths may go through `build`, `dist`, `vendor` and `coverage`, and may contain `&`, apostrophes and decomposed Unicode letters. `scan` reports links and skipped paths.
- The routing block also covers deciding where a rule, policy, skill or knowledge source belongs.
- Behavior cases are no longer copied into projects.

## 1.1.0

- Guided setup with a reviewed plan, a managed routing block and a project-bound skill, plus place, design and audit workflows.
