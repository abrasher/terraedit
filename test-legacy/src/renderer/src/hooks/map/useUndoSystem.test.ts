import { describe, it, expect, vi } from 'vitest'
import { renderHook } from '@testing-library/react'

const mocks = vi.hoisted(() => {
  return {
    registerUndoManager: vi.fn(),
    unregisterUndoManager: vi.fn(),
    getState: vi.fn(() => ({
      getLayerName: vi.fn(),
      getLayerOrder: vi.fn(() => []),
      setEditVersion: vi.fn(),
    })),
  }
})

vi.mock('@renderer/lib/undo', () => {
  return {
    SyncQueue: class {
      clear = vi.fn()
    },
    UndoManager: class {
      canUndo = false
      canRedo = false
      subscribe = vi.fn(() => vi.fn())
    },
    registerUndoManager: mocks.registerUndoManager,
    unregisterUndoManager: mocks.unregisterUndoManager,
  }
})

vi.mock('@renderer/stores/project', () => ({
  useProjectStore: { getState: mocks.getState },
}))

// Stable object references to prevent potential infinite re-render loops
const STABLE_MAP = {}
const STABLE_TILE_GRID = {}
const STABLE_SERVER_Z: number[] = []
const STABLE_VECTOR_SOURCE = {}
const STABLE_VECTOR_LAYER = {}

vi.mock('@renderer/contexts/MapContext', () => ({
  useMap: () => ({
    map: STABLE_MAP,
    tileGrid: STABLE_TILE_GRID,
    serverZByOlZ: STABLE_SERVER_Z,
    vectorSource: STABLE_VECTOR_SOURCE,
    vectorLayer: STABLE_VECTOR_LAYER,
  }),
}))

import { useUndoSystem } from './useUndoSystem'

describe('useUndoSystem', () => {
  it('initializes undo system using current store getters/actions', () => {
    renderHook(() => useUndoSystem())

    expect(mocks.getState).toHaveBeenCalledTimes(1)
    expect(mocks.registerUndoManager).toHaveBeenCalledTimes(1)
    expect(mocks.unregisterUndoManager).toHaveBeenCalledTimes(0)
  })
})
