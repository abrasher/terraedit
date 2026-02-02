import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useChannelProperties } from '@/lib/properties/useChannelProperties'
import { useProjectStore } from '@/stores/project'
import { UndoManager } from '@/lib/undo/UndoManager'
import { SyncQueue } from '@/lib/undo/SyncQueue'
import { registerUndoManager, unregisterUndoManager } from '@/lib/undo/undoManagerRegistry'
import type { CrossSection } from '@/lib/edits/types'

interface MockFeature {
  get: (key: string) => unknown
}

interface MockVectorSource {
  getFeatureById: (id: string) => MockFeature | null
}

function createMockVectorSource(feature: MockFeature | null, featureId: string): MockVectorSource {
  return {
    getFeatureById: (id: string) => (id === featureId ? feature! : null),
  }
}

function createMockStore() {
  return {
    addLayer: vi.fn(),
    removeLayer: vi.fn(),
    insertLayer: vi.fn(),
    setLayerOrder: vi.fn(),
    renameLayer: vi.fn(),
    updateLayerEnabled: vi.fn(),
    getLayerName: vi.fn(),
    getLayerIndex: vi.fn(() => -1),
    getLayerType: vi.fn(),
    getLayerOrder: vi.fn(() => []),
    setEditVersion: vi.fn(),
  }
}

describe('useChannelProperties', () => {
  let unregisterCleanup: (() => void) | null = null

  beforeEach(() => {
    useProjectStore.setState({
      channelDefaults: { width: 20, mode: 'cut' },
    })
  })

  afterEach(() => {
    unregisterUndoManager()
    if (unregisterCleanup) {
      unregisterCleanup()
      unregisterCleanup = null
    }
  })

  it('returns defaults when featureId is null', () => {
    const { result } = renderHook(() => useChannelProperties(null))
    expect(result.current.mode).toBe('cut')
  })

  it('returns properties from OL feature', () => {
    const crossSection: CrossSection = { points: [{ offset: 0, elevation: 5 }] }
    const feature: MockFeature = {
      get: (key: string) => {
        const props: Record<string, unknown> = {
          mode: 'fill',
          startCrossSection: crossSection,
          endCrossSection: { points: [{ offset: 0, elevation: 6 }] },
        }
        return props[key]
      },
    }

    const vectorSource = createMockVectorSource(feature, 'ch-1')
    const store = createMockStore()
    const syncQueue = new SyncQueue(store, vectorSource as any)
    const undoManager = new UndoManager({ vectorSource: vectorSource as any, store }, syncQueue)
    registerUndoManager(undoManager)

    const { result } = renderHook(() => useChannelProperties('ch-1'))
    expect(result.current.mode).toBe('fill')
    expect(result.current.startCrossSection.points[0]?.elevation).toBe(5)
    expect(result.current.endCrossSection.points[0]?.elevation).toBe(6)
  })
})
