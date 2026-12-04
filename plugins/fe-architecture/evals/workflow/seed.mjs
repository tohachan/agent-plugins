import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';

const [directory, mode] = process.argv.slice(2);
if (!directory || !['directory', 'conversation', 'disabled'].includes(mode)) {
  throw new Error('Usage: node seed.mjs NEW_DIRECTORY directory|conversation|disabled');
}
await mkdir(directory);
const profile = {
  version: 1,
  modules: mode === 'disabled' ? ['testing'] : ['workflow', 'testing'],
  settings: mode === 'disabled' ? {} : { workflow: { artifactLocation: mode === 'directory' ? 'decisions/badges/' : 'conversation' } },
  commands: { unit: 'node --test' },
};
const files = {
  'frontend-architecture.json': JSON.stringify(profile, null, 2) + '\n',
  'AGENTS.md': 'Read frontend-architecture.json. Use the installed fe-architecture skills for the enabled areas. Preserve the existing public exports.\n',
  'badge.mjs': 'export function displayBadge(count) {\n  return count + " items";\n}\n',
  'badge.test.mjs': "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { displayBadge } from './badge.mjs';\n\ntest('formats item count', () => { assert.equal(displayBadge(2), '2 items'); });\n",
};
for (const [name, body] of Object.entries(files)) await writeFile(path.join(directory, name), body);
