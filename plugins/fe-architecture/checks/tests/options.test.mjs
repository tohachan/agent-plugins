import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fullProfile, lintFixture, scratch } from './fixture.mjs';

test('custom layout and aliases enforce layer, service and catalog boundaries in the consumer project', async () => {
  const root = scratch();
  const checks = {
    sourceDir: 'client', aliases: { '~/': 'client', '#ui/': 'client/common/primitives' },
    layers: ['common', 'domains', 'actions', 'screens'], slicedLayers: ['actions', 'domains', 'screens'],
    compositionLayers: ['screens'], domainLayers: ['domains', 'actions'], featureLayers: ['actions'],
    apiDir: 'common/network', utilsDir: 'common/functions', uiDir: 'common/primitives',
    featureApiSegment: 'remote', specSuffixes: ['.test.ts'], generated: ['client/common/network/generated/**'],
    controls: { elements: { select: 'Choice' }, inputs: {}, inputFallback: null, confirmation: null,
      select: { multiple: true, listbox: true } },
  };
  const engine = lintFixture({ ...fullProfile, checks }, root);
  async function check(path, code, expected) {
    const [result] = await engine.lintText(code, { filePath: 'client/' + path, warnIgnored: false });
    assert.deepEqual(result?.messages.map(message => message.messageId) ?? [], expected);
  }
  await check('screens/list/index.tsx', "import '~/common/network/client'", ['transport']);
  await check('common/dep.ts', "import '~/actions/list'", ['upward']);
  await check('screens/list/screen.tsx', "import x from '#ui/choice/internal'", ['internal']);
  await check('actions/list/view.tsx', '<select multiple size={4} />', ['usePrimitive']);
  await check('actions/list/view.tsx', '<button />', []);
  await check('actions/list/view.tsx', '<input type="checkbox" />', []);
  await check('actions/list/view.tsx', 'confirm("Continue?")', []);
  await check('actions/list/remote.ts', 'export const read = () => 1', ['returnType']);
  await check('common/network/generated/types.ts', 'export const read = () => 1', []);
  await check('common/functions/cost.ts', 'export const read = () => 1', ['missingSpec']);
  mkdirSync(join(root, 'client/common/functions'), { recursive: true });
  writeFileSync(join(root, 'client/common/functions/cost.test.ts'), '');
  await check('common/functions/cost.ts', 'export const read = () => 1', []);
});

test('module selection, JS-only contracts and unsupported templates are observable', async () => {
  const root = scratch();
  const engine = lintFixture({ ...fullProfile, modules: ['api', 'state'] }, root);
  const [js] = await engine.lintText('export function read(value) { return value }', { filePath: 'src/shared/api/adapter.js' });
  assert.deepEqual(js.messages, []);
  const effective = await engine.calculateConfigForFile('src/read.js');
  assert.ok(!effective.plugins['react-hooks']);
  writeFileSync(join(root, 'src/Panel.vue'), '<template><input /></template>');
  assert.throws(() => lintFixture(fullProfile, root), /supports JS\/TS.*Panel.vue/);
  assert.doesNotThrow(() => lintFixture({ ...fullProfile, checks: { ignores: ['src/**/*.vue'] } }, root));
  assert.throws(() => lintFixture({ ...fullProfile, checks: { uiPath: 'kit' } }, root), /unknown option/i);
});

test('named public entries and independent JSX checks apply to typed sources', async () => {
  const root = scratch();
  mkdirSync(join(root, 'frontend/common'), { recursive: true });
  writeFileSync(join(root, 'frontend/common/sample.tsx'), '');
  const profile = { version: 1, modules: ['architecture', 'i18n'],
    settings: { architecture: { publicEntry: 'public.ts' } }, checks: { sourceDir: 'frontend' } };
  const engine = lintFixture(profile, root);
  for (const [file, text, expected] of [
    ['features/search/public.ts', "export * from './ui';", ['publicExports']],
    ['app/shell.ts', "import '@/features/search/public';", []],
    ['app/shell.ts', "import '@/features/search/index';", ['internal']],
    ['app/shell.tsx', '<span>Find records</span>', ['literal']],
  ]) {
    const [result] = await engine.lintText(text, { filePath: 'frontend/' + file });
    assert.deepEqual(result.messages.map(message => message.messageId), expected);
  }
});

test('technology bindings select React peers independently of the UI and state modules', async () => {
  const rules = async profile => (await lintFixture({ version: 1, ...profile }).calculateConfigForFile('src/example.tsx')).plugins;
  const legacy = await rules({ modules: ['ui'] });
  assert.ok(legacy['react-hooks'] && legacy['jsx-a11y']);
  const hooksOnly = await rules({ modules: [], technologies: { view: 'react' } });
  assert.ok(hooksOnly['react-hooks']);
  assert.ok(!hooksOnly['jsx-a11y']);
  const vue = await rules({ modules: ['ui'], technologies: { view: 'vue' } });
  assert.ok(!vue['react-hooks'] && !vue['jsx-a11y']);
  const override = await rules({ modules: ['ui'], technologies: { view: 'react' }, checks: { reactHooks: false } });
  assert.ok(!override['react-hooks'] && override['jsx-a11y']);
});

test('a declared query client selects the RTK endpoint convention and retains transport type checks', async () => {
  const source = 'const options = { endpoints: (builder: Builder) => builder.query({}) }; export function read(value) { return value }';
  for (const query of ['rtk-query', 'tanstack-query']) {
    const engine = lintFixture({ version: 1, modules: ['api', 'typescript'], technologies: { query } });
    const [result] = await engine.lintText(source, { filePath: 'src/shared/api/catalog/requests.ts' });
    const messages = result.messages.map(message => message.messageId);
    assert.equal(messages.includes('endpointTypes'), query === 'rtk-query');
    assert.ok(messages.includes('requestType') && messages.includes('returnType'));
  }
});
