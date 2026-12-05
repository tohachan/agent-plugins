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
      .column button { flex-direction:column; align-items:flex-end; justify-content:flex-start;
        padding: 2px 4px 6px 8px; gap: 7px; border: 1px solid #123456; box-shadow: 1px 2px 3px 0px rgb(0 0 0 / 0.25); }
      html.column button:focus-visible { outline: 2px solid #abcdef; outline-offset: 3px; }
      html.column button:active { border-width: 3px; }
      .card {font: 16px/20px "${font.family}"; width:220px;display:grid;grid-template-columns:140px 80px;}
      html.dark button { background: #333333; color: white; }
    </style>
    <div id="storybook-root"><button>Save</button></div>
    <script>
      const query = new URLSearchParams(location.search)
      if (query.get('id') === 'sample--card') document.querySelector('#storybook-root').innerHTML =
        '<div class="card"><div><span class="title">Delivery</span></div><button>Sent</button><span class="hint">Friday</span></div>'
      const globalName = query.get('id') === 'sample--custom' ? 'colorScheme' : 'theme'
      const dark = query.get('globals') === globalName + ':dark'
      document.documentElement.className = dark ? 'dark' : 'light'
      if (query.get('id') === 'sample--column') document.documentElement.classList.add('column')
    </script>`)
  await writeFile(join(directory, 'index.json'), JSON.stringify({ entries: {
    'sample--card': {type: 'story'}, 'sample--column': { type: 'story' }, 'sample--default': { type: 'story' }, 'sample--custom': { type: 'story' },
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
  const profile = {
    version: 1, namespace: 'sample', storybookDir: 'storybook-static',
    components: [{ key:'column',name:'Column',storyId:'sample--column',selector:'button',cssSelector:'button',font,
      variants: {themes:[{value:'light',selector:'.light'},{value:'dark',selector:'.dark'}],
        states:[{value:'default',selector:':not(:active):not(:focus-visible)'},{value:'focus-visible',selector:':focus-visible'},
          {value:'active',selector:':active'}]} }],
  }
  await writeFile(join(project,'figma-components.json'),JSON.stringify(profile))
  const captures = await captureComponents(project,loadComponentProfile(project))
  assert.equal(captures.length,6)
  for (const c of captures) {
    assert.deepEqual([c.layoutMode,c.primaryAlign,c.counterAlign,c.gap,c.padRight,c.padBottom],['VERTICAL','MIN','MAX',7,4,6])
    assert.equal(c.border.width, c.interaction === 'active' ? 3 : 1)
    assert.equal(c.outline?.offset ?? 0, c.interaction === 'focus-visible' ? 3 : 0)
    assert.equal(c.shadow.blur,3); assert.ok(Math.abs(c.shadow.opacity - 0.25) < 1 / 255)
    assert.equal(c.fill,c.theme === 'dark' ? '#333333' : '#eeeeee')
  }
  profile.components=[{key:'card',name:'Card',storyId:'sample--card',selector:'.card',cssSelector:'.card',font,
    layers:[{key:'title',selector:'.title',kind:'text'},{key:'hint',selector:'.hint',kind:'text'},
      {key:'action',selector:'button',kind:'instance',componentKey:'button'}]},
    {key:'button',name:'Button',storyId:'sample--default',selector:'button',cssSelector:'button',font}]
  await writeFile(join(project,'figma-components.json'),JSON.stringify(profile))
  const [card]=await captureComponents(project,loadComponentProfile(project))
  assert.deepEqual(card.layers.map(l=>[l.key,l.text]),[['title','Delivery'],['hint','Friday'],['action','Sent']])
  assert.equal(card.layers[2].x,140)
  profile.components[0].layers.pop()
  await assert.rejects(captureComponents(project,profile),/unmapped child/)
  console.log('keyed title, helper copy and nested control measured from the same rendered card')
  console.log('column capture verified real keyboard focus and held pointer in both themes')
} finally { await rm(project, { recursive: true, force: true }) }
