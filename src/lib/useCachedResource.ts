import { useEffect, useRef, useState } from 'react'
import type { SessionCache } from './sessionCache'

export type CachedResourceState<T> = {
  data: T | null
  /** The key `data` was loaded for. Compare with the current key before acting on it. */
  dataKey: string | null
  /** True only when nothing is cached for the key yet: show a skeleton. */
  loading: boolean
  /** True while cached data is on screen and a newer copy is loading. */
  revalidating: boolean
  error: string
}

function stateFromCache<T>(key: string | null, cache: SessionCache): CachedResourceState<T> {
  const cached = key ? cache.get<T>(key) : null
  return cached
    ? { data: cached.value, dataKey: key, loading: false, revalidating: !cached.fresh, error: '' }
    : { data: null, dataKey: null, loading: true, revalidating: false, error: '' }
}

/**
 * Stale-while-revalidate loading for page data.
 *
 * - With a cached entry for `key`, it renders on the first paint; stale entries
 *   are then refreshed in the background.
 * - Without one, `loading` is true until the fetch finishes.
 * - `key === null` waits (for example, until the signed-in user is known).
 *
 * The key must change whenever any input to `fetcher` changes.
 */
export function useCachedResource<T>(
  key: string | null,
  fetcher: (signal: AbortSignal) => Promise<T>,
  cache: SessionCache,
): CachedResourceState<T> {
  const [state, setState] = useState<CachedResourceState<T>>(() => stateFromCache<T>(key, cache))
  const fetcherRef = useRef(fetcher)

  useEffect(() => {
    fetcherRef.current = fetcher
  }, [fetcher])

  useEffect(() => {
    if (!key) return

    const cached = cache.get<T>(key)
    setState(stateFromCache<T>(key, cache))
    if (cached?.fresh) return

    const controller = new AbortController()
    fetcherRef.current(controller.signal)
      .then((value) => {
        if (controller.signal.aborted) return
        cache.set(key, value)
        setState({ data: value, dataKey: key, loading: false, revalidating: false, error: '' })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        const message = err instanceof Error ? err.message : 'Unable to load data.'
        // Keep showing cached data for this key if there is any.
        setState((current) => ({
          ...current,
          data: current.dataKey === key ? current.data : null,
          dataKey: current.dataKey === key ? key : null,
          loading: false,
          revalidating: false,
          error: message,
        }))
      })

    return () => controller.abort()
  }, [key, cache])

  return state
}
