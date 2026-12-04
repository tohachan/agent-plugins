import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { checkStoryCoverage, checkSliceGuides, checkRouteCoverage, checkSsrDocuments, checkBundle } from '../platform.mjs';
import { fullProfile, scratch } from './fixture.mjs';

const put = (root, file, text = '') => {
  const target = join(root, file);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, text);
};

test('slice coverage discovers implementations under a custom source root and ignores generated files', async () => {
  const root = scratch();
  const profile = { ...fullProfile, settings: { 'slice-docs': { filename: 'GUIDE.md' } }, checks: { sourceDir: 'client', generated: ['client/entities/generated/**'] } };
  put(root, 'client/entities/item/index.ts');
  put(root, 'client/entities/generated/model/data.ts');
  await assert.rejects(checkSliceGuides(profile, root), /Missing slice guides.*item/);
  put(root, 'client/entities/item/GUIDE.md');
  assert.deepEqual(await checkSliceGuides(profile, root), ['client/entities/item']);
});

test('storybook catalog discovers colocated nested components and checks the tagged index', async () => {
  const root = scratch();
  const profile = { ...fullProfile, checks: { sourceDir: 'client', uiDir: 'kit' } };
  const file = 'client/kit/choice/index.jsx';
  const story = 'client/kit/choice/index.stories.jsx';
  const indexPath = 'catalog/index.json';
  const entry = { type: 'story', tags: ['test'], componentPath: './' + file, importPath: './' + story };
  const index = entries => put(root, indexPath, JSON.stringify({ entries }));
  put(root, file);
  index({ choice: entry });
  await assert.rejects(checkStoryCoverage(profile, root, { indexPath }), /ENOENT/);
  put(root, story);
  for (const entries of [{}, { sample: { ...entry, type: 'docs' } }, { sample: { ...entry, tags: [] } },
    { sample: { ...entry, componentPath: './client/kit/other.jsx' } }]) {
    index(entries);
    await assert.rejects(checkStoryCoverage(profile, root, { indexPath }), /Missing a testable story/);
  }
  index({ sample: entry });
  assert.deepEqual(await checkStoryCoverage(profile, root, { indexPath }), [file]);
});

test('registered pages include index routes and nested paths, with one server document per locale', async () => {
  const root = scratch();
  const routes = [{ file: 'layout.tsx', path: '/', children: [
    { file: 'home.tsx', index: true }, { file: 'details.tsx', path: 'details' },
  ] }];
  const locales = ['en', 'es'];
  const metadata = { en: { title: 'Details', description: 'View details' }, es: { title: 'Detalles', description: 'Ver detalles' } };
  const documents = [{ module: 'home.tsx', url: '/', metadata }, { module: 'details.tsx', url: '/details', metadata }];
  const load = async (_url, lng) => ({ status: 200, lang: lng, titles: [metadata[lng].title], descriptions: [metadata[lng].description] });
  assert.deepEqual(checkRouteCoverage(fullProfile, root, { routes, documents }), ['details.tsx', 'home.tsx']);
  assert.throws(() => checkRouteCoverage(fullProfile, root, { routes, documents: documents.slice(1) }), /Coverage must match/);
  assert.throws(() => checkRouteCoverage(fullProfile, root, { routes: [{ component: 'view' }], documents }), /Unsupported route/);
  await checkSsrDocuments(fullProfile, root, { routes, documents, locales, load });
  await assert.rejects(checkSsrDocuments(fullProfile, root, { routes, documents, locales, load: (_url, lng) => load('/', lng).then(
    result => ({ ...result, titles: [...result.titles, 'Duplicate'] })) }), /in (en|es)/);
});

test('bundle budget measures nested gzip assets separately and requires each configured type', async () => {
  const root = scratch();
  const options = { assetsDir: 'dist/assets', budgetsKiB: { '.js': 1, '.css': 1 } };
  put(root, 'dist/assets/scripts/app.js', 'export const result = 2;');
  await assert.rejects(checkBundle(fullProfile, root, options), /Missing built .css/);
  put(root, 'dist/assets/base.css', '* { margin: 0 }');
  const bytes = await checkBundle(fullProfile, root, options);
  assert.ok(bytes['.js'] > 0 && bytes['.css'] > 0);
  await assert.rejects(checkBundle(fullProfile, root, { ...options, budgetsKiB: { '.js': 0.001 } }), /exceeds budget/);
  await assert.rejects(checkBundle({ ...fullProfile, modules: [] }, root, options), /Enable the performance module/);
});

