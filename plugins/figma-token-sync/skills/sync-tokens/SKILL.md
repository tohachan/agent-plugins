---
name: sync-tokens
description: Pull design tokens from a local Figma Desktop file into a profiled project, push canonical tokens and local styles to Figma, preview the plan, or check generated CSS and TypeScript.
---

# Sync project tokens

Locate the consumer's `figma-token-sync.json` or use its explicitly supplied profile. Resolve the CLI from this installed skill at [../../scripts/cli.mjs](../../scripts/cli.mjs). Supply the consumer root on each invocation. Project npm scripts can wrap this same CLI.

- **Build or check.** Run `node <cli> build --project <root>` after a canonical edit, or `check` to detect stale generated files. These run offline.
- **sync-tokens pull.** With Desktop Bridge open in the target design file, run `node <cli> status --project <root>`. Verify the file name and key. Run `node <cli> pull --project <root> --file-key <key>`. Report changed token paths, skipped styles, configured check outcomes and the sync record.
- **sync-tokens push.** Run `status` and `plan` for the intended file. Inspect the scoped plan and skipped expressions. For a requested write, run `node <cli> push --project <root> --file-key <key>`. Report creations, updates, unchanged items and read-back. On a changed target, check the fresh snapshot before retrying. On a partial write, inspect the local run record and new Figma state first.

The CLI manages the profile's collections and style prefixes. Project components and stories consume the compiled values. [Profile and recovery guide](../../README.md).
