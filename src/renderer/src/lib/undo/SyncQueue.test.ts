/**
 * Tests for SyncQueue
 *
 * Per edit-undo-redo spec, tests cover:
 * - Coalescing rules for feature sync, remove, layer order, and rename
 * - Serial execution of operations
 * - Backend payloads derived at execution time (not enqueue time)
 * - clear() cancels pending operations
 * - 404 on remove treated as success
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { SyncQueue } from './SyncQueue'
import type { UndoStore } from './types'
import type { EditFeature } from '@renderer/lib/edits/types'
import type { Feature } from 'ol'
import type { Geometry } from 'ol/geom'
import type VectorSource from 'ol/source/Vector'

// Mock window.api
const mockApi = {
  upsertEdit: vi.fn(),
  removeEdit: vi.fn(),
  setLayerOrder: vi.fn(),
  renameLayer: vi.fn(),
}

vi.stubGlobal('window', {
  api: mockApi,
})

// Mock store
function createMockStore(): UndoStore & { layers: { id: string }[] } {
  return {
    layers: [],
    removeLayer: vi.fn(),
    insertLayer: vi.fn(),
    setLayerOrder: vi.fn(),
    renameLayer: vi.fn(),
    updateLayerEnabled: vi.fn(),
    getLayerName: vi.fn(),
    getLayerIndex: vi.fn(),
    upsertEdit: vi.fn(),
    getEditById: vi.fn(),
    updateEditGeometry: vi.fn(),
    setEditVersion: vi.fn(),
  }
}

// Mock vector source
function createMockVectorSource(): VectorSource<Feature<Geometry>> {
  const features = new Map<string, Feature<Geometry>>()

  return {
    getFeatureById: vi.fn((id: string) => features.get(id) ?? null),
    addFeature: vi.fn((f: Feature<Geometry>) => {
      const id = f.get('id') as string
      if (id) features.set(id, f)
    }),
    removeFeature: vi.fn((f: Feature<Geometry>) => {
      const id = f.get('id') as string
      if (id) features.delete(id)
    }),
  } as unknown as VectorSource<Feature<Geometry>>
}

// Create a mock feature with a proper geometry mock
function createMockFeature(id: string): Feature<Geometry> {
  const props: Record<string, unknown> = { id, type: 'berm', enabled: true }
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

describe('SyncQueue', () => {
  let syncQueue: SyncQueue
  let store: UndoStore & { layers: { id: string }[] }
  let vectorSource: VectorSource<Feature<Geometry>>

  beforeEach(() => {
    vi.clearAllMocks()

    store = createMockStore()
    vectorSource = createMockVectorSource()
    syncQueue = new SyncQueue(store, vectorSource)

    // Default mock responses
    mockApi.upsertEdit.mockResolvedValue({ edit_version: 1 })
    mockApi.removeEdit.mockResolvedValue({ edit_version: 1 })
    mockApi.setLayerOrder.mockResolvedValue({ edit_version: 1 })
    mockApi.renameLayer.mockResolvedValue({ edit_version: 1 })
  })

  afterEach(() => {
    syncQueue.clear()
  })

  describe('enqueueFeatureSync', () => {
    it('should queue a feature sync', async () => {
      const feature = createMockFeature('f1')
      const editFeature: EditFeature = {
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        },
        properties: {
          id: 'f1',
          type: 'berm',
          enabled: true,
          created_at: Date.now(),
          elevations: [],
          top_width: 5,
          left_slope: 2,
          right_slope: 2,
        },
      }

      ;(vectorSource.getFeatureById as ReturnType<typeof vi.fn>).mockReturnValue(feature)
      ;(store.getEditById as ReturnType<typeof vi.fn>).mockReturnValue(editFeature)
      ;(store.getLayerName as ReturnType<typeof vi.fn>).mockReturnValue('Test Layer')

      syncQueue.enqueueFeatureSync('f1')
      await syncQueue.flush()

      expect(mockApi.upsertEdit).toHaveBeenCalledTimes(1)
      expect(store.setEditVersion).toHaveBeenCalledWith(1)
    })

    it('should coalesce multiple syncs for same feature', async () => {
      const feature = createMockFeature('f1')
      const editFeature: EditFeature = {
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        },
        properties: {
          id: 'f1',
          type: 'berm',
          enabled: true,
          created_at: Date.now(),
          elevations: [],
          top_width: 5,
          left_slope: 2,
          right_slope: 2,
        },
      }

      ;(vectorSource.getFeatureById as ReturnType<typeof vi.fn>).mockReturnValue(feature)
      ;(store.getEditById as ReturnType<typeof vi.fn>).mockReturnValue(editFeature)
      ;(store.getLayerName as ReturnType<typeof vi.fn>).mockReturnValue('Test Layer')

      syncQueue.enqueueFeatureSync('f1')
      syncQueue.enqueueFeatureSync('f1')
      syncQueue.enqueueFeatureSync('f1')

      await syncQueue.flush()

      expect(mockApi.upsertEdit).toHaveBeenCalledTimes(1)
    })

    it('should replace pending remove with sync', async () => {
      const feature = createMockFeature('f1')
      const editFeature: EditFeature = {
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        },
        properties: {
          id: 'f1',
          type: 'berm',
          enabled: true,
          created_at: Date.now(),
          elevations: [],
          top_width: 5,
          left_slope: 2,
          right_slope: 2,
        },
      }

      ;(vectorSource.getFeatureById as ReturnType<typeof vi.fn>).mockReturnValue(feature)
      ;(store.getEditById as ReturnType<typeof vi.fn>).mockReturnValue(editFeature)
      ;(store.getLayerName as ReturnType<typeof vi.fn>).mockReturnValue('Test Layer')

      syncQueue.enqueueRemove('f1')
      syncQueue.enqueueFeatureSync('f1')

      await syncQueue.flush()

      expect(mockApi.removeEdit).not.toHaveBeenCalled()
      expect(mockApi.upsertEdit).toHaveBeenCalledTimes(1)
    })
  })

  describe('enqueueRemove', () => {
    it('should queue a remove operation', async () => {
      syncQueue.enqueueRemove('f1')
      await syncQueue.flush()

      expect(mockApi.removeEdit).toHaveBeenCalledWith('f1')
      expect(store.setEditVersion).toHaveBeenCalledWith(1)
    })

    it('should replace pending sync with remove', async () => {
      const feature = createMockFeature('f1')
      const editFeature: EditFeature = {
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        },
        properties: {
          id: 'f1',
          type: 'berm',
          enabled: true,
          created_at: Date.now(),
          elevations: [],
          top_width: 5,
          left_slope: 2,
          right_slope: 2,
        },
      }

      ;(vectorSource.getFeatureById as ReturnType<typeof vi.fn>).mockReturnValue(feature)
      ;(store.getEditById as ReturnType<typeof vi.fn>).mockReturnValue(editFeature)

      syncQueue.enqueueFeatureSync('f1')
      syncQueue.enqueueRemove('f1')

      await syncQueue.flush()

      expect(mockApi.upsertEdit).not.toHaveBeenCalled()
      expect(mockApi.removeEdit).toHaveBeenCalledTimes(1)
    })

    it('should treat 404 on remove as success', async () => {
      const error = new Error('404 Not Found')
      mockApi.removeEdit.mockRejectedValueOnce(error)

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

      expect(mockApi.setLayerOrder).toHaveBeenCalledWith(['f1', 'f2'])
    })

    it('should coalesce multiple layer order updates', async () => {
      store.layers = [{ id: 'f1' }, { id: 'f2' }]

      syncQueue.enqueueLayerOrder()
      syncQueue.enqueueLayerOrder()
      syncQueue.enqueueLayerOrder()

      await syncQueue.flush()

      expect(mockApi.setLayerOrder).toHaveBeenCalledTimes(1)
    })

    it('should use layer order at execution time, not enqueue time', async () => {
      store.layers = [{ id: 'f1' }, { id: 'f2' }]

      syncQueue.enqueueLayerOrder()

      // Change the order before flush
      store.layers = [{ id: 'f2' }, { id: 'f1' }]

      await syncQueue.flush()

      // Should use the order at execution time
      expect(mockApi.setLayerOrder).toHaveBeenCalledWith(['f2', 'f1'])
    })
  })

  describe('enqueueRename', () => {
    it('should queue a rename operation', async () => {
      syncQueue.enqueueRename('f1', 'New Name')
      await syncQueue.flush()

      expect(mockApi.renameLayer).toHaveBeenCalledWith('f1', 'New Name')
    })

    it('should coalesce multiple renames to latest name', async () => {
      syncQueue.enqueueRename('f1', 'Name 1')
      syncQueue.enqueueRename('f1', 'Name 2')
      syncQueue.enqueueRename('f1', 'Final Name')

      await syncQueue.flush()

      expect(mockApi.renameLayer).toHaveBeenCalledTimes(1)
      expect(mockApi.renameLayer).toHaveBeenCalledWith('f1', 'Final Name')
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

      expect(mockApi.upsertEdit).not.toHaveBeenCalled()
      expect(mockApi.removeEdit).not.toHaveBeenCalled()
      expect(mockApi.setLayerOrder).not.toHaveBeenCalled()
    })
  })

  describe('serial execution', () => {
    it('should execute operations in order', async () => {
      const executionOrder: string[] = []

      mockApi.upsertEdit.mockImplementation(async () => {
        executionOrder.push('upsert')
        return { edit_version: 1 }
      })
      mockApi.removeEdit.mockImplementation(async () => {
        executionOrder.push('remove')
        return { edit_version: 2 }
      })

      const feature = createMockFeature('f1')
      const editFeature: EditFeature = {
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        },
        properties: {
          id: 'f1',
          type: 'berm',
          enabled: true,
          created_at: Date.now(),
          elevations: [],
          top_width: 5,
          left_slope: 2,
          right_slope: 2,
        },
      }

      ;(vectorSource.getFeatureById as ReturnType<typeof vi.fn>).mockReturnValue(feature)
      ;(store.getEditById as ReturnType<typeof vi.fn>).mockReturnValue(editFeature)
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

      mockApi.removeEdit.mockResolvedValue({ edit_version: 42 })

      syncQueue.enqueueRemove('f1')
      await syncQueue.flush()

      expect(listener).toHaveBeenCalledWith(42)
    })
  })

  describe('error handling', () => {
    it('should continue processing after error', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

      mockApi.removeEdit.mockRejectedValueOnce(new Error('Network error'))
      mockApi.setLayerOrder.mockResolvedValue({ edit_version: 1 })

      store.layers = [{ id: 'f1' }]

      syncQueue.enqueueRemove('f1')
      syncQueue.enqueueLayerOrder()

      await syncQueue.flush()

      // Should have attempted both operations
      expect(mockApi.removeEdit).toHaveBeenCalled()
      expect(mockApi.setLayerOrder).toHaveBeenCalled()

      consoleSpy.mockRestore()
    })
  })
})
