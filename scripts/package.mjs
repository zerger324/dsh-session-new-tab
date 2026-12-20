import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants, copyFileSync, existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { artifacts, manifest, root } from './build.mjs'
import { ensureDirectory, regularPath } from './files.mjs'

export function packPackage({ destination } = {}) {
  // All publication inputs belong to this repository, never a parent project.
  const archiveBaseName = manifest.name.replace(/^@/, '').replace('/', '-')
  assert.match(archiveBaseName, /^[a-z0-9][a-z0-9-]*$/)
  for (const [path, expected] of Object.entries(artifacts())) {
    assert.equal(readFileSync(regularPath(resolve(root, path)), 'utf8'), expected, `Stale build: ${path}`)
  }
  const scratch = ensureDirectory(resolve(root, '.artifacts'))
  const output = destination === undefined ? scratch : regularPath(destination, 'directory')
  const staging = mkdtempSync(resolve(scratch, 'pack-'))
  const cache = ensureDirectory(resolve(scratch, 'npm-cache'))
  const cli = process.env.npm_execpath
  assert.ok(cli || process.platform !== 'win32', 'On Windows use npm run package to resolve npm-cli.js safely')
  const result = spawnSync(cli ? process.execPath : 'npm',
    [...(cli ? [regularPath(cli)] : []), 'pack', '--ignore-scripts', '--json', '--cache', cache, '--pack-destination', staging],
    { cwd: root, encoding: 'utf8' })
  if (result.error) throw result.error
  assert.equal(result.status, 0, result.stderr || result.stdout)
  const reports = JSON.parse(result.stdout)
  assert.equal(reports.length, 1)
  const report = reports[0]
  assert.equal(report.name, manifest.name)
  assert.equal(report.version, manifest.version)
  assert.equal(report.filename, `${archiveBaseName}-${manifest.version}.tgz`)
  const expectedFiles = ['package.json', 'README.md', 'README.en.md', 'LICENSE', 'cordis.patch.yml',
    'lib/index.js', 'lib/client.js', 'locale/en.json', 'locale/zh.json'].sort()
  assert.deepEqual(report.files.map(item => item.path).sort(), expectedFiles, 'Unexpected npm publication boundary')
  const generated = regularPath(resolve(staging, report.filename))
  const bytes = readFileSync(generated)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const archiveName = `${archiveBaseName}-${manifest.version}-${sha256}.tgz`
  assert.equal(basename(archiveName), archiveName)
  const archive = resolve(output, archiveName)
  if (existsSync(archive)) assert.deepEqual(readFileSync(regularPath(archive)), bytes)
  else copyFileSync(generated, archive, constants.COPYFILE_EXCL)
  // Retain intermediate outputs too: never delete or overwrite a prior archive.
  return { archive, archiveName, sha256, fileCount: report.files.length, package: manifest.name, version: manifest.version }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  if (args.length !== 0 && (args.length !== 2 || args[0] !== '--pack-destination')) {
    throw new Error('Usage: node scripts/package.mjs [--pack-destination EXISTING_DIRECTORY]')
  }
  console.log(JSON.stringify(packPackage({ destination: args[1] }), null, 2))
}
