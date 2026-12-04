import { cp, copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const [framework, destination, arm] = process.argv.slice(2);
if (!['react', 'vue'].includes(framework) || !destination || !['control', 'guided'].includes(arm)) {
  throw new Error('Usage: node prepare.mjs react|vue NEW_DIRECTORY control|guided');
}
await mkdir(destination);
await cp(path.join(here, 'common'), destination, { recursive: true });
await cp(path.join(here, framework), destination, {
  recursive: true,
  filter: source => !['node_modules', 'dist', '.vite'].includes(path.basename(source)),
});
if (arm === 'guided') {
  await copyFile(path.join(here, 'profile.json'), path.join(destination, 'frontend-architecture.json'));
  await copyFile(path.join(here, 'instructions.md'), path.join(destination, 'AGENTS.md'));
}
