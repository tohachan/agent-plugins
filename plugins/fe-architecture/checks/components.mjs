import { globSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { resolveChecks } from './profile.mjs';
import rule from './rules/component-files.mjs';

export function componentEntry(profile, settings) {
  const policy = profile.settings?.ui?.componentFiles;
  if (!profile.modules.includes('ui') || !policy || !settings.jsxAccessibility) return;
  return {
    files: [settings.sourceDir + '/**/*.{jsx,tsx,js,mjs,cjs,ts,mts,cts}'], ignores: settings.fixtures,
    rules: { 'architecture/component-files': 'error' },
  };
}

export async function checkComponentFiles(profile, projectRoot) {
  const settings = resolveChecks(profile, projectRoot);
  const entry = componentEntry(profile, settings);
  if (!entry) throw new Error('The component file check requires the UI module, a React view and settings.ui.componentFiles. Use a framework adapter for other views.');
  const require = createRequire(join(projectRoot, 'package.json'));
  const { ESLint } = require('eslint');
  const typed = profile.modules.includes('typescript') || globSync(settings.sourceDir + '/**/*.{ts,mts,cts,tsx}', {
    cwd: projectRoot, exclude: [...settings.ignores, ...settings.fixtures, ...settings.generated],
  }).length > 0;
  const engine = new ESLint({
    cwd: projectRoot, overrideConfigFile: true, allowInlineConfig: false, overrideConfig: [
      { ignores: [...settings.ignores, ...settings.generated, ...settings.fixtures] },
      { ...entry, plugins: { architecture: { rules: { 'component-files': rule } } },
        languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
        settings: { feArchitecture: settings } },
      ...(typed ? [{
        files: ['**/*.{ts,mts,cts,tsx}'], languageOptions: { parser: require('@typescript-eslint/parser') },
      }] : []),
    ],
  });
  const results = await engine.lintFiles(entry.files);
  return { results, formatter: await engine.loadFormatter('stylish') };
}

if (import.meta.main) {
  try {
    const root = process.cwd();
    const profile = JSON.parse(readFileSync(join(root, 'frontend-architecture.json'), 'utf8'));
    const { results, formatter } = await checkComponentFiles(profile, root);
    if (results.some(result => result.errorCount || result.warningCount)) {
      console.error(formatter.format(results));
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
