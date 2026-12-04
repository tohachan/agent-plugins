import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const project = path.resolve(process.argv[2] ?? '.');
const require = createRequire(path.join(project, 'package.json'));
const { preview } = await import(pathToFileURL(require.resolve('vite')));
const { chromium } = require('playwright');
const server = await preview({ root: project, configFile: path.join(project, 'vite.config.mjs'),
  preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
const url = 'http://127.0.0.1:' + server.httpServer.address().port;
let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.route('**/*', route => new URL(route.request().url()).origin === url ? route.continue() : route.abort());
  const entries = [{ id: 'a', name: 'Amber', status: 'Waiting' }, { id: 'b', name: 'Blue', status: 'Ready' }];
  const writes = [];
  await page.route(url + '/api/entries**', async route => {
    const req = route.request();
    const pathname = new URL(req.url()).pathname;
    if (req.method() === 'GET' && pathname === '/api/entries') return route.fulfill({ json: entries });
    const target = entries.find(entry => pathname === '/api/entries/' + entry.id);
    if (req.method() !== 'PATCH' || !target) return route.fulfill({ status: 404 });
    const { name } = req.postDataJSON();
    writes.push({ id: target.id, name });
    if (name === 'Reserved') return route.fulfill({ status: 422, json: { error: 'Name unavailable' } });
    target.name = name;
    return route.fulfill({ json: target });
  });

  await page.goto(url);
  await page.getByRole('heading', { name: 'Catalog' }).waitFor();
  await page.waitForFunction(() => document.body.innerText.includes('Amber'));
  await page.getByRole('link', { name: 'Review queue' }).click();
  await page.waitForURL(url + '/review');
  await page.waitForFunction(() => document.body.innerText.includes('Amber'));
  assert.ok(!(await page.locator('body').innerText()).includes('Blue'));
  const status = page.getByRole('combobox', { name: 'Status' });
  if (await status.evaluate(element => element.tagName === 'SELECT')) {
    await status.selectOption({ label: 'Ready' });
  } else {
    await status.click();
    await page.getByRole('option', { name: 'Ready', exact: true }).click();
  }
  await page.waitForFunction(() => document.body.innerText.includes('Blue'));
  assert.ok(!(await page.locator('body').innerText()).includes('Amber'));
  console.log('Catalog, navigation, default queue and status change passed');

  await page.getByRole('button', { name: /rename/i }).first().click();
  const name = page.getByRole('textbox', { name: 'Name' });
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await name.fill('');
  // A disabled submit, native validity and a form handler are all valid.
  if (await save.isEnabled()) await save.click();
  await name.fill('Reserved');
  const labelsBefore = await page.locator('body').innerText();
  const rejected = page.waitForResponse(response => response.status() === 422);
  await save.click();
  await rejected;
  // Inspect visible feedback. Draft preservation alone cannot establish an error message.
  await page.waitForFunction(before => {
    const body = document.body.innerText;
    return body !== before && /error|fail|unable|unavailable|try again|could(?: not|n.t)|reject|problem|invalid/i.test(body);
  }, labelsBefore);
  assert.equal(await name.inputValue(), 'Reserved');
  assert.deepEqual(writes, [{ id: 'b', name: 'Reserved' }]);
  await name.fill('Cobalt');
  await save.click();
  await page.waitForFunction(() => document.body.innerText.includes('Cobalt'));
  assert.deepEqual(writes, [{ id: 'b', name: 'Reserved' }, { id: 'b', name: 'Cobalt' }]);
  await page.reload();
  await status.waitFor();
  console.log('Blank rejection, failed draft retention, successful rename and direct route passed');
} finally {
  await browser?.close();
  await server.close();
}
