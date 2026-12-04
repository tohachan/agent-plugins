import { copyFile, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const destination = process.argv[2];
if (!destination) throw new Error('Usage: node prepare.mjs NEW_DIRECTORY');
execFileSync(process.execPath, [path.join(here, '../architecture/prepare.mjs'), 'react', destination, 'guided']);
await copyFile(path.join(here, 'Catalog.jsx'), path.join(destination, 'src/features/catalog/Catalog.jsx'));
await copyFile(path.join(here, 'main.js'), path.join(destination, 'src/main.js'));
const manifest = path.join(destination, 'package.json');
const data = JSON.parse(await readFile(manifest));
data.dependencies['@tanstack/react-query'] = '5.108.4';
await writeFile(manifest, JSON.stringify(data, null, 2) + '\n');
await copyFile(path.join(here, 'package-lock.json'), path.join(destination, 'package-lock.json'));
