import { readFileSync, realpathSync } from 'node:fs'
import schema from '../profiles/components.schema.json' with { type: 'json' }
import { check, projectPath } from './profile.mjs'

export function loadComponentProfile(project, file = 'figma-components.json') {
  const projectRoot = realpathSync(project)
  const config = JSON.parse(readFileSync(projectPath({ projectRoot }, file), 'utf8'))
  check(config, schema, 'profile', schema)
  const profile = { ...config, projectRoot }
  projectPath(profile, profile.storybookDir)
  const keys = new Set()
  const names = new Set()
  const nodes = new Set()
  for (const { key, name, adopt = {} } of profile.components) {
    if (keys.has(key) || names.has(name)) throw new Error('Duplicate component key or name: ' + key)
    keys.add(key)
    names.add(name)
    for (const [fileKey, nodeId] of Object.entries(adopt)) {
      if (!fileKey.trim()) throw new Error('Expected a file key for adoption')
      const target = JSON.stringify([fileKey, nodeId])
      if (nodes.has(target)) throw new Error('Duplicate adopted component: ' + target)
      nodes.add(target)
    }
  }
  return profile
}
