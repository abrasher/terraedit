import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { installMockWindowApi } from '../../../src/test/utils/mockElectronApi'
import { mockFetch } from '../../../src/test/utils/mockFetch'
import { loadTile, getTileURL } from '../../../src/renderer/src/lib/tile-loader'

describe('tile-loader', () => {
  let cleanupApi: () => void

  beforeEach(() => {
    cleanupApi = installMockWindowApi()
  })

  afterEach(() => {
    cleanupApi()
  })

  describe('getTileURL', () => {
    it('constructs correct tile URL without edit version', async () => {
      const url = await getTileURL({
        z: 10,
        x: 256,
        y: 256,
        projectId: 'proj123',
      })

      expect(url).toBe('http://localhost:54321/tiles/10/256/256?p=proj123')
    })

    it('constructs correct tile URL with edit version', async () => {
      const url = await getTileURL({
        z: 10,
        x: 256,
        y: 256,
        projectId: 'proj123',
        editVersion: 5,
      })

      expect(url).toBe('http://localhost:54321/tiles/10/256/256?p=proj123&v=5')
    })

    it('throws error when backend URL is not available', async () => {
      const cleanup = installMockWindowApi({
        getBackendUrl: async () => null as any,
      })

      await expect(
        getTileURL({
          z: 10,
          x: 256,
          y: 256,
          projectId: 'proj123',
        })
      ).rejects.toThrow('Backend not available')

      cleanup()
    })
  })

  describe('loadTile', () => {
    it('loads tile data from backend', async () => {
      const mockData = new Float32Array(256 * 256)
      mockData[0] = 123.45
      mockData[65_535] = 678.9

      const restore = mockFetch(async () => {
        return new Response(mockData.buffer)
      })

      const tile = await loadTile({
        z: 10,
        x: 256,
        y: 256,
        projectId: 'proj123',
      })

      expect(tile).toBeInstanceOf(Float32Array)
      expect(tile.length).toBe(256 * 256)
      expect(tile[0]).toBeCloseTo(123.45, 4)
      expect(tile[65_535]).toBeCloseTo(678.9, 4)

      const calls = restore.calls
      expect(calls).toHaveLength(1)
      expect(calls[0]?.input).toBe('http://localhost:54321/tiles/10/256/256?p=proj123')

      restore()
    })

    it('includes edit version in tile URL', async () => {
      const mockData = new Float32Array(256 * 256)

      const restore = mockFetch(async () => {
        return new Response(mockData.buffer)
      })

      await loadTile({
        z: 10,
        x: 256,
        y: 256,
        projectId: 'proj123',
        editVersion: 5,
      })

      const calls = restore.calls
      expect(calls[0]?.input).toBe('http://localhost:54321/tiles/10/256/256?p=proj123&v=5')

      restore()
    })

    it('throws error on failed fetch', async () => {
      const restore = mockFetch(async () => {
        return new Response('Not Found', { status: 404, statusText: 'Not Found' })
      })

      await expect(
        loadTile({
          z: 10,
          x: 256,
          y: 256,
          projectId: 'proj123',
        })
      ).rejects.toThrow('Tile load failed: 404 Not Found')

      restore()
    })

    it('throws error when backend URL is not available', async () => {
      const cleanup = installMockWindowApi({
        getBackendUrl: async () => null as any,
      })

      await expect(
        loadTile({
          z: 10,
          x: 256,
          y: 256,
          projectId: 'proj123',
        })
      ).rejects.toThrow('Backend not available')

      cleanup()
    })

    it('throws error on non-OK response', async () => {
      const restore = mockFetch(async () => {
        return new Response('Internal Server Error', {
          status: 500,
          statusText: 'Internal Server Error',
        })
      })

      await expect(
        loadTile({
          z: 10,
          x: 256,
          y: 256,
          projectId: 'proj123',
        })
      ).rejects.toThrow('Tile load failed: 500 Internal Server Error')

      restore()
    })
  })
})
