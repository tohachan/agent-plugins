# Executable frontend checks

Use Node.js 26 and an ESLint 9 flat config. Keep the plugin directory together so the checks can load their sibling profile schema. The project supplies `eslint`, `@eslint/js` and `globals`. TypeScript inputs use `@typescript-eslint/parser`. For a React view, the UI module uses `eslint-plugin-jsx-a11y` and `technologies.view: "react"` enables `eslint-plugin-react-hooks` by default. Override hook checks with `checks.reactHooks`. Explicit non-React views use their own template parser and accessibility checks. Legacy profiles without technology choices retain their previous defaults. Review and lock these dependencies in the consuming project.

## Component files

Enable `ui`, select the React view and set `settings.ui.componentFiles` to enforce one top-level component and a physical line limit. The independent `responsibilityReviewLines` value prompts a review of responsibilities. Imports, comments and blank lines count toward the hard limit. A final newline terminates the last physical line.

```json
{
  "maxLines": 200,
  "exceptions": {
    "src/shared/ui/menu.tsx": {
      "components": ["Menu", "MenuTrigger", "MenuContent"],
      "reason": "The trigger and content share the public menu contract and focus context."
    }
  }
}
```

Each exception names one exact project-relative file and records its reason. Use `components` to allow just the named parts in a multi-component file. Use `maxLines` on that file only if it also needs a different line budget. The two bounds apply independently. Keep tests, stories and generated fixtures in the profile’s respective fixture or generated patterns.

The adapter inspects module-level declarations in JS, JSX, TS and TSX, including private siblings and default-export renderers with or without a name. It recognizes PascalCase functions that return JSX, text, numbers, null, mapped children or a local constant containing them; typed React functions, React classes and standard `memo`, `forwardRef` and `lazy` wrappers. Aliased imports resolve to their React binding. Types, re-exports and nested callbacks do not add a component declaration. This syntax check cannot infer render behavior hidden behind an arbitrary user-defined factory or an untyped delegated return. Project-specific wrapper and template-language conventions need a matching adapter.

`createLintConfig` includes the rule when the policy applies. Projects with an existing ESLint configuration can run the focused command from the consuming package root, using their installed ESLint and, for TS inputs, TypeScript ESLint parser. The command reads the root profile, ignores inline lint directives from the consumer configuration and returns a failing exit status for violations, unsupported views or missing policy.

```sh
node "$plugin/checks/components.mjs"
```

## Lint configuration

For example, if the project stores the plugin under `tooling/fe-architecture`, create a project-root `eslint.config.mjs` with the following contents.

```js
import profile from './frontend-architecture.json' with { type: 'json' };
import { createLintConfig } from './tooling/fe-architecture/checks/eslint.mjs';

export default createLintConfig(profile, { projectRoot: import.meta.dirname });
```

Run the project's ESLint command from that application root. For a monorepo, point `projectRoot` at the application and run its own flat config from its working directory. Each config entry sets its ESLint `basePath` to the absolute project root. Pass a separate absolute `dependencyRoot` when the workspace root owns the dependencies. Configuration loading does not install packages.

[example.json](example.json) contains the `checks` section of a full JSX/TypeScript profile. A minimal whole profile can contain just `{"version":1,"modules":["architecture","typescript"]}`. Set application paths relative to the root, use forward slashes in globs, and place `uiDir`, `apiDir` and `utilsDir` relative to `sourceDir`. Each alias key ends in a slash and maps to a project-relative directory. More specific aliases take precedence. Relative imports and aliases share the same layer checks.

| Module | ESLint behavior |
| --- | --- |
| architecture | Enforces bottom-up dependencies, explicitly named public exports, cross-slice entries and individual UI imports. Composition code delegates transport and query or mutation hooks. Type-only service imports remain available. |
| typescript | Applies the explicit `any` and non-null assertion restrictions. A line-scoped exception includes a reason after `--`. Run the compiler separately for type correctness. |
| ui | Uses the configured component catalog and confirmation dialog, checks JSX accessibility and covers primitive implementations with the JSX accessibility rules. |
| tokens | Checks fixed theme dimensions and colors in inline styles. With `checkClasses`, the JSX adapter checks literal class values, complete utilities in templates, conditional results and class-list arguments or object keys in common composers such as `cn` and `clsx`. Computed classes and arbitrary helper implementations need their own checks. |
| i18n | Checks literal JSX copy, metadata descriptions and accessible names. Exercise dictionary coverage and locale selection with the application. |
| api | Requires request and result types on exported handwritten TS service operations and type parameters on recognized RTK Query endpoints. JS adapters require project service-contract tests. |
| testing | Exported helpers and recognized Redux Toolkit/Reselect selector factories in configured segments require a matching colocated spec. Run the suite to check its assertions. |
| state | The `reactHooks` switch enables React's hook ordering and dependency rules. State alone adds no React plugin dependency. Exercise selector identity, subscriptions and request isolation with project tests. |

