import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

export async function lintStaged({ projectRoot = process.cwd(), dependencyRoot = projectRoot } = {}) {
  const root = path.resolve(projectRoot);
  const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const names = git(['diff', '--cached', '--name-only', '--relative', '--diff-filter=ACMR', '-z', '--', '.']);
  const files = names.split('\0').filter(name => /\.(?:[cm]?[jt]s|[jt]sx)$/i.test(name));
  const { ESLint } = createRequire(path.resolve(dependencyRoot, 'package.json'))('eslint');
  const eslint = new ESLint({ cwd: root });
  const results = [];
  for (const file of files) {
    if (await eslint.isPathIgnored(file)) continue;
    const stagedSource = git(['show', ':./' + file]);
    results.push(...await eslint.lintText(stagedSource, { filePath: file }));
  }
  if (results.some(result => result.errorCount || result.warningCount)) {
    const formatter = await eslint.loadFormatter('stylish');
    throw new Error(await formatter.format(results));
  }
  return results.map(result => path.relative(root, result.filePath));
}

if (import.meta.main) {
  try {
    await lintStaged({ projectRoot: process.argv[2], dependencyRoot: process.argv[3] });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
