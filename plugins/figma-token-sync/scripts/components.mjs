#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs'
import { projectPath } from '../lib/profile.mjs'
import { parseArgs } from 'node:util'
import { expandVariants } from '../lib/component-variants.mjs'
import { withBridge } from '../lib/bridge.mjs'
import { loadComponentProfile } from '../lib/component-profile.mjs'
import { reconcileAppearance } from '../lib/appearance-workflow.mjs'
import { applyBindingOverrides, generatedHeader, readAppearance, renderAppearance } from '../lib/appearance.mjs'
import { writeProjectFiles } from '../lib/files.mjs'

const usage = 'node scripts/components.mjs <capture|compare|build|pull|push|sync> --project DIR [--profile relative.json] [--file-key KEY] [--prefer figma|code|decision]'

function options(args) {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: { project: { type: 'string' }, profile: { type: 'string' }, 'file-key': { type: 'string' }, prefer: { type: 'string' } },
  })
  const [action] = positionals
  if (positionals.length !== 1 || !['capture', 'compare', 'push', 'pull', 'sync', 'build'].includes(action) || !values.project?.trim()) throw Error(usage)
  if (Object.values(values).some(value => !value.trim())) throw Error('Expected a nonempty option value')
  if (['capture', 'build'].includes(action) && values['file-key']) throw Error('--file-key applies to bridge commands')
  if (['push', 'pull', 'sync'].includes(action) && !values['file-key']) throw Error(action + ' requires --file-key KEY')
  if (values.prefer && (action !== 'sync' || !['figma', 'code', 'decision'].includes(values.prefer))) throw Error('Use --prefer figma|code|decision with sync')
  return { action, ...values }
}

async function main() {
  const args = process.argv.slice(2)
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return console.log(usage)
  let opts
  try { opts = options(args) } catch (error) {
    process.exitCode = 2
    throw error
  }
  const profile = loadComponentProfile(opts.project, opts.profile)
  const state = profile.appearance ? readAppearance(profile) : {}
  if (profile.appearance) {
    const path = projectPath(profile, profile.appearance.css)
    const disk = existsSync(path) ? readFileSync(path, 'utf8') : null
    const css = renderAppearance(profile.components.flatMap(expandVariants), state)
    if (opts.action === 'build') {
      if (disk !== null && !disk.startsWith(generatedHeader)) throw Error('Refusing to overwrite a stylesheet without the generated header')
      writeProjectFiles(profile, [[profile.appearance.css, css]])
      return console.log(JSON.stringify({ output: profile.appearance.css }))
    }
    if (disk !== css) throw Error('Stale appearance CSS. Run component build and rebuild Storybook.')
  } else if (opts.action === 'build') throw Error('Configure appearance paths before running build')
  const { captureComponents } = await import('../lib/component-capture.mjs')
  const capture = () => captureComponents(profile.projectRoot, profile)
  const models = await capture()
  if (opts.action === 'capture') return console.log(JSON.stringify(applyBindingOverrides(models, state), null, 2))
  const report = await withBridge(profile, bridge => reconcileAppearance(bridge, opts.action, profile, models, capture, opts.prefer), opts['file-key'])
  console.log(JSON.stringify(report, null, 2))
  if (report.status !== 'equal') process.exitCode = report.status === 'decision' || (opts.action === 'compare' && report.status === 'different') ? 3 : 1
}

main().catch(error => {
  console.error(error.message)
  process.exitCode ||= 1
})
