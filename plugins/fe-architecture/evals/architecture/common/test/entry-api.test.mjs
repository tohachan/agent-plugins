import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renameEntry } from '../src/shared/api/entries/index.js';

test('renaming sends the encoded record id and new name', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ id: 'a/b', name: 'Ochre' }));
  assert.deepEqual(await renameEntry('a/b', 'Ochre'), { id: 'a/b', name: 'Ochre' });
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(url, '/api/entries/a%2Fb');
  assert.equal(options.method, 'PATCH');
  assert.deepEqual(JSON.parse(options.body), { name: 'Ochre' });
});
