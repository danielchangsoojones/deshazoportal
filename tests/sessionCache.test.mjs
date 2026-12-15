import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'

async function importTypeScriptModule(sourcePath) {
  const source = await readFile(sourcePath, 'utf8')
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
    },
  })
  const tempDir = await mkdtemp(join(tmpdir(), 'deshazo-session-cache-'))
  const modulePath = join(tempDir, 'sessionCache.mjs')
  await writeFile(modulePath, transpiled.outputText)
  return import(pathToFileURL(modulePath).href)
}

const { createSessionCache, openRiskCache } = await importTypeScriptModule(new URL('../src/lib/sessionCache.ts', import.meta.url))

/** In-memory Storage with the same key()/length surface as window.sessionStorage. */
function createStorage({ failWrites = 0 } = {}) {
  const map = new Map()
  let writeFailuresLeft = failWrites
  return {
    map,
    get length() {
      return map.size
    },
    key: (index) => Array.from(map.keys())[index] ?? null,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => {
      if (writeFailuresLeft > 0) {
        writeFailuresLeft -= 1
        throw new Error('QuotaExceededError')
      }
      map.set(key, String(value))
    },
    removeItem: (key) => {
      map.delete(key)
    },
  }
}

function createClock(start = 1_000_000) {
  let time = start
  return {
    now: () => time,
    advance: (ms) => {
      time += ms
    },
  }
}

const baseOptions = { namespace: 'test', version: 1, freshMs: 1000, maxAgeMs: 10_000 }

test('serves fresh entries, then stale entries, then nothing past the max age', () => {
  const clock = createClock()
  const cache = createSessionCache({ ...baseOptions, storage: createStorage(), now: clock.now })

  cache.set('page', { units: [1, 2] })
  assert.deepEqual(cache.get('page'), { value: { units: [1, 2] }, savedAt: 1_000_000, fresh: true })

  clock.advance(1001)
  assert.equal(cache.get('page').fresh, false)
  assert.deepEqual(cache.get('page').value, { units: [1, 2] })

  clock.advance(10_000)
  assert.equal(cache.get('page'), null)
})

test('drops expired entries from storage when read', () => {
  const clock = createClock()
  const storage = createStorage()
  const cache = createSessionCache({ ...baseOptions, storage, now: clock.now })
  cache.set('page', 1)
  clock.advance(20_000)
  cache.get('page')
  assert.equal(storage.map.size, 0)
})

test('ignores entries written by an older cache version', () => {
  const storage = createStorage()
  createSessionCache({ ...baseOptions, storage, version: 1 }).set('page', 'old build')
  assert.equal(createSessionCache({ ...baseOptions, storage, version: 2 }).get('page'), null)
})

test('ignores corrupt entries and entries dated in the future', () => {
  const clock = createClock()
  const storage = createStorage()
  const cache = createSessionCache({ ...baseOptions, storage, now: clock.now })

  storage.setItem('test:corrupt', '{not json')
  assert.equal(cache.get('corrupt'), null)

  storage.setItem('test:future', JSON.stringify({ v: 1, savedAt: clock.now() + 60_000, value: 1 }))
  assert.equal(cache.get('future'), null)
})

test('clear() removes only its own namespace', () => {
  const storage = createStorage()
  const cache = createSessionCache({ ...baseOptions, storage })
  cache.set('a', 1)
  cache.set('b', 2)
  storage.setItem('other-app:a', 'keep me')

  cache.clear()
  assert.equal(cache.get('a'), null)
  assert.equal(cache.get('b'), null)
  assert.equal(storage.getItem('other-app:a'), 'keep me')
})

test('evicts the oldest entries past maxEntries', () => {
  const clock = createClock()
  const storage = createStorage()
  const cache = createSessionCache({ ...baseOptions, storage, now: clock.now, maxEntries: 2 })

  cache.set('first', 1)
  clock.advance(10)
  cache.set('second', 2)
  clock.advance(10)
  cache.set('third', 3)

  assert.equal(cache.get('first'), null)
  assert.equal(cache.get('second').value, 2)
  assert.equal(cache.get('third').value, 3)
})

test('recovers from a full storage quota by clearing its own entries once', () => {
  const storage = createStorage()
  const cache = createSessionCache({ ...baseOptions, storage })
  cache.set('old', 'stale')

  const failing = createStorage({ failWrites: 1 })
  failing.map.set('test:old', storage.map.get('test:old'))
  failing.map.set('other-app:x', 'keep me')
  const failingCache = createSessionCache({ ...baseOptions, storage: failing })

  failingCache.set('new', 'value')
  assert.equal(failingCache.get('new').value, 'value')
  assert.equal(failingCache.get('old'), null)
  assert.equal(failing.getItem('other-app:x'), 'keep me')
})

test('never throws when storage keeps failing or is unavailable', () => {
  const alwaysFull = createSessionCache({ ...baseOptions, storage: createStorage({ failWrites: 99 }) })
  assert.doesNotThrow(() => alwaysFull.set('page', 1))
  assert.equal(alwaysFull.get('page'), null)

  const noStorage = createSessionCache({ ...baseOptions, storage: null })
  assert.doesNotThrow(() => noStorage.set('page', 1))
  assert.equal(noStorage.get('page'), null)
  assert.doesNotThrow(() => noStorage.clear())
})

test('the shared cache is inert outside a browser', () => {
  assert.doesNotThrow(() => openRiskCache.set('page', 1))
  assert.equal(openRiskCache.get('page'), null)
})
