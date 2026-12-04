import assert from 'node:assert/strict';
import test from 'node:test';
import { lintFixture } from './fixture.mjs';

const eslint = lintFixture();

async function assertImport(filename, source, expectedMessage) {
  const [result] = await eslint.lintText(source, { filePath: filename });
  assert.deepEqual(
    result.messages.map(message => [message.ruleId, message.messageId]),
    expectedMessage ? [['architecture/layer-imports', expectedMessage]] : [],
    `${filename}: ${source}`,
  );
}

test('an upper layer can depend on a lower public entry, including index.ts', async () => {
  await assertImport('src/pages/example/ui/index.tsx', "import '@/features/library';");
  await assertImport('src/widgets/list/index.ts', "export { BookCard } from '@/entities/book/index.ts';");
  await assertImport('src/features/library/model.ts', "import '@/shared/ui/button';");
  await assertImport('src/app/store/index.ts', "import '@/shared/api/base';");
  await assertImport('src/features/library/ui/BookForm.tsx', "import '@/shared/api/library';");
});

test('a lower layer cannot import from an upper layer by alias or relative path', async () => {
  await assertImport('src/shared/example.ts', "import '@/pages/home';", 'upward');
  await assertImport('src/shared/example.ts', "export * from '../pages/home';", 'upward');
});

test('imports from another slice go through its public entry', async () => {
  await assertImport('src/app/layout.tsx', "import '@/pages/home/ui';", 'internal');
  await assertImport('src/pages/library/ui/index.tsx', "export { Form } from '../../../features/library/ui/BookForm';", 'internal');
  await assertImport('src/widgets/card/index.ts', "import type { Book } from '@/entities/book/model/types';", 'internal');
  await assertImport('src/features/checkout/index.ts', "export type Book = import('@/features/library/model/types').Book;", 'internal');
  await assertImport('src/app/layout.tsx', "import type T = require('@/widgets/header/ui/Header');", 'internal');
  await assertImport('src/root.tsx', "void import(`@/features/library/ui/BookForm`);", 'internal');
});

test('slice internals can reference each other and route registration can name a page module', async () => {
  await assertImport('src/features/library/index.ts', "export { Library } from './ui/Library';");
  await assertImport('src/features/library/model/tests.ts', "import '@/features/library/ui/BookForm';");
  await assertImport('src/shared/api/library/index.ts', "export { useAddBookMutation } from './endpoints';");
  await assertImport('src/routes.ts', "import { index } from '@react-router/dev/routes'; index('pages/home/ui/index.tsx');");
});

test('shared API clients and UI components have individual public entries', async () => {
  await assertImport('src/features/library/model.ts', "import '@/shared/api/library/endpoints';", 'internal');
  await assertImport('src/features/library/model.ts', "import '@/shared/ui/dialog/internal';", 'internal');
  await assertImport('src/pages/home/ui/index.tsx', "import '@/shared/ui';", 'uiBarrel');
  await assertImport('src/app/layout.tsx', "export * from '../shared/ui/index.ts';", 'uiBarrel');
});
