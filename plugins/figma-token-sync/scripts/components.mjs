#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { withBridge } from '../lib/bridge.mjs'
import { loadComponentProfile } from '../lib/component-profile.mjs'
import { syncComponents } from '../lib/component-workflow.mjs'

const usage = 'node scripts/components.mjs <capture|compare|push> --project DIR [--profile relative.json] [--file-key KEY (required for push)]'

function options(args) {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: { project: { type: 'string' }, profile: { type: 'string' }, 'file-key': { type: 'string' } },
  })
  const [action] = positionals
  if (positionals.length !== 1 || !['capture', 'compare', 'push'].includes(action) || !values.project?.trim()) throw Error(usage)
  if (Object.values(values).some(value => !value.trim())) throw Error('Expected a nonempty option value')
  if (action === 'capture' && values['file-key']) throw Error('--file-key applies to bridge commands')
  if (action === 'push' && !values['file-key']) throw Error('push requires --file-key KEY')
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
  const { captureComponents } = await import('../lib/component-capture.mjs')
  const models = await captureComponents(profile.projectRoot, profile)
  if (opts.action === 'capture') return console.log(JSON.stringify(models, null, 2))
  const report = await withBridge(profile, bridge => syncComponents(bridge, opts.action, profile.namespace, models), opts['file-key'])
  console.log(JSON.stringify(report, null, 2))
  if (report.status !== 'equal') process.exitCode = opts.action === 'compare' && report.status === 'different' ? 3 : 1
}

main().catch(error => {
  console.error(error.message)
  process.exitCode ||= 1
})