The remaining modules use the platform checks below or the consuming project's commands. Code generation needs the project's generator and a reviewed diff. Runtime, deployment, workflow, interaction and performance claims need their own evidence.

`layers` lists layer directories from lowest to highest. Assign `slicedLayers`, `compositionLayers`, `domainLayers` and `featureLayers` using names from that list. Set all four lists when renaming layers. An empty list selects no layers for that concern. Set `settings.architecture.publicEntry` to the entry filename within a slice (default `index.ts`). A nested public-entry layout requires another adapter. `featureApiSegment` selects the service file or subdirectory in feature slices. `helperSegments` and `specSuffixes` select the tested business modules and filenames.

The `generated` and `ignores` lists replace their defaults and exclude matching files from these checks. `fixtures` exempts story and test surfaces from production composition, native-control, token, copy, API and helper checks. Boundaries and explicit-type checks continue to apply. The JSX adapter reports common template formats such as Vue, Svelte, Astro and HTML in its source tree. Supply the framework's parser and equivalent assertions, then scope this adapter to the sources it handles. It inspects static import paths, JSX and TypeScript syntax. Dynamic module paths, arbitrary runtime code, CSS files and semantic behavior require other checks.

`controls.elements` maps native JSX elements to available public component names. `controls.inputs` maps input types, with `inputFallback` for the remaining visible inputs. Each supplied map replaces the default map, including an empty object. Set `inputFallback` or `confirmation` to `null` when the catalog lacks that capability. Hidden inputs remain native. Set `controls.select.multiple` and `controls.select.listbox` only when the selected component implements the corresponding native behavior. A dynamic multiple or listbox size requires that capability too. The normal ESLint line exception can document a capability missing at a particular use site.

## Staged-file lint

The [edit-hook comparison](../evals/edit-hooks/README.md) includes measured Codex and Claude Code events, staged failures and a clean-checkout control.

Use the application’s effective ESLint config in a pre-commit command. From the application root run `node tooling/fe-architecture/checks/staged.mjs`. The optional first argument selects the application directory and the optional second selects the workspace that owns ESLint. The command reads staged JS, JSX, TS and TSX (including module extensions) from the Git index, skips ignored paths, scopes a workspace run to that application's subtree and fails on warnings or errors. ESLint configuration and companion files such as colocated specs are read from the working tree.

## Platform checks

Import the named functions from [platform.mjs](platform.mjs). Each accepts the profile, the absolute application root and any options below. A disabled module, missing required artifact, invalid profile or failed assertion throws.

| Function | Inputs and evidence |
| --- | --- |
| `checkSliceGuides` | Finds implemented slices in the configured layers and checks for `settings["slice-docs"].filename` (default `README.md`). Returns the discovered directories. |
| `checkStoryCoverage` | Reads the built Storybook index at `settings.storybook.index` or the supplied `indexPath`. Automatically selects flat JSX/TSX entries and immediate component folders exposing `index.jsx` or `index.tsx`. Nested implementation files under those entries are private. For other layouts pass `modules` from the project's public component inventory, independently of its stories. |
| `checkRouteCoverage` | Supply the real `routes` registry and `documents` with `{module,url}` for each page. Supports route-config entries with `file`, `path`, `index` and nested `children`. Convert other routers' actual registries into this format. Pass concrete local paths for parameterized pages. |
| `checkSsrDocuments` | Supply the same registry, document cases, expected localized metadata and a `load(url, locale)` adapter. Cases with status 200 (the default) cover the registry. Additional URLs can declare an expected error `status`. Each case checks the status, language, title and description for each locale. Omitting an error description asserts that the response has none. With i18n disabled, supply plain `metadata: {title, description}` and `load(url)`. The router registry is optional for standalone SSR. |
| `checkBundle` | Reads the built assets directory recursively and sums individually gzipped assets by extension. Uses `settings.performance.assets`, `javascriptKiB` and `cssKiB`. Override with `{ assetsDir, budgetsKiB: {".js": 240, ".css": 20} }` using the project's measured budgets. Returns compressed byte totals. |

