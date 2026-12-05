# Map light and dark themes to Figma

The default v1 profile uses a separate single-mode collection for each variable role. Starter consumers such as Factory Inspector can keep their existing profiles.

For a local collection that already contains multiple modes, set both palette roles to the same exact collection name. Add two distinct, case-sensitive mode names to the token profile. For example, these fields belong under `figma` in `figma-token-sync.json`.

```json
{
  "collections": {
    "colors-light": "Palette",
    "colors-dark": "Palette",
    "primitives": "Scale"
  },
  "modes": {
    "colors-light": "Light",
    "colors-dark": "Dark"
  }
}
```

1. Open the target file in Desktop Bridge and check its file key with `status`. Both named modes must exist before the first sync. The collection's default can be any mode.
2. For an existing palette, run `pull --file-key KEY` and review both canonical documents. Each mapped mode contributes its own values and local variable aliases. A light token supplies the value for an omitted dark override. When the two modes diverge, the pull adds the override.
3. To publish edits, run `build`, `check`, then `plan --file-key KEY`. Inspect the mode names and IDs in the run's plan. Use `push --file-key KEY` for the intended file. Each physical variable has one name, description, type and scope list shared across modes. Use matching metadata on both sides. A new token needs a light value to supply the default for the canonical themes.
4. The write batch sets each changed value on its planned mode ID, keeps existing variable IDs for aliases, and leaves existing values in other modes intact. Figma initializes new variables according to its own defaults. A second push reports zero updates once both mapped modes agree. Missing modes, ambiguous names and missing mode values require explicit reconciliation in the local file.

## Bind component variants

In `figma-components.json`, specify the same physical collection and variable in the component's `bindings`. Select the intended mode for each master using the `modes` field on its theme variant. For example, use the following entries in `variants.themes`.

```json
[
  {"value": "light", "selector": "[data-theme=light]", "modes": {"Palette": "Light"}},
  {"value": "dark", "selector": "[data-theme=dark]", "modes": {"Palette": "Dark"}}
]
```

The component binding `"fill": ["Palette", "action"]` then uses one physical variable in both variants. Comparison follows local aliases in the selected modes and checks each master's explicit mode assignment. Push sets those modes on the master so descendants inherit the intended colors. If a descendant explicitly selects a conflicting mode, comparison identifies the conflict before writing.
