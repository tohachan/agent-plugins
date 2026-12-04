# Executable frontend checks

Use Node.js 26 and an ESLint 9 flat config. Keep the plugin directory together so the checks can load their sibling profile schema. The project supplies `eslint`, `@eslint/js` and `globals`. TypeScript inputs use `@typescript-eslint/parser`. The UI module uses `eslint-plugin-jsx-a11y`. Set `checks.reactHooks` to select `eslint-plugin-react-hooks` (enabled by default with the UI module). Review and lock these dependencies in the consuming project.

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
| tokens | Checks fixed theme dimensions and colors in inline styles. The optional `checkClasses` check covers arbitrary utility values in product UI. |
| i18n | Checks literal JSX copy, metadata descriptions and accessible names. Exercise dictionary coverage and locale selection with the application. |
| api | Requires request and result types on exported handwritten TS service operations and type parameters on recognized RTK Query endpoints. JS adapters require project service-contract tests. |
| testing | Exported helpers and recognized Redux Toolkit/Reselect selector factories in configured segments require a matching colocated spec. Run the suite to check its assertions. |
| state | The `reactHooks` switch enables React's hook ordering and dependency rules. State alone adds no React plugin dependency. Exercise selector identity, subscriptions and request isolation with project tests. |

The remaining modules use the platform checks below or the consuming project's commands. Code generation needs the project's generator and a reviewed diff. Runtime, deployment, workflow, interaction and performance claims need their own evidence.

`layers` lists layer directories from lowest to highest. Assign `slicedLayers`, `compositionLayers`, `domainLayers` and `featureLayers` using names from that list. Set all four lists when renaming layers. An empty list selects no layers for that concern. Set `settings.architecture.publicEntry` to the entry filename within a slice (default `index.ts`). A nested public-entry layout requires another adapter. `featureApiSegment` selects the service file or subdirectory in feature slices. `helperSegments` and `specSuffixes` select the tested business modules and filenames.

The `generated` and `ignores` lists replace their defaults and exclude matching files from these checks. `fixtures` exempts story and test surfaces from production composition, native-control, token, copy, API and helper checks. Boundaries and explicit-type checks continue to apply. The JSX adapter reports common template formats such as Vue, Svelte, Astro and HTML in its source tree. Supply the framework's parser and equivalent assertions, then scope this adapter to the sources it handles. It inspects static import paths, JSX and TypeScript syntax. Dynamic module paths, arbitrary runtime code, CSS files and semantic behavior require other checks.

`controls.elements` maps native JSX elements to available public component names. `controls.inputs` maps input types, with `inputFallback` for the remaining visible inputs. Each supplied map replaces the default map, including an empty object. Set `inputFallback` or `confirmation` to `null` when the catalog lacks that capability. Hidden inputs remain native. Set `controls.select.multiple` and `controls.select.listbox` only when the selected component implements the corresponding native behavior. A dynamic multiple or listbox size requires that capability too. The normal ESLint line exception can document a capability missing at a particular use site.

## Staged-file lint

Use the application’s effective ESLint config in a pre-commit command. From the application root run `node tooling/fe-architecture/checks/staged.mjs`. The optional first argument selects the application directory and the optional second selects the workspace that owns ESLint. The command reads staged JS, JSX, TS and TSX (including module extensions) from the Git index, skips ignored paths, scopes a workspace run to that application's subtree and fails on warnings or errors. ESLint configuration and companion files such as colocated specs are read from the working tree.

## Platform checks

Import the named functions from [platform.mjs](platform.mjs). Each accepts the profile, the absolute application root and any options below. A disabled module, missing required artifact, invalid profile or failed assertion throws.

| Function | Inputs and evidence |
| --- | --- |
| `checkSliceGuides` | Finds implemented slices in the configured layers and checks for `settings["slice-docs"].filename` (default `README.md`). Returns the discovered directories. |
| `checkStoryCoverage` | Reads the built Storybook index at `settings.storybook.index` or the supplied `indexPath`. Each JSX/TSX public module in the configured catalog needs a colocated story and an indexed story tagged `test` with matching component and import paths. For a mixed directory supply the actual public inventory as project-relative `modules`. Run the Storybook interaction and accessibility suite separately. |
| `checkRouteCoverage` | Supply the real `routes` registry and `documents` with `{module,url}` for each page. Supports route-config entries with `file`, `path`, `index` and nested `children`. Convert other routers' actual registries into this format. Pass concrete local paths for parameterized pages. |
| `checkSsrDocuments` | Supply the same registry and document cases, expected localized metadata and a `load(url, locale)` adapter. It compares the status, document language, single title and single description for each page and locale concurrently. Locales default to `settings.i18n.locales`. With i18n disabled, supply plain `metadata: {title, description}` and `load(url)`. The router registry is optional for standalone SSR. |
| `checkBundle` | Reads the built assets directory recursively and sums individually gzipped assets by extension. Uses `settings.performance.assets`, `javascriptKiB` and `cssKiB`. Override with `{ assetsDir, budgetsKiB: {".js": 240, ".css": 20} }` using the project's measured budgets. Returns compressed byte totals. |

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
