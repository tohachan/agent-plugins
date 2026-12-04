import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';

const consumer = createRequire(resolve(process.env.FE_CHECK_DEPENDENCIES ?? process.cwd(), 'package.json'));
const cli = join(dirname(consumer.resolve('playwright/package.json')), 'cli.js');
const config = join(import.meta.dirname, 'rendered-states/playwright.config.mjs');

for (const [faults, expectedFailures] of [
  ['', {}],
  ['appearance', { 'approved compact trigger': /pixels .*different/ }],
  ['focus,contrast,direction', {
    'keyboard focus returns to the trigger': /toBeFocused/,
    'rendered label meets color contrast': /failed color-contrast/,
    'rendered document follows the RTL locale': /Expected rendered RTL direction/,
  }],
]) {
  test('catalog render with ' + (faults || 'approved states'), () => {
    const output = mkdtempSync(join(tmpdir(), 'catalog-render-'));
    const result = spawnSync(process.execPath, [cli, 'test', '--config', config, '--reporter=json',
      '--update-snapshots=none', '--output', output], {
      env: { ...process.env, FE_RENDER_FIXTURE: faults }, encoding: 'utf8', timeout: 90000,
    });
    assert.ifError(result.error);
    const report = JSON.parse(result.stdout);
    assert.deepEqual(report.errors, [], result.stderr);
    const specs = report.suites.flatMap(suite => suite.specs);
    assert.equal(specs.length, 4, 'Expected the visual, focus, contrast and direction checks');
    const failed = specs.filter(spec => !spec.ok);
    assert.deepEqual(failed.map(spec => spec.title).sort(), Object.keys(expectedFailures).sort(),
      'Unexpected checks failed. Inspect ' + output);
    for (const spec of failed) assert.match(spec.tests[0].results[0].error.message, expectedFailures[spec.title]);
    assert.equal(result.status, failed.length ? 1 : 0);
    rmSync(output, { recursive: true, force: true });
  });
}
