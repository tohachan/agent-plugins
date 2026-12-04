import assert from 'node:assert/strict';
import { globSync } from 'node:fs';
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { resolveChecks } from './profile.mjs';

function checkSettings(profile, projectRoot, module) {
  const settings = resolveChecks(profile, projectRoot);
  if (!profile.modules.includes(module)) throw new Error('Enable the ' + module + ' module before running this check');
  return settings;
}

function projectFile(root, relative) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative) ||
      relative.split(/[\\/]/).includes('..')) throw new Error('Expected a path relative to the project');
  return path.resolve(root, relative);
}

function filesMatching(root, pattern, exclude) {
  return globSync(pattern, { cwd: root, exclude, withFileTypes: true }).filter(file => file.isFile())
    .map(file => path.relative(root, path.join(file.parentPath, file.name)).split(path.sep).join('/')).sort();
}

export async function checkSliceGuides(profile, projectRoot) {
  const { slicedLayers, sourceDir, ignores, generated } = checkSettings(profile, projectRoot, 'slice-docs');
  const guide = profile.settings?.['slice-docs']?.filename ?? 'README.md';
  if (path.basename(guide) !== guide || ['.', '..'].includes(guide)) throw new Error('Use a colocated slice guide filename');
  const slices = new Set();
  for (const layer of slicedLayers) {
    for (const file of filesMatching(projectRoot, sourceDir + '/' + layer + '/*/**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx,vue,svelte,astro}', [...ignores, ...generated])) {
      const slice = file.slice((sourceDir + '/' + layer + '/').length).split('/')[0];
      slices.add(sourceDir + '/' + layer + '/' + slice);
    }
  }
  if (!slices.size) throw new Error('No implemented slices found in ' + sourceDir);
  const missing = [];
  for (const slice of slices) {
    if (!(await stat(path.join(projectRoot, slice, guide)).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    }))?.isFile()) missing.push(slice);
  }
  if (missing.length) throw new Error('Missing slice guides in ' + missing.join(', '));
  return [...slices];
}

function discoverStoryModules(projectRoot, dir, exclude) {
  const files = filesMatching(projectRoot, dir + '/**/*.{tsx,jsx}', exclude);
  const publicFiles = files.filter(file => {
    const name = path.posix.relative(dir, file);
    return !name.includes('/') || /^[^/]+\/index\.(?:tsx|jsx)$/.test(name);
  });
  const folders = new Set(publicFiles.map(file => /\/index\.(tsx|jsx)$/.test(file)
    ? path.posix.dirname(file) : file.replace(/\.(tsx|jsx)$/, '')));
  const ambiguous = files.find(file => !publicFiles.includes(file) &&
    !folders.has(path.posix.join(dir, path.posix.relative(dir, file).split('/')[0])));
  if (ambiguous) throw new Error('Ambiguous public component ' + ambiguous + '. Supply the catalog inventory as modules.');
  return publicFiles;
}

function storyIndexPath(value) {
  if (typeof value !== 'string') return undefined;
  return path.posix.normalize(value.replaceAll('\\', '/'));
}

export async function checkStoryCoverage(profile, projectRoot, { indexPath, modules } = {}) {
  const { sourceDir, uiDir, ignores, generated, fixtures } = checkSettings(profile, projectRoot, 'storybook');
  const catalog = profile.settings?.storybook;
  const relativePath = value => path.relative(projectRoot, projectFile(projectRoot, value)).split(path.sep).join('/') || '.';
  const dir = relativePath(catalog?.catalog ?? sourceDir + '/' + uiDir);
  if (!modules) {
    const other = filesMatching(projectRoot, dir + '/**/*.{vue,svelte,astro,mdx,html,hbs,handlebars,pug}', [...ignores, ...generated, ...fixtures]);
    if (other.length) throw new Error('Use a matching Storybook adapter for ' + other.join(', '));
  }
  if (modules !== undefined && (!Array.isArray(modules) || !modules.length)) throw new Error('No public UI modules selected under ' + dir);
  const found = modules?.map(relativePath) ?? discoverStoryModules(projectRoot, dir, [...ignores, ...generated, ...fixtures]);
  if (!found.length) throw new Error('No public UI modules selected under ' + dir);
  const index = JSON.parse(await readFile(projectFile(projectRoot, indexPath ?? catalog?.index), 'utf8'));
  if (!index || (index.v !== undefined && index.v !== 5) || !index.entries ||
      typeof index.entries !== 'object' || Array.isArray(index.entries)) {
    throw new Error('Unsupported Storybook index. Expected v5 with an entries object.');
  }
  const entries = Object.values(index.entries);
  if (entries.some(entry => !entry || typeof entry.type !== 'string' || typeof entry.importPath !== 'string')) {
    throw new Error('Unsupported Storybook index entry. Expected type and importPath.');
  }
  for (const file of found) {
    if (!/\.(?:jsx|tsx)$/.test(file)) throw new Error('Unsupported component file ' + file);
    const story = file.replace(/\.(jsx|tsx)$/, '.stories.$1');
    for (const candidate of [file, story]) assert.ok((await stat(projectFile(projectRoot, candidate))).isFile(), candidate);
    const stories = entries.filter(entry => entry.type === 'story' && storyIndexPath(entry.importPath) === story);
    if (stories.length && stories.every(entry => typeof entry.componentPath !== 'string')) {
      throw new Error('Storybook index lacks componentPath for ' + story + '. Bind the public component in the story metadata.');
    }
    assert.ok(stories.some(entry => Array.isArray(entry.tags) && entry.tags.includes('test') &&
      storyIndexPath(entry.componentPath) === file), 'Missing a testable story for ' + file);
  }
  return found;
}

