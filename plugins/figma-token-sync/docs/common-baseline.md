# Compare token changes against a common baseline

A team that propagates removals can opt into three-way comparison for one consumer and one Figma file. Start with the ordinary token workflow. Reconcile the two sides, inspect the push read-back and keep its record for future native variable lifecycle operations. Then run the following command with Desktop Bridge in the intended file.

```sh
node "$plugin_dir/scripts/cli.mjs" baseline --project "$project_dir" --file-key "$file_key"
```

The command requires matching native resources and canonical tokens. It saves their IDs and content fingerprints in `common-base.json` under the profile's private snapshot directory. It compares variables and managed styles, including opted-in gradient and border samples. Canvas components and code-only tokens have their own workflows. Use separate snapshot directories for consumers that change file or token mapping. A missing baseline leaves ordinary sync in its original preservation mode. Initializing from a divergent file reports the mismatch.

## Preview both sides

```sh
node "$plugin_dir/scripts/cli.mjs" plan --project "$project_dir" --file-key "$file_key"
```

The result includes `threeWay.changes` and the path to the run record. Its `three-way.json` identifies each affected resource, its native ID, canonical source paths and any blockers on removing canonical tokens. Changes use the following rules.

| Preview | Consequence |
| --- | --- |
| `added-code`, `edited-code` | Tracked sync can publish the code change. |
| `added-figma`, `edited-figma` | Tracked sync can import the Figma change. |
| Independent changes in both directions | Sync returns `decision`. Reconcile the listed entries before running a file-wide write. |
| `edited-both`, `added-both` | Divergent values return `conflict`. Align the affected values and rerun. Verified agreement can advance the baseline. |
| `deleted-figma` | Preview and explicitly accept the canonical removal. |
| `deleted-code` | Preview native variable deletion through the lifecycle workflow. Removing a managed style or sample on the canvas is a separate, deliberate edit. |
| `delete-edit-conflict` | One side removed the baseline resource and the other edited it. Restore the intended value or confirm the removal by resolving both sides. |
| `identity-conflict` | A resource moved or its name refers to a different native ID. Inspect the file history and preserve the desired ID. |
| `deleted-both` | Both sides already removed it. An otherwise equal live sync acknowledges the change. |

Tracked `sync` uses the side with a verified one-sided edit. The `decision` preference continues to require a choice before an edit. Conflicts, deletions and mixed directions stop ordinary pull, push and sync before they modify tokens. Explicit lifecycle operations remain available. Successful live sync operations advance the baseline only after confirming that both sides agree. Check the reported status and run the consumer's normal verification commands.

A read-only pull can import a changed dependency while its owned gradient or border sample still displays its previous literal paint. The plan lists these nodes under `threeWay.pendingSampleRefresh`. A Figma-first sync refreshes their materialized values and confirms the final common baseline. An intervening source or native edit requires a new comparison.

## Accept a Figma-side removal in code

Review the paths in `three-way.json`. Acceptance requires a group consisting solely of uncontested Figma-side removals and optional removals already made on both sides. The planner checks remaining token references and component mappings. It discovers the default `figma-components.json`; for custom component profile paths, pass `--components-profile FILE` for each relevant profile to **both** commands.

```sh
node "$plugin_dir/scripts/cli.mjs" accept-deletions --project "$project_dir" --file-key "$file_key" \
  --review .figma-sync/snapshots/plan-ABC123/three-way.json
```

Use the actual snapshot path returned by `plan`. Acceptance rechecks the baseline, canonical files and live snapshot, compiles the result, backs up changed token files, writes outputs and runs the configured consumer checks. If inputs change, review a fresh plan. The resulting code diff also needs review for application references outside the managed token and component profiles.

For a code-side deletion follow the [variable lifecycle procedure](token-lifecycle.md). Its stable-ID ownership receipt, live dependency scan and second snapshot are required before the native write. Run tracked sync after both sides match. For offline auditing, use `replay diff` or `replay check`. Applying an import in a tracked workspace requires the current live file.
