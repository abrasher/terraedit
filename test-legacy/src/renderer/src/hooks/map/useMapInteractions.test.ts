import { describe, it, expect, vi } from 'vitest'
import { renderHook } from '@testing-library/react'

vi.mock('ol/interaction', () => {
  return {
    Select: class {
      on = vi.fn()
      un = vi.fn()
      getFeatures = vi.fn(() => ({ clear: vi.fn() }))
    },
  }
})

vi.mock('@renderer/lib/interactions/ModifyFeature', () => {
  return {
    ModifyFeature: class {
      getInteraction = vi.fn(() => ({ kind: 'modify' }))
      onModifyEnd = vi.fn()
    },
  }
})

vi.mock('@renderer/lib/map/styles', () => ({ selectedEditStyle: vi.fn(() => []) }))
vi.mock('@renderer/lib/undo', () => ({ createGeometryTriggerHandler: vi.fn(() => vi.fn()) }))
vi.mock('@renderer/stores/project', () => ({
  useProjectStore: { getState: () => ({ setSelectedLayerId: vi.fn() }) },
}))

// Stable object references to prevent potential infinite re-render loops
const STABLE_MAP = {
  addInteraction: vi.fn(),
  removeInteraction: vi.fn(),
  on: vi.fn(),
  un: vi.fn(),
  getViewport: () => ({ addEventListener: vi.fn(), removeEventListener: vi.fn() }),
}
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

import { useMapInteractions } from './useMapInteractions'

describe('useMapInteractions', () => {
  it('returns null cursor state by default', () => {
    const { result } = renderHook(() =>
      useMapInteractions({
        colorLayer: null,
        undoManager: null,
      })
    )

    expect(result.current.cursorCoords).toBeNull()
    expect(result.current.cursorElevation).toBeNull()
  })
})
