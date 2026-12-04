import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { project } from '../../evals/design/tokens/project.mjs';

const read = file => readFileSync(new URL('../../evals/design/tokens/' + file, import.meta.url), 'utf8');
const guide = read('DESIGN.md'), css = read('theme.css');
const render = (owner, input = {}) => project({ owner, guide, css, tailwind: true,
  dependencyRoot: process.env.FE_CHECK_DEPENDENCIES ?? process.cwd(), ...input });

test('the design guide and the CSS projection can each independently own the same two modes', () => {
  assert.equal(render('guide'), css);
  assert.equal(render('css'), guide);
  const changedGuide = guide.replace('#edf2f8', '#bacdef');
  assert.notEqual(render('guide', { guide: changedGuide }), css);
  const changedCss = css.replace('#edf2f8', '#bacdef');
  assert.notEqual(render('css', { css: changedCss }), guide);
  assert.equal(render('css', { css: changedCss }), changedGuide);
  assert.equal(render('guide', { guide: changedGuide }), changedCss);
  assert.match(render('guide', { tailwind: false }), /--tone-action: var\(--tone-ink\)/);
  assert.doesNotMatch(render('guide', { tailwind: false }), /@theme/);
});

test('broken aliases, missing mode tokens and incorrect Tailwind mappings fail independently', () => {
  assert.throws(() => render('guide', { guide: guide.replace('{colors.light.ink}', '{colors.dark.ink}') }), /Unsupported alias/);
  assert.throws(() => render('guide', { guide: guide.replace('{colors.light.ink}', '{colors.light.action}') }), /Cyclic alias/);
  assert.throws(() => render('css', { css: css.replace('--tone-ink:', '--unknown:') }), /Expected one --tone-ink/);
  const incorrect = css.replace('--color-action: var(--tone-action)', '--color-action: var(--tone-ink)');
  assert.throws(() => render('css', { css: incorrect }), /Tailwind mapping/);
  assert.equal(render('css', { css: incorrect, tailwind: false }), guide);
});
