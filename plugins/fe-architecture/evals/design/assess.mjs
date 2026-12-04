import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = path.resolve(process.argv[2]);
const deps = path.resolve(process.env.FE_CHECK_DEPENDENCIES ?? process.cwd());
const { chromium } = createRequire(path.join(deps, 'package.json'))('playwright');
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 640 }, serviceWorkers: 'block' });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'http://127.0.0.1') return route.abort();
    const name = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    const file = path.resolve(root, name);
    if (!file.startsWith(root + path.sep)) return route.abort();
    const type = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' }[path.extname(file)];
    if (!type) return route.abort();
    await route.fulfill({ contentType: type, body: await readFile(file) });
  });
  await page.goto('http://127.0.0.1/');
  const rows = page.locator('tbody tr');
  const first = rows.nth(0), second = rows.nth(1);
  const button = first.getByRole('button');
  const size = await button.getAttribute('data-size'), variant = await button.getAttribute('data-variant');
  const bounds = await button.boundingBox();
  assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 320);
  assert.ok((await button.innerText()).trim(), 'Visible narrow-screen label');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.keyboard.press('Tab');
  assert.ok(await button.evaluate(el => el === document.activeElement), 'Keyboard reaches first action');
  await page.keyboard.press('Enter');
  assert.match(await first.innerText(), /reviewed/i);
  const firstStatus = first.locator('[data-tone]');
  assert.match(await firstStatus.innerText(), /reviewed/i);
  assert.match(await second.locator('[data-tone]').innerText(), /open/i);
  await second.getByRole('button').click();
  assert.match(await second.locator('[data-tone]').innerText(), /reviewed/i);
  console.log(JSON.stringify({ size, variant, reviewedTone: await firstStatus.getAttribute('data-tone'),
    narrowViewport: 320, rowIsolation: true, keyboardAndPointer: true }));
} finally { await browser.close(); }