// React Router route-config entries may contain pathless layouts or index children.
function pageModules(entries) {
  if (!Array.isArray(entries)) throw new Error('Expected an array of route entries');
  return entries.flatMap(entry => {
    if (typeof entry?.file !== 'string') throw new Error('Unsupported route entry. Adapt the router registry to {file, path, index, children}.');
    const children = entry.children ?? [];
    const ownsPage = entry.index || (entry.path && !children.some(child => child.index));
    return [...(ownsPage ? [entry.file] : []), ...pageModules(children)];
  });
}

function documentUrls(documents) {
  assert.ok(Array.isArray(documents) && documents.length && documents.every(doc => typeof doc?.url === 'string' &&
    doc.url.startsWith('/') && !doc.url.startsWith('//')), 'Supply a local URL path for each page');
  assert.equal(new Set(documents.map(doc => doc.url)).size, documents.length, 'Each documented page needs a distinct test URL');
  for (const doc of documents) {
    if (doc.status !== undefined) assert.ok(Number.isInteger(doc.status) && doc.status >= 100 && doc.status <= 599,
      'Supply an HTTP status for ' + doc.url);
  }
}

function routeCoverage(routes, documents) {
  documentUrls(documents);
  const registered = pageModules(routes).sort();
  assert.ok(registered.length, 'No registered page modules found');
  const pages = documents.filter(doc => (doc.status ?? 200) === 200);
  assert.deepEqual(pages.map(doc => doc.module).sort(), registered, 'Coverage must match the registered page modules');
  return registered;
}

export function checkRouteCoverage(profile, projectRoot, { routes, documents }) {
  checkSettings(profile, projectRoot, 'routes');
  return routeCoverage(routes, documents);
}

export async function checkSsrDocuments(profile, projectRoot, { routes, documents, locales, load }) {
  checkSettings(profile, projectRoot, 'ssr');
  if (routes !== undefined || profile.modules.includes('routes')) routeCoverage(routes, documents);
  else documentUrls(documents);
  const localized = profile.modules.includes('i18n');
  const languages = localized ? (locales ?? profile.settings?.i18n?.locales) : [undefined];
  if (localized) assert.ok(Array.isArray(languages) && languages.length && languages.every(locale =>
    typeof locale === 'string' && locale), 'Supply the configured locales');
  await Promise.all(documents.flatMap(doc => languages.map(async locale => {
    const expected = localized ? doc.metadata?.[locale] : doc.metadata;
    const label = doc.url + (localized ? ' in ' + locale : '');
    const status = doc.status ?? 200;
    assert.ok(typeof expected?.title === 'string' && expected.title, 'Missing expected title for ' + label);
    if (status === 200 || expected.description !== undefined) {
      assert.ok(typeof expected.description === 'string' && expected.description, 'Missing expected description for ' + label);
    }
    const response = localized ? await load(doc.url, locale) : await load(doc.url);
    assert.equal(response.status, status, label);
    if (localized) assert.equal(response.lang, locale, label);
    assert.deepEqual(response.titles, [expected.title], label);
    assert.deepEqual(response.descriptions, expected.description === undefined ? [] : [expected.description], label);
  })));
}

// Measure each emitted chunk independently, as served over HTTP with gzip enabled.
export async function checkBundle(profile, projectRoot, { assetsDir, budgetsKiB } = {}) {
  checkSettings(profile, projectRoot, 'performance');
  const performance = profile.settings?.performance;
  const dir = projectFile(projectRoot, assetsDir ?? performance?.assets);
  budgetsKiB ??= Object.fromEntries([['.js', performance?.javascriptKiB], ['.css', performance?.cssKiB]]
    .filter(([, limit]) => limit !== undefined));
  const files = (await readdir(dir, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile());
  assert.ok(budgetsKiB && typeof budgetsKiB === 'object' && !Array.isArray(budgetsKiB) && Object.keys(budgetsKiB).length,
    'Supply gzip budgets in KiB by asset extension');
  const bytes = {};
  for (const [extension, limit] of Object.entries(budgetsKiB)) {
    assert.ok(/^\.[a-z0-9]+$/i.test(extension) && Number.isFinite(limit) && limit >= 0, 'Invalid gzip budget for ' + extension);
    const chunks = files.filter(file => file.name.endsWith(extension));
    assert.ok(chunks.length, 'Missing built ' + extension + ' assets');
    let total = 0;
    for (const file of chunks) total += gzipSync(await readFile(path.join(file.parentPath, file.name))).byteLength;
    assert.ok(total <= limit * 1024, extension + ' gzip ' + total + ' bytes exceeds budget ' + limit + ' KiB');
    bytes[extension] = total;
  }
  return bytes;
}
