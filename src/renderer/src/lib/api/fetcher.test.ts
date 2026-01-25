import { describe, it, expect, vi, afterEach } from 'vitest'
import { fetcher, HttpError } from './fetcher'

describe('fetcher', () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    globalThis.fetch = originalFetch
    vi.unstubAllGlobals()
  })

  it('prefixes backend base URL', async () => {
    const getBackendUrl = vi.fn().mockResolvedValue('http://127.0.0.1:1234')
    ;(globalThis as any).api = { getBackendUrl }

    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) })
    vi.stubGlobal('fetch', fetchSpy)

    await fetcher('/api/projects/list', { method: 'GET' })

    expect(fetchSpy).toHaveBeenCalledWith(
      'http://127.0.0.1:1234/api/projects/list',
      expect.objectContaining({ method: 'GET' })
    )
  })

  it('adds JSON Content-Type header for JSON body', async () => {
    const getBackendUrl = vi.fn().mockResolvedValue('http://127.0.0.1:1234')
    ;(globalThis as any).api = { getBackendUrl }

    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) })
    vi.stubGlobal('fetch', fetchSpy)

    await fetcher('/api/projects/create', {
      method: 'POST',
      body: JSON.stringify({ name: 'test' }),
    })

    expect(fetchSpy).toHaveBeenCalledWith(
      'http://127.0.0.1:1234/api/projects/create',
      expect.objectContaining({
        method: 'POST',
        headers: expect.any(Headers),
      })
    )

    const headers = fetchSpy.mock.calls[0]?.[1]?.headers as Headers
    expect(headers.get('Content-Type')).toBe('application/json')
  })

  it('throws HttpError with status code on non-OK response', async () => {
    const getBackendUrl = vi.fn().mockResolvedValue('http://127.0.0.1:1234')
    ;(globalThis as any).api = { getBackendUrl }

    const fetchSpy = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
      statusText: 'Not Found',
      headers: new Headers({ 'content-type': 'text/plain' }),
      text: async () => 'Resource not found',
    })
    vi.stubGlobal('fetch', fetchSpy)

    await expect(fetcher('/api/projects/missing')).rejects.toThrow(HttpError)

    try {
      await fetcher('/api/projects/missing')
    } catch (error) {
      expect(error).toBeInstanceOf(HttpError)
      if (error instanceof HttpError) {
        expect(error.status).toBe(404)
        expect(error.body).toBe('Resource not found')
      }
    }
  })

  it('throws when backend URL is unavailable', async () => {
    const getBackendUrl = vi.fn().mockResolvedValue(null)
    ;(globalThis as any).api = { getBackendUrl }

    await expect(fetcher('/api/projects/list')).rejects.toThrow('Backend not available')
  })
})
