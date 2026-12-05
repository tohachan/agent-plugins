import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { storyAsset, verifyRenderedFont, withOptionalIcon } from '../lib/component-capture.mjs'

test('story requests only resolve real assets under the built Storybook', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'component-assets-'))
  const outside = await mkdtemp(join(tmpdir(), 'component-outside-'))
  try {
    const origin = 'http://127.0.0.1:4173'
    await writeFile(join(dir, 'index.json'), '{}')
    await writeFile(join(outside, 'package.json'), '{}')
    await symlink(outside, join(dir, 'outside'))
    // Darwin returns a real path under /private for a temporary directory under /var.
    const root = await realpath(dir)
    assert.equal(await storyAsset(root, origin + '/index.json?v=1'), join(root, 'index.json'))
    await assert.rejects(storyAsset(root, 'https://example.com/index.json'), /External/)
    await assert.rejects(storyAsset(root, origin + '/outside/package.json'), /outside/)
  } finally {
    await Promise.all([rm(dir, { recursive: true }), rm(outside, { recursive: true })])
  }
})

test('a Boolean icon requires matching appearance and content-driven width', () => {
  const base = { label: 'Save', gap: 4, padX: 8, width: 48, icon: null }
  const alternate = { ...base, width: 68, icon: { width: 16, svg: '<svg/>', optional: false } }
  assert.deepEqual(withOptionalIcon(base, alternate), { ...base, icon: { ...alternate.icon, optional: true } })
  assert.equal(alternate.icon.optional, false)
  assert.throws(() => withOptionalIcon(base, base), /needs/)
  assert.throws(() => withOptionalIcon(base, { ...alternate, padX: 4 }), /padX/)
  assert.throws(() => withOptionalIcon(base, { ...alternate, width: 48 }), /width/)
})

test('a fallback font or weight must not be silently exported', () => {
  const font = { family: 'Test Font', style: 'Medium' }
  const face = { familyName: 'Test Font', postScriptName: 'TestFont-Medium' }
  verifyRenderedFont(font, [face])
  assert.throws(() => verifyRenderedFont(font, [{ ...face, postScriptName: 'TestFont-Regular' }]), /browser rendered/)
  assert.throws(() => verifyRenderedFont(font, [face, { familyName: 'Emoji', postScriptName: 'Emoji' }]), /Emoji/)
})
