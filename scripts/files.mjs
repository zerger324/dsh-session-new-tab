import { existsSync, lstatSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const samePath = (a, b) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b

export function regularPath(path, kind = 'file') {
  const absolute = resolve(path)
  const stat = lstatSync(absolute)
  if (stat.isSymbolicLink() || !samePath(realpathSync(absolute), absolute)
    || !(kind === 'directory' ? stat.isDirectory() : stat.isFile())) {
    throw new Error(`Expected regular ${kind} without linked parents: ${absolute}`)
  }
  return absolute
}

// New directories are direct children of an already checked directory.
export function ensureDirectory(path) {
  regularPath(dirname(resolve(path)), 'directory')
  if (!existsSync(path)) mkdirSync(path)
  return regularPath(path, 'directory')
}

export function writeOutput(path, content) {
  regularPath(dirname(path), 'directory')
  if (existsSync(path)) regularPath(path)
  writeFileSync(path, content)
}
