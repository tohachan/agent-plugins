import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after } from 'node:test';
import { createLintConfig } from '../eslint.mjs';

export const fullProfile = { version: 1, modules: ['architecture', 'typescript', 'ui', 'state', 'tokens',
  'i18n', 'api', 'testing', 'storybook', 'routes', 'ssr', 'slice-docs', 'performance'] };

export function scratch() {
  const root = mkdtempSync(join(tmpdir(), 'frontend-checks-'));
  after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

export function lintFixture(profile = fullProfile, root = scratch()) {
  const dependencyRoot = resolve(process.env.FE_CHECK_DEPENDENCIES ?? process.cwd());
  const { ESLint } = createRequire(join(dependencyRoot, 'package.json'))('eslint');
  mkdirSync(join(root, 'src/shared/utils'), { recursive: true });
  writeFileSync(join(root, 'src/shared/utils/utils.spec.ts'), '');
  return new ESLint({
    cwd: root, overrideConfigFile: true,
    overrideConfig: createLintConfig(profile, { projectRoot: root, dependencyRoot }),
  });
}
