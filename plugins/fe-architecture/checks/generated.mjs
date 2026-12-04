import { execFileSync } from 'node:child_process';
import { resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

// Run after the project's generator, from a clean checkout. Supply the directories
// that own generated files so new files are covered alongside tracked changes.
export function checkGenerated(projectRoot, outputs) {
  if (!outputs.length || outputs.some(p => !p || isAbsolute(p) || p.split(/[\\/]/).includes('..'))) {
    throw new Error('Supply project-relative output files or directories');
  }
  const status = execFileSync('git', ['--literal-pathspecs', 'status', '--porcelain=v1', '-z',
    '--untracked-files=all', '--', ...outputs], { cwd: projectRoot, encoding: 'utf8' });
  if (status) throw new Error('Generated output differs from the checkout:\n' + status.split('\0').filter(Boolean).join('\n'));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    checkGenerated(process.cwd(), process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
