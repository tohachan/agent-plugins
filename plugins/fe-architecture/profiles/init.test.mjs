import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const cli = fileURLToPath(new URL('./init.mjs', import.meta.url));
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'policy-init-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const profile = (modules, commands = {}, root = dir) => writeFileSync(join(root, 'frontend-architecture.json'),
    JSON.stringify({ version: 1, modules, commands }));
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8' });
  const read = file => readFileSync(join(dir, file), 'utf8');
  profile(['ui'], { full: 'npm run verify' });
  return { dir, profile, run, read };
}

test('preview, write and check share the same project-specific policy', t => {
  const { dir, run, read, profile } = fixture(t);
  const preview = run('--claude');
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /\+.*fe-architecture:ui/);
  assert.match(preview.stdout, /npm run verify/);
  assert.doesNotMatch(preview.stdout, /fe-architecture:api/);
  assert.ok(!existsSync(join(dir, 'AGENTS.md')));
  assert.equal(run('--claude', '--check').status, 1);
  assert.equal(run('--claude', '--write').status, 0);
  assert.match(read('CLAUDE.md'), /^@AGENTS\.md$/m);
  const initial = read('AGENTS.md');
  assert.equal(run('--claude', '--check').status, 0);
  assert.equal(run('--claude', '--write').stdout, '');
  assert.equal(read('AGENTS.md'), initial);
  profile(['api'], { full: 'make verify' });
  const stale = run('--check');
  assert.equal(stale.status, 1);
  assert.match(stale.stdout, /\+.*fe-architecture:api/);
  assert.match(stale.stdout, /-.*fe-architecture:ui/);
  assert.equal(run('--write').status, 0);
  assert.equal(run('--check').status, 0);
});

test('preserves hand-authored bytes, line endings, EOF and an existing Claude import', t => {
  const { dir, run, read, profile } = fixture(t);
  const original = '\uFEFF# Team\r\n\r\nKeep local guidance.';
  const claude = '# Claude\r\n@AGENTS.md\r\nCustom guidance.';
  writeFileSync(join(dir, 'AGENTS.md'), original);
  writeFileSync(join(dir, 'CLAUDE.md'), claude);
  assert.equal(run('--claude', '--write').status, 0);
  assert.ok(read('AGENTS.md').startsWith(original + '\r\n'));
  const suffix = '\r\nHere is my suffix.';
  writeFileSync(join(dir, 'AGENTS.md'), read('AGENTS.md') + suffix);
  profile(['testing']);
  assert.equal(run('--claude', '--write').status, 0);
  assert.ok(read('AGENTS.md').startsWith(original));
  assert.ok(read('AGENTS.md').endsWith(suffix));
  assert.equal(read('CLAUDE.md'), claude);
});

test('an import documented in a fenced example is still missing', t => {
  const { dir, run, read } = fixture(t);
  const original = ['# Setup notes', '~~~markdown', '@AGENTS.md', '~~~', ''].join('\n');
  writeFileSync(join(dir, 'CLAUDE.md'), original);
  assert.equal(run('--claude', '--write').status, 0);
  assert.match(read('CLAUDE.md').slice(original.length), /^@AGENTS\.md$/m);
  assert.equal(run('--claude', '--write').stdout, '');

  const comment = '<!-- notes\n@AGENTS.md\n-->';
  writeFileSync(join(dir, 'CLAUDE.md'), comment);
  assert.equal(run('--claude', '--write').status, 0);
  assert.match(read('CLAUDE.md').slice(comment.length), /^@AGENTS\.md$/m);

  const unfinished = '\uFEFF# Example\n````md\n```\n@AGENTS.md';
  writeFileSync(join(dir, 'CLAUDE.md'), unfinished);
  assert.equal(run('--claude', '--write').status, 0);
  assert.ok(read('CLAUDE.md').startsWith('\uFEFF<!-- fe-architecture:begin'));
  assert.ok(read('CLAUDE.md').endsWith(unfinished.slice(1)));
  assert.equal(run('--claude', '--check').status, 0);

  const existing = original + '@./AGENTS.md\n';
  writeFileSync(join(dir, 'CLAUDE.md'), existing);
  assert.equal(run('--claude', '--write').stdout, '');
  assert.equal(read('CLAUDE.md'), existing);
});

test('manual edits or ambiguous markers abort all requested writes', t => {
  const { dir, run, read, profile } = fixture(t);
  assert.equal(run('--claude', '--write').status, 0);
  const clean = read('AGENTS.md');
  const claude = read('CLAUDE.md');
  for (const broken of [clean.replace('fe-architecture:ui', 'changed'), clean + clean, clean.split('\n').slice(0, -2).join('\n')]) {
    writeFileSync(join(dir, 'AGENTS.md'), broken);
    const conflict = run('--claude', '--write');
    assert.equal(conflict.status, 2, conflict.stderr);
    assert.match(conflict.stderr, /AGENTS\.md/);
    assert.equal(read('AGENTS.md'), broken);
    assert.equal(read('CLAUDE.md'), claude);
  }
  writeFileSync(join(dir, 'AGENTS.md'), clean);
  writeFileSync(join(dir, 'CLAUDE.md'), claude.replace('@AGENTS.md', 'manual'));
  profile(['testing']);
  assert.equal(run('--claude', '--write').status, 2);
  assert.equal(read('AGENTS.md'), clean);
});

test('chooses the nearest nested profile, refuses out-of-bounds paths and preserves linked instructions', t => {
  const { dir, run, read, profile } = fixture(t);
  const child = join(dir, 'packages', 'screen');
  mkdirSync(join(child, 'src'), { recursive: true });
  profile(['testing'], {}, child);
  const command = ['--workspace', dir, 'packages/screen/src', '--write'];
  assert.equal(run(...command).status, 0);
  assert.match(read('packages/screen/AGENTS.md'), /fe-architecture:testing/);
  assert.ok(!existsSync(join(dir, 'AGENTS.md')));
  assert.equal(run('--workspace', child, '--write').status, 2);
  symlinkSync('AGENTS.md', join(child, 'CLAUDE.md'));
  assert.equal(run(...command, '--claude').status, 0);
  symlinkSync('outside.md', join(dir, 'AGENTS.md'));
  assert.equal(run('--write').status, 2);
  assert.ok(!existsSync(join(dir, 'outside.md')));
});
