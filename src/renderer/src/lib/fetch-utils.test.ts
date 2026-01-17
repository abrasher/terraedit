import { afterEach, describe, expect, it, vi } from 'vitest'

import { fetchOkWithRetry } from './fetch-utils'

type ViTimers = typeof vi & {
  advanceTimersByTimeAsync?: (ms: number) => Promise<void>
  runAllTimersAsync?: () => Promise<void>
}

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
  vi.useRealTimers()
  vi.restoreAllMocks()
})

// TODO: Re-enable after edit-persistence spec implementation
describe.skip('fetchOkWithRetry', () => {
  it('retries on non-OK responses', async () => {
    const responses = [
      new Response('no', { status: 500, statusText: 'Nope' }),
      new Response('ok', { status: 200, statusText: 'OK' }),
    ]

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      void input
      const response = responses.shift()
      if (!response) throw new Error('No more responses')
      return response
    }) as any

    globalThis.fetch = fetchMock

    const response = await fetchOkWithRetry('https://example.com/metadata', {
      attempts: 5,
      delayMs: 0,
      timeoutMs: 1000,
    })

    expect(response.ok).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('times out using fake timers', async () => {
    vi.useFakeTimers()

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      void input
      const signal = init?.signal

      return new Promise<Response>((_resolve, reject) => {
        if (signal) {
          if (signal.aborted) {
            reject(new DOMException('Aborted', 'AbortError'))
            return
          }

          signal.addEventListener(
            'abort',
            () => {
              reject(new DOMException('Aborted', 'AbortError'))
            },
            { once: true }
          )
        }
      })
    }) as any

    globalThis.fetch = fetchMock

    const promise = fetchOkWithRetry('https://example.com/metadata', {
      attempts: 1,
      delayMs: 0,
      timeoutMs: 100,
    })

    const assertion = expect(promise).rejects.toThrow(
      'Failed to fetch https://example.com/metadata after 1 attempts'
    )

    const timers = vi as ViTimers
    if (timers.advanceTimersByTimeAsync) {
      await timers.advanceTimersByTimeAsync(100)
    } else {
      vi.advanceTimersByTime(100)
      await Promise.resolve()
    }

    if (timers.runAllTimersAsync) {
      await timers.runAllTimersAsync()
    } else {
      vi.runAllTimers()
      await Promise.resolve()
    }

    await assertion
  })

  it('stops after attempts', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      void input
      return new Response('no', { status: 500, statusText: 'Nope' })
    }) as any
    globalThis.fetch = fetchMock

    await expect(
      fetchOkWithRetry('https://example.com/metadata', {
        attempts: 3,
        delayMs: 0,
        timeoutMs: 1000,
      })
    ).rejects.toThrow('after 3 attempts')

    expect(fetchMock).toHaveBeenCalledTimes(3)
  })
})
