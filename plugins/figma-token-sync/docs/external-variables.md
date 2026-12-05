# Variables from enabled Figma libraries

Use a consumer Design file with the published library enabled and keep Desktop Bridge running in that file. Access to the published collection depends on the file, subscription and Figma permissions. Local-only token workflows work without library access.

Discover published identities with the token CLI. The first command lists available collections, including their library names. The second lists the names, types and published keys within one collection.

```sh
node "$plugin_dir/scripts/cli.mjs" libraries --project "$project_dir" --file-key "$file_key"
node "$plugin_dir/scripts/cli.mjs" libraries --project "$project_dir" --file-key "$file_key" --collection-key "$collection_key"
```

A managed local variable can alias a published variable. Pull or record the consumer file to capture that link and its resolved value. The token extension uses the namespace configured in `figma.figmaExtension`. The two published keys identify the source across consumer files. For example, a local spacing token could produce this canonical entry.

```json
{
  "gap": {
    "$type": "dimension",
    "$description": "Standard layout gap",
    "$value": { "value": 16, "unit": "px" },
    "$extensions": {
      "example.design": {
        "externalVariable": { "collectionKey": "<published collection key>", "key": "<published variable key>" }
      }
    }
  }
}
```

The CSS and TypeScript compilers use the literal fallback offline. Snapshots record the referenced dependency chain, so replay reproduces the recorded value. A later live pull refreshes the fallback after a library value changes.

For a code-first reference, fill both keys from discovery and supply a fallback of the matching DTCG type. Run `build`, inspect `plan`, then run `push` with the consumer file key. The batch checks library access, type and selected mode, imports a handle by published key if needed, and sets a native alias on the local consumer variable. Repeated pushes reuse the handle. Read-back verifies identity and refreshes the fallback from the actual published value. For styles with literal fields derived from these tokens, push resolves library inputs before the write and records the resulting style plan in `style-input-plan.json`. If a published value changes during planning, retry against a fresh snapshot.

Published collections use their default mode for fallbacks unless the token profile maps a role to a different mode. The optional `figma.libraryModes` object maps each published collection key to exact library mode names. This applies to each link in a published alias chain. Configure each collection whose default needs overriding.

```json
{
  "libraryModes": {
    "<published collection key>": { "colors-light": "Light", "colors-dark": "Dark" }
  }
}
```

If discovery reports an empty list, check which libraries are enabled in the consumer file. For access errors or timeouts, check file permissions, the active Desktop Bridge file, and the bridge manifest's `teamlibrary` permission before retrying. A missing key, unreadable dependency, type conflict or unresolvable mode stops synchronization. The original published document stays under its owner's control. To use a published token in a managed text/effect style, bind the style to a managed local variable that aliases the library token. A further local alias can give that value a semantic name. For example, a shadow bound to `ink` stays bound to that local variable when `ink` references `brand` and `brand` references a published color. [Supported style bindings](../profiles/README.md#local-style-variable-bindings)

[Plugin API for team libraries](https://developers.figma.com/docs/plugins/api/figma-teamlibrary/)
