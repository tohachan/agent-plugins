#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { withBridge } from '../lib/bridge.mjs'
import { planLifecycle, applyLifecycle } from '../lib/lifecycle.mjs'
import { loadProfile } from '../lib/profile.mjs'

const usage = [
  'node scripts/lifecycle.mjs plan --project DIR --file-key KEY --baseline RECORD --variable-id ID (--rename-to NAME | --delete) [--components-profile FILE ...]',
  'node scripts/lifecycle.mjs apply --project DIR --file-key KEY --plan PLAN_JSON',
  'Both commands accept --profile TOKEN_PROFILE.',
].join('\n')

async function main(args) {
  if (args.length === 1 && ['--help','-h'].includes(args[0])) return console.log(usage)
  const {values,positionals} = parseArgs({args,allowPositionals:true,options:{
    project:{type:'string'},profile:{type:'string'},'file-key':{type:'string'},baseline:{type:'string'},
    'variable-id':{type:'string'},'rename-to':{type:'string'},delete:{type:'boolean'},
    'components-profile':{type:'string',multiple:true},plan:{type:'string'},
  }})
  const [action] = positionals
  if (positionals.length !== 1 || !['plan','apply'].includes(action) || !values.project?.trim() || !values['file-key']?.trim()) throw Error(usage)
  if (action === 'plan' && (values.plan || !values.baseline || !values['variable-id'] || Boolean(values['rename-to']) === Boolean(values.delete))) throw Error(usage)
  if (action === 'apply' && (!values.plan || values.baseline || values['variable-id'] || values['rename-to'] || values.delete || values['components-profile'])) throw Error(usage)
  const profile = loadProfile(values.project, values.profile)
  const fileKey = values['file-key']
  const report = await withBridge(profile, bridge => action === 'plan'
    ? planLifecycle(profile,bridge,{fileKey,baseline:values.baseline,id:values['variable-id'],newName:values['rename-to'],componentProfiles:values['components-profile']})
    : applyLifecycle(profile,bridge,{fileKey,planFile:values.plan}), fileKey)
  console.log(JSON.stringify(report,null,2))
  if (report.status === 'blocked') process.exitCode = 3
}

main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1 })
