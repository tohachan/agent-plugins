import { globSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, matchesGlob } from 'node:path';
import { resolveChecks } from './profile.mjs';
import { componentEntry } from './components.mjs';
import componentFiles from './rules/component-files.mjs';
import layerImports from './rules/layer-imports.mjs';
import sharedUi from './rules/shared-ui.mjs';
import designTokens from './rules/design-tokens.mjs';
import localizedJsx from './rules/localized-jsx.mjs';
import { apiContracts, helperSpec, typeExceptions } from './rules/module-contracts.mjs';

const plugin = { rules: {
  'layer-imports': layerImports, 'shared-ui': sharedUi, 'design-tokens': designTokens,
  'localized-jsx': localizedJsx, 'api-contracts': apiContracts, 'helper-spec': helperSpec,
  'type-exceptions': typeExceptions, 'component-files': componentFiles,
} };

export function createLintConfig(profile, { projectRoot, dependencyRoot = projectRoot }) {
  const settings = resolveChecks(profile, projectRoot);
  const enabled = new Set(profile.modules);
  if (!settings.reactHooks && !['architecture', 'typescript', 'ui', 'tokens', 'i18n', 'api', 'testing', 'state'].some(id => enabled.has(id))) return [];
  const unsupported = globSync(settings.sourceDir + '/**/*.{vue,svelte,astro,html,hbs,handlebars,pug,mdx}', {
    cwd: projectRoot, exclude: ['**/node_modules/**', ...settings.ignores, ...settings.generated],
  }).filter(file => ![...settings.ignores, ...settings.generated].some(pattern => matchesGlob(file, pattern)));
  if (unsupported.length) {
    throw new Error('This ESLint adapter supports JS/TS and JSX/TSX. Add a framework parser and matching checks for ' +
      unsupported.slice(0, 5).join(', ') + ', then exclude the separately checked files from this adapter.');
  }
  const require = createRequire(join(dependencyRoot, 'package.json'));
  const js = require('@eslint/js');
  const globals = require('globals');
  const { sourceDir: src, fixtures, controls } = settings;
  const ts = enabled.has('typescript') || globSync(src + '/**/*.{ts,tsx,mts,cts}', {
    cwd: projectRoot, exclude: ['**/node_modules/**', ...settings.ignores, ...settings.generated],
  }).length > 0;
  const all = ts ? '{js,mjs,cjs,jsx,ts,mts,cts,tsx}' : '{js,mjs,cjs,jsx}';
  const jsx = ts ? '{jsx,tsx}' : 'jsx';
  const service = ts ? '{js,mjs,cjs,ts,mts,cts,tsx}' : '{js,mjs,cjs}';
  const sourceFiles = [src + '/**/*.' + all];
  const uiDir = src + '/' + settings.uiDir;
  const config = [
    { ignores: [...settings.ignores, ...settings.generated] },
    { ...js.configs.recommended, files: ['**/*.{js,mjs,cjs,jsx}'] },
    { files: ['**/*.{js,mjs,cjs,jsx}'], languageOptions: { globals: globals.node } },
    { files: ['**/*.' + jsx], languageOptions: { globals: globals.browser, parserOptions: { ecmaFeatures: { jsx: true } } } },
    { files: sourceFiles, plugins: { architecture: plugin }, settings: { feArchitecture: settings } },
  ];
  if (ts) {
    config.push({
      ...js.configs.recommended, files: ['**/*.{ts,mts,cts,tsx}'],
      languageOptions: { parser: require('@typescript-eslint/parser'), globals: { ...globals.node, ...globals.browser, ...globals.vitest } },
      rules: { ...js.configs.recommended.rules, 'no-undef': 'off', 'no-unused-vars': 'off' },
    });
  }
  if (enabled.has('typescript')) {
    config.push({
      files: [src + '/**/*.{ts,mts,cts,tsx}'],
      rules: {
        'architecture/type-exceptions': 'error',
        'no-restricted-syntax': ['error',
          { selector: 'TSAnyKeyword', message: 'Use a concrete type or narrow unknown at the boundary.' },
          { selector: 'TSNonNullExpression', message: 'Check the nullable value before use.' },
        ],
      },
    });
  }
  if (enabled.has('architecture')) {
    config.push({ files: sourceFiles, rules: { 'architecture/layer-imports': 'error' } });
  }
  const productIgnores = [uiDir + '/**', ...fixtures];
  const confirm = enabled.has('ui') && controls.confirmation
    ? [{ name: 'confirm', message: 'Use ' + controls.confirmation + ' for confirmations.' }] : [];
  if (enabled.has('ui')) {
    config.push({
      files: sourceFiles, ignores: productIgnores,
      rules: { 'architecture/shared-ui': 'error', ...(confirm.length && {
        'no-restricted-globals': ['error', { globals: confirm, checkGlobalObject: true }],
      }) },
    });
    const components = componentEntry(profile, settings);
    if (components) config.push(components);
    if (settings.jsxAccessibility) {
      const a11y = require('eslint-plugin-jsx-a11y');
      config.push({ files: ['**/*.' + jsx], plugins: { 'jsx-a11y': a11y }, rules: a11y.flatConfigs.recommended.rules });
    }
  }
  if (settings.reactHooks) {
    config.push({ files: sourceFiles, plugins: { 'react-hooks': require('eslint-plugin-react-hooks') },
      rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'error' } });
  }
  if (enabled.has('architecture') && settings.compositionLayers.length) {
    config.push({
      files: settings.compositionLayers.map(layer => src + '/' + layer + '/**/*.' + all), ignores: fixtures,
      rules: {
        'architecture/layer-imports': ['error', { composition: true }],
        'no-restricted-globals': ['error', { globals: [...confirm,
          { name: 'fetch', message: 'Delegate transport to a typed feature or entity operation.' }], checkGlobalObject: true }],
      },
    });
  }
  if (enabled.has('tokens')) {
    config.push({ files: [src + '/**/*.' + jsx], ignores: fixtures, rules: { 'architecture/design-tokens': 'error' } });
    if (settings.checkClasses) config.push({ files: [src + '/**/*.' + jsx], ignores: productIgnores,
      rules: { 'architecture/design-tokens': ['error', { checkClasses: true }] } });
  }
  if (enabled.has('i18n')) config.push({ files: [src + '/**/*.' + jsx], ignores: fixtures,
    rules: { 'architecture/localized-jsx': 'error' } });
  if (enabled.has('api') && ts) {
    const apiFiles = [src + '/' + settings.apiDir + '/**/*.{ts,mts,cts,tsx}'];
    for (const layer of settings.featureLayers) {
      const stem = src + '/' + layer + '/*/' + settings.featureApiSegment;
      apiFiles.push(stem + '.{ts,mts,cts,tsx}', stem + '/**/*.{ts,mts,cts,tsx}');
    }
    config.push({ files: apiFiles, ignores: fixtures, rules: { 'architecture/api-contracts': 'error' } });
  }
  if (enabled.has('testing')) {
    const helpers = [src + '/' + settings.utilsDir + '/**/*.' + service];
    for (const layer of settings.domainLayers) {
      for (const segment of settings.helperSegments) {
        const stem = src + '/' + layer + '/*/' + segment;
        helpers.push(stem + '.' + service, stem + '/**/*.' + service);
      }
    }
    config.push({ files: helpers, ignores: fixtures, rules: { 'architecture/helper-spec': 'error' } });
  }
  return config.map(entry => ({ ...entry, basePath: projectRoot }));
}
