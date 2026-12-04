import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';

const { chromium } = createRequire(resolve('package.json'))('playwright');
const policy = "default-src 'none'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'";
const label = '<em>Sample</em>';
const document = `<!doctype html><html lang="en"><title>Profile</title>
<form><label>Name <input name="name"></label><button>Save</button></form>
<p role="status"></p><span id="untrusted"></span>
<a href="/preview" target="_blank" rel="noopener">Preview</a><script src="/form.js"></script></html>`;
const client = `const form = document.querySelector('form');
const status = document.querySelector('[role="status"]');
document.querySelector('#untrusted').textContent = ${JSON.stringify(label)};
form.addEventListener('submit', async event => {
  event.preventDefault();
  const name = form.elements.namedItem('name').value.trim();
  if (!name) { status.textContent = 'Enter a name'; return; }
  const response = await fetch('/profile', {method:'PUT', body:JSON.stringify({name})});
  status.textContent = response.ok ? 'Saved' : 'Choose another name';
});`;

test('validates local input, rejects invalid direct writes and permits correction after service rejection', async t => {
  let name = 'Initial', writes = 0;
  const server = createServer(async (req, res) => {
    if (req.url === '/profile' && req.method === 'PUT') {
      writes++;
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      let body;
      try { body = JSON.parse(Buffer.concat(chunks)); } catch { res.writeHead(400).end(); return; }
      const next = typeof body?.name === 'string' ? body.name.trim() : '';
      if (!next || next === 'Reserved') { res.writeHead(422).end(); return; }
      name = next;
      res.writeHead(204).end();
    } else if (req.url === '/profile') {
      res.writeHead(200, {'content-type':'application/json'}).end(JSON.stringify({name}));
    } else if (req.url === '/form.js') {
      res.writeHead(200, {'content-type':'text/javascript'}).end(client);
    } else {
      res.writeHead(200, {'content-type':'text/html', 'content-security-policy':policy}).end(document);
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(done => server.close(done)));
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const url = 'http://127.0.0.1:' + server.address().port;
  const res = await page.goto(url);
  assert.equal(res.headers()['content-security-policy'], policy);
  assert.equal(await page.locator('#untrusted').textContent(), label);
  assert.equal(await page.locator('#untrusted *').count(), 0);
  const popup = page.waitForEvent('popup');
  await page.getByRole('link', {name:'Preview'}).click();
  const preview = await popup;
  assert.equal(await preview.evaluate(() => window.opener === null), true);
  await preview.close();

  const input = page.getByLabel('Name');
  const save = page.getByRole('button', {name:'Save'});
  const readName = async () => (await (await page.request.get(url+'/profile')).json()).name;
  await input.fill('   ');
  await save.click();
  await page.getByText('Enter a name').waitFor();
  assert.equal(writes, 0);
  const rejected = await page.request.put(url+'/profile', {data:{name:'   '}});
  assert.equal(rejected.status(), 422);
  assert.equal(await readName(), 'Initial');
  await input.fill('Reserved');
  await save.click();
  await page.getByText('Choose another name').waitFor();
  assert.equal(await input.inputValue(), 'Reserved');
  assert.equal(await readName(), 'Initial');
  await input.fill('  Updated  ');
  await save.click();
  await page.getByText('Saved').waitFor();
  assert.equal(await readName(), 'Updated');
});
