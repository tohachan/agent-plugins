import assert from 'node:assert/strict';
import test from 'node:test';
import { lintFixture } from './fixture.mjs';

const eslint = lintFixture();
const productFile = 'src/features/example/ui/Editor.tsx';

async function messages(source, filePath = productFile) {
  const [result] = await eslint.lintText(source, { filePath });
  assert.ok(result.messages.every(message => !message.fatal), JSON.stringify(result.messages));
  return result.messages.filter(message =>
    ['architecture/shared-ui', 'no-restricted-globals'].includes(message.ruleId));
}

test('application UI must use existing controls and confirmation dialogs', async () => {
  for (const [source, component] of [
    ['<button />', 'Button'],
    ['<label />', 'Label'],
    ['<input />', 'Input'],
    ['<input type="checkbox" />', 'Checkbox'],
    ['<input type="radio" />', 'RadioGroup'],
    ['<input type="range" />', 'Slider'],
    ['<select multiple={false} />', 'Select'],
    ['<textarea />', 'Textarea'],
    ['<dialog />', 'Dialog'],
    ['<table />', 'Table'],
    ['<progress />', 'Progress'],
    ['window.confirm("Delete?")', 'AlertDialog'],
    ['confirm("Delete?")', 'AlertDialog'],
  ]) {
    const found = await messages(source);
    assert.equal(found.length, 1, source);
    assert.ok(found[0].message.includes(component), source);
  }
});

test('application UI can use shared components, semantic markup and native-only controls', async () => {
  for (const source of [
    '<Button />', '<Select />', '<form><fieldset><legend>Filters</legend></fieldset></form>',
    '<input type="hidden" />', '<input type={"hidden"} />', '<select multiple />',
    '<select multiple={allowMultiple} />', '<select size={5} />',
    'const confirm = () => {}; confirm();', 'service.confirm()',
    '// eslint-disable-next-line architecture/shared-ui -- This control must work before hydration.\n<select />',
  ]) {
    assert.deepEqual(await messages(source), [], source);
  }
});

test('the rule covers product surfaces while allowing primitive internals and test fixtures', async () => {
  for (const path of ['src/root.tsx', 'src/shared/design-system/Widget.tsx', 'src/entities/book/ui/View.jsx']) {
    assert.equal((await messages('<select />', path)).length, 1, path);
  }
  assert.equal((await messages('globalThis.confirm("Delete?")', 'src/features/example/model.ts')).length, 1);
  assert.equal((await messages('window.confirm("Delete?")', 'src/features/example/Editor.jsx')).length, 1);
  for (const path of ['src/shared/ui/select.tsx', 'src/features/example/Editor.stories.tsx', 'src/app/Editor.spec.tsx']) {
    assert.deepEqual(await messages('<select />', path), [], path);
  }
});
