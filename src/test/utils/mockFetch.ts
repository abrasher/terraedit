import { vi } from 'vitest'

export type FetchCall = {
  input: RequestInfo | URL
  init?: RequestInit
}

export type FetchMockRestore = (() => void) & {
  calls: FetchCall[]
}

export function jsonResponse(
  data: unknown,
  init?: {
    status?: number
    headers?: HeadersInit
  }
): Response {
  const body = JSON.stringify(data)
  const headers = new Headers(init?.headers)
  if (!headers.has('content-type')) {
    headers.set('content-type', 'application/json')
  }
  return new Response(body, {
    status: init?.status ?? 200,
    headers,
  })
}

export function mockFetch(fn: (call: FetchCall) => Promise<Response> | Response): FetchMockRestore {
  const previous = globalThis.fetch
  const calls: FetchCall[] = []

  const fetchMock: typeof fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const call: FetchCall = init === undefined ? { input } : { input, init }
    calls.push(call)
    return await fn(call)
  }) as any

  ;(globalThis as any).fetch = fetchMock

  const restore = (() => {
    ;(globalThis as any).fetch = previous
  }) as FetchMockRestore

  restore.calls = calls

  return restore
}

export function mockFetchOnceJson(
  data: unknown,
  init?: {
    status?: number
  }
): FetchMockRestore {
  let used = false

  return mockFetch(() => {
    if (used) {
      throw new Error('fetch called more than once')
    }
    used = true
    return jsonResponse(data, init?.status === undefined ? undefined : { status: init.status })
  })
}
