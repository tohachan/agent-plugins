import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test, { after, before } from 'node:test';
import { checkDetachedControls, checkRouteDocuments, checkTimingBudgets, sampleInteractions,
  withFixturePage } from './browser-probes.mjs';

const requireConsumer = createRequire(resolve('package.json'));
const { chromium } = requireConsumer('playwright');
const copy = {
  en: { title: 'Records', description: 'Manage records' },
  fr: { title: 'Fiches', description: 'Gérer les fiches' },
};
let browser;
let fixture;
let baseURL;

before(async () => {
  fixture = createServer((req, res) => {
    if (req.url === '/redirect') {
      res.writeHead(302, { location: 'https://outside.invalid/' }).end();
      return;
    }
    const lang = req.headers.cookie === 'lng=fr' ? 'fr' : 'en';
    const { title, description } = copy[lang];
    const extra = req.url === '/duplicate' ? '<title>Duplicate</title>' : '';
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html lang="' + lang + '"><head><title>' + title + '</title>' + extra +
      '<meta name="description" content="' + description + '"></head><body><h1>' + title +
      '</h1><button id="open">Edit</button><script>' +
      "document.querySelector('#open').onclick = () => {" +
      "const button = document.createElement('button'); button.textContent = 'Close';" +
      "button.onclick = () => button.remove(); document.body.append(button);" +
      "if (location.search === '?retain') (window.retained ||= []).push(button);" +
      '};</script></body></html>');
  });
  fixture.listen(0, '127.0.0.1');
  await once(fixture, 'listening');
  baseURL = 'http://127.0.0.1:' + fixture.address().port;
  browser = await chromium.launch();
});

after(async () => {
  try {
    await browser?.close();
  } finally {
    if (fixture?.listening) {
      const closed = once(fixture, 'close');
      fixture.close();
      fixture.closeAllConnections();
      await closed;
    }
  }
});

test('restricts initial origins and redirected browser requests to the local fixture', async () => {
  await assert.rejects(withFixturePage(browser, 'https://outside.invalid', () => {}), /loopback/);
  await assert.rejects(withFixturePage(browser, baseURL, async page => {
    await page.goto('/redirect').catch(() => {});
  }), /outside its fixture/);
});

test('checks concurrent raw documents, language fallback and route inventory', async () => {
  const locales = [{ headers: { cookie: 'lng=en' }, lang: 'en' }, { headers: { cookie: 'lng=fr' }, lang: 'fr' },
    { headers: { cookie: 'lng=%XX' }, lang: 'en' }];
  const check = (path, registeredPaths = [path]) => checkRouteDocuments({
    browser, baseURL, registeredPaths, locales, documents: [{ path, byLanguage: copy }],
  });
  await check('/');
  await assert.rejects(check('/duplicate'), { code: 'ERR_ASSERTION' });
  await assert.rejects(check('/', ['/', '/uncovered']), /route registry/);
});

async function edit(page, track) {
  await page.getByRole('button', { name: 'Edit' }).click();
  const close = page.getByRole('button', { name: 'Close' });
  if (track) await track(close);
  await close.click();
  await close.waitFor({ state: 'detached' });
}

test('releases observed DOM and detects controls held after unmount', async () => {
  const check = (path, timeoutMs) => checkDetachedControls({
    browser, baseURL, timeoutMs, setup: page => page.goto(path), visit: edit,
  });
  await check('/', 5000);
  await assert.rejects(check('/?retain', 250), /Detached controls retained/);
});

test('collects three cold measurements and rejects an exceeded budget', async () => {
  const samples = await sampleInteractions({
    browser, baseURL, path: '/', interact: edit, viewport: { width: 390, height: 844 },
  });
  // Generous limits here test the measurement path. The consumer owns production budgets.
  const budgets = { lcpMs: 60000, unexpectedCls: 5, interactionMs: 60000 };
  const result = checkTimingBudgets(samples, budgets);
  assert.ok(result.lcpMs > 0 && result.interactionMs >= 16);
  await assert.rejects(async () => checkTimingBudgets(samples, { ...budgets, lcpMs: 0 }), /lcpMs measured/);
});
