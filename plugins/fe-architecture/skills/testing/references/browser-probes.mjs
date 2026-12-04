import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

function localOrigin(baseURL) {
  const url = new URL(baseURL);
  assert.ok(['127.0.0.1', '[::1]'].includes(url.hostname) && url.protocol === 'http:'
    && !url.username && !url.password && url.href === url.origin + '/',
  'Supply an HTTP origin on a numeric loopback address');
  return url;
}

function localPath(origin, path) {
  const url = new URL(path, origin);
  assert.equal(url.origin, origin.origin, 'Fixture path must stay on the configured origin');
  return url.href;
}

// Keep the direct network path to the fixture. All destinations outside the bypass
// list, including redirected HTTPS requests, reach this rejecting local proxy.
export async function withFixturePage(browser, baseURL, work, options = {}) {
  const origin = localOrigin(baseURL);
  const blocked = [];
  const proxy = createServer((req, res) => {
    blocked.push(req.url);
    res.writeHead(403).end();
  });
  proxy.on('connect', (req, socket) => {
    blocked.push(req.url);
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
  });
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  let context;
  try {
    context = await browser.newContext({
      ...options,
      baseURL: origin.origin,
      serviceWorkers: 'block',
      proxy: { server: 'http://127.0.0.1:' + proxy.address().port, bypass: origin.hostname },
    });
    const page = await context.newPage();
    page.on('request', req => {
      const url = new URL(req.url());
      if (['http:', 'https:'].includes(url.protocol) && url.origin !== origin.origin) blocked.push(url.href);
    });
    const result = await work(page, context);
    assert.deepEqual(blocked, [], 'Flow attempted a request outside its fixture');
    return result;
  } finally {
    try {
      await context?.close();
    } finally {
      const closed = once(proxy, 'close');
      proxy.close();
      proxy.closeAllConnections();
      await closed;
    }
  }
}

export async function checkRouteDocuments({ browser, baseURL, registeredPaths, documents, locales }) {
  const origin = localOrigin(baseURL);
  assert.ok(locales.length && registeredPaths.length, 'Supply locales and registered URLs');
  assert.deepEqual(documents.filter(doc => (doc.status ?? 200) === 200).map(doc => doc.path).sort(),
    [...registeredPaths].sort(), 'SSR cases must cover the route registry');
  await withFixturePage(browser, baseURL, async page => {
    // Explicit per-request headers allow concurrent checks without a shared cookie jar.
    await Promise.all(documents.flatMap(doc => locales.map(async locale => {
      const url = localPath(origin, doc.path);
      const response = await fetch(url, { redirect: 'manual', headers: locale.headers });
      assert.equal(response.status, doc.status ?? 200, url);
      const actual = await page.evaluate(html => {
        const parsed = new DOMParser().parseFromString(html, 'text/html');
        return {
          lang: parsed.documentElement.lang,
          titles: [...parsed.head.querySelectorAll('title')].map(node => node.textContent),
          descriptions: [...parsed.head.querySelectorAll('meta[name="description"]')].map(node => node.content),
        };
      }, await response.text());
      const { title, description } = doc.byLanguage[locale.lang];
      if (response.status === 200) assert.ok(description, 'Each registered page needs a description');
      assert.deepEqual(actual, { lang: locale.lang, titles: [title], descriptions: description === undefined ? [] : [description] }, url);
    })));
  });
}

// A visit callback must enter, exercise, leave and return without a document reload.
// Weak references survive client navigation; navigation to another document fails the count.
export async function checkDetachedControls({ browser, baseURL, setup, visit, visits = 3, timeoutMs = 5000 }) {
  assert.ok(Number.isInteger(visits) && visits >= 2, 'Repeat the visit at least twice');
  await withFixturePage(browser, baseURL, async (page, context) => {
    await setup(page);
    await page.evaluate(() => { window.__probeControls = []; });
    const cdp = await context.newCDPSession(page);
    let recorded = 0;
    try {
      for (let index = 0; index < visits; index++) {
        const before = recorded;
        await visit(page, async locator => {
          await locator.evaluate(node => window.__probeControls.push(new WeakRef(node)));
          recorded++;
        });
        assert.ok(recorded > before, 'Visit must observe at least one actual control');
      }
      assert.equal(await page.evaluate(() => window.__probeControls?.length), recorded,
        'The original document must survive the repeated client navigations');
      const deadline = Date.now() + timeoutMs;
      let retained;
      do {
        await cdp.send('HeapProfiler.collectGarbage');
        retained = await page.evaluate(() => window.__probeControls.filter(ref => ref.deref()).length);
        if (retained === 0) return;
        await delay(50);
      } while (Date.now() < deadline);
      assert.equal(retained, 0, 'Detached controls retained after leaving the route');
    } finally {
      await cdp.detach();
    }
  });
}

function observeTimings() {
  const sample = { lcp: 0, shift: 0, firstInput: null, interactions: {} };
  window.__probeTiming = sample;
  const observe = (type, receive, options = {}) =>
    new PerformanceObserver(list => list.getEntries().forEach(receive)).observe({ type, buffered: true, ...options });
  observe('largest-contentful-paint', entry => { sample.lcp = entry.startTime; });
  observe('layout-shift', entry => { if (!entry.hadRecentInput) sample.shift += entry.value; });
  observe('first-input', entry => { sample.firstInput = entry.duration; });
  observe('event', entry => {
    if (entry.interactionId) {
      sample.interactions[entry.interactionId] = Math.max(sample.interactions[entry.interactionId] ?? 0, entry.duration);
    }
  }, { durationThreshold: 16 });
}

export async function sampleInteractions({ browser, baseURL, path, interact, viewport }) {
  const url = localPath(localOrigin(baseURL), path);
  const samples = [];
  for (let run = 0; run < 3; run++) {
    samples.push(await withFixturePage(browser, baseURL, async page => {
      await page.addInitScript(observeTimings);
      await page.goto(url);
      const supported = await page.evaluate(() =>
        ['largest-contentful-paint', 'layout-shift', 'event', 'first-input'].every(type =>
          PerformanceObserver.supportedEntryTypes.includes(type)) && 'interactionId' in PerformanceEventTiming.prototype);
      assert.ok(supported, 'Browser must support paint, layout and input timing');
      await page.evaluate(() => document.fonts.ready.then(() => true));
      await page.waitForFunction(() => window.__probeTiming.lcp > 0);
      await interact(page);
      await page.waitForFunction(() => window.__probeTiming.firstInput !== null);
      await page.evaluate(() => new Promise(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0)))));
      return page.evaluate(() => window.__probeTiming);
    }, { viewport }));
  }
  return samples;
}

export function checkTimingBudgets(samples, budgets) {
  assert.equal(samples.length, 3, 'Expected three cold-browser samples');
  const median = values => [...values].sort((a, b) => a - b)[1];
  const result = {
    lcpMs: median(samples.map(sample => sample.lcp)),
    unexpectedCls: median(samples.map(sample => sample.shift)),
    interactionMs: median(samples.map(sample => Math.max(16, sample.firstInput ?? Infinity,
      ...Object.values(sample.interactions)))),
  };
  for (const [metric, value] of Object.entries(result)) {
    assert.ok(Number.isFinite(value) && value <= budgets[metric],
      metric + ' measured ' + value + ', budget ' + budgets[metric]);
  }
  return result;
}
