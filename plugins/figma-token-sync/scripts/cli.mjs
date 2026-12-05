#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { build } from '../lib/compiler.mjs'
import { loadProfile } from '../lib/profile.mjs'
import { withBridge } from '../lib/bridge.mjs'
import { syncProject } from '../lib/workflow.mjs'

const usage = 'node scripts/cli.mjs <build|check|status|plan|pull|push|sync> --project DIR [--profile relative.json] [--file-key KEY] [--prefer figma|code|decision]'
const commands = ['build', 'check', 'status', 'plan', 'pull', 'push', 'sync']

function options(args) {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: { project: { type: 'string' }, profile: { type: 'string' }, 'file-key': { type: 'string' }, prefer: { type: 'string' } },
  })
  const [action] = positionals
  if (positionals.length !== 1 || !commands.includes(action) || !values.project?.trim()) throw Error(usage)
  if (Object.values(values).some(value => !value.trim())) throw Error('Expected a nonempty option value')
  if (['build', 'check'].includes(action) && values['file-key']) throw Error('--file-key applies to bridge commands')
  if (action === 'sync' && !values['file-key']) throw Error('sync requires --file-key KEY')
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
  const profile = loadProfile(opts.project, opts.profile)
  let result
  if (['build', 'check'].includes(opts.action)) {
    build(profile, opts.action === 'check')
    result = { action: opts.action, outputs: profile.outputs }
  } else {
    result = await withBridge(profile, async bridge => {
      if (opts.action === 'status') return bridge.status
      return syncProject(opts.action, profile, bridge, opts.prefer)
    }, opts['file-key'])
    if (opts.action === 'status' && !result.connected) process.exitCode = 1
  }
  if (['decision', 'code-only', 'figma-only'].includes(result.status)) process.exitCode = 3
  if (result.status === 'conflict') process.exitCode = 1
  console.log(JSON.stringify(result, null, 2))
}

main().catch(error => {
  console.error(error.message)
  process.exitCode ||= 1
})
