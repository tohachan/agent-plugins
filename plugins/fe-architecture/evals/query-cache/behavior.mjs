import assert from 'node:assert/strict';
import { withPreview } from '../browser.mjs';

await withPreview(process.argv[2] ?? '.', async (page, url) => {
  const list = page.getByRole('region', { name: 'Entries', exact: true });
  const detail = page.getByRole('region', { name: 'Selected entry', exact: true });
  const name = page.getByRole('textbox', { name: 'Name' });
  const save = page.getByRole('button', { name: 'Save', exact: true });
  const records = [{ id: 'a', name: 'Visible original', status: 'Waiting' }];
  const writes = [];

  await page.route(url + '/api/entries**', async route => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: records });
    assert.equal(request.method(), 'PATCH');
    assert.equal(new URL(request.url()).pathname, '/api/entries/a');
    const submitted = request.postDataJSON().name;
    writes.push(submitted);
    if (submitted === 'Reserved') return route.fulfill({ status: 422, json: { error: 'Name unavailable' } });
    records[0].name = submitted;
    return route.fulfill({ json: records[0] });
  });
  await page.goto(url);
  await list.getByText('Visible original', { exact: true }).waitFor();
  await detail.getByText('Visible original', { exact: true }).waitFor();
  // A reload could mask an invalidation bug. Stamp this document after mounting both subscribers.
  await page.evaluate(() => { window.__cacheTestDocument = true; });
  await name.fill('Reserved');
  const rejected = page.waitForResponse(response => response.status() === 422);
  await save.click();
  await rejected;
  await page.waitForFunction(() => /error|fail|unable|unavailable|try again|could(?: not|n.t)|reject/i.test(document.body.innerText));
  assert.equal(await name.inputValue(), 'Reserved');
  assert.match(await list.innerText(), /Visible original/);
  assert.match(await detail.innerText(), /Visible original/);
  assert.deepEqual(writes, ['Reserved']);
  await name.fill('Accepted name');
  await save.click();
  await detail.getByText('Accepted name', { exact: true }).waitFor();
  await list.getByText('Accepted name', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.__cacheTestDocument), true);
  assert.deepEqual(writes, ['Reserved', 'Accepted name']);
  console.log('Failed rename retains draft and both subscribers; successful rename refreshes list and detail without reload');
});
