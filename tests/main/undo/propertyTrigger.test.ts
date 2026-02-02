/**
 * Tests for property change triggers
 *
 * Ported from: test-legacy/src/renderer/src/lib/undo/triggers/propertyTrigger.test.ts
 *
 * Tests cover:
 * - setPropertyWithUndo updates OL feature and pushes operation
 * - setPropertiesWithUndo batches multiple property changes
 * - Channel property helpers (setChannelMode, setChannelCrossSection)
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// Mock @renderer/lib/api/fetcher before importing SyncQueue
vi.mock('@renderer/lib/api/fetcher', () => ({
  HttpError: class MockHttpError extends Error {
    constructor(
      message: string,
      public status: number
    ) {
      super(message)
      this.name = 'HttpError'
    }
  },
}))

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

// Mock editFeatureFromOlFeature
vi.mock('@renderer/lib/edits/convert', () => ({
  editFeatureFromOlFeature: vi.fn((olFeature: any) => {
    return {
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: [
          [0, 0],
          [1, 1],
        ],
      },
      properties: olFeature.get
        ? {
            id: olFeature.getId?.() || 'f1',
            type: olFeature.get?.('type') || 'berm',
            enabled: olFeature.get?.('enabled') ?? true,
            createdAt: olFeature.get?.('createdAt') || Date.now(),
            elevations: olFeature.get?.('elevations') || [],
            topWidth: olFeature.get?.('topWidth') || 5,
            leftSlope: olFeature.get?.('leftSlope') || 2,
            rightSlope: olFeature.get?.('rightSlope') || 2,
          }
        : {},
    }
  }),
}))

// Mock GeoJSON format for ol imports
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
    },
  }
})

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

import type { VectorSourceLike } from './olInterfaces'
import { createFakeFeature, createFakeVectorSource } from './olInterfaces'
import {
  setPropertyWithUndo,
  setPropertiesWithUndo,
  setChannelCrossSection,
  setChannelMode,
} from '../../../src/renderer/src/lib/undo/triggers/propertyTrigger'
import { UndoManager } from '../../../src/renderer/src/lib/undo/UndoManager'
import { SyncQueue } from '../../../src/renderer/src/lib/undo/SyncQueue'
import * as undoManagerRegistry from '../../../src/renderer/src/lib/undo/undoManagerRegistry'

// Mock the undoManagerRegistry module
vi.mock('../../../src/renderer/src/lib/undo/undoManagerRegistry', () => ({
  getUndoManager: vi.fn(),
}))

// Mock store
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

describe('setPropertyWithUndo', () => {
  let vectorSource: VectorSourceLike
  let store: ReturnType<typeof createMockStore>
  let syncQueue: SyncQueue
  let undoManager: UndoManager

  beforeEach(() => {
    vectorSource = createFakeVectorSource()
    store = createMockStore()
    syncQueue = new SyncQueue(store, vectorSource as any)
    undoManager = new UndoManager({ vectorSource: vectorSource as any, store }, syncQueue)
    // Mock the sync queue methods
    vi.spyOn(syncQueue, 'enqueueFeatureSync')
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('should update OL feature property', () => {
    const feature = createFakeFeature('f1')
    feature.set('topWidth', 5)
    ;(vectorSource as any).addFeature(feature)

    setPropertyWithUndo({
      featureId: 'f1',
      property: 'topWidth',
      value: 10,
      undoManager,
    })

    expect(feature.get('topWidth')).toBe(10)
  })

  it('should push operation to undo stack', () => {
    const feature = createFakeFeature('f1')
    feature.set('topWidth', 5)
    ;(vectorSource as any).addFeature(feature)

    setPropertyWithUndo({
      featureId: 'f1',
      property: 'topWidth',
      value: 10,
      undoManager,
    })

    expect(undoManager.canUndo).toBe(true)
  })

  it('should enqueue backend sync', () => {
    const feature = createFakeFeature('f1')
    feature.set('topWidth', 5)
    ;(vectorSource as any).addFeature(feature)

    setPropertyWithUndo({
      featureId: 'f1',
      property: 'topWidth',
      value: 10,
      undoManager,
    })

    expect(syncQueue.enqueueFeatureSync).toHaveBeenCalledWith('f1')
  })

  it('should not push operation if value unchanged', () => {
    const feature = createFakeFeature('f1')
    feature.set('topWidth', 5)
    ;(vectorSource as any).addFeature(feature)

    setPropertyWithUndo({
      featureId: 'f1',
      property: 'topWidth',
      value: 5, // Same value
      undoManager,
    })

    expect(undoManager.canUndo).toBe(false)
    expect(feature.get('topWidth')).toBe(5)
  })

  it('should restore value on undo', () => {
    const feature = createFakeFeature('f1')
    feature.set('topWidth', 5)
    ;(vectorSource as any).addFeature(feature)

    setPropertyWithUndo({
      featureId: 'f1',
      property: 'topWidth',
      value: 10,
      undoManager,
    })

    undoManager.undo()

    expect(feature.get('topWidth')).toBe(5)
  })
})

describe('setPropertiesWithUndo', () => {
  let vectorSource: VectorSourceLike
  let store: ReturnType<typeof createMockStore>
  let syncQueue: SyncQueue
  let undoManager: UndoManager

  beforeEach(() => {
    vectorSource = createFakeVectorSource()
    store = createMockStore()
    syncQueue = new SyncQueue(store, vectorSource as any)
    undoManager = new UndoManager({ vectorSource: vectorSource as any, store }, syncQueue)
    vi.spyOn(syncQueue, 'enqueueFeatureSync')
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('should update multiple OL feature properties', () => {
    const feature = createFakeFeature('f1')
    feature.set('leftSlope', 2)
    feature.set('rightSlope', 2)
    ;(vectorSource as any).addFeature(feature)

    setPropertiesWithUndo({
      featureId: 'f1',
      properties: { leftSlope: 3, rightSlope: 3 },
      undoManager,
    })

    expect(feature.get('leftSlope')).toBe(3)
    expect(feature.get('rightSlope')).toBe(3)
  })

  it('should create single undo entry for multiple properties', () => {
    const feature = createFakeFeature('f1')
    feature.set('leftSlope', 2)
    feature.set('rightSlope', 2)
    ;(vectorSource as any).addFeature(feature)

    setPropertiesWithUndo({
      featureId: 'f1',
      properties: { leftSlope: 3, rightSlope: 3 },
      undoManager,
    })

    // Should only have one operation
    expect(undoManager.canUndo).toBe(true)
    undoManager.undo()
    expect(undoManager.canUndo).toBe(false)
  })

  it('should restore all values on undo', () => {
    const feature = createFakeFeature('f1')
    feature.set('leftSlope', 2)
    feature.set('rightSlope', 2)
    ;(vectorSource as any).addFeature(feature)

    setPropertiesWithUndo({
      featureId: 'f1',
      properties: { leftSlope: 3, rightSlope: 3 },
      undoManager,
    })

    undoManager.undo()

    expect(feature.get('leftSlope')).toBe(2)
    expect(feature.get('rightSlope')).toBe(2)
  })

  it('should only change properties that differ', () => {
    const feature = createFakeFeature('f1')
    feature.set('leftSlope', 2)
    feature.set('rightSlope', 3)
    ;(vectorSource as any).addFeature(feature)

    setPropertiesWithUndo({
      featureId: 'f1',
      properties: { leftSlope: 2, rightSlope: 4 }, // Only rightSlope differs
      undoManager,
    })

    // leftSlope should stay 2, rightSlope should be 4
    expect(feature.get('leftSlope')).toBe(2)
    expect(feature.get('rightSlope')).toBe(4)
  })

  it('should not push operation if no values changed', () => {
    const feature = createFakeFeature('f1')
    feature.set('leftSlope', 2)
    feature.set('rightSlope', 2)
    ;(vectorSource as any).addFeature(feature)

    setPropertiesWithUndo({
      featureId: 'f1',
      properties: { leftSlope: 2, rightSlope: 2 }, // Same values
      undoManager,
    })

    expect(undoManager.canUndo).toBe(false)
  })
})

describe('channel property helpers', () => {
  let vectorSource: VectorSourceLike
  let store: ReturnType<typeof createMockStore>
  let syncQueue: SyncQueue
  let undoManager: UndoManager

  beforeEach(() => {
    vectorSource = createFakeVectorSource()
    store = createMockStore()
    syncQueue = new SyncQueue(store, vectorSource as any)
    undoManager = new UndoManager({ vectorSource: vectorSource as any, store }, syncQueue)
    vi.spyOn(syncQueue, 'enqueueFeatureSync')

    // Mock getUndoManager to return our instance
    vi.spyOn(undoManagerRegistry, 'getUndoManager').mockReturnValue(undoManager)
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('setChannelMode updates mode with undo support', () => {
    const feature = createFakeFeature('f1')
    feature.set('mode', 'cut')
    ;(vectorSource as any).addFeature(feature)

    const result = setChannelMode('f1', 'fill')

    expect(result).toBe(true)
    expect(feature.get('mode')).toBe('fill')
    expect(syncQueue.enqueueFeatureSync).toHaveBeenCalledWith('f1')
    expect(undoManager.canUndo).toBe(true)
  })

  it('setChannelCrossSection updates cross section with undo support', () => {
    const feature = createFakeFeature('f1')
    feature.set('startCrossSection', { points: [{ offset: 0, elevation: 1 }] })
    ;(vectorSource as any).addFeature(feature)

    const result = setChannelCrossSection('f1', 'start', {
      points: [{ offset: 0, elevation: 2 }],
    })

    expect(result).toBe(true)
    expect(feature.get('startCrossSection')).toEqual({
      points: [{ offset: 0, elevation: 2 }],
    })
    expect(syncQueue.enqueueFeatureSync).toHaveBeenCalledWith('f1')
    expect(undoManager.canUndo).toBe(true)
  })
})
