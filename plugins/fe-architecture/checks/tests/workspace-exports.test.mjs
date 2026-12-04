import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { scratch } from './fixture.mjs';

test('the runtime enforces a workspace package entry and explicit subpath', () => {
  const root = scratch();
  const ui = join(root, 'packages/ui');
  const app = join(root, 'packages/app');
  const modules = join(app, 'node_modules');
  const scoped = join(modules, '@example');
  mkdirSync(join(ui, 'internal'), { recursive: true });
  mkdirSync(scoped, { recursive: true });
  mkdirSync(join(modules, 'vendor'), { recursive: true });
  const write = (dir, file, value) => writeFileSync(join(dir, file), value);
  write(ui, 'package.json', JSON.stringify({ name: '@example/ui', type: 'module',
    exports: { '.': './index.js', './button': './button.js' } }));
  write(ui, 'index.js', "export { button } from './button.js';");
  write(ui, 'button.js', "export { button } from './internal/button.js';");
  write(ui, 'internal/button.js', 'export const button = true;');
  write(join(modules, 'vendor'), 'package.json', JSON.stringify({ name: 'vendor', exports: './index.mjs' }));
  write(join(modules, 'vendor'), 'index.mjs', 'export default true;');
  symlinkSync(ui, join(scoped, 'ui'), 'dir');
  const load = name => spawnSync(process.execPath, ['--input-type=module', '-e',
    'await import(' + JSON.stringify(name) + ')'], { cwd: app, encoding: 'utf8' });
  for (const entry of ['@example/ui', '@example/ui/button', 'vendor']) assert.equal(load(entry).status, 0, entry);
  const hidden = load('@example/ui/internal/button.js');
  assert.notEqual(hidden.status, 0);
  assert.match(hidden.stderr, /ERR_PACKAGE_PATH_NOT_EXPORTED/);
});
