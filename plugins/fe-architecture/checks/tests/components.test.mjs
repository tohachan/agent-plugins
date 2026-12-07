import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checkComponentFiles } from '../components.mjs';
import { lintFixture, scratch } from './fixture.mjs';
import { validateProfile } from '../../profiles/validate.mjs';

const base = { version: 1, technologies: { view: 'react' }, modules: ['ui', 'typescript'] };
const withPolicy = (componentFiles = { maxLines: 200 }) => ({
  ...base, settings: { ui: { componentFiles } },
});
const lint = async (engine, code, filePath = 'src/Card.tsx') =>
  (await engine.lintText(code, { filePath }))[0].messages
    .filter(message => message.ruleId === 'architecture/component-files').map(message => message.messageId);

test('one top-level component, including a private sibling and a wrapped component', async () => {
  const engine = lintFixture(withPolicy());
  const single = 'export function Card() { return <section /> }';
  const pair = single + '\nconst Badge = () => <span />;';
  assert.deepEqual(await lint(engine, pair), ['components']);
  assert.deepEqual(await lint(engine, single + '\nfunction format() { return "ok" }\ntype CardProps = {};'), []);
  assert.deepEqual(await lint(engine, "import { memo as cached } from 'react';\n" + single + '\nexport const Badge = cached(() => <span />);'), ['components']);
  assert.deepEqual(await lint(engine, single + "\nexport { Card as CardAlias };"), []);
  assert.deepEqual(await lint(engine, single + '\nexport default () => null;'), ['components']);
  assert.deepEqual(await lint(engine, pair, 'src/Card.stories.tsx'), []);
  assert.deepEqual(await lint(lintFixture(base), pair), []);
});

test('physical limits include imports, comments and blank lines, independent of component count', async () => {
  const engine = lintFixture(withPolicy({ maxLines: 3 }));
  const code = '// one\n\nexport const View = () => <main />;\n';
  assert.deepEqual(await lint(engine, code.replaceAll('\n', '\r\n')), []);
  assert.deepEqual(await lint(engine, code + '\n'), ['lines']);
  assert.deepEqual(await lint(engine, code + '// fourth'), ['lines']);
  assert.deepEqual(await lint(engine, ['// 1', '// 2', '// 3', 'export const value = 1;'].join('\n')), []);
});

test('only named parts in the exact compound module get an exception', async () => {
  const profile = withPolicy({ maxLines: 1, exceptions: {
    'src/shared/ui/choice.tsx': { reason: 'One compound control', components: ['Choice', 'Item'], maxLines: 3 },
  } });
  const engine = lintFixture(profile);
  const code = 'export const Choice = () => <section />;\nconst Item = () => <span />;';
  assert.deepEqual(await lint(engine, code, 'src/shared/ui/choice.tsx'), []);
  assert.deepEqual(await lint(engine, code.replace('Item', 'Form'), 'src/shared/ui/choice.tsx'), ['components']);
  assert.deepEqual((await lint(engine, code, 'src/shared/ui/other.tsx')).sort(), ['components', 'lines']);
  assert.deepEqual(await lint(engine, code + '\n\n// extra', 'src/shared/ui/choice.tsx'), ['lines']);
  for (const file of ['src/shared/ui/*', '../outside.tsx', 'src/./choice.tsx']) {
    assert.throws(() => validateProfile(withPolicy({ maxLines: 200, exceptions: { [file]: { reason: 'Compound', maxLines: 201 } } }), process.cwd()));
  }
});

test('traces common renderer forms without treating a factory or nested callback as a component', async () => {
  const engine = lintFixture(withPolicy());
  const primary = 'export function Primary() { return <main /> }\n';
  for (const sibling of [
    'function List() { const view = <ul />; return view }',
    'const List = () => items.map(item => <li key={item.id} />);',
    "import type { FC as View } from 'react'; const Badge: View = () => getContent();",
    "import * as R from 'react'; const Badge: R.FC = () => getContent();",
    "import { Component } from 'react'; class Panel extends Component { render() { return null } }",
    "import * as R from 'react'; const Badge = R.forwardRef((props, ref) => <p ref={ref} />);",
    'const Editor = withSession(() => <form />);',
    'export const A = 42, Label = () => null;',
    'export default function page() { return <main /> }',
  ]) assert.deepEqual(await lint(engine, primary + sibling), ['components'], sibling);
  for (const helper of [
    'function MakeRenderer() { return () => <span /> }',
    'function Format() { const pretty = () => <div />; return { pretty }; }',
    'function Build() { const x = y; const y = x; return x }',
  ]) assert.deepEqual(await lint(engine, primary + helper), [], helper);
});

test('focused check uses the consumer parser even when UI is the only active module', async () => {
  const root = scratch();
  mkdirSync(join(root, 'src'));
  symlinkSync(join(resolve(process.env.FE_CHECK_DEPENDENCIES ?? process.cwd()), 'node_modules'), join(root, 'node_modules'), 'dir');
  const source = 'export const View = () => <main />;\nfunction Child(): null { return null }';
  const hint = '// eslint-disable-next-line @typescript-eslint/no-explicit-any\n';
  const file = join(root, 'src/View.tsx');
  writeFileSync(file, hint + source);
  writeFileSync(join(root, 'src/View.spec.tsx'), source);
  const profile = { ...withPolicy(), modules: ['ui'] };
  const { results } = await checkComponentFiles(profile, root);
  assert.deepEqual(results.flatMap(result => result.messages.map(message => message.messageId)), ['components']);
  writeFileSync(file, hint + 'export const View = (props: any) => <main />;');
  assert.deepEqual((await checkComponentFiles(profile, root)).results[0].messages, []);
  writeFileSync(file, 'export const View = <main');
  assert.ok((await checkComponentFiles(profile, root)).results[0].messages.some(message => message.fatal));
  await assert.rejects(checkComponentFiles({ ...profile, technologies: { view: 'vue' } }, root), /requires.*React view/);
  await assert.rejects(checkComponentFiles(base, root), /requires.*componentFiles/);
});
