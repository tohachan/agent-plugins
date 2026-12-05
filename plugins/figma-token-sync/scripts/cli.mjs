#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { readFileSync } from 'node:fs'
import { initProject } from '../lib/init.mjs'
import { build } from '../lib/compiler.mjs'
import { loadProfile } from '../lib/profile.mjs'
import { withBridge } from '../lib/bridge.mjs'
import { replaySnapshot, syncProject } from '../lib/workflow.mjs'

const usage = [
  'node scripts/cli.mjs <build|check|status|plan|pull|push|sync> --project DIR [--profile relative.json] [--file-key KEY] [--prefer figma|code|decision]',
  'node scripts/cli.mjs baseline --project DIR --file-key KEY',
  'node scripts/cli.mjs accept-deletions --project DIR --file-key KEY --review RECORD/three-way.json',
  'node scripts/cli.mjs libraries --project DIR [--file-key KEY] [--collection-key PUBLISHED_KEY]',
  'node scripts/cli.mjs init --project DIR [--profile relative.json] [--bridge-entry PATH]',
  'node scripts/cli.mjs replay <diff|check|import> --snapshot FILE --project DIR [--profile relative.json] [--file-key KEY]',
].join('\n')
const commands = ['baseline', 'accept-deletions', 'init', 'replay', 'libraries', 'build', 'check', 'status', 'plan', 'pull', 'push', 'sync']

function options(args) {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: { project: { type: 'string' }, profile: { type: 'string' }, 'file-key': { type: 'string' }, prefer: { type: 'string' },
      'components-profile': {type:'string',multiple:true}, review: { type: 'string' }, snapshot: { type: 'string' }, 'collection-key': { type: 'string' }, 'bridge-entry': { type: 'string' } },
  })
  const [action, replayAction] = positionals
  if (action === 'replay' && (!values.snapshot || !['diff', 'check', 'import'].includes(replayAction))) throw Error(usage)
  if (action !== 'libraries' && values['collection-key']) throw Error('--collection-key applies to libraries')
  if (action !== 'replay' && values.snapshot) throw Error('--snapshot applies to replay')
  if (action !== 'init' && values['bridge-entry']) throw Error('--bridge-entry applies to init')
  if (positionals.length !== (action === 'replay' ? 2 : 1) || !commands.includes(action) || !values.project?.trim()) throw Error(usage)
  if (Object.values(values).flat().some(value => !value.trim())) throw Error('Expected a nonempty option value')
  if (['init', 'build', 'check'].includes(action) && values['file-key']) throw Error('--file-key applies to bridge and replay commands')
  if (['sync','baseline','accept-deletions'].includes(action) && !values['file-key']) throw Error(action + ' requires --file-key KEY')
  if ((action === 'accept-deletions') !== Boolean(values.review)) throw Error('Use --review RECORD/three-way.json with accept-deletions')
  if (values['components-profile'] && !['plan','accept-deletions'].includes(action)) throw Error('Use --components-profile with plan or accept-deletions')
  if (values.prefer && (action !== 'sync' || !['figma', 'code', 'decision'].includes(values.prefer))) throw Error('Use --prefer figma|code|decision with sync')
  return { action, replayAction, ...values }
}

async function main() {
  const args = process.argv.slice(2)
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return console.log(usage)
  let opts
  try { opts = options(args) } catch (error) {
    process.exitCode = 2
    throw error
  }
  if (opts.action === 'init') return console.log(JSON.stringify(initProject(opts.project, opts.profile, opts['bridge-entry']), null, 2))
  const profile = loadProfile(opts.project, opts.profile)
  let result
  if (opts.action === 'replay') {
    const record = JSON.parse(readFileSync(opts.snapshot, 'utf8'))
    result = await replaySnapshot(opts.replayAction, profile, record, opts['file-key'])
  } else if (['build', 'check'].includes(opts.action)) {
    build(profile, opts.action === 'check')
    result = { action: opts.action, outputs: profile.outputs }
  } else {
    result = await withBridge(profile, async bridge => {
      if (opts.action === 'libraries') return bridge.libraries(opts['collection-key'])
      if (opts.action === 'status') return bridge.status
      return syncProject(opts.action, profile, bridge, opts.prefer, {review:opts.review,componentProfiles:opts['components-profile']})
    }, opts['file-key'])
    if (opts.action === 'status' && !result.connected) process.exitCode = 1
  }
  if (['drift', 'decision', 'code-only', 'figma-only'].includes(result.status)) process.exitCode = 3
  if (result.status === 'conflict') process.exitCode = 1
  console.log(JSON.stringify(result, null, 2))
}

main().catch(error => {
  console.error(error.message)
  process.exitCode ||= 1
})
