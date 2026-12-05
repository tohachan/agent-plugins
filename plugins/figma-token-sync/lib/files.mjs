import { randomUUID } from 'node:crypto'
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { projectPath } from './profile.mjs'

// Stage each replacement beside its destination so rename stays on the same filesystem.
export function writeProjectFiles(profile, entries) {
  const staged = []
  const installed = []
  try {
    for (const [relativePath, content] of entries) {
      const path = projectPath(profile, relativePath)
      const stat = statSync(path, { throwIfNoEntry: false })
      const original = stat ? readFileSync(path) : null
      if (original?.equals(Buffer.from(content))) continue
      mkdirSync(dirname(path), { recursive: true })
      const temp = path + '.' + randomUUID() + '.tmp'
      const record = { relativePath, path, temp, original, mode: stat?.mode }
      staged.push(record)
      writeFileSync(temp, content, { flag: 'wx', mode: stat?.mode })
      if (stat) chmodSync(temp, stat.mode)
    }
    for (const file of staged) {
      if (file.path !== projectPath(profile, file.relativePath)) throw new Error('Destination changed: ' + file.relativePath)
      const exists = statSync(file.path, { throwIfNoEntry: false })
      if (exists ? !file.original?.equals(readFileSync(file.path)) : file.original !== null) {
        throw new Error('Destination changed: ' + file.relativePath)
      }
      renameSync(file.temp, file.path)
      installed.push(file)
    }
  } catch (cause) {
    const errors = []
    for (const file of installed.reverse()) {
      try {
        if (file.original === null) rmSync(file.path)
        else {
          writeFileSync(file.temp, file.original, { flag: 'wx', mode: file.mode })
          chmodSync(file.temp, file.mode)
          renameSync(file.temp, file.path)
        }
      } catch (error) { errors.push(error) }
    }
    if (errors.length) throw new AggregateError([cause, ...errors], 'File replacement and restoration failed')
    throw cause
  } finally {
    for (const file of staged) rmSync(file.temp, { force: true })
  }
}
