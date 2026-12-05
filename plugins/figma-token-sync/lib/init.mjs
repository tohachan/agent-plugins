import { randomUUID } from 'node:crypto'
import { existsSync, linkSync, mkdirSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { canonicalNames, loadProfile, projectPath, validateProfile } from './profile.mjs'

function starterProfile(entry) {
  return {
    version: 1,
    files: Object.fromEntries(canonicalNames.map(role => [role, 'tokens/canonical/' + role + '.tokens.json'])),
    outputs: { css: 'src/styles/tokens.css', typescript: 'src/tokens/index.ts' },
    themes: { light: ':root', dark: '[data-theme="dark"], .dark' },
    figma: {
      collections: { 'colors-light': 'colors-light', 'colors-dark': 'colors-dark', primitives: 'primitives' },
      stylePrefixes: { typography: ['text/'], effects: ['effect/'] },
      rootPixels: 16,
      fontFallbacks: {},
      scopeRules: [
        { type: 'color', scopes: ['FRAME_FILL', 'TEXT_FILL', 'STROKE_COLOR'] },
        { type: 'dimension', pattern: '(^|/)radius(/|$)', scopes: ['CORNER_RADIUS'] },
        { type: 'dimension', pattern: '(^|/)size(/|$)', scopes: ['WIDTH_HEIGHT'] },
        { type: 'dimension', scopes: ['GAP'] },
        { type: 'fontFamily', scopes: ['FONT_FAMILY'] },
        { type: 'fontWeight', scopes: ['FONT_WEIGHT'] },
      ],
      cssExtension: 'figma-token-sync.css', figmaExtension: 'figma-token-sync.figma',
    },
    bridge: { command: 'node', args: [entry] },
    checks: [],
    snapshots: '.figma-sync/snapshots',
  }
}

export function initProject(root, profileFile = 'figma-token-sync.json', entry = '~/.mcp-servers/figma-console-mcp/dist/local.js') {
  mkdirSync(resolve(root), { recursive: true })
  const projectRoot = realpathSync(resolve(root))
  const filename = projectPath({ projectRoot }, profileFile)
  const created = []
  const preserved = []
  function create(relative, contents) {
    const path = projectPath({ projectRoot }, relative)
    if (existsSync(path)) {
      preserved.push(relative)
      return
    }
    mkdirSync(dirname(path), { recursive: true })
    const temp = path + '.' + randomUUID() + '.tmp'
    try {
      writeFileSync(temp, contents, { flag: 'wx' })
      // Publish a complete file exclusively, including when two initializations overlap.
      linkSync(temp, path)
      created.push(relative)
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      preserved.push(relative)
    } finally {
      rmSync(temp, { force: true })
    }
  }
  if (existsSync(filename)) preserved.push(profileFile)
  else {
    const config = starterProfile(entry)
    validateProfile(projectRoot, profileFile, config)
    create(profileFile, JSON.stringify(config, null, 2) + '\n')
  }
  const profile = loadProfile(projectRoot, profileFile)
  for (const file of Object.values(profile.files)) create(file, '{}\n')
  const storyDir = join(projectRoot, '.storybook')
  const storyConfig = statSync(storyDir, { throwIfNoEntry: false })?.isDirectory() && readdirSync(storyDir, { withFileTypes: true }).find(
    file => /^main\.(?:[cm]?[jt]s|[jt]sx)$/.test(file.name) &&
      statSync(join(storyDir, file.name), { throwIfNoEntry: false })?.isFile())
  const storybook = storyConfig ? {
    config: '.storybook/' + storyConfig.name,
    suggestion: 'Import ' + profile.outputs.css + ' in your Storybook preview and map your theme global to the configured CSS selectors. For editable components, configure figma-components.json using the README.',
  } : undefined
  return { action: 'init', profile: profileFile, created, preserved, storybook }
}
