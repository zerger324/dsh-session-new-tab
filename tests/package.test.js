import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { gunzipSync } from 'node:zlib'
import { packPackage } from '../scripts/package.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const expected = ['LICENSE', 'README.md', 'README.en.md', 'cordis.patch.yml', 'lib/client.js', 'lib/index.js',
  'locale/en.json', 'locale/zh.json', 'package.json'].sort()

function unpack(bytes) {
  const tar = gunzipSync(bytes)
  const files = new Map()
  for (let offset = 0; offset + 512 <= tar.length;) {
    const header = tar.subarray(offset, offset + 512)
    if (header.every(byte => byte === 0)) break
    const text = (start, length) => header.subarray(start, start + length).toString('utf8').replace(/\0.*$/s, '')
    const name = text(0, 100)
    const type = text(156, 1)
    const size = Number.parseInt(text(124, 12).trim(), 8)
    assert.ok(type === '0' || type === '', `Unexpected non-regular TAR member: ${name}`)
    assert.ok(name.startsWith('package/') && !name.split('/').includes('..'))
    assert.ok(Number.isFinite(size) && offset + 512 + size <= tar.length)
    assert.ok(!files.has(name.slice(8)), `Duplicate TAR entry: ${name}`)
    files.set(name.slice(8), tar.subarray(offset + 512, offset + 512 + size))
    offset += 512 + Math.ceil(size / 512) * 512
  }
  return files
}

test('real npm TGZ is deterministic, content-addressed by full SHA-256 and contains only runnable publication assets', async () => {
  const first = packPackage()
  const second = packPackage()
  assert.equal(first.sha256, second.sha256)
  assert.equal(first.archive, second.archive, 'Repeat pack must reuse identical output, never overwrite it')
  assert.equal(relative(root, first.archive).split(sep)[0], '.artifacts')
  const bytes = readFileSync(first.archive)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), first.sha256)
  assert.match(first.archiveName, /^zerger-dsh-session-new-tab-1\.0\.0-[a-f0-9]{64}\.tgz$/)
  const files = unpack(bytes)
  assert.deepEqual([...files.keys()].sort(), expected)
  assert.equal(first.fileCount, expected.length)
  const metadata = JSON.parse(files.get('package.json').toString())
  assert.equal(metadata.name, '@zerger/dsh-session-new-tab')
  assert.equal(metadata.version, '1.0.0')
  assert.equal(metadata.license, 'MIT')
  assert.equal(metadata.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(metadata.dsh.client.platform, 'web')
  assert.ok(metadata.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-context-menu'))
  assert.ok(metadata.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-renderer'))
  assert.equal(metadata.peerDependencies['@deepseek-ai/dsh-client-ui-primitives'], '^0.3.0-rc.1')
  assert.deepEqual(Object.keys(metadata.scripts).sort(), ['build', 'check', 'package', 'test'])
  for (const path of Object.values(metadata.exports)) {
    if (path.includes('*')) continue
    assert.ok(files.has(path.replace(/^\.\//, '')), `Missing export: ${path}`)
  }
  assert.ok(Object.values(metadata.peerDependencies).every(value => value === '^0.3.0-rc.1'))
  const host = await import(`data:text/javascript,${encodeURIComponent(files.get('lib/index.js').toString())}`)
  assert.deepEqual(Object.keys(host), ['apply'])
  assert.doesNotThrow(() => host.apply(new Proxy({}, { get() { throw new Error('Host must be no-op') } })))
  let loaded
  vm.runInNewContext(files.get('lib/client.js').toString(), {
    window: { __ModuleLoader__: { load(descriptor) { loaded = descriptor } } },
  })
  assert.equal(loaded.id, metadata.name)
  const materialized = loaded.factory((specifier) => {
    assert.equal(specifier, '@deepseek-ai/dsh-client-ui-primitives')
    return { IconRightUpOutlineRegular: () => null }
  })
  assert.deepEqual(Object.keys(materialized).sort(), ['apply', 'inject'])
  for (const locale of ['en', 'zh']) {
    const dictionary = JSON.parse(files.get(`locale/${locale}.json`).toString())
    assert.ok(dictionary.meta.title && dictionary.meta.description)
  }
})

test('pack rejects a missing/non-regular destination instead of redirecting output', () => {
  assert.throws(() => packPackage({ destination: resolve(root, 'package.json') }), /Expected regular directory/)
  assert.throws(() => packPackage({ destination: resolve(root, '.artifacts/nonexistent-destination') }), /ENOENT/)
})
