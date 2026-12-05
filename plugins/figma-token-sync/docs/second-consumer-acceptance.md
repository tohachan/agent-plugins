# Second-consumer acceptance

An isolated checkout of an existing React Router and Vite application exercised the public token and component CLIs with its own Storybook, token values, selectors and Figma Desktop file. Its production Storybook indexed 46 shared UI modules. The live round trip covered one Toggle story in two themes.

| Check | Observed result |
| --- | --- |
| Initialize the consumer twice | The second invocation created zero files. The project supplied its own profile paths and Storybook integration. |
| Publish the pilot palette | The first code-preferred sync created six local variables. Each of the two single-mode Starter collections contained two sRGB values for surface and ink and a text alias. |
| Edit one Figma variable | Editing the dark surface and running Figma-preferred sync imported only `colors-dark/surface`. The next sync reported `equal`. |
| Replay the token exchange offline | Checks accepted both the versioned recording and the unversioned 0.3.0 format, with current CSS and TypeScript. An offline fixture also exercised a shared collection with Light, Dark and a third mode. Live acceptance of a shared multimode collection remains open. |
| Capture and publish a real control | The preview read the Storybook global `colorScheme`. Capture and publication produced two editable native Toggle variants, one for each theme. |
| Import appearance from Figma | The dark Toggle’s corner radius changed from 8 to 12 px. Component sync wrote appearance JSON and CSS, rebuilt Storybook and reached `equal`. The light variant kept its radius. A repeat sync reported `equal` with zero creations or updates. The consumer’s type-check passed. |

## Reproduce with your application

Use an isolated checkout and a dedicated Figma Design file. The examples below assume shell variables `plugin_dir` (the installed plugin), `consumer_dir` (the application root) and `file_key` (the key confirmed by `status`). Pick two theme values, an actual story, and a visible property whose change can be measured on one variant. Keep your run records inside the consumer.

1. Run the token CLI’s `init --project "$consumer_dir"` twice. Check the second report's `created` array. In the profile, configure the actual canonical paths, generated output paths, local checks and direct bridge entry. Choose two separate palette collections for a Starter pilot. Put two project colors and a reference to one of them into each palette's DTCG document.
2. Import the generated token CSS into the application and Storybook preview. Configure the preview decorator to apply the selected theme to the root element and match the CSS selectors in the token profile. In the component profile, set `themeGlobal` to the decorator's actual global, select the real story ID and control, and configure a theme variant for each value. Supply the project's static Storybook directory and a working Playwright Chromium installation.
3. Set `appearance.state`, `appearance.css` and `appearance.build` to the project's dedicated state file, generated stylesheet and rebuild command. Give each appearance variant a selector matching the rendered control under its theme. Generate the stylesheet with the component `build` command, import it after the control styles in the application and preview, and build the static Storybook. Confirm that Chromium and Figma can both use the specified family and face. The pilot’s original variable web font produced a family mismatch; the isolated Toggle used Helvetica Neue Medium for the measured round trip.
4. Start Desktop Bridge in the pilot file, run token `status` and check the returned file key. With a new file, these commands publish the palette and the component. A read-only component comparison can return 3 when it finds differences to publish.

```sh
tokens() { node "$plugin_dir/scripts/cli.mjs" "$@" --project "$consumer_dir"; }
components() { node "$plugin_dir/scripts/components.mjs" "$@" --project "$consumer_dir"; }

tokens build
tokens check
tokens plan --file-key "$file_key"
tokens sync --file-key "$file_key" --prefer code
components capture
components compare --file-key "$file_key"
components sync --file-key "$file_key" --prefer code
```

5. In Figma, change only the dark surface. Run `tokens sync --file-key "$file_key" --prefer figma`. Check the changed canonical path, generated CSS and TypeScript, then repeat the command and look for `equal`. Run `tokens replay check --snapshot "$record_dir/before.json" --file-key "$file_key"`, where `record_dir` points to that import's run record. The check should return 0 against the imported project.
6. Rebuild Storybook with the new palette. In Figma, change only the dark control's radius. Run `components sync --file-key "$file_key" --prefer figma`. Inspect the appearance state and generated CSS to confirm the change is scoped to the dark selector. Repeat the command, verify equality and run the consumer's type-check and Storybook build.

For offline shared-mode coverage, run `node --test tests/cli-offline.test.mjs` from the plugin directory. The [shared-palette fixture](../tests/fixtures/multimode/before.json) uses a third mode as the default so the test exercises profile-selected modes. The live Starter pilot and this fixture cover different storage configurations.
