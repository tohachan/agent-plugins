import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { validateProfile } from '../profiles/validate.mjs';

function configuredLocales(profile, root) {
  validateProfile(profile, root);
  if (!profile.modules.includes('i18n')) return [];
  const locales = profile.settings?.i18n?.locales;
  assert.ok(locales?.length && Intl.PluralRules.supportedLocalesOf(locales).length === locales.length,
    'Declare supported BCP 47 locales in settings.i18n.locales');
  return locales;
}

function readMessages(object, prefix = '', messages = new Map()) {
  assert.ok(object && typeof object === 'object' && !Array.isArray(object), 'Expected a JSON dictionary at ' + prefix);
  for (const [key, value] of Object.entries(object)) {
    const name = prefix ? prefix + '.' + key : key;
    if (typeof value === 'string') {
      assert.ok(value.trim(), 'Empty message ' + name);
      assert.ok(!messages.has(name), 'Ambiguous dictionary path ' + name);
      const parameters = [...value.matchAll(/{{\s*(-\s*)?([\w.]+)\s*}}/g)].map(match => match[2]);
      messages.set(name, [...new Set(parameters)].sort());
    } else {
      readMessages(value, name, messages);
    }
  }
  return messages;
}

const cardinal = ['zero', 'one', 'two', 'few', 'many', 'other'];

function normalizePlurals(messages, locale, pluralKeys) {
  const required = new Intl.PluralRules(locale).resolvedOptions().pluralCategories;
  for (const key of pluralKeys) {
    const other = messages.get(key + '_other');
    assert.ok(other && !messages.has(key), 'Missing or ambiguous plural family ' + key + ' for ' + locale);
    // Count can be implicit or explicit in a language's wording of a plural form.
    const parameters = other.filter(name => name !== 'count');
    for (const category of cardinal) {
      const name = key + '_' + category;
      const actual = messages.get(name);
      if (required.includes(category)) assert.ok(actual, 'Missing plural form ' + name + ' for ' + locale);
      if (actual) {
        assert.ok(category === 'zero' || required.includes(category), 'Unexpected plural form ' + name + ' for ' + locale);
        assert.deepEqual(actual.filter(param => param !== 'count'), parameters, 'Interpolation mismatch at ' + name + ' for ' + locale);
        messages.delete(name);
      }
    }
    messages.set(key, parameters);
  }
}

export async function checkDictionaries(profile, projectRoot, { pluralKeys = [] } = {}) {
  const locales = configuredLocales(profile, projectRoot);
  if (!locales.length) return [];
  const pattern = profile.settings.i18n.dictionaryPattern;
  assert.ok(pattern?.includes('{locale}') && !path.isAbsolute(pattern) && !pattern.split(/[\\/]/).includes('..'),
    'Supply a project-relative dictionaryPattern containing {locale}');
  let reference;
  for (const locale of locales) {
    const file = path.join(projectRoot, pattern.replaceAll('{locale}', locale));
    const messages = readMessages(JSON.parse(await readFile(file, 'utf8')));
    assert.ok(messages.size, 'Empty dictionary for ' + locale);
    normalizePlurals(messages, locale, pluralKeys);
    if (reference) assert.deepEqual(messages, reference, 'Dictionary keys or interpolation parameters differ for ' + locale);
    else reference = messages;
  }
  return locales;
}

export async function checkRtlDocuments(profile, projectRoot, loadDocument) {
  const locales = configuredLocales(profile, projectRoot).filter(locale => new Intl.Locale(locale).getTextInfo().direction === 'rtl');
  for (const locale of locales) {
    const { lang, direction } = await loadDocument(locale);
    assert.equal(lang, locale, 'Expected the active document language ' + locale);
    assert.equal(direction, 'rtl', 'Expected rendered RTL direction for ' + locale);
  }
  return locales;
}
