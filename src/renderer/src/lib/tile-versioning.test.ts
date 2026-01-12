import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  makeTileLoader,
  invalidateTileSourceForEditVersion,
  makeTileSourceKey,
  enableTileVersioningDebug,
} from './tile-versioning'

describe('tile-versioning', () => {
  beforeEach(() => {
    enableTileVersioningDebug(false)
  })

  describe('makeTileLoader', () => {
    it('uses the current editVersion at load time (not factory creation time)', async () => {
      let currentVersion = 0
      const getEditVersion = vi.fn(() => currentVersion)

      const loader = makeTileLoader({
        serverZByOlZ: { 0: 0 },
        projectId: 'proj1',
        getEditVersion,
        loadTile: vi.fn(async ({ version }) => {
          expect(version).toBe(currentVersion)
          return new Float32Array([1, 2, 3, 4])
        }),
      })

      currentVersion = 5
      await loader(0, 0, 0)

      expect(getEditVersion).toHaveBeenCalled()

      currentVersion = 7
      await loader(0, 0, 0)

      expect(getEditVersion).toHaveBeenCalledTimes(2)
    })

    it('maps OpenLayers zoom to server zoom', async () => {
      const serverZByOlZ = { 0: 5, 1: 4, 2: 3 }

      const loader = makeTileLoader({
        serverZByOlZ,
        projectId: 'proj1',
        getEditVersion: () => 1,
        loadTile: vi.fn(async ({ z }) => {
          expect(z).toBe(3)
          return new Float32Array([1, 2, 3, 4])
        }),
      })

      await loader(2, 0, 0)
    })

    it('throws on invalid zoom level', async () => {
      const loader = makeTileLoader({
        serverZByOlZ: { 0: 5 },
        projectId: 'proj1',
        getEditVersion: () => 1,
        loadTile: vi.fn(),
      })

      await expect(loader(1, 0, 0)).rejects.toThrow('Invalid zoom level')
    })

    it('passes correct params to loadTile', async () => {
      const loadTile = vi.fn(async () => new Float32Array([1, 2, 3, 4]))

      const loader = makeTileLoader({
        serverZByOlZ: { 0: 5 },
        projectId: 'proj123',
        getEditVersion: () => 7,
        loadTile,
      })

      await loader(0, 10, 20)

      expect(loadTile).toHaveBeenCalledWith({
        z: 5,
        x: 10,
        y: 20,
        projectId: 'proj123',
        version: 7,
      })
    })
  })

  describe('invalidateTileSourceForEditVersion', () => {
    it('calls refresh when available', () => {
      const refresh = vi.fn()
      const source = { refresh }

      invalidateTileSourceForEditVersion(source, 'proj1:5')

      expect(refresh).toHaveBeenCalled()
    })

    it('calls changed when available', () => {
      const refresh = vi.fn()
      const changed = vi.fn()
      const source = { refresh, changed }

      invalidateTileSourceForEditVersion(source, 'proj1:5')

      expect(changed).toHaveBeenCalled()
    })

    it('handles null/undefined source gracefully', () => {
      expect(() => {
        invalidateTileSourceForEditVersion(null, 'proj1:5')
      }).not.toThrow()

      expect(() => {
        invalidateTileSourceForEditVersion(undefined, 'proj1:5')
      }).not.toThrow()
    })

    it('handles source with neither setKey nor refresh', () => {
      const source = {}

      expect(() => {
        invalidateTileSourceForEditVersion(source, 'proj1:5')
      }).not.toThrow()
    })
  })

  describe('makeTileSourceKey', () => {
    it('creates correct key format', () => {
      expect(makeTileSourceKey('proj1', 5)).toBe('proj1:5')
      expect(makeTileSourceKey('abc', 0)).toBe('abc:0')
    })
  })
})
