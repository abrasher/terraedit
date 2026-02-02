import { describe, expect, it, vi } from 'vitest'

import { fetchOkWithRetry } from '../../../src/renderer/src/lib/fetch-utils'
import { flushMicrotasks } from '../../../src/test/utils/flush'
import { mockFetch } from '../../../src/test/utils/mockFetch'

describe('fetchOkWithRetry', () => {
  it('returns first ok response', async () => {
    const restoreFetch = mockFetch(() => new Response(null, { status: 200 }))

    try {
      const res = await fetchOkWithRetry('http://example.test/ok', {
        attempts: 3,
        delayMs: 1,
        timeoutMs: 10,
      })
      expect(res.ok).toBe(true)
      expect(restoreFetch.calls).toHaveLength(1)
    } finally {
      restoreFetch()
    }
  })

  it('retries and throws after attempts', async () => {
    vi.useFakeTimers()
    const restoreFetch = mockFetch(
      () => new Response('no', { status: 503, statusText: 'Service Unavailable' })
    )

    try {
      const p = fetchOkWithRetry('http://example.test/retry', {
        attempts: 3,
        delayMs: 100,
        timeoutMs: 1000,
      })

      // Attach rejection handler immediately to avoid unhandled rejection noise.
      const assertion = expect(p).rejects.toThrow(
        'Failed to fetch http://example.test/retry after 3 attempts: HTTP 503 Service Unavailable'
      )

      // attempt 1 -> sleep
      await flushMicrotasks()
      await vi.advanceTimersByTimeAsync(100)

      // attempt 2 -> sleep
      await flushMicrotasks()
      await vi.advanceTimersByTimeAsync(100)

      // attempt 3 -> sleep
      await flushMicrotasks()
      await vi.advanceTimersByTimeAsync(100)

      await assertion
      expect(restoreFetch.calls).toHaveLength(3)
    } finally {
      restoreFetch()
      vi.useRealTimers()
    }
  })
})
