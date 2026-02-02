/**
 * Tests for property change triggers
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Feature } from 'ol'
import type { Geometry } from 'ol/geom'
import {
  setPropertyWithUndo,
  setPropertiesWithUndo,
  setChannelCrossSection,
  setChannelMode,
} from './propertyTrigger'
import { UndoManager } from '../UndoManager'
import { SyncQueue } from '../SyncQueue'
import { getUndoManager } from '../undoManagerRegistry'

// Mock the undoManagerRegistry module
vi.mock('../undoManagerRegistry', () => ({
  getUndoManager: vi.fn(),
}))

// Mock feature
function createMockFeature(id: string, props: Record<string, unknown> = {}) {
  const properties: Record<string, unknown> = { id, type: 'berm', enabled: true, ...props }

  const feature = {
    getId: () => id,
    get: (key: string) => properties[key],
    set: vi.fn((key: string, value: unknown) => {
      properties[key] = value
    }),
    getGeometry: () => null,
  }
  return feature as unknown as Feature<Geometry>
}

// Mock vector source
function createMockVectorSource(features: Map<string, Feature<Geometry>>) {
  return {
    getFeatureById: vi.fn((id: string) => features.get(id) ?? null),
    addFeature: vi.fn((f: Feature<Geometry>) => {
      const id = f.getId() as string
      if (id) features.set(id, f)
    }),
    removeFeature: vi.fn((f: Feature<Geometry>) => {
      const id = f.getId() as string
      if (id) features.delete(id)
    }),
  }
}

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
  let features: Map<string, Feature<Geometry>>
  let vectorSource: ReturnType<typeof createMockVectorSource>
  let store: ReturnType<typeof createMockStore>
  let syncQueue: SyncQueue
  let undoManager: UndoManager

  beforeEach(() => {
    features = new Map()
    vectorSource = createMockVectorSource(features)
    store = createMockStore()
    syncQueue = new SyncQueue(store, vectorSource as unknown as import('ol/source/Vector').default)
    undoManager = new UndoManager(
      { vectorSource: vectorSource as unknown as import('ol/source/Vector').default, store },
      syncQueue
    )
    // Mock the sync queue methods
    vi.spyOn(syncQueue, 'enqueueFeatureSync')
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('should update OL feature property', () => {
    const feature = createMockFeature('f1', { topWidth: 5 })
    features.set('f1', feature)

    setPropertyWithUndo({
      featureId: 'f1',
      property: 'topWidth',
      value: 10,
      undoManager,
    })

    expect(feature.set).toHaveBeenCalledWith('topWidth', 10)
  })

  it('should push operation to undo stack', () => {
    const feature = createMockFeature('f1', { topWidth: 5 })
    features.set('f1', feature)

    setPropertyWithUndo({
      featureId: 'f1',
      property: 'topWidth',
      value: 10,
      undoManager,
    })

    expect(undoManager.canUndo).toBe(true)
  })

  it('should enqueue backend sync', () => {
    const feature = createMockFeature('f1', { topWidth: 5 })
    features.set('f1', feature)

    setPropertyWithUndo({
      featureId: 'f1',
      property: 'topWidth',
      value: 10,
      undoManager,
    })

    expect(syncQueue.enqueueFeatureSync).toHaveBeenCalledWith('f1')
  })

  it('should not push operation if value unchanged', () => {
    const feature = createMockFeature('f1', { topWidth: 5 })
    features.set('f1', feature)

    setPropertyWithUndo({
      featureId: 'f1',
      property: 'topWidth',
      value: 5, // Same value
      undoManager,
    })

    expect(undoManager.canUndo).toBe(false)
    expect(feature.set).not.toHaveBeenCalled()
  })

  it('should restore value on undo', () => {
    const feature = createMockFeature('f1', { topWidth: 5 })
    features.set('f1', feature)

    setPropertyWithUndo({
      featureId: 'f1',
      property: 'topWidth',
      value: 10,
      undoManager,
    })

    // Clear the mock calls from the initial set
    vi.mocked(feature.set).mockClear()

    undoManager.undo()

    expect(feature.set).toHaveBeenCalledWith('topWidth', 5)
  })
})

describe('setPropertiesWithUndo', () => {
  let features: Map<string, Feature<Geometry>>
  let vectorSource: ReturnType<typeof createMockVectorSource>
  let store: ReturnType<typeof createMockStore>
  let syncQueue: SyncQueue
  let undoManager: UndoManager

  beforeEach(() => {
    features = new Map()
    vectorSource = createMockVectorSource(features)
    store = createMockStore()
    syncQueue = new SyncQueue(store, vectorSource as unknown as import('ol/source/Vector').default)
    undoManager = new UndoManager(
      { vectorSource: vectorSource as unknown as import('ol/source/Vector').default, store },
      syncQueue
    )
    vi.spyOn(syncQueue, 'enqueueFeatureSync')
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('should update multiple OL feature properties', () => {
    const feature = createMockFeature('f1', { leftSlope: 2, rightSlope: 2 })
    features.set('f1', feature)

    setPropertiesWithUndo({
      featureId: 'f1',
      properties: { leftSlope: 3, rightSlope: 3 },
      undoManager,
    })

    expect(feature.set).toHaveBeenCalledWith('leftSlope', 3)
    expect(feature.set).toHaveBeenCalledWith('rightSlope', 3)
  })

  it('should create single undo entry for multiple properties', () => {
    const feature = createMockFeature('f1', { leftSlope: 2, rightSlope: 2 })
    features.set('f1', feature)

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
    const feature = createMockFeature('f1', { leftSlope: 2, rightSlope: 2 })
    features.set('f1', feature)

    setPropertiesWithUndo({
      featureId: 'f1',
      properties: { leftSlope: 3, rightSlope: 3 },
      undoManager,
    })

    vi.mocked(feature.set).mockClear()

    undoManager.undo()

    expect(feature.set).toHaveBeenCalledWith('leftSlope', 2)
    expect(feature.set).toHaveBeenCalledWith('rightSlope', 2)
  })

  it('should only change properties that differ', () => {
    const feature = createMockFeature('f1', { leftSlope: 2, rightSlope: 3 })
    features.set('f1', feature)

    setPropertiesWithUndo({
      featureId: 'f1',
      properties: { leftSlope: 2, rightSlope: 4 }, // Only rightSlope differs
      undoManager,
    })

    // Only rightSlope should be set
    expect(feature.set).toHaveBeenCalledTimes(1)
    expect(feature.set).toHaveBeenCalledWith('rightSlope', 4)
  })

  it('should not push operation if no values changed', () => {
    const feature = createMockFeature('f1', { leftSlope: 2, rightSlope: 2 })
    features.set('f1', feature)

    setPropertiesWithUndo({
      featureId: 'f1',
      properties: { leftSlope: 2, rightSlope: 2 }, // Same values
      undoManager,
    })

    expect(undoManager.canUndo).toBe(false)
    expect(feature.set).not.toHaveBeenCalled()
  })
})

describe('channel property helpers', () => {
  let features: Map<string, Feature<Geometry>>
  let vectorSource: ReturnType<typeof createMockVectorSource>
  let store: ReturnType<typeof createMockStore>
  let syncQueue: SyncQueue
  let undoManager: UndoManager

  beforeEach(() => {
    features = new Map()
    vectorSource = createMockVectorSource(features)
    store = createMockStore()
    syncQueue = new SyncQueue(store, vectorSource as unknown as import('ol/source/Vector').default)
    undoManager = new UndoManager(
      { vectorSource: vectorSource as unknown as import('ol/source/Vector').default, store },
      syncQueue
    )
    vi.spyOn(syncQueue, 'enqueueFeatureSync')
    vi.mocked(getUndoManager).mockReturnValue(undoManager)
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('setChannelMode updates mode with undo support', () => {
    const feature = createMockFeature('f1', { mode: 'cut' })
    features.set('f1', feature)

    const result = setChannelMode('f1', 'fill')

    expect(result).toBe(true)
    expect(feature.set).toHaveBeenCalledWith('mode', 'fill')
    expect(syncQueue.enqueueFeatureSync).toHaveBeenCalledWith('f1')
    expect(undoManager.canUndo).toBe(true)
  })

  it('setChannelCrossSection updates cross section with undo support', () => {
    const feature = createMockFeature('f1', {
      startCrossSection: { points: [{ offset: 0, elevation: 1 }] },
    })
    features.set('f1', feature)

    const result = setChannelCrossSection('f1', 'start', {
      points: [{ offset: 0, elevation: 2 }],
    })

    expect(result).toBe(true)
    expect(feature.set).toHaveBeenCalledWith('startCrossSection', {
      points: [{ offset: 0, elevation: 2 }],
    })
    expect(syncQueue.enqueueFeatureSync).toHaveBeenCalledWith('f1')
    expect(undoManager.canUndo).toBe(true)
  })
})
