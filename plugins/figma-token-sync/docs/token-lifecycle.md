# Rename or delete a managed Figma variable

Use `scripts/lifecycle.mjs` for a deliberate change to one local variable. A rename changes the existing Figma object's name and keeps its ID, so aliases and bound nodes follow the rename. Deleting a Figma variable removes its ID permanently.

## Prepare the consumer

1. While the original canonical token is still present, keep the run record from a successful token `push` (or a code-preferred `sync` that wrote to Figma). Find the variable ID in that record's `after.json`. The matching `plan.json` identifies the variables managed by the push. Merely appearing in its snapshot does not grant ownership. Use a baseline from the same file, profile and original collection/name.
2. Edit canonical JSON to express the intended end state. For a Figma-only rename, retain the DTCG path and set its Figma name in the namespace configured by `figma.figmaExtension`. For example, `"$extensions": {"example.design": {"name": "space/large"}}` changes the Figma name while preserving `{space.large}` references and the public CSS/TypeScript names derived from that path. To rename a public code identifier, change its DTCG path, its aliases, and its application consumers together. For deletion, remove the token and redirect its consumers to the intended replacement.
3. Update old Figma names in the component profile's bindings, `appearance.colorVariables` and `appearance.dimensionVariables`, including any overrides in the appearance state. The CLI reads `figma-components.json` automatically when present. For other filenames pass `--components-profile path/to/profile.json` once per profile used by this project. Passing explicit profiles replaces the default list. Check hand-written CSS, TypeScript and any callers outside these declared inputs with the consumer's own checks.
4. Run the token build to validate local aliases. Open the intended file in Figma Desktop, start Desktop Bridge, and keep it connected for both commands. Run lifecycle before a normal push so the new name is available for the existing ID.

## Preview and apply

Run these commands from the plugin directory. The project, key and paths below are examples. The baseline and plan paths are relative to the consumer root and must sit under its configured snapshot directory. Add `--profile project-relative/path.json` to both commands when the token profile uses another filename.

```sh
node scripts/lifecycle.mjs plan --project /path/to/consumer --file-key FILE_KEY \
  --baseline .figma-sync/snapshots/push-ABC123 --variable-id "VariableID:10:20" \
  --rename-to 'space/large'

# For removal use --delete in place of --rename-to.
node scripts/lifecycle.mjs plan --project /path/to/consumer --file-key FILE_KEY \
  --baseline .figma-sync/snapshots/push-ABC123 --variable-id "VariableID:10:20" --delete
```

Inspect the selected command's `plan.json`. It records the action, collection, old name, stable ID, destination for a rename, and references with owner IDs and fields. Its directory includes the raw pre-mutation snapshot and, on successful projection, its DTCG representation. A blocked preview exits with status 3. Review and resolve each blocker, then generate a fresh plan. A rename may have references because they retain their original target ID. For removal, rebind or remove **every** live reference first, including aliases in other collections, Text/Effect/Paint/Grid Styles, node or instance bindings, text ranges and prototype actions on other pages. The scan includes invisible instance descendants.

```sh
node scripts/lifecycle.mjs apply --project /path/to/consumer --file-key FILE_KEY \
  --plan .figma-sync/snapshots/lifecycle-plan-XYZ789/plan.json
```

Apply rechecks the ownership record, canonical sources, component inputs, collection, target and references. It rescans the file immediately before the native write, then reads the target back and rebuilds the consumer outputs. A source or reference change requires a fresh plan. If the bridge disconnects, rerun the exact reviewed apply after reconnection. It recognizes a completed operation by its observed end state. Run the consumer's normal application/Storybook checks and review the code diff. For a subsequent operation on a renamed variable, take a new successful push baseline under the new name.

## Scope

- Each plan owns one local variable. A matching collection or a name by itself is insufficient to select it. Ordinary sync continues to preserve extra resources.
- Both operations affect the whole variable across modes, so every mode must be covered by the baseline and profile. Deletion also requires an unpublished target. A published variable can have consumers in other files that the local bridge cannot inspect. Extended collections are excluded as lifecycle targets.
- Lifecycle plans check Figma references and the declared consumer profiles. External source repositories and arbitrary dynamic code lookups require consumer-side review. Collection, style and component deletion or rename are outside this command.
