/**
 * Tests for SyncQueue
 *
 * Per edit-undo-redo spec (realigned), tests cover:
 * - Coalescing rules for feature sync, remove, layer order, and rename
 * - Serial execution of operations
 * - Backend payloads derived from OL features at execution time (not enqueue time)
 * - clear() cancels pending operations
 * - 404 on remove treated as success
 * - Guard against empty layer order when features exist
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { SyncQueue } from './SyncQueue'
import type { UndoStore } from './types'
import type { Feature } from 'ol'
import type { Geometry } from 'ol/geom'
import type VectorSource from 'ol/source/Vector'
import { HttpError } from '@renderer/lib/api/fetcher'

const upsertEdit = vi.fn()
const removeEdit = vi.fn()
const setLayerOrder = vi.fn()
const renameLayer = vi.fn()

vi.mock('@renderer/lib/api/generated', () => ({
  upsertEdit: (...args: unknown[]) => upsertEdit(...args),
  removeEdit: (...args: unknown[]) => removeEdit(...args),
  setLayerOrder: (...args: unknown[]) => setLayerOrder(...args),
  renameLayer: (...args: unknown[]) => renameLayer(...args),
}))

// Mock store - now only contains UI layer state methods
function createMockStore(): UndoStore & { layers: { id: string }[] } {
  const store = {
    layers: [] as { id: string }[],
    addLayer: vi.fn(),
    removeLayer: vi.fn(),
    insertLayer: vi.fn(),
    setLayerOrder: vi.fn(),
    renameLayer: vi.fn(),
    updateLayerEnabled: vi.fn(),
    getLayerName: vi.fn(),
    getLayerIndex: vi.fn(),
    getLayerType: vi.fn(),
    getLayerOrder: vi.fn(() => store.layers.map((l) => l.id)),
    setEditVersion: vi.fn(),
  }
  return store
}

// Mock vector source with feature storage
function createMockVectorSource(): VectorSource<Feature<Geometry>> & {
  _features: Map<string, Feature<Geometry>>
} {
  const features = new Map<string, Feature<Geometry>>()

  return {
    _features: features,
    getFeatureById: vi.fn((id: string) => features.get(id) ?? null),
    getFeatures: vi.fn(() => Array.from(features.values())),
    addFeature: vi.fn((f: Feature<Geometry>) => {
      const id = f.getId() as string
      if (id) features.set(id, f)
    }),
    removeFeature: vi.fn((f: Feature<Geometry>) => {
      const id = f.getId() as string
      if (id) features.delete(id)
    }),
  } as unknown as VectorSource<Feature<Geometry>> & {
    _features: Map<string, Feature<Geometry>>
  }
}

// Create a mock OL feature with all required properties for serialization
function createMockBermFeature(id: string): Feature<Geometry> {
  const props: Record<string, unknown> = {
    id,
    type: 'berm',
    enabled: true,
    createdAt: Date.now(),
    elevations: [100, 200],
    topWidth: 5,
    leftSlope: 2,
    rightSlope: 2,
  }

  const geom = {
    getType: () => 'LineString',
    getCoordinates: () => [
      [0, 0],
      [1, 1],
    ],
    clone: vi.fn(function () {
      return geom
    }),
  }

  return {
    getId: () => id,
    get: (key: string) => props[key],
    set: (key: string, value: unknown) => {
      props[key] = value
    },
    getGeometry: () => geom,
    setGeometry: vi.fn(),
  } as unknown as Feature<Geometry>
}

// Mock GeoJSON format for editFeatureFromOlFeature
vi.mock('ol/format/GeoJSON', () => {
  return {
    default: class MockGeoJSON {
      writeGeometryObject() {
        return {
          type: 'LineString',
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        }
      }
      readGeometry() {
        return {
          getType: () => 'LineString',
          getCoordinates: () => [
            [0, 0],
            [1, 1],
          ],
        }
      }
    },
  }
})

describe('SyncQueue', () => {
  let syncQueue: SyncQueue
  let store: UndoStore & { layers: { id: string }[] }
  let vectorSource: VectorSource<Feature<Geometry>> & {
    _features: Map<string, Feature<Geometry>>
  }

  beforeEach(() => {
    vi.clearAllMocks()

    store = createMockStore()
    vectorSource = createMockVectorSource()
    syncQueue = new SyncQueue(store, vectorSource)

    // Default mock responses
    const response = {
      data: {
        editVersion: 1,
        features: [],
        layerNames: {},
        layerOrder: [],
      },
      status: 200,
    }
    upsertEdit.mockResolvedValue(response)
    removeEdit.mockResolvedValue(response)
    setLayerOrder.mockResolvedValue(response)
    renameLayer.mockResolvedValue(response)
  })

  afterEach(() => {
    syncQueue.clear()
  })

  describe('enqueueFeatureSync', () => {
    it('should sync feature by reading from OL at execution time', async () => {
      const feature = createMockBermFeature('f1')
      vectorSource._features.set('f1', feature)
      ;(vectorSource.getFeatureById as ReturnType<typeof vi.fn>).mockReturnValue(feature)
      ;(store.getLayerName as ReturnType<typeof vi.fn>).mockReturnValue('Test Layer')

      syncQueue.enqueueFeatureSync('f1')
      await syncQueue.flush()

      expect(upsertEdit).toHaveBeenCalledTimes(1)
      // Verify payload was derived from OL feature
      const payload = upsertEdit.mock.calls.at(0)?.[0]
      if (!payload) throw new Error('Missing upsert payload')
      expect(payload.feature.properties.id).toBe('f1')
      expect(payload.feature.properties.type).toBe('berm')
      expect(store.setEditVersion).toHaveBeenCalledWith(1)
    })

    it('should coalesce multiple syncs for same feature', async () => {
      const feature = createMockBermFeature('f1')
      vectorSource._features.set('f1', feature)
      ;(vectorSource.getFeatureById as ReturnType<typeof vi.fn>).mockReturnValue(feature)
      ;(store.getLayerName as ReturnType<typeof vi.fn>).mockReturnValue('Test Layer')

      syncQueue.enqueueFeatureSync('f1')
      syncQueue.enqueueFeatureSync('f1')
      syncQueue.enqueueFeatureSync('f1')

      await syncQueue.flush()

      expect(upsertEdit).toHaveBeenCalledTimes(1)
    })

    it('should use OL feature state at execution time (not enqueue time)', async () => {
      const feature = createMockBermFeature('f1')
      vectorSource._features.set('f1', feature)
      ;(vectorSource.getFeatureById as ReturnType<typeof vi.fn>).mockReturnValue(feature)
      ;(store.getLayerName as ReturnType<typeof vi.fn>).mockReturnValue('Test Layer')

      syncQueue.enqueueFeatureSync('f1')

      // Modify feature after enqueue but before flush
      feature.set('elevations', [300, 400])

      await syncQueue.flush()

      // Payload should contain modified elevations
      const payload = upsertEdit.mock.calls.at(0)?.[0]
      if (!payload) throw new Error('Missing upsert payload')
      expect(payload.feature.properties.elevations).toEqual([300, 400])
    })

    it('should replace pending remove with sync', async () => {
      const feature = createMockBermFeature('f1')
      vectorSource._features.set('f1', feature)
      ;(vectorSource.getFeatureById as ReturnType<typeof vi.fn>).mockReturnValue(feature)
      ;(store.getLayerName as ReturnType<typeof vi.fn>).mockReturnValue('Test Layer')

      syncQueue.enqueueRemove('f1')
      syncQueue.enqueueFeatureSync('f1')

      await syncQueue.flush()

      expect(removeEdit).not.toHaveBeenCalled()
      expect(upsertEdit).toHaveBeenCalledTimes(1)
    })

    it('should skip sync if OL feature not found', async () => {
      const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      ;(vectorSource.getFeatureById as ReturnType<typeof vi.fn>).mockReturnValue(null)

      syncQueue.enqueueFeatureSync('nonexistent')
      await syncQueue.flush()

      expect(upsertEdit).not.toHaveBeenCalled()
      expect(consoleSpy).toHaveBeenCalledWith(
        '[SyncQueue] OL feature not found for sync:',
        'nonexistent'
      )
      consoleSpy.mockRestore()
    })
  })

  describe('enqueueRemove', () => {
    it('should queue a remove operation', async () => {
      syncQueue.enqueueRemove('f1')
      await syncQueue.flush()

      expect(removeEdit).toHaveBeenCalledWith({ editId: 'f1' })
      expect(store.setEditVersion).toHaveBeenCalledWith(1)
    })

    it('should replace pending sync with remove', async () => {
      const feature = createMockBermFeature('f1')
      vectorSource._features.set('f1', feature)
      ;(vectorSource.getFeatureById as ReturnType<typeof vi.fn>).mockReturnValue(feature)

      syncQueue.enqueueFeatureSync('f1')
      syncQueue.enqueueRemove('f1')

      await syncQueue.flush()

      expect(upsertEdit).not.toHaveBeenCalled()
      expect(removeEdit).toHaveBeenCalledTimes(1)
    })

    it('should treat 404 on remove as success', async () => {
      const error = new HttpError('Not Found', 404)
      removeEdit.mockRejectedValueOnce(error)

      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {})

      syncQueue.enqueueRemove('f1')
      await syncQueue.flush()

      expect(consoleSpy).toHaveBeenCalledWith('[SyncQueue] Feature already removed (404):', 'f1')
      consoleSpy.mockRestore()
    })
  })

  describe('enqueueLayerOrder', () => {
    it('should queue a layer order update', async () => {
      store.layers = [{ id: 'f1' }, { id: 'f2' }]

      syncQueue.enqueueLayerOrder()
      await syncQueue.flush()

      expect(setLayerOrder).toHaveBeenCalledWith({ layerIds: ['f1', 'f2'] })
    })

    it('should coalesce multiple layer order updates', async () => {
      store.layers = [{ id: 'f1' }, { id: 'f2' }]

      syncQueue.enqueueLayerOrder()
      syncQueue.enqueueLayerOrder()
      syncQueue.enqueueLayerOrder()

      await syncQueue.flush()

      expect(setLayerOrder).toHaveBeenCalledTimes(1)
    })

    it('should use layer order at execution time, not enqueue time', async () => {
      store.layers = [{ id: 'f1' }, { id: 'f2' }]

      syncQueue.enqueueLayerOrder()

      // Change the order before flush
      store.layers = [{ id: 'f2' }, { id: 'f1' }]

      await syncQueue.flush()

      // Should use the order at execution time
      expect(setLayerOrder).toHaveBeenCalledWith({ layerIds: ['f2', 'f1'] })
    })

    it('should skip layer order update if empty but features exist in vectorSource', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

      store.layers = [] // Empty layers
      // But vectorSource has a feature
      const feature = createMockBermFeature('f1')
      ;(vectorSource.getFeatures as ReturnType<typeof vi.fn>).mockReturnValue([feature])

      syncQueue.enqueueLayerOrder()
      await syncQueue.flush()

      expect(setLayerOrder).not.toHaveBeenCalled()
      expect(consoleSpy).toHaveBeenCalled()
      consoleSpy.mockRestore()
    })
  })

  describe('enqueueRename', () => {
    it('should queue a rename operation', async () => {
      syncQueue.enqueueRename('f1', 'New Name')
      await syncQueue.flush()

      expect(renameLayer).toHaveBeenCalledWith({ editId: 'f1', name: 'New Name' })
    })

    it('should coalesce multiple renames to latest name', async () => {
      syncQueue.enqueueRename('f1', 'Name 1')
      syncQueue.enqueueRename('f1', 'Name 2')
      syncQueue.enqueueRename('f1', 'Final Name')

      await syncQueue.flush()

      expect(renameLayer).toHaveBeenCalledTimes(1)
      expect(renameLayer).toHaveBeenCalledWith({ editId: 'f1', name: 'Final Name' })
    })
  })

  describe('clear', () => {
    it('should cancel all pending operations', async () => {
      syncQueue.enqueueFeatureSync('f1')
      syncQueue.enqueueRemove('f2')
      syncQueue.enqueueLayerOrder()

      syncQueue.clear()

      expect(syncQueue.hasPending).toBe(false)
      expect(syncQueue.pendingCount).toBe(0)

      await syncQueue.flush() // Should do nothing

      expect(upsertEdit).not.toHaveBeenCalled()
      expect(removeEdit).not.toHaveBeenCalled()
      expect(setLayerOrder).not.toHaveBeenCalled()
    })
  })

  describe('serial execution', () => {
    it('should execute operations in order', async () => {
      const executionOrder: string[] = []

      upsertEdit.mockImplementation(async () => {
        executionOrder.push('upsert')
        return {
          data: {
            editVersion: 1,
            features: [],
            layerNames: {},
            layerOrder: [],
          },
          status: 200,
        }
      })
      removeEdit.mockImplementation(async () => {
        executionOrder.push('remove')
        return {
          data: {
            editVersion: 2,
            features: [],
            layerNames: {},
            layerOrder: [],
          },
          status: 200,
        }
      })

      const feature = createMockBermFeature('f1')
      vectorSource._features.set('f1', feature)
      ;(vectorSource.getFeatureById as ReturnType<typeof vi.fn>).mockReturnValue(feature)
      ;(store.getLayerName as ReturnType<typeof vi.fn>).mockReturnValue('Test')

      syncQueue.enqueueFeatureSync('f1')
      syncQueue.enqueueRemove('f2')

      await syncQueue.flush()

      expect(executionOrder).toEqual(['upsert', 'remove'])
    })
  })

  describe('version listener', () => {
    it('should call version listener on successful operations', async () => {
      const listener = vi.fn()
      syncQueue.setVersionListener(listener)

      removeEdit.mockResolvedValue({
        data: {
          editVersion: 42,
          features: [],
          layerNames: {},
          layerOrder: [],
        },
        status: 200,
      })

      syncQueue.enqueueRemove('f1')
      await syncQueue.flush()

      expect(listener).toHaveBeenCalledWith(42)
    })
  })

  describe('error handling', () => {
    it('should continue processing after error', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

      removeEdit.mockRejectedValueOnce(new Error('Network error'))
      setLayerOrder.mockResolvedValue({
        data: {
          editVersion: 1,
          features: [],
          layerNames: {},
          layerOrder: [],
        },
        status: 200,
      })

      store.layers = [{ id: 'f1' }]
      ;(vectorSource.getFeatures as ReturnType<typeof vi.fn>).mockReturnValue([])

      syncQueue.enqueueRemove('f1')
      syncQueue.enqueueLayerOrder()

      await syncQueue.flush()

      // Should have attempted both operations
      expect(removeEdit).toHaveBeenCalled()
      expect(setLayerOrder).toHaveBeenCalled()

      consoleSpy.mockRestore()
    })
  })
})