For story coverage the checker reads the Storybook v5 index format. Each selected module needs a colocated story in the source tree and an entry of type `story` tagged `test` that points to the correct story and component. Set the component in the story metadata so the build supplies `componentPath`. The checker normalizes relative path prefixes and separators. Run the consumer's interaction and accessibility suites to verify the rendered behavior.

For SSR, obtain the metadata from the raw server response before hydration. For example, a Playwright test using a local server and a project-specific locale cookie can supply this adapter.

```js
async function load(url, locale) {
  const response = await request.get(url, { headers: { cookie: 'language=' + encodeURIComponent(locale) } });
  const metadata = await page.evaluate(html => {
    const document = new DOMParser().parseFromString(html, 'text/html');
    return {
      lang: document.documentElement.lang,
      titles: [...document.head.querySelectorAll('title')].map(element => element.textContent),
      descriptions: [...document.head.querySelectorAll('meta[name="description"]')].map(element => element.content),
    };
  }, await response.text());
  return { status: response.status(), ...metadata };
}

await checkSsrDocuments(profile, projectRoot, {
  routes,
  documents: [{ module: 'pages/start.tsx', url: '/', metadata: {
    en: { title: 'Records', description: 'Browse records' },
    es: { title: 'Registros', description: 'Explorar registros' },
  } }],
  locales: ['en', 'es'],
  load,
});
```

Keep route navigation, narrow-viewport actions, hydration, error recovery, cancellation, focus and performance measurements in the application suite.

## Run the checker fixtures

From the application root, run the following command using its locally installed lint dependencies. The fixtures create temporary applications and exercise the public adapter.

```sh
FE_CHECK_DEPENDENCIES="$PWD" node --test tooling/fe-architecture/checks/tests/*.test.mjs
```

The command assumes the same consuming-project directory layout as the flat-config example and a current working directory at the application root. For a standalone checkout, run `node --test checks/tests/*.test.mjs` from the plugin directory with `FE_CHECK_DEPENDENCIES` set to the dependency-owning project.

## Stylesheets, translations and rendered states

`checkStylesheets(profile, projectRoot, { files, properties, dependencyRoot })` in [styles.mjs](styles.mjs) uses the consumer's PostCSS 8 parser when the tokens module is enabled. Supply globs selecting actual product CSS, for example `['src/**/*.css']`. The default properties cover common paint, spacing, radius, font-size and line-height declarations, plus custom properties. An optional list of CSS property names narrows that selection. The checker flags direct hex and functional color literals and fixed px/rem/em/pt terms, including shorthand values. A custom-property definition in the configured canonical `themeFile` may declare a literal. Ordinary rules in that file still use semantic tokens. Percentages and computed geometry remain available. Check CSS-in-JS, preprocessors, gradients, nested fallbacks and runtime theme resolution in their respective toolchains.

`checkDictionaries(profile, projectRoot, { pluralKeys })` in [dictionaries.mjs](dictionaries.mjs) reads nested JSON string dictionaries using the configured locales and project-relative `dictionaryPattern`, such as `locales/{locale}.json`. It checks that both the nonempty messages and named interpolation arguments match, using the common `{{name}}` notation (including dot paths). Declare cardinal families explicitly, for example `pluralKeys: ['cart.items']` for `cart.items_one`, `cart.items_other` and the other suffixes required by that locale's `Intl.PluralRules`. An optional `_zero` override is supported. A form may express the count in words while preserving other parameters. ICU MessageFormat, ordinals, formatter expressions and other interpolation syntaxes need an adapter for the application's actual translation engine.

`checkRtlDocuments(profile, projectRoot, loadDocument)` uses that module's configured locales. For each RTL locale the callback activates the locale in the real app and returns its document language and computed text direction. For LTR-only profiles it makes no calls. The [rendered component fixture](../skills/testing/references/rendered-states/README.md) demonstrates RTL, visual regression, contrast and keyboard checks independently in a local browser.