test('standalone SSR needs one raw metadata response per page without locale or router integration', async () => {
  const profile = { version: 1, modules: ['ssr'] };
  const documents = [{ url: '/', metadata: { title: 'Start', description: 'Browse records' } }];
  await checkSsrDocuments(profile, scratch(), { documents, load: async (...args) => {
    assert.deepEqual(args, ['/']);
    return { status: 200, titles: ['Start'], descriptions: ['Browse records'] };
  } });
});

test('additional localized error documents keep exact coverage of successful routes', async () => {
  const root = scratch();
  const routes = [{ file: 'home.tsx', index: true }];
  const documents = [
    { module: 'home.tsx', url: '/', metadata: { en: { title: 'Home', description: 'Start' }, es: { title: 'Inicio', description: 'Empezar' } } },
    { url: '/missing', status: 404, metadata: { en: { title: 'Not found' }, es: { title: 'Ausente' } } },
  ];
  const options = { routes, documents, locales: ['en', 'es'] };
  const load = (url, lang) => {
    const doc = documents.find(entry => entry.url === url);
    const { title, description } = doc.metadata[lang];
    return { status: doc.status ?? 200, lang, titles: [title], descriptions: description ? [description] : [] };
  };
  await checkSsrDocuments(fullProfile, root, { ...options, load });
  for (const change of [{ status: 200 }, { lang: 'wrong' }, { descriptions: ['Unexpected'] }]) {
    await assert.rejects(checkSsrDocuments(fullProfile, root, { ...options,
      load: (url, locale) => ({ ...load(url, locale), ...(url === '/missing' && change) }) }), /missing/);
  }
  assert.throws(() => checkRouteCoverage(fullProfile, root, { routes, documents: [documents[1]] }), /Coverage must match/);
});

test('storybook checks public folder entries separately from implementation details', async () => {
  const root = scratch();
  const profile = { version: 1, modules: ['storybook'] };
  const file = 'src/shared/ui/select/index.tsx';
  const story = 'src/shared/ui/select/index.stories.tsx';
  const indexPath = 'build/index.json';
  const options = { indexPath };
  put(root, file);
  put(root, 'src/shared/ui/select/internal/Indicator.tsx');
  put(root, story);
  const entry = { type: 'story', subtype: 'story', id: 'ui-select--default', name: 'Default', title: 'UI/Select',
    importPath: story, componentPath: '.\\' + file.replaceAll('/', '\\'), tags: ['dev', 'test', 'manifest'], exportName: 'Default' };
  const index = (v, entries) => put(root, indexPath, JSON.stringify({ v, entries }));
  index(5, { [entry.id]: entry });
  assert.deepEqual(await checkStoryCoverage(profile, root, options), [file]);
  const relativeCatalog = { ...profile, settings: { storybook: { catalog: './src/shared/ui/' } } };
  assert.deepEqual(await checkStoryCoverage(relativeCatalog, root, options), [file]);
  assert.deepEqual(await checkStoryCoverage(profile, root, { ...options, modules: ['./' + file] }), [file]);
  await assert.rejects(checkStoryCoverage(profile, root, { ...options, modules: ['outside/../' + file] }), /relative to the project/);
  for (const wrong of [{ ...entry, componentPath: './src/shared/ui/other/index.tsx' }, { ...entry, importPath: './src/unrelated.stories.tsx' }]) {
    index(5, { sample: wrong });
    await assert.rejects(checkStoryCoverage(profile, root, options), /Missing a testable story/);
  }
  index(5, { sample: { ...entry, componentPath: undefined } });
  await assert.rejects(checkStoryCoverage(profile, root, options), /componentPath/);
  index(6, { [entry.id]: entry });
  await assert.rejects(checkStoryCoverage(profile, root, options), /Unsupported Storybook index/);
  index(5, [entry]);
  await assert.rejects(checkStoryCoverage(profile, root, options), /Unsupported Storybook index/);
  index(5, { [entry.id]: entry });
  put(root, 'src/shared/ui/custom/public.tsx');
  await assert.rejects(checkStoryCoverage(profile, root, options), /supply.*modules/i);
  assert.deepEqual(await checkStoryCoverage(profile, root, { ...options, modules: [file] }), [file]);
});
