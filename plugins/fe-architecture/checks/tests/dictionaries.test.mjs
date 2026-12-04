import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { checkDictionaries, checkRtlDocuments } from '../dictionaries.mjs';
import { scratch } from './fixture.mjs';

test('checks nested JSON messages, interpolation and locale-specific cardinal forms', async () => {
  const root = scratch();
  const profile = { version: 1, modules: ['i18n'], settings: { i18n: { locales: ['en', 'ru'], dictionaryPattern: '{locale}.json' } } };
  const save = (locale, table) => writeFileSync(join(root, locale + '.json'), JSON.stringify({ table }));
  const options = { pluralKeys: ['table.items'] };
  const en = { title: '{{name}}', items_one: 'One entry for {{name}}', items_other: '{{count}} entries for {{name}}' };
  const ru = { title: '{{ name }}', items_one: '{{count}} запись для {{name}}', items_few: '{{count}} записи для {{name}}',
    items_many: '{{count}} записей для {{name}}', items_other: '{{count}} записи для {{name}}' };
  save('en', en);
  save('ru', ru);
  assert.deepEqual(await checkDictionaries(profile, root, options), ['en', 'ru']);
  for (const [changes, error] of [[{ title: '' }, /Empty message/], [{ title: undefined }, /Dictionary keys/],
    [{ title: '{{user}}' }, /interpolation parameters/], [{ items_few: undefined }, /Missing plural form/],
    [{ items_few: '{{count}} записи' }, /Interpolation mismatch/], [{ items_two: 'Пара для {{name}}' }, /Unexpected plural/]]) {
    save('ru', { ...ru, ...changes });
    await assert.rejects(checkDictionaries(profile, root, options), error);
  }
  assert.deepEqual(await checkDictionaries({ version: 1, modules: [] }, root), []);
});

test('RTL verification requests only configured right-to-left locales', async () => {
  const root = scratch();
  const profile = { version: 1, modules: ['i18n'], settings: { i18n: { locales: ['en', 'ar'] } } };
  const calls = [];
  assert.deepEqual(await checkRtlDocuments(profile, root, async lang => {
    calls.push(lang);
    return { lang, direction: 'rtl' };
  }), ['ar']);
  assert.deepEqual(calls, ['ar']);
  await assert.rejects(checkRtlDocuments(profile, root, async lang => ({ lang, direction: 'ltr' })), /RTL direction/);
});
