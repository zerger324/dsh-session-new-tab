import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ensureDirectory, regularPath, writeOutput } from './files.mjs'

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const manifest = JSON.parse(readFileSync(regularPath(resolve(root, 'package.json')), 'utf8'))

export function artifacts() {
  const source = readFileSync(regularPath(resolve(root, 'src/client.js')), 'utf8')
  const host = readFileSync(regularPath(resolve(root, 'src/index.js')), 'utf8')
  const client = `window.__ModuleLoader__.load({\n  id: ${JSON.stringify(manifest.name)},\n  factory: (require) => {\n${source.replace(/^export /gm, '')}\n    return { apply, inject }\n  },\n})\n`
  return { 'lib/index.js': host, 'lib/client.js': client }
}

export function build() {
  ensureDirectory(resolve(root, 'lib'))
  for (const [path, text] of Object.entries(artifacts())) writeOutput(resolve(root, path), text)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) build()
