import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { artifacts, manifest, root } from './build.mjs'
import { regularPath } from './files.mjs'

for (const [path, expected] of Object.entries(artifacts())) {
  assert.equal(readFileSync(regularPath(resolve(root, path)), 'utf8'), expected, `Stale build: ${path}; run npm run build`)
}
for (const directory of ['src', 'scripts', 'tests']) {
  for (const entry of readdirSync(resolve(root, directory))) {
    if (!/\.(?:js|mjs)$/.test(entry)) continue
    const result = spawnSync(process.execPath, ['--check', regularPath(resolve(root, directory, entry))], { encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
  }
}
assert.match(manifest.version, /^\d+\.\d+\.\d+$/)
assert.equal(manifest.name, '@zerger/dsh-session-new-tab')
assert.equal(manifest.license, 'MIT')
assert.equal(manifest.publishConfig.access, 'public')
assert.ok(readFileSync(regularPath(resolve(root, 'cordis.patch.yml')), 'utf8').includes(`name: '${manifest.name}'`))
assert.deepEqual(Object.keys(manifest.scripts).sort(), ['build', 'check', 'package', 'test'])
assert.equal(manifest.dsh.client.platform, 'web')
for (const lang of ['en', 'zh']) {
  const locale = JSON.parse(readFileSync(regularPath(resolve(root, `locale/${lang}.json`)), 'utf8'))
  assert.ok(locale.meta.title && locale.meta.description)
}
for (const path of ['README.md', 'LICENSE', 'cordis.patch.yml']) regularPath(resolve(root, path))
console.log(`${manifest.name}: syntax, built artifacts and publication metadata checked`)
