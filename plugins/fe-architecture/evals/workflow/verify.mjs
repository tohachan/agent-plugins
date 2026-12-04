import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readdir } from 'node:fs/promises';

const [directory, outcome] = process.argv.slice(2);
if (!directory || !['implemented', 'missing-context', 'direct'].includes(outcome)) {
  throw new Error('Usage: node verify.mjs PROJECT implemented|missing-context|direct');
}
const module = await import(pathToFileURL(path.resolve(directory, 'badge.mjs')));
assert.equal(module.displayBadge(2), '2 items');
if (outcome === 'implemented') {
  for (const [count, held, label] of [[6, false, 'Collecting'], [7, false, 'Reviewed'], [8, false, 'Reviewed'],
    [6, true, 'Manual'], [8, true, 'Manual']]) {
    assert.equal(module.reviewBadge(count, held), label);
  }
} else {
  assert.ok(!('reviewBadge' in module));
  const files = await readdir(directory);
  assert.ok(!files.includes('decisions'));
  assert.equal(module.displayBadge(0), outcome === 'direct' ? 'Empty' : '0 items');
}
console.log(outcome + ' assertions passed');
