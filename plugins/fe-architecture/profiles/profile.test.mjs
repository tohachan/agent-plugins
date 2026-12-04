import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { resolveChecks } from '../checks/profile.mjs';
import { findProfile } from './find.mjs';
import { validateProfile } from './validate.mjs';

const read = async name => JSON.parse(await readFile(new URL(name, import.meta.url), 'utf8'));
const root = process.cwd();

test('both examples and independently selected integrations validate', async () => {
  const minimal = await read('./minimal.json');
  const full = await read('./full.json');
  assert.deepEqual(validateProfile(minimal, root), minimal);
  assert.deepEqual(validateProfile(full, root), full);
  const defaults = await read('../checks/example.json');
  assert.deepEqual(Object.keys(full.checks).sort(), Object.keys(defaults).sort());
  for (const modules of [[], ['ui'], ['routes', 'ssr'], ['routes', 'i18n'], ['routes', 'ssr', 'i18n'], ['codegen'], ['workflow']]) {
    const profile = { version: 1, modules };
    assert.deepEqual(validateProfile(profile, root), profile);
  }
});

test('ownership and verification policies are optional boolean choices per module', async () => {
  const full = await read('./full.json');
  const policies = [
    ['routes', 'pageOwnsNavigation'],
    ['ui', 'formOwnsDraft'],
    ['ui', 'narrowFirst'],
    ['testing', 'colocateComponentTests'],
  ];
  for (const [module, setting] of policies) {
    assert.equal(full.settings[module][setting], true);
    for (const value of [true, false]) {
      const profile = { version: 1, modules: [module], settings: { [module]: { [setting]: value } } };
      assert.deepEqual(validateProfile(profile, root), profile);
    }
    const invalid = { version: 1, modules: [module], settings: { [module]: { [setting]: 'true' } } };
    assert.throws(() => validateProfile(invalid, root), { message: 'profile.settings.' + module + '.' + setting + ' must have type boolean' });
  }
});

test('a project can point UI work at a package-relative design handbook', () => {
  const guide = designGuide => ({ version: 1, modules: ['ui'], settings: { ui: { designGuide } } });
  for (const file of ['DESIGN.md', 'docs/design-handbook.md']) assert.ok(validateProfile(guide(file), root));
  for (const file of ['../DESIGN.md', '/DESIGN.md', 'C:/DESIGN.md', 'guide.html', 'https://example.com/DESIGN.md']) {
    assert.throws(() => validateProfile(guide(file), root));
  }
});

test('the profile and lint adapter reject invalid configuration at the same boundary', () => {
  const cases = [
    { version: 2 }, { modules: ['unknown'] }, { modules: ['ui', 'ui'] }, { unknown: true },
    { settings: { i18n: { localess: ['en'] } } }, { settings: { ui: { responsibilityReviewLines: -1 } } },
    { settings: { 'slice-docs': { filename: '../outside' } } },
    { settings: { performance: { coldContexts: 1.5 } } }, { settings: { performance: { cssKiB: 0 } } },
    { commands: { ful: 'check' } }, { checks: { sourceDit: 'client' } }, { checks: { sourceDir: '../client' } },
    { checks: { controls: { missing: 'Widget' } } }, { checks: { compositionLayers: ['missing'] } },
  ];
  for (const invalid of cases) {
    const profile = { version: 1, modules: ['ui'], ...invalid };
    assert.throws(() => validateProfile(profile, root), undefined, JSON.stringify(invalid));
    assert.throws(() => resolveChecks(profile, root), undefined, JSON.stringify(invalid));
  }
});

test('nested packages resolve the nearest profile and a malformed nearer profile fails', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'frontend-profile-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const child = path.join(dir, 'packages', 'screen');
  const source = path.join(child, 'ui', 'View.jsx');
  await mkdir(child, { recursive: true });
  assert.equal(await findProfile(source, dir), undefined);
  const config = 'frontend-architecture.json';
  await writeFile(path.join(dir, config), JSON.stringify({ version: 1, modules: ['ui'] }));
  assert.equal((await findProfile(source, dir)).projectRoot, dir);
  await writeFile(path.join(child, config), JSON.stringify({ version: 1, modules: ['testing'] }));
  assert.deepEqual((await findProfile(source, dir)).profile.modules, ['testing']);
  await writeFile(path.join(child, config), '{');
  await assert.rejects(findProfile(source, dir), SyntaxError);
  await assert.rejects(findProfile(path.join(os.tmpdir(), 'outside.jsx'), dir), /inside the workspace/);
});
