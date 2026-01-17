import { describe, it, expect, vi, afterEach } from 'vitest'
import { fetcher } from './fetcher'

// TODO: Re-enable after edit-persistence spec implementation
describe.skip('fetcher', () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    globalThis.fetch = originalFetch
    vi.unstubAllGlobals()
  })

  it('prefixes backend base URL', async () => {
    const getBackendUrl = vi.fn().mockResolvedValue('http://127.0.0.1:1234')
    ;(window as any).api = { getBackendUrl }

    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) })
    vi.stubGlobal('fetch', fetchSpy)

    await fetcher({ url: '/api/projects/list', method: 'GET' })

    expect(fetchSpy).toHaveBeenCalledWith(
      'http://127.0.0.1:1234/api/projects/list',
      expect.objectContaining({ method: 'GET' })
    )
  })

  it('throws when backend URL is unavailable', async () => {
    const getBackendUrl = vi.fn().mockResolvedValue(null)
    ;(window as any).api = { getBackendUrl }

    await expect(fetcher({ url: '/api/projects/list' })).rejects.toThrow('Backend not available')
  })
})
