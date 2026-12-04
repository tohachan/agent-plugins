import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { checkStylesheets } from '../styles.mjs';
import { scratch } from './fixture.mjs';

test('CSS theme definitions, semantic variables and computed geometry survive the product check', () => {
  const root = scratch();
  const profile = { version: 1, modules: ['tokens'], settings: { tokens: { themeFile: 'theme.css' } } };
  const options = { files: ['*.css'], dependencyRoot: resolve(process.env.FE_CHECK_DEPENDENCIES ?? process.cwd()) };
  const check = css => {
    writeFileSync(join(root, 'panel.css'), css);
    return checkStylesheets(profile, root, options);
  };
  writeFileSync(join(root, 'theme.css'), ':root { --surface: oklch(72% 0.1 150); --gap: 8px; }');
  assert.deepEqual(check('.panel { color: var(--surface); padding: 0 var(--gap); gap: calc(var(--gap) * 2); width: 75%; }'), ['panel.css', 'theme.css']);
  for (const decl of ['background-color: oklch(72% 0.1 150)', 'color: #fff', 'gap: 12px', '--private: #abcdef']) {
    assert.throws(() => check('.panel { ' + decl + '; }'), /panel\.css:1/);
  }
  writeFileSync(join(root, 'theme.css'), '.panel { color: #fff }');
  assert.throws(() => check('.panel {}'), /theme\.css:1/);
  assert.deepEqual(checkStylesheets(profile, root, { ...options, properties: ['gap'] }), ['panel.css', 'theme.css']);
  assert.throws(() => checkStylesheets(profile, root, { ...options, files: ['missing.css'] }), /No CSS files/);
  assert.deepEqual(checkStylesheets({ version: 1, modules: [] }, root), []);
});
