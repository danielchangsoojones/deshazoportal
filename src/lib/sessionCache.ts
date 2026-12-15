/**
 * Small persistent cache for page data, kept in sessionStorage so a refresh or a
 * revisit in the same tab can paint immediately while fresh data loads
 * ("stale-while-revalidate"). sessionStorage is per tab and is cleared when the
 * tab closes. Callers put the user id in every key, and the auth listener in
 * supabase.ts clears the cache on sign-out.
 *
 * Kept free of runtime imports so it can be unit tested in plain Node.
 */

export type CacheStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>

export type CacheEntry<T> = {
  value: T
  savedAt: number
  /** True while the entry is younger than freshMs: no need to refetch. */
  fresh: boolean
}

export type SessionCache = {
  get<T>(key: string): CacheEntry<T> | null
  set<T>(key: string, value: T): void
  clear(): void
}

type StoredEntry = {
  v: number
  savedAt: number
  value: unknown
}

export type SessionCacheOptions = {
  storage: CacheStorage | null
  namespace: string
  /** Bump to invalidate everything stored by an older build. */
  version: number
  /** Younger than this: serve without refetching. */
  freshMs: number
  /** Older than this: ignore entirely. Between freshMs and maxAgeMs: serve, then refetch. */
  maxAgeMs: number
  /** Oldest entries are evicted past this count. */
  maxEntries?: number
  now?: () => number
}

export function createSessionCache({
  storage,
  namespace,
  version,
  freshMs,
  maxAgeMs,
  maxEntries = 40,
  now = () => Date.now(),
}: SessionCacheOptions): SessionCache {
  const prefix = `${namespace}:`

  const ownKeys = () => {
    if (!storage) return []
    const keys: string[] = []
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index)
      if (key?.startsWith(prefix)) keys.push(key)
    }
    return keys
  }

  const read = (storageKey: string): StoredEntry | null => {
    try {
      const raw = storage?.getItem(storageKey)
      if (!raw) return null
      const parsed = JSON.parse(raw) as StoredEntry
      return parsed && typeof parsed.savedAt === 'number' ? parsed : null
    } catch {
      return null
    }
  }

  const evictOldest = () => {
    const entries = ownKeys()
      .map((key) => ({ key, savedAt: read(key)?.savedAt ?? 0 }))
      .sort((left, right) => left.savedAt - right.savedAt)
    while (entries.length > maxEntries) {
      const oldest = entries.shift()
      if (oldest) storage?.removeItem(oldest.key)
    }
  }

  return {
    get<T>(key: string) {
      const storageKey = prefix + key
      const entry = read(storageKey)
      if (!entry) return null
      const age = now() - entry.savedAt
      if (entry.v !== version || age < 0 || age > maxAgeMs) {
        storage?.removeItem(storageKey)
        return null
      }
      return { value: entry.value as T, savedAt: entry.savedAt, fresh: age <= freshMs }
    },

    set<T>(key: string, value: T) {
      if (!storage) return
      const entry: StoredEntry = { v: version, savedAt: now(), value }
      try {
        storage.setItem(prefix + key, JSON.stringify(entry))
      } catch {
        // Quota exceeded or storage disabled: drop our older entries and retry once.
        try {
          for (const ownKey of ownKeys()) storage.removeItem(ownKey)
          storage.setItem(prefix + key, JSON.stringify(entry))
        } catch {
          return
        }
      }
      evictOldest()
    },

    clear() {
      for (const key of ownKeys()) storage?.removeItem(key)
    },
  }
}

function getBrowserSessionStorage(): CacheStorage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null
  } catch {
    // Access can throw when storage is blocked (privacy settings, sandboxed frames).
    return null
  }
}

/** Shared cache for Open Risk Items and Asset Fleet responses. */
export const openRiskCache = createSessionCache({
  storage: getBrowserSessionStorage(),
  namespace: 'deshazo-open-risk',
  version: 1,
  freshMs: 2 * 60 * 1000,
  maxAgeMs: 30 * 60 * 1000,
})
