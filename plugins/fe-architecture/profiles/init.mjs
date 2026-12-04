import { spawnSync } from 'node:child_process';
import { lstat, mkdir, mkdtemp, readFile, readlink, realpath, rename, rm, stat, writeFile, chmod } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { findProfile } from './find.mjs';
import { agentPolicy, updateInstructions } from './instructions.mjs';

const usage = 'node profiles/init.mjs [--write | --check] [--claude] [--workspace DIR] [DIRECTORY]';

async function readTarget(root, name) {
  const target = path.join(root, name);
  const entry = await lstat(target).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!entry) return { name, target, text: '', exists: false };
  if (name === 'CLAUDE.md' && entry.isSymbolicLink() && path.resolve(root, await readlink(target)) === path.join(root, 'AGENTS.md')) {
    return { name, target, linked: true };
  }
  if (!entry.isFile()) throw new Error(name + ': expected a regular file.');
  // Fatal UTF-8 decoding avoids rewriting malformed bytes. Preserve an existing BOM.
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await readFile(target));
  return { name, target, text, mode: entry.mode & 0o777, exists: true };
}

async function showDiff(changes) {
  if (!changes.length) return;
  const scratch = await mkdtemp(path.join(tmpdir(), 'frontend-policy-diff-'));
  try {
    await mkdir(path.join(scratch, 'before'));
    await mkdir(path.join(scratch, 'after'));
    for (const change of changes) {
      const before = path.join('before', change.name), after = path.join('after', change.name);
      await writeFile(path.join(scratch, before), change.text);
      await writeFile(path.join(scratch, after), change.next);
      const diff = spawnSync('git', ['diff', '--no-index', '--no-ext-diff', '--no-color', '--', before, after],
        { cwd: scratch, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
      if (diff.error || diff.status !== 1) throw diff.error ?? new Error(diff.stderr || 'git diff failed');
      process.stdout.write(diff.stdout);
    }
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

async function run() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    write: { type: 'boolean' }, check: { type: 'boolean' }, claude: { type: 'boolean' },
    workspace: { type: 'string' }, help: { type: 'boolean' },
  } });
  if (values.help) { console.log(usage); return 0; }
  if (positionals.length > 1 || (values.write && values.check)) throw new Error(usage);
  const dir = await realpath(positionals[0] ?? '.');
  if (!(await stat(dir)).isDirectory()) throw new Error('Pass an existing package directory.');
  let boundary = dir;
  if (values.workspace) boundary = await realpath(values.workspace);
  else {
    for (let candidate = dir; ; candidate = path.dirname(candidate)) {
      if (existsSync(path.join(candidate, '.git'))) { boundary = candidate; break; }
      if (candidate === path.dirname(candidate)) break;
    }
  }
  const owner = await findProfile(path.join(dir, 'AGENTS.md'), boundary);
  if (!owner) throw new Error('No frontend-architecture.json between ' + dir + ' and ' + boundary);
  const root = owner.projectRoot;
  const lock = path.join(root, '.fe-architecture-init.lock');
  if (values.write) await mkdir(lock);
  try {
    const changes = [];
    for (const name of values.claude ? ['AGENTS.md', 'CLAUDE.md'] : ['AGENTS.md']) {
      const file = await readTarget(root, name);
      if (file.linked) continue;
      const next = updateInstructions(file.text, name === 'CLAUDE.md' ? '@AGENTS.md' : agentPolicy(owner.profile), name);
      if (next !== file.text) changes.push({ ...file, next });
    }
    await showDiff(changes);
    if (values.check && changes.length) return 1;
    if (values.write) {
      // Prepare both files first. A failure publishing the second file is safe to retry.
      for (const change of changes) {
        const staged = path.join(lock, change.name);
        await writeFile(staged, change.next, { flag: 'wx', mode: change.mode ?? 0o666 });
        if (change.exists) await chmod(staged, change.mode);
      }
      for (const change of changes) {
        const latest = await readTarget(root, change.name);
        if (latest.text !== change.text || latest.exists !== change.exists || latest.mode !== change.mode) {
          throw new Error(change.name + ' changed during the preview. Run the command again.');
        }
        await rename(path.join(lock, change.name), change.target);
      }
    }
    return 0;
  } finally {
    if (values.write) await rm(lock, { recursive: true, force: true });
  }
}

try { process.exitCode = await run(); }
catch (error) { console.error(error.message); process.exitCode = 2; }
