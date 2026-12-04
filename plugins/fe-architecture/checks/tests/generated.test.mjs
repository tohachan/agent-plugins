import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { checkGenerated } from '../generated.mjs';
import { scratch } from './fixture.mjs';

test('clean generated output passes; modified, staged, removed and new files fail', () => {
  const dir = scratch();
  const git = (...args) => execFileSync('git', args, { cwd: dir });
  const put = (file, data) => writeFileSync(join(dir, file), data);
  git('init', '-q');
  mkdirSync(join(dir, 'generated'));
  put('generated/model.ts', 'export type Item = string;');
  git('add', 'generated');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
    '-c', 'commit.gpgsign=false', 'commit', '--no-verify', '-qm', 'Initial output');
  const check = () => checkGenerated(dir, ['generated']);
  put('notes.txt', 'outside the generated directory');
  check();
  put('generated/model.ts', 'export type Item = number;');
  assert.throws(check, /model\.ts/);
  git('add', 'generated');
  assert.throws(check, /model\.ts/);
  git('restore', '--source=HEAD', '--staged', '--worktree', 'generated');
  put('generated/new.ts', '');
  assert.throws(check, /new\.ts/);
  rmSync(join(dir, 'generated/new.ts'));
  rmSync(join(dir, 'generated/model.ts'));
  assert.throws(check, /model\.ts/);
});
