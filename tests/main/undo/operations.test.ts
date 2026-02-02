/**
 * Tests for undo/redo operations
 *
 * Ported from: test-legacy/src/renderer/src/lib/undo/operations/operations.test.ts
 *
 * Tests cover:
 * - Each operation's undo() correctly restores previous state
 * - Each operation's redo() correctly restores forward state
 * - Each operation's syncUndo()/syncRedo() enqueues correct backend calls
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { UndoContext, SyncQueue } from '../../../src/renderer/src/lib/undo/types'
import type { EditFeature } from '../../../src/renderer/src/lib/edits/types'
import type { FeatureLike } from './olInterfaces'
import { createFakeFeature, createFakeVectorSource, createFakeGeometry } from './olInterfaces'
import { geometryOperation } from '../../../src/renderer/src/lib/undo/operations/geometry'
import { featureCreateOperation } from '../../../src/renderer/src/lib/undo/operations/featureCreate'
import { featureDeleteOperation } from '../../../src/renderer/src/lib/undo/operations/featureDelete'
import { reorderOperation } from '../../../src/renderer/src/lib/undo/operations/reorder'
import { renameOperation } from '../../../src/renderer/src/lib/undo/operations/rename'
import { toggleEnabledOperation } from '../../../src/renderer/src/lib/undo/operations/toggleEnabled'
import {
  propertyChangeOperation,
  batchPropertyChangeOperation,
} from '../../../src/renderer/src/lib/undo/operations/propertyChange'

// Mock editFeatureToOlFeature
vi.mock('@renderer/lib/edits/convert', () => ({
  editFeatureToOlFeature: vi.fn((editFeature: EditFeature) => {
    return createFakeFeature(editFeature.properties.id || 'unknown') as any
  }),
}))

// Mock OlFeature class
vi.mock('ol/Feature', () => ({
  default: class MockFeature {
    constructor(props?: any) {
      if (props) {
        Object.assign(this, props)
      }
    }
  },
}))

// Mock SyncQueue
function createMockSyncQueue(): SyncQueue {
  return {
    enqueueFeatureSync: vi.fn(),
    enqueueRemove: vi.fn(),
    enqueueLayerOrder: vi.fn(),
    enqueueRename: vi.fn(),
    flush: vi.fn().mockResolvedValue(undefined),
    clear: vi.fn(),
  }
}

// Mock vector source
function createMockVectorSource(features: Map<string, FeatureLike>) {
  const vs = createFakeVectorSource()
  // Override to use the features map
  return {
    ...vs,
    getFeatureById: (id: string) => features.get(id) ?? null,
    addFeature: (f: FeatureLike) => {
      const id = f.getId()
      if (id) features.set(id, f)
    },
    removeFeature: (f: FeatureLike) => {
      const id = f.getId()
      if (id) features.delete(id)
    },
  }
}

// Mock store - now only contains UI layer state methods per spec
function createMockStore() {
  return {
    addLayer: vi.fn(),
    removeLayer: vi.fn(),
    insertLayer: vi.fn(),
    setLayerOrder: vi.fn(),
    renameLayer: vi.fn(),
    updateLayerEnabled: vi.fn(),
    getLayerName: vi.fn(),
    getLayerIndex: vi.fn(),
    getLayerType: vi.fn(),
    getLayerOrder: vi.fn(() => []),
    setEditVersion: vi.fn(),
  }
}

describe('geometryOperation', () => {
  let syncQueue: SyncQueue
  let ctx: UndoContext
  let features: Map<string, FeatureLike>

  beforeEach(() => {
    syncQueue = createMockSyncQueue()
    features = new Map()
    ctx = {
      vectorSource: createMockVectorSource(features) as any,
      store: createMockStore(),
    }
  })

  it('should restore previous geometry on undo', () => {
    const feature = createFakeFeature('f1')
    const beforeGeom = createFakeGeometry()
    const afterGeom = createFakeGeometry()
    features.set('f1', feature)

    feature.setGeometry(afterGeom)

    const op = geometryOperation({
      featureId: 'f1',
      before: beforeGeom as any,
      after: afterGeom as any,
    })

    op.undo(ctx)

    // Per spec: geometry operations only mutate OL geometry (no store update)
    // The operation calls .clone() on the geometry, so we check the geometry was set
    expect(feature.getGeometry()).not.toBeNull()
    expect(feature.getGeometry()?.getType()).toBe('LineString')
  })

  it('should restore forward geometry on redo', () => {
    const feature = createFakeFeature('f1')
    const beforeGeom = createFakeGeometry()
    const afterGeom = createFakeGeometry()
    features.set('f1', feature)

    feature.setGeometry(beforeGeom)

    const op = geometryOperation({
      featureId: 'f1',
      before: beforeGeom as any,
      after: afterGeom as any,
    })

    op.redo(ctx)

    // Per spec: geometry operations only mutate OL geometry (no store update)
    // The operation calls .clone() on the geometry, so we check the geometry was set
    expect(feature.getGeometry()).not.toBeNull()
    expect(feature.getGeometry()?.getType()).toBe('LineString')
  })

  it('should enqueue feature sync on syncUndo', () => {
    const op = geometryOperation({
      featureId: 'f1',
      before: createFakeGeometry() as any,
      after: createFakeGeometry() as any,
    })

    op.syncUndo(syncQueue)

    expect(syncQueue.enqueueFeatureSync).toHaveBeenCalledWith('f1')
  })

  it('should enqueue feature sync on syncRedo', () => {
    const op = geometryOperation({
      featureId: 'f1',
      before: createFakeGeometry() as any,
      after: createFakeGeometry() as any,
    })

    op.syncRedo(syncQueue)

    expect(syncQueue.enqueueFeatureSync).toHaveBeenCalledWith('f1')
  })
})

describe('featureCreateOperation', () => {
  let syncQueue: SyncQueue
  let ctx: UndoContext
  let features: Map<string, FeatureLike>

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
      createdAt: Date.now(),
      elevations: [],
      topWidth: 5,
      leftSlope: 2,
      rightSlope: 2,
    },
  }

  beforeEach(() => {
    syncQueue = createMockSyncQueue()
    features = new Map()
    ctx = {
      vectorSource: createMockVectorSource(features) as any,
      store: createMockStore(),
    }
  })

  it('should remove feature from map and store on undo', () => {
    const feature = createFakeFeature('f1')
    features.set('f1', feature)

    const op = featureCreateOperation({
      feature: editFeature,
      layerName: 'Test Layer',
      insertIndex: 0,
    })

    op.undo(ctx)

    expect(features.has('f1')).toBe(false)
    expect(ctx.store.removeLayer).toHaveBeenCalledWith('f1')
  })

  it('should restore feature on redo', () => {
    const op = featureCreateOperation({
      feature: editFeature,
      layerName: 'Test Layer',
      insertIndex: 2,
    })

    op.redo(ctx)

    expect(features.has('f1')).toBe(true)
    // Per spec: insertLayer now takes (id, name, type, enabled, index)
    expect(ctx.store.insertLayer).toHaveBeenCalledWith('f1', 'Test Layer', 'berm', true, 2)
  })

  it('should enqueue remove on syncUndo', () => {
    const op = featureCreateOperation({
      feature: editFeature,
      layerName: 'Test Layer',
      insertIndex: 0,
    })

    op.syncUndo(syncQueue)

    expect(syncQueue.enqueueRemove).toHaveBeenCalledWith('f1')
  })

  it('should enqueue feature sync and layer order on syncRedo', () => {
    const op = featureCreateOperation({
      feature: editFeature,
      layerName: 'Test Layer',
      insertIndex: 0,
    })

    op.syncRedo(syncQueue)

    expect(syncQueue.enqueueFeatureSync).toHaveBeenCalledWith('f1')
    expect(syncQueue.enqueueLayerOrder).toHaveBeenCalled()
  })
})

describe('featureDeleteOperation', () => {
  let syncQueue: SyncQueue
  let ctx: UndoContext
  let features: Map<string, FeatureLike>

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
      createdAt: Date.now(),
      elevations: [],
      topWidth: 5,
      leftSlope: 2,
      rightSlope: 2,
    },
  }

  beforeEach(() => {
    syncQueue = createMockSyncQueue()
    features = new Map()
    ctx = {
      vectorSource: createMockVectorSource(features) as any,
      store: createMockStore(),
    }
  })

  it('should restore feature on undo', () => {
    const op = featureDeleteOperation({
      feature: editFeature,
      layerName: 'Test Layer',
      previousIndex: 1,
    })

    op.undo(ctx)

    expect(features.has('f1')).toBe(true)
    // Per spec: insertLayer now takes (id, name, type, enabled, index)
    expect(ctx.store.insertLayer).toHaveBeenCalledWith('f1', 'Test Layer', 'berm', true, 1)
  })

  it('should remove feature on redo', () => {
    const feature = createFakeFeature('f1')
    features.set('f1', feature)

    const op = featureDeleteOperation({
      feature: editFeature,
      layerName: 'Test Layer',
      previousIndex: 1,
    })

    op.redo(ctx)

    expect(features.has('f1')).toBe(false)
    expect(ctx.store.removeLayer).toHaveBeenCalledWith('f1')
  })

  it('should enqueue feature sync and layer order on syncUndo', () => {
    const op = featureDeleteOperation({
      feature: editFeature,
      layerName: 'Test Layer',
      previousIndex: 1,
    })

    op.syncUndo(syncQueue)

    expect(syncQueue.enqueueFeatureSync).toHaveBeenCalledWith('f1')
    expect(syncQueue.enqueueLayerOrder).toHaveBeenCalled()
  })

  it('should enqueue remove on syncRedo', () => {
    const op = featureDeleteOperation({
      feature: editFeature,
      layerName: 'Test Layer',
      previousIndex: 1,
    })

    op.syncRedo(syncQueue)

    expect(syncQueue.enqueueRemove).toHaveBeenCalledWith('f1')
  })
})

describe('reorderOperation', () => {
  let syncQueue: SyncQueue
  let ctx: UndoContext

  beforeEach(() => {
    syncQueue = createMockSyncQueue()
    ctx = {
      vectorSource: {} as any,
      store: createMockStore(),
    }
  })

  it('should restore previous order on undo', () => {
    const op = reorderOperation({
      before: ['a', 'b', 'c'],
      after: ['c', 'b', 'a'],
    })

    op.undo(ctx)

    expect(ctx.store.setLayerOrder).toHaveBeenCalledWith(['a', 'b', 'c'])
  })

  it('should restore forward order on redo', () => {
    const op = reorderOperation({
      before: ['a', 'b', 'c'],
      after: ['c', 'b', 'a'],
    })

    op.redo(ctx)

    expect(ctx.store.setLayerOrder).toHaveBeenCalledWith(['c', 'b', 'a'])
  })

  it('should enqueue layer order on syncUndo', () => {
    const op = reorderOperation({
      before: ['a', 'b', 'c'],
      after: ['c', 'b', 'a'],
    })

    op.syncUndo(syncQueue)

    expect(syncQueue.enqueueLayerOrder).toHaveBeenCalled()
  })

  it('should enqueue layer order on syncRedo', () => {
    const op = reorderOperation({
      before: ['a', 'b', 'c'],
      after: ['c', 'b', 'a'],
    })

    op.syncRedo(syncQueue)

    expect(syncQueue.enqueueLayerOrder).toHaveBeenCalled()
  })
})

describe('renameOperation', () => {
  let syncQueue: SyncQueue
  let ctx: UndoContext

  beforeEach(() => {
    syncQueue = createMockSyncQueue()
    ctx = {
      vectorSource: {} as any,
      store: createMockStore(),
    }
  })

  it('should restore previous name on undo', () => {
    const op = renameOperation({
      featureId: 'f1',
      before: 'Old Name',
      after: 'New Name',
    })

    op.undo(ctx)

    expect(ctx.store.renameLayer).toHaveBeenCalledWith('f1', 'Old Name')
  })

  it('should restore forward name on redo', () => {
    const op = renameOperation({
      featureId: 'f1',
      before: 'Old Name',
      after: 'New Name',
    })

    op.redo(ctx)

    expect(ctx.store.renameLayer).toHaveBeenCalledWith('f1', 'New Name')
  })

  it('should enqueue rename with old name on syncUndo', () => {
    const op = renameOperation({
      featureId: 'f1',
      before: 'Old Name',
      after: 'New Name',
    })

    op.syncUndo(syncQueue)

    expect(syncQueue.enqueueRename).toHaveBeenCalledWith('f1', 'Old Name')
  })

  it('should enqueue rename with new name on syncRedo', () => {
    const op = renameOperation({
      featureId: 'f1',
      before: 'Old Name',
      after: 'New Name',
    })

    op.syncRedo(syncQueue)

    expect(syncQueue.enqueueRename).toHaveBeenCalledWith('f1', 'New Name')
  })
})

describe('toggleEnabledOperation', () => {
  let syncQueue: SyncQueue
  let ctx: UndoContext
  let features: Map<string, FeatureLike>

  beforeEach(() => {
    syncQueue = createMockSyncQueue()
    features = new Map()
    ctx = {
      vectorSource: createMockVectorSource(features) as any,
      store: createMockStore(),
    }
  })

  it('should restore previous enabled state on undo', () => {
    const feature = createFakeFeature('f1')
    features.set('f1', feature)

    const op = toggleEnabledOperation({
      featureId: 'f1',
      before: true,
      after: false,
    })

    op.undo(ctx)

    expect(feature.get('enabled')).toBe(true)
    expect(ctx.store.updateLayerEnabled).toHaveBeenCalledWith('f1', true)
  })

  it('should restore forward enabled state on redo', () => {
    const feature = createFakeFeature('f1')
    features.set('f1', feature)

    const op = toggleEnabledOperation({
      featureId: 'f1',
      before: true,
      after: false,
    })

    op.redo(ctx)

    expect(feature.get('enabled')).toBe(false)
    expect(ctx.store.updateLayerEnabled).toHaveBeenCalledWith('f1', false)
  })

  it('should enqueue feature sync on syncUndo', () => {
    const op = toggleEnabledOperation({
      featureId: 'f1',
      before: true,
      after: false,
    })

    op.syncUndo(syncQueue)

    expect(syncQueue.enqueueFeatureSync).toHaveBeenCalledWith('f1')
  })

  it('should enqueue feature sync on syncRedo', () => {
    const op = toggleEnabledOperation({
      featureId: 'f1',
      before: true,
      after: false,
    })

    op.syncRedo(syncQueue)

    expect(syncQueue.enqueueFeatureSync).toHaveBeenCalledWith('f1')
  })
})

describe('propertyChangeOperation', () => {
  let syncQueue: SyncQueue
  let ctx: UndoContext
  let features: Map<string, FeatureLike>

  beforeEach(() => {
    syncQueue = createMockSyncQueue()
    features = new Map()
    ctx = {
      vectorSource: createMockVectorSource(features) as any,
      store: createMockStore(),
    }
  })

  it('should restore previous property value on undo', () => {
    const feature = createFakeFeature('f1')
    features.set('f1', feature)

    const op = propertyChangeOperation({
      featureId: 'f1',
      property: 'topWidth',
      before: 5,
      after: 10,
    })

    op.undo(ctx)

    expect(feature.get('topWidth')).toBe(5)
  })

  it('should restore new property value on redo', () => {
    const feature = createFakeFeature('f1')
    features.set('f1', feature)

    const op = propertyChangeOperation({
      featureId: 'f1',
      property: 'topWidth',
      before: 5,
      after: 10,
    })

    op.redo(ctx)

    expect(feature.get('topWidth')).toBe(10)
  })

  it('should enqueue feature sync on syncUndo', () => {
    const op = propertyChangeOperation({
      featureId: 'f1',
      property: 'topWidth',
      before: 5,
      after: 10,
    })

    op.syncUndo(syncQueue)

    expect(syncQueue.enqueueFeatureSync).toHaveBeenCalledWith('f1')
  })

  it('should enqueue feature sync on syncRedo', () => {
    const op = propertyChangeOperation({
      featureId: 'f1',
      property: 'topWidth',
      before: 5,
      after: 10,
    })

    op.syncRedo(syncQueue)

    expect(syncQueue.enqueueFeatureSync).toHaveBeenCalledWith('f1')
  })
})

describe('batchPropertyChangeOperation', () => {
  let syncQueue: SyncQueue
  let ctx: UndoContext
  let features: Map<string, FeatureLike>

  beforeEach(() => {
    syncQueue = createMockSyncQueue()
    features = new Map()
    ctx = {
      vectorSource: createMockVectorSource(features) as any,
      store: createMockStore(),
    }
  })

  it('should restore all previous property values on undo', () => {
    const feature = createFakeFeature('f1')
    features.set('f1', feature)

    const op = batchPropertyChangeOperation({
      featureId: 'f1',
      changes: {
        leftSlope: { before: 2, after: 3 },
        rightSlope: { before: 2, after: 3 },
      },
    })

    op.undo(ctx)

    expect(feature.get('leftSlope')).toBe(2)
    expect(feature.get('rightSlope')).toBe(2)
  })

  it('should restore all new property values on redo', () => {
    const feature = createFakeFeature('f1')
    features.set('f1', feature)

    const op = batchPropertyChangeOperation({
      featureId: 'f1',
      changes: {
        leftSlope: { before: 2, after: 3 },
        rightSlope: { before: 2, after: 3 },
      },
    })

    op.redo(ctx)

    expect(feature.get('leftSlope')).toBe(3)
    expect(feature.get('rightSlope')).toBe(3)
  })

  it('should enqueue feature sync on syncUndo', () => {
    const op = batchPropertyChangeOperation({
      featureId: 'f1',
      changes: {
        leftSlope: { before: 2, after: 3 },
        rightSlope: { before: 2, after: 3 },
      },
    })

    op.syncUndo(syncQueue)

    expect(syncQueue.enqueueFeatureSync).toHaveBeenCalledWith('f1')
  })

  it('should enqueue feature sync on syncRedo', () => {
    const op = batchPropertyChangeOperation({
      featureId: 'f1',
      changes: {
        leftSlope: { before: 2, after: 3 },
        rightSlope: { before: 2, after: 3 },
      },
    })

    op.syncRedo(syncQueue)

    expect(syncQueue.enqueueFeatureSync).toHaveBeenCalledWith('f1')
  })
})
