import assert from 'node:assert/strict';
import test from 'node:test';
import { lintFixture } from './fixture.mjs';

const eslint = lintFixture();

async function check(filePath, code, expected = []) {
  const [result] = await eslint.lintText(code, { filePath });
  assert.deepEqual(result.messages.map(message => message.messageId), expected, code);
}

test('route and widget composition cannot start transport calls or re-export a service', async () => {
  const page = 'src/pages/example/ui/index.tsx';
  const widget = 'src/widgets/example/ui/Panel.tsx';
  await check(page, "import { bookClient as books } from '@/shared/api/library';", ['transport']);
  await check(page, "export { baseApi } from '../../../shared/api/base';", ['transport']);
  await check(widget, "void import('../../../shared/api/library');", ['transport']);
  await check(widget, "import { useAddBookMutation as useSave } from '@/features/library';", ['featureOperation']);
  await check(page, 'export function Page() { return window.fetch("/api/books"); }', ['customMessage']);
  await check(widget, 'const loadBooks = () => fetch("/api/books");', ['customMessage']);
  await check(page, "import type {Book} from '@/shared/api/library'; import { type BookStatus } from '@/shared/api/library';");
  await check(page, "import { loadBook } from '@/features/library'; export const loader = () => loadBook();");
  await check(widget, "import { Library, usePanelLayout } from '@/features/library';");
  await check(page, 'function load(fetch: () => string) { return fetch(); }');
});

test('a public slice or service entry exposes named capabilities explicitly', async () => {
  await check('src/shared/api/example/index.ts', "export * from './endpoints';", ['publicExports']);
  await check('src/features/example/index.ts', "export type * from './model/types';", ['publicExports']);
  await check('src/entities/example/index.ts', 'export default function Card() {}', ['publicExports']);
  await check('src/features/example/index.ts', "export { Card as default } from './ui/Card';", ['publicExports']);
  await check('src/features/example/index.ts', "export { default as Card } from './ui/Card';");
  await check('src/pages/example/ui/index.tsx', 'export default function Page() { return null; }');
});

test('composition follows query hooks through entity and feature public entries while allowing UI and types', async () => {
  const widget = 'src/widgets/example/ui/Panel.tsx';
  await check(widget, "import { useGetBookQuery as useData } from '@/entities/book';", ['featureOperation']);
  await check(widget, "export { useGetBookQuery as useData } from '../../../entities/book';", ['featureOperation']);
  await check(widget, "import * as books from '@/features/books'; function Panel() { return books.useGetBookQuery(); }", ['featureOperation']);
  await check(widget, "import * as books from '@/entities/book'; const lib = books; const { useEditBookMutation: useSave } = lib;", ['featureOperation']);
  await check(widget, "const { useGetBookQuery } = await import('@/features/books');", ['featureOperation']);
  await check(widget, "import * as books from '@/features/books'; const item = <books.Card />; type Row = books.Book; function read(books: Registry) { return books.useGetBookQuery; }");
  await check(widget, "import { type useGetBookQuery, BookCard } from '@/entities/book'; const item = <BookCard />;");
  await check(widget, "const { BookCard } = await import('@/features/books');");
});

test('handwritten API operations have request and response types', async () => {
  const adapter = 'src/features/example/api.ts';
  await check(adapter, 'export const getBooks = () => fetch("/books");', ['returnType']);
  await check(adapter, 'function save(draft): Promise<Book> { return post(draft); } export { save };', ['requestType']);
  await check(adapter, 'export const getBook: GetBook = id => read(id);');
  await check(adapter, 'export async function save(draft: BookDraft): Promise<Book> { return post(draft); }');
  await check(adapter, "export { useGetBookQuery } from '@/shared/api/library';");
  await check('src/shared/api/books/endpoints.ts', 'export const make = api.injectEndpoints({ endpoints: build => ({ book: build.query({ query: () => "/books" }) }) });', ['endpointTypes']);
  await check('src/shared/api/books/endpoints.ts', 'export const make = api.injectEndpoints({ endpoints: build => ({ book: build.query<Book[], void>({ query: () => "/books" }) }) });');
  await check(adapter, 'const endpoints = (builder: Builder) => ({ books: builder.query({ query: () => "/books" }) }); export const books = api.injectEndpoints({ endpoints });', ['endpointTypes']);
  await check(adapter, 'function operations(builder: Builder) { return { add: builder.mutation<Book, Draft>({ query: makePost }) }; } export const books = api.injectEndpoints({ endpoints: operations });');
  await check(adapter, 'const ping = (db: Database) => db.query("ping"); export const status = ping(connected);');
});

