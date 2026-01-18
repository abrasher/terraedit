/**
 * Integration tests for the undo/redo system.
 *
 * Per edit-undo-redo spec (lines 589-595):
 * - Geometry undo → backend receives correct geometry
 * - Feature create undo → backend receives remove call
 * - Feature delete undo → backend receives upsert + correct layer order
 * - Reorder undo → backend receives previous order
 * - Rapid undo/redo sequences don't corrupt state
 * - Undo after backend sync failure still updates UI
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { UndoManager } from './UndoManager'
import { SyncQueue } from './SyncQueue'
import type { UndoStore, UndoContext } from './types'
import type { EditFeature } from '@renderer/lib/edits/types'
import type { Feature } from 'ol'
import type { Geometry } from 'ol/geom'
import type VectorSource from 'ol/source/Vector'
import {
  geometryOperation,
  featureCreateOperation,
  featureDeleteOperation,
  reorderOperation,
} from './operations'

// Mock window.api
const mockApi = {
  upsertEdit: vi.fn(),
  removeEdit: vi.fn(),
  setLayerOrder: vi.fn(),
  renameLayer: vi.fn(),
}

vi.stubGlobal('window', { api: mockApi })

// Create mock feature with proper geometry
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
    set: vi.fn((key: string, value: unknown) => {
      props[key] = value
    }),
    getGeometry: () => geom,
    setGeometry: vi.fn(),
  } as unknown as Feature<Geometry>
}

// Create mock geometry
function createMockGeometry(coords: number[][]): Geometry {
  return {
    getType: () => 'LineString',
    getCoordinates: () => coords,
    clone: vi.fn(function () {
      return createMockGeometry(coords)
    }),
  } as unknown as Geometry
}

// Create mock vector source
function createMockVectorSource(features: Map<string, Feature<Geometry>>) {
  return {
    getFeatureById: vi.fn((id: string) => features.get(id) ?? null),
    addFeature: vi.fn((f: Feature<Geometry>) => {
      const id = (f.getId?.() ?? f.get?.('id')) as string
      if (id) features.set(id, f)
    }),
    removeFeature: vi.fn((f: Feature<Geometry>) => {
      const id = (f.getId?.() ?? f.get?.('id')) as string
      if (id) features.delete(id)
    }),
  } as unknown as VectorSource<Feature<Geometry>>
}

// Create mock store with all required methods
function createMockStore(initialLayers: { id: string; name: string }[] = []): UndoStore & {
  layers: { id: string; name: string }[]
  editsById: Record<string, EditFeature>
} {
  const layers = [...initialLayers]
  const editsById: Record<string, EditFeature> = {}

  return {
    layers,
    editsById,
    removeLayer: vi.fn((id: string) => {
      const idx = layers.findIndex((l) => l.id === id)
      if (idx >= 0) layers.splice(idx, 1)
      delete editsById[id]
    }),
    insertLayer: vi.fn((id: string, name: string, index: number) => {
      layers.splice(index, 0, { id, name })
    }),
    setLayerOrder: vi.fn((ids: string[]) => {
      const newLayers = ids.map((id) => layers.find((l) => l.id === id)!).filter(Boolean)
      layers.length = 0
      layers.push(...newLayers)
    }),
    renameLayer: vi.fn((id: string, name: string) => {
      const layer = layers.find((l) => l.id === id)
      if (layer) layer.name = name
    }),
    updateLayerEnabled: vi.fn(),
    getLayerName: vi.fn((id: string) => layers.find((l) => l.id === id)?.name),
    getLayerIndex: vi.fn((id: string) => layers.findIndex((l) => l.id === id)),
    upsertEdit: vi.fn((feature: EditFeature) => {
      editsById[feature.properties.id!] = feature
    }),
    getEditById: vi.fn((id: string) => editsById[id]),
    updateEditGeometry: vi.fn(),
    setEditVersion: vi.fn(),
  }
}

describe('Integration: Undo/Redo with Backend Sync', () => {
  let undoManager: UndoManager
  let syncQueue: SyncQueue
  let store: ReturnType<typeof createMockStore>
  let features: Map<string, Feature<Geometry>>
  let vectorSource: VectorSource<Feature<Geometry>>

  beforeEach(() => {
    vi.clearAllMocks()

    features = new Map()
    vectorSource = createMockVectorSource(features)
    store = createMockStore()
    syncQueue = new SyncQueue(store, vectorSource)

    const ctx: UndoContext = { vectorSource, store }
    undoManager = new UndoManager(ctx, syncQueue)

    // Default mock responses
    mockApi.upsertEdit.mockResolvedValue({ edit_version: 1 })
    mockApi.removeEdit.mockResolvedValue({ edit_version: 1 })
    mockApi.setLayerOrder.mockResolvedValue({ edit_version: 1 })
    mockApi.renameLayer.mockResolvedValue({ edit_version: 1 })
  })

  afterEach(() => {
    syncQueue.clear()
  })

  describe('Geometry undo → backend receives correct geometry', () => {
    it('should sync previous geometry to backend after undo', async () => {
      const feature = createMockFeature('f1')
      features.set('f1', feature)

      const beforeGeom = createMockGeometry([
        [0, 0],
        [1, 1],
      ])
      const afterGeom = createMockGeometry([
        [0, 0],
        [2, 2],
      ])

      // Store the edit so SyncQueue can find it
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
      store.editsById['f1'] = editFeature
      ;(store.getLayerName as ReturnType<typeof vi.fn>).mockReturnValue('Test Layer')

      // Push geometry change operation
      const op = geometryOperation({
        featureId: 'f1',
        before: beforeGeom,
        after: afterGeom,
      })
      undoManager.push(op)

      // Undo the geometry change
      undoManager.undo()
      await syncQueue.flush()

      // Backend should receive upsert call
      expect(mockApi.upsertEdit).toHaveBeenCalledTimes(1)
    })
  })

  describe('Feature create undo → backend receives remove call', () => {
    it('should send remove to backend when undoing feature creation', async () => {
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

      // Simulate feature already created
      const feature = createMockFeature('f1')
      features.set('f1', feature)
      store.layers.push({ id: 'f1', name: 'Test Layer' })
      store.editsById['f1'] = editFeature

      // Push create operation
      const op = featureCreateOperation({
        feature: editFeature,
        layerName: 'Test Layer',
        insertIndex: 0,
      })
      undoManager.push(op)

      // Undo the creation
      undoManager.undo()
      await syncQueue.flush()

      // Backend should receive remove call
      expect(mockApi.removeEdit).toHaveBeenCalledWith('f1')
    })
  })

  describe('Feature delete undo → backend receives upsert + layer order', () => {
    it('should send upsert and layer order to backend when undoing deletion', async () => {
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

      // Push delete operation (feature was already deleted)
      const op = featureDeleteOperation({
        feature: editFeature,
        layerName: 'Test Layer',
        previousIndex: 0,
      })
      undoManager.push(op)

      // Mock that after undo, the feature is back in the source
      const feature = createMockFeature('f1')
      ;(vectorSource.getFeatureById as ReturnType<typeof vi.fn>).mockReturnValue(feature)
      ;(store.getEditById as ReturnType<typeof vi.fn>).mockReturnValue(editFeature)
      ;(store.getLayerName as ReturnType<typeof vi.fn>).mockReturnValue('Test Layer')

      // Undo the deletion (restores feature)
      undoManager.undo()
      await syncQueue.flush()

      // Backend should receive upsert and layer order
      expect(mockApi.upsertEdit).toHaveBeenCalled()
      expect(mockApi.setLayerOrder).toHaveBeenCalled()
    })
  })

  describe('Reorder undo → backend receives previous order', () => {
    it('should send previous layer order to backend when undoing reorder', async () => {
      store.layers = [
        { id: 'a', name: 'Layer A' },
        { id: 'b', name: 'Layer B' },
        { id: 'c', name: 'Layer C' },
      ]

      // Push reorder operation
      const op = reorderOperation({
        before: ['a', 'b', 'c'],
        after: ['c', 'b', 'a'],
      })
      undoManager.push(op)

      // Apply the reorder to store
      store.setLayerOrder(['c', 'b', 'a'])

      // Undo the reorder
      undoManager.undo()
      await syncQueue.flush()

      // Backend should receive the previous order
      expect(mockApi.setLayerOrder).toHaveBeenCalledWith(['a', 'b', 'c'])
    })
  })

  describe('Rapid undo/redo sequences', () => {
    it('should not corrupt state during rapid undo/redo', async () => {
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

      const feature = createMockFeature('f1')
      features.set('f1', feature)
      store.layers.push({ id: 'f1', name: 'Test' })
      store.editsById['f1'] = editFeature
      ;(store.getLayerName as ReturnType<typeof vi.fn>).mockReturnValue('Test')
      ;(store.getEditById as ReturnType<typeof vi.fn>).mockReturnValue(editFeature)

      // Push multiple operations
      const beforeGeom = createMockGeometry([
        [0, 0],
        [1, 1],
      ])
      const afterGeom1 = createMockGeometry([
        [0, 0],
        [2, 2],
      ])
      const afterGeom2 = createMockGeometry([
        [0, 0],
        [3, 3],
      ])

      undoManager.push(
        geometryOperation({ featureId: 'f1', before: beforeGeom, after: afterGeom1 })
      )
      undoManager.push(
        geometryOperation({ featureId: 'f1', before: afterGeom1, after: afterGeom2 })
      )

      expect(undoManager.undoDepth).toBe(2)
      expect(undoManager.redoDepth).toBe(0)

      // Rapid undo/redo
      undoManager.undo()
      undoManager.undo()
      undoManager.redo()
      undoManager.undo()

      // Should end up with 0 in undo stack, 2 in redo
      expect(undoManager.undoDepth).toBe(0)
      expect(undoManager.redoDepth).toBe(2)

      // Redo all
      undoManager.redo()
      undoManager.redo()

      expect(undoManager.undoDepth).toBe(2)
      expect(undoManager.redoDepth).toBe(0)

      // State should be consistent
      expect(undoManager.canUndo).toBe(true)
      expect(undoManager.canRedo).toBe(false)
    })

    it('should coalesce rapid syncs in the queue', async () => {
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

      const feature = createMockFeature('f1')
      features.set('f1', feature)
      store.editsById['f1'] = editFeature
      ;(store.getLayerName as ReturnType<typeof vi.fn>).mockReturnValue('Test')
      ;(store.getEditById as ReturnType<typeof vi.fn>).mockReturnValue(editFeature)

      // Multiple syncs for same feature
      syncQueue.enqueueFeatureSync('f1')
      syncQueue.enqueueFeatureSync('f1')
      syncQueue.enqueueFeatureSync('f1')

      await syncQueue.flush()

      // Should only call backend once due to coalescing
      expect(mockApi.upsertEdit).toHaveBeenCalledTimes(1)
    })
  })

  describe('Undo after backend sync failure', () => {
    it('should update UI even if backend sync fails', async () => {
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

      const feature = createMockFeature('f1')
      features.set('f1', feature)
      store.editsById['f1'] = editFeature
      ;(store.getLayerName as ReturnType<typeof vi.fn>).mockReturnValue('Test')
      ;(store.getEditById as ReturnType<typeof vi.fn>).mockReturnValue(editFeature)

      // Make backend fail
      mockApi.upsertEdit.mockRejectedValue(new Error('Network error'))

      const beforeGeom = createMockGeometry([
        [0, 0],
        [1, 1],
      ])
      const afterGeom = createMockGeometry([
        [0, 0],
        [2, 2],
      ])

      const op = geometryOperation({
        featureId: 'f1',
        before: beforeGeom,
        after: afterGeom,
      })
      undoManager.push(op)

      // Undo should succeed even though sync will fail
      const result = undoManager.undo()
      expect(result).toBe(true)

      // UI state should be updated
      expect(undoManager.canUndo).toBe(false)
      expect(undoManager.canRedo).toBe(true)

      // Geometry should be restored on the feature
      expect(feature.setGeometry).toHaveBeenCalled()

      // Flush will fail but shouldn't throw
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      await syncQueue.flush()
      consoleSpy.mockRestore()

      // UI state should still be correct after failed sync
      expect(undoManager.canRedo).toBe(true)
    })
  })
})
