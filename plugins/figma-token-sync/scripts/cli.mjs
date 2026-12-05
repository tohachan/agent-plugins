#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { build } from '../lib/compiler.mjs'
import { loadProfile } from '../lib/profile.mjs'
import { withBridge } from '../lib/bridge.mjs'
import { syncProject } from '../lib/workflow.mjs'

const usage = 'node scripts/cli.mjs <build|check|status|plan|pull|push> --project DIR [--profile relative.json] [--file-key KEY]'
const commands = ['build', 'check', 'status', 'plan', 'pull', 'push']

function options(args) {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: { project: { type: 'string' }, profile: { type: 'string' }, 'file-key': { type: 'string' } },
  })
  const [action] = positionals
  if (positionals.length !== 1 || !commands.includes(action) || !values.project?.trim()) throw Error(usage)
  if (Object.values(values).some(value => !value.trim())) throw Error('Expected a nonempty option value')
  if (['build', 'check'].includes(action) && values['file-key']) throw Error('--file-key applies to bridge commands')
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
  const profile = loadProfile(opts.project, opts.profile)
  let result
  if (['build', 'check'].includes(opts.action)) {
    build(profile, opts.action === 'check')
    result = { action: opts.action, outputs: profile.outputs }
  } else {
    result = await withBridge(profile, async bridge => {
      if (opts.action === 'status') return bridge.status
      return syncProject(opts.action, profile, bridge)
    }, opts['file-key'])
    if (opts.action === 'status' && !result.connected) process.exitCode = 1
  }
  console.log(JSON.stringify(result, null, 2))
}

main().catch(error => {
  console.error(error.message)
  process.exitCode ||= 1
})
