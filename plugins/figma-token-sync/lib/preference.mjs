import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const choices = ['figma', 'code', 'decision']

// One editable setting for both domains; per-profile and per-run choices take precedence.
export function sharedPreference(projectRoot) {
  const path = join(projectRoot, 'figma-sync.json')
  if (!existsSync(path)) return undefined
  const config = JSON.parse(readFileSync(path, 'utf8'))
  if (!config || typeof config !== 'object' || Object.keys(config).length !== 1 ||
      !choices.includes(config.preference)) throw Error('figma-sync.json must contain a preference of figma, code or decision')
  return config.preference
}

export function preference(override, configured) {
  const selected = override ?? configured ?? 'figma'
  if (!choices.includes(selected)) throw Error('Expected --prefer figma, code or decision')
  return selected
}
