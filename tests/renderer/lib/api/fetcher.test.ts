import { describe, expect, it, vi } from 'vitest'

import { fetcher, HttpError } from '@/lib/api/fetcher'
import { installMockWindowApi } from '@/test/utils/mockElectronApi'
import { mockFetch, mockFetchOnceJson } from '@/test/utils/mockFetch'

describe('fetcher', () => {
  it('adds JSON content-type when body is string', async () => {
    const uninstallApi = installMockWindowApi({
      getBackendUrl: vi.fn().mockResolvedValue('http://localhost:12345'),
    })
    const restoreFetch = mockFetchOnceJson({ ok: true })

    try {
      await fetcher('/api/test', {
        method: 'POST',
        body: JSON.stringify({ a: 1 }),
      })

      expect(restoreFetch.calls).toHaveLength(1)
      const init = restoreFetch.calls[0]?.init
      expect(init?.body).toBeTypeOf('string')
      expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json')
    } finally {
      restoreFetch()
      uninstallApi()
    }
  })

  it('returns {data: undefined, status} for 204', async () => {
    const uninstallApi = installMockWindowApi()
    const restoreFetch = mockFetch(() => new Response(null, { status: 204 }))

    try {
      const res = await fetcher<{ data: unknown; status: number }>('/api/no-content')
      expect(res).toEqual({ data: undefined, status: 204 })
    } finally {
      restoreFetch()
      uninstallApi()
    }
  })

  it('throws HttpError for non-2xx w/json body', async () => {
    const uninstallApi = installMockWindowApi()
    const restoreFetch = mockFetch(
      () =>
        new Response(JSON.stringify({ message: 'nope', code: 'E_NOPE' }), {
          status: 400,
          statusText: 'Bad Request',
          headers: { 'content-type': 'application/json' },
        })
    )

    try {
      await expect(fetcher('/api/bad')).rejects.toMatchObject({
        name: 'HttpError',
        status: 400,
        message: 'nope',
        body: { message: 'nope', code: 'E_NOPE' },
      } satisfies Partial<HttpError>)
    } finally {
      restoreFetch()
      uninstallApi()
    }
  })

  it('throws HttpError for non-2xx w/text body', async () => {
    const uninstallApi = installMockWindowApi()
    const restoreFetch = mockFetch(
      () =>
        new Response('something went wrong', {
          status: 500,
          statusText: 'Server Error',
          headers: { 'content-type': 'text/plain' },
        })
    )

    try {
      await expect(fetcher('/api/oops')).rejects.toMatchObject({
        name: 'HttpError',
        status: 500,
        message: 'something went wrong',
        body: 'something went wrong',
      } satisfies Partial<HttpError>)
    } finally {
      restoreFetch()
      uninstallApi()
    }
  })

  it('throws when backend is unavailable', async () => {
    const uninstallApi = installMockWindowApi({
      getBackendUrl: vi.fn().mockResolvedValue(''),
    })

    try {
      await expect(fetcher('/api/test')).rejects.toThrow('Backend not available')
    } finally {
      uninstallApi()
    }
  })
})
