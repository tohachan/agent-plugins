// Browser regression against the static preview entry points used by capture.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { captureComponents } from '../../lib/component-capture.mjs'
import { loadComponentProfile } from '../../lib/component-profile.mjs'

if (process.argv.length !== 3) throw Error('Usage: node theme-capture.mjs /path/to/playwright-consumer/node_modules')
const dependencies = await realpath(process.argv[2])
const project = await mkdtemp(join(tmpdir(), 'storybook-theme-global-'))
try {
  await symlink(dependencies, join(project, 'node_modules'), 'junction')
  const directory = join(project, 'storybook-static')
  await mkdir(directory)
  const font = { family: process.platform === 'darwin' ? 'Helvetica Neue' : 'Liberation Sans', style: 'Regular' }
  await writeFile(join(directory, 'iframe.html'), `<!doctype html>
    <style>
      button { display: inline-flex; align-items: center; justify-content: center; border: 0; gap: 4px;
        padding: 4px 8px; font: 16px/20px "${font.family}"; color: black; background: #eeeeee; }
      html.dark button { background: #333333; color: white; }
    </style>
    <div id="storybook-root"><button>Save</button></div>
    <script>
      const query = new URLSearchParams(location.search)
      const globalName = query.get('id') === 'sample--custom' ? 'colorScheme' : 'theme'
      const dark = query.get('globals') === globalName + ':dark'
      document.documentElement.className = dark ? 'dark' : 'light'
    </script>`)
  await writeFile(join(directory, 'index.json'), JSON.stringify({ entries: {
    'sample--default': { type: 'story' }, 'sample--custom': { type: 'story' },
  } }))
  for (const [storyId, globals] of [['sample--default', {}], ['sample--custom', { themeGlobal: 'colorScheme' }]]) {
    const profile = {
      version: 1, namespace: 'sample', storybookDir: 'storybook-static', ...globals,
      components: [{
        key: 'button', name: 'Button', storyId, selector: 'button', cssSelector: 'button', font,
        variants: { themes: [{ value: 'light', selector: '.light' }, { value: 'dark', selector: '.dark' }] },
      }],
    }
    await writeFile(join(project, 'figma-components.json'), JSON.stringify(profile))
    const models = await captureComponents(project, loadComponentProfile(project))
    assert.deepEqual(models.map(({ theme, fill }) => [theme, fill]), [['light', '#eeeeee'], ['dark', '#333333']])
    console.log(storyId + ' captured both rendered theme fills')
  }
} finally { await rm(project, { recursive: true, force: true }) }
