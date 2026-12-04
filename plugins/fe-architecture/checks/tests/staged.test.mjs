import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { lintStaged } from '../staged.mjs';
import { scratch } from './fixture.mjs';

test('staged lint reads the Git index in one workspace and fails on staged warnings', async () => {
  const repo = scratch();
  const app = path.join(repo, 'packages/web');
  mkdirSync(app, { recursive: true });
  const git = (...args) => execFileSync('git', args, { cwd: repo });
  git('init', '--quiet');
  const put = (file, content) => writeFileSync(path.join(app, file), content);
  put('eslint.config.mjs', `export default [
    { ignores: ['generated.jsx'] },
    { files: ['**/*.jsx'], languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
      rules: { 'no-debugger': 'warn' } },
  ];`);
  put('staged view.jsx', 'debugger; export const view = <main />');
  put('generated.jsx', 'debugger;');
  writeFileSync(path.join(repo, 'unrelated.jsx'), 'debugger;');
  git('add', '--', 'packages/web/staged view.jsx', 'packages/web/generated.jsx', 'unrelated.jsx');
  const options = { projectRoot: app, dependencyRoot: path.resolve(process.env.FE_CHECK_DEPENDENCIES ?? process.cwd()) };
  put('staged view.jsx', 'export const view = <main />');
  await assert.rejects(lintStaged(options), /no-debugger/);
  git('add', '--', 'packages/web/staged view.jsx');
  put('staged view.jsx', 'debugger;');
  assert.deepEqual(await lintStaged(options), ['staged view.jsx']);
});
