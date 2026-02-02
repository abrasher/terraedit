import { describe, it, expect, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useUndoSystem } from '@/hooks/map/useUndoSystem'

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

vi.mock('@/lib/undo', () => {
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

vi.mock('@/stores/project', () => ({
  useProjectStore: { getState: mocks.getState },
}))

vi.mock('@/contexts/MapContext', () => ({
  useMap: vi.fn(() => ({
    map: {},
    tileGrid: {},
    serverZByOlZ: [],
    vectorSource: {},
    vectorLayer: {},
  })),
}))

describe('useUndoSystem', () => {
  it('initializes undo system using current store getters/actions', () => {
    renderHook(() => useUndoSystem())

    expect(mocks.getState).toHaveBeenCalledTimes(1)
    expect(mocks.registerUndoManager).toHaveBeenCalledTimes(1)
    expect(mocks.unregisterUndoManager).toHaveBeenCalledTimes(0)
  })
})