test('handwritten sources explain explicit any and non-null assertions at the use site', async () => {
  const component = 'src/features/example/ui/Editor.tsx';
  await check(component, 'const value: any = source;', ['restrictedSyntax']);
  await check(component, 'const value = source!.id;', ['restrictedSyntax']);
  await check(component, 'const value: unknown = source; if (value) consume(value);');
  await check(component, '// eslint-disable-next-line no-restricted-syntax\nconst value: any = source;', ['typeException']);
  await check(component, '// eslint-disable-next-line no-restricted-syntax -- The external overload requires this signature.\nconst fn = (value: any) => value;');
});

test('exported business helpers require a colocated spec discoverable by Vitest', async () => {
  await check('src/shared/utils/price.ts', 'export const price = (n: number) => n * 2;', ['missingSpec']);
  await check('src/entities/example/model.ts', 'export const selectBook = (s: State) => s.book;', ['missingSpec']);
  await check('src/entities/example/model/price.ts', 'function price(n: number) { return n * 2; } export { price as total };', ['missingSpec']);
  await check('src/features/example/utils/parse.ts', 'export default (input: string) => input.trim();', ['missingSpec']);
  await check('src/shared/utils/utils.ts', 'export function merge(value: string) { return value.trim(); }');
  await check('src/entities/example/model/types.ts', 'export interface Book { name: string }');
  await check('src/entities/example/model/index.ts', "export { total } from './price';");
});

test('Redux and Reselect selector factories export business logic that needs a spec', async () => {
  const file = 'src/entities/book/model/selectors.ts';
  await check(file, "import { createSelector as memo } from '@reduxjs/toolkit'; const total = memo([read], count); export { total };", ['missingSpec']);
  await check(file, "import * as redux from '@reduxjs/toolkit'; export const total = redux.createDraftSafeSelector([read], count);", ['missingSpec']);
  await check(file, "import { createSelector } from 'reselect'; const typed = createSelector.withTypes<State>(); export const total = typed([read], count);", ['missingSpec']);
  await check(file, 'export const labels = new Map(entries); export const names = rows.map(row => row.name);');
  await check(file, "import { createSelector } from './ui-labels'; export const names = createSelector();");
});

test('inline theme properties use tokens while layout and data-dependent values stay available', async () => {
  const file = 'src/features/example/ui/Card.tsx';
  for (const style of ['{ color: "#123456" }', '{ paddingInline: 12 }', '{ gap: "0.5rem" }',
    '{ fontSize: "14px" }', '{ borderRadius: "5px" }', '{ zIndex: 99 }']) {
    await check(file, 'const card = <section style={' + style + '} />;', ['themeValue']);
  }
  await check(file, 'const card = <section style={{ color: "var(--foreground)", padding: 0, width: "100%", height: measuredHeight, top: scrollOffset, gap: "calc(var(--spacing) * 3)" }} />;');
});

test('JSX copy and accessible names come from localized resources', async () => {
  const file = 'src/shared/ui/control.tsx';
  await check(file, 'const name = <span>Close</span>;', ['literal']);
  await check(file, 'const name = <span aria-label={active ? "On" : "Off"} />;', ['literal', 'literal']);
  await check(file, 'const name = <span title="Открыть" />;', ['literal']);
  await check(file, 'const meta = <meta name="description" content="Book list" />;', ['literal']);
  await check(file, 'const name = <span>{`Next ${step}`}</span>;', ['literal']);
  await check(file, 'const name = <span title={t("action.next")}>{value} / {max}</span>;');
  await check('src/features/example/ui/Card.tsx', 'const card = <section className="rounded-sm hover:bg-[#aabbcc]" />;', ['arbitraryClass']);
  await check('src/features/example/ui/Card.tsx', 'const card = <section className={cn("gap-[12px]", className)} />;', ['arbitraryClass']);
  await check('src/features/example/ui/Card.tsx', 'const card = <section className="bg-muted w-[calc(100%-var(--gutter))] gap-3" />;');
});

test('token checks follow values that contribute to the JSX class list', async () => {
  const file = 'src/features/example/ui/Panel.tsx';
  const render = expression => 'const view = <section className={' + expression + '} />;';
  for (const expression of [
    '`bg-[#fff]`', '`${variant} rounded-[11px] ${state}`',
    'active ? "bg-[#fff]" : "bg-muted"',
    'clsx(["gap-[9px]", variant], { "text-muted": enabled })',
    'cn({ "hover:bg-[#fff]": kind === "accent" })',
    'cn(active && "p-[1rem]")',
  ]) await check(file, render(expression), ['arbitraryClass']);
  for (const expression of [
    'kind === "bg-[#fff]" ? "bg-muted" : "bg-base"',
    'cn({ "bg-muted": kind === "bg-[#fff]" })',
    'cn(known.includes("bg-[#fff]") && "bg-muted")',
    'lookup("bg-[#fff]")', '`bg-[#fff]${suffix}`', 'cn("bg-muted", className)',
  ]) await check(file, render(expression));
});
