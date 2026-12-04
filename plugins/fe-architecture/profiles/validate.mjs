import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { resolveChecks } from '../checks/profile.mjs';

export function validateProfile(profile, projectRoot) {
  resolveChecks(profile, projectRoot);
  return profile;
}

if (import.meta.main) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error('Usage: node validate.mjs <profile.json> [...]');
    process.exitCode = 2;
  }
  for (const file of files) {
    try {
      validateProfile(JSON.parse(await readFile(file, 'utf8')), path.dirname(path.resolve(file)));
      console.log(file + ' is valid');
    } catch (error) {
      process.exitCode = 1;
      console.error(file + ': ' + error.message);
    }
  }
}
