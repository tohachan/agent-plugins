import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { validateProfile } from './validate.mjs';

// sourceFile may refer to a new file. Stop at the containing workspace boundary.
export async function findProfile(sourceFile, workspaceRoot) {
  const root = path.resolve(workspaceRoot);
  let directory = path.dirname(path.resolve(sourceFile));
  const relative = path.relative(root, directory);
  if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new Error('Expected a source file inside the workspace');
  }
  for (;;) {
    const filename = path.join(directory, 'frontend-architecture.json');
    try {
      const contents = await readFile(filename, 'utf8');
      return { filename, projectRoot: directory, profile: validateProfile(JSON.parse(contents), directory) };
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (directory === root) return undefined;
    directory = path.dirname(directory);
  }
}
