import { renderHook } from '@testing-library/react'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Feature from 'ol/Feature'
import LineString from 'ol/geom/LineString'
import { useChannelProperties } from './useChannelProperties'
import { useProjectStore } from '@renderer/stores/project'
import { UndoManager } from '@renderer/lib/undo/UndoManager'
import { SyncQueue } from '@renderer/lib/undo/SyncQueue'
import { registerUndoManager, unregisterUndoManager } from '@renderer/lib/undo/undoManagerRegistry'

function createMockVectorSource(feature: Feature | null, featureId: string) {
  return {
    getFeatureById: (id: string) => (id === featureId ? feature : null),
  }
}

function createMockStore() {
  return {
    addLayer: () => undefined,
    removeLayer: () => undefined,
    insertLayer: () => undefined,
    setLayerOrder: () => undefined,
    renameLayer: () => undefined,
    updateLayerEnabled: () => undefined,
    getLayerName: () => undefined,
    getLayerIndex: () => -1,
    getLayerType: () => undefined,
    getLayerOrder: () => [],
    setEditVersion: () => undefined,
  }
}

describe('useChannelProperties', () => {
  beforeEach(() => {
    useProjectStore.setState({
      channelDefaults: { width: 20, mode: 'cut' },
    })
  })

  afterEach(() => {
    unregisterUndoManager()
  })

  it('returns defaults when featureId is null', () => {
    const { result } = renderHook(() => useChannelProperties(null))
    expect(result.current.mode).toBe('cut')
  })

  it('returns properties from OL feature', () => {
    const feature = new Feature({
      geometry: new LineString([
        [0, 0],
        [1, 1],
      ]),
    })
    feature.set('mode', 'fill')
    feature.set('startCrossSection', { points: [{ offset: 0, elevation: 5 }] })
    feature.set('endCrossSection', { points: [{ offset: 0, elevation: 6 }] })

    const vectorSource = createMockVectorSource(feature, 'ch-1')
    const store = createMockStore()
    const syncQueue = new SyncQueue(store, vectorSource as unknown as import('ol/source/Vector').default)
    const undoManager = new UndoManager(
      { vectorSource: vectorSource as unknown as import('ol/source/Vector').default, store },
      syncQueue
    )
    registerUndoManager(undoManager)

    const { result } = renderHook(() => useChannelProperties('ch-1'))
    expect(result.current.mode).toBe('fill')
    expect(result.current.startCrossSection.points[0]?.elevation).toBe(5)
    expect(result.current.endCrossSection.points[0]?.elevation).toBe(6)
  })
})
