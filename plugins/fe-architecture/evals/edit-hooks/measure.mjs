import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const dependencies = resolve(process.env.FE_CHECK_DEPENDENCIES ?? process.cwd());
const requireConsumer = createRequire(join(dependencies, 'package.json'));
const eslint = join(dirname(requireConsumer.resolve('eslint/package.json')), 'bin/eslint.js');
const stagedLint = join(import.meta.dirname, '../../checks/staged.mjs');
const temp = mkdtempSync(join(tmpdir(), 'edit-lint-'));

function check(args, cwd, fails) {
  const start = performance.now();
  const result = spawnSync(process.execPath, args, { cwd, encoding: 'utf8' });
  const ms = Math.round(performance.now() - start);
  assert.ifError(result.error);
  assert.equal(result.status, fails ? 1 : 0, result.stderr + result.stdout);
  if (fails) assert.match(result.stderr + result.stdout, /no-undef/);
  return { ms, diagnostics: fails ? ['no-undef'] : [] };
}

function measure(finalFault) {
  const scenario = finalFault ? 'retained' : 'repaired';
  const repo = join(temp, scenario);
  const checkout = join(temp, scenario + '-checkout');
  mkdirSync(repo);
  const git = (...args) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Fixture',
    '-c', 'user.email=fixture@example.invalid', ...args], { cwd: repo, stdio: 'pipe' });
  const edit = line => writeFileSync(join(repo, 'value.js'), 'export const ' + line + ';\n');
  git('init', '-q');
  writeFileSync(join(repo, 'eslint.config.mjs'), 'export default [{ rules: { "no-undef": "error" } }];\n');
  edit('amount = 1');
  git('add', 'value.js', 'eslint.config.mjs');
  git('commit', '-qm', 'Seed fixture');
  const edits = ['amount = missingValue', 'total = missingValue', 'total = ' + (finalFault ? 'typo' : '2')];
  const perEdit = edits.map((line, index) => {
    edit(line);
    return check([eslint, 'value.js'], repo, index < 2 || finalFault);
  });
  git('add', 'value.js');
  // Give the worktree a contradictory result to prove that staged lint checks the index.
  edit(finalFault ? 'total = 2' : 'total = typo');
  const staged = check([stagedLint, repo, dependencies], repo, finalFault);
  git('commit', '-qm', 'Candidate');
  git('worktree', 'add', '--detach', checkout, 'HEAD');
  const cleanCheckout = check([eslint, '.'], checkout, finalFault);
  return { scenario, perEdit, staged, cleanCheckout };
}

try {
  console.log(JSON.stringify([measure(false), measure(true)], null, 2));
} finally {
  rmSync(temp, { recursive: true, force: true });
}
