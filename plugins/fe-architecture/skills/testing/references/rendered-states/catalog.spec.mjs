import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { checkRtlDocuments } from '../../../../checks/dictionaries.mjs';
import { withFixturePage } from '../browser-probes.mjs';

const consumer = createRequire(resolve(process.env.FE_CHECK_DEPENDENCIES ?? process.cwd(), 'package.json'));
const { test, expect } = consumer('playwright/test');
const faults = new Set((process.env.FE_RENDER_FIXTURE ?? '').split(','));
let fixture;
let origin;

test.beforeAll(async () => {
  fixture = createServer((request, response) => {
    const arabic = request.url === '/ar';
    const direction = arabic && !faults.has('direction') ? 'rtl' : 'ltr';
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(`<!doctype html><html lang="${arabic ? 'ar' : 'en'}" dir="${direction}"><title>Catalog</title>
      <style>
        body { background: white; color: #111; font: 16px/1.5 Arial, sans-serif; }
        #choice { display: grid; place-items: center; box-sizing: border-box; width: 40px; height: 32px;
          border: 2px solid #123850; border-radius: 0; background: ${faults.has('appearance') ? '#f6af26' : '#acd6e0'}; }
        #choice span { display: block; width: 10px; height: 4px; background: #123850; }
        #copy { color: ${faults.has('contrast') ? '#eeeeee' : '#111111'}; }
      </style>
      <main><p id="copy">${arabic ? 'الحالة' : 'Current status'}</p>
        <button id="choice" type="button" aria-label="Choose status" aria-expanded="false" aria-controls="options"><span></span></button>
        <div id="options" hidden><button id="item" type="button">Active</button></div></main>
      <script>
      const choice = document.querySelector('#choice'), options = document.querySelector('#options'), item = document.querySelector('#item');
      choice.onclick = () => { options.hidden = false; choice.setAttribute('aria-expanded', 'true'); item.focus(); };
      item.onkeydown = event => { if (event.key === 'Escape') {
        options.hidden = true; choice.setAttribute('aria-expanded','false'); ${faults.has('focus') ? '' : 'choice.focus();'}
      }};
      </script></html>`);
  });
  fixture.listen(0, '127.0.0.1');
  await once(fixture, 'listening');
  origin = 'http://127.0.0.1:' + fixture.address().port;
});

test.afterAll(async () => {
  if (!fixture?.listening) return;
  const closed = once(fixture, 'close');
  fixture.close();
  fixture.closeAllConnections();
  await closed;
});

function render(browser, work) {
  return withFixturePage(browser, origin, async page => {
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    await work(page);
  }, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, colorScheme: 'light', reducedMotion: 'reduce', locale: 'en' });
}

test('approved compact trigger', async ({ browser }) => {
  await render(browser, page => expect(page.getByRole('button', { name: 'Choose status' })).toHaveScreenshot('compact-trigger.png',
    { animations: 'disabled', caret: 'hide', maxDiffPixels: 0 }));
});

test('keyboard focus returns to the trigger', async ({ browser }) => {
  await render(browser, async page => {
    const trigger = page.getByRole('button', { name: 'Choose status' });
    await page.keyboard.press('Tab');
    await expect(trigger).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Active' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  });
});

test('rendered label meets color contrast', async ({ browser }) => {
  await render(browser, async page => {
    await page.addScriptTag({ path: consumer.resolve('axe-core/axe.min.js') });
    const result = await page.evaluate(async () => {
      const report = await window.axe.run('#copy', { runOnly: { type: 'rule', values: ['color-contrast'] } });
      return { failures: report.violations.map(rule => rule.id), passes: report.passes.map(rule => rule.id) };
    });
    assert.deepEqual(result.failures, [], 'Rendered label failed color-contrast');
    assert.ok(result.passes.includes('color-contrast'), 'Expected a conclusive contrast result');
  });
});

test('rendered document follows the RTL locale', async ({ browser }) => {
  const profile = { version: 1, modules: ['i18n'], settings: { i18n: { locales: ['en', 'ar'] } } };
  await render(browser, async page => {
    await checkRtlDocuments(profile, import.meta.dirname, async locale => {
      await page.goto('/' + locale);
      return page.evaluate(() => ({ lang: document.documentElement.lang, direction: getComputedStyle(document.body).direction }));
    });
  });
});
