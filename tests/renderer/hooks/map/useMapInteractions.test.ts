import { describe, it, expect, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useMapInteractions } from '@/hooks/map/useMapInteractions'

vi.mock('ol/interaction', () => {
  return {
    Select: class {
      on = vi.fn()
      un = vi.fn()
      getFeatures = vi.fn(() => ({ clear: vi.fn() }))
    },
    Translate: class {
      on = vi.fn()
    },
  }
})

vi.mock('@/lib/interactions/ModifyFeature', () => {
  return {
    ModifyFeature: class {
      getInteraction = vi.fn(() => ({ kind: 'modify' }))
      onModifyEnd = vi.fn()
    },
  }
})

vi.mock('@/lib/map/styles', () => ({ selectedEditStyle: vi.fn(() => []) }))
vi.mock('@/lib/undo', () => ({
  createGeometryTriggerHandler: vi.fn(() => vi.fn()),
  setPropertyWithUndo: vi.fn(),
}))
vi.mock('@/lib/api/generated', () => ({ sampleElevation: vi.fn() }))

const STORE_STATE = {
  selectedLayerId: null,
  layers: [],
  setSelectedLayerId: vi.fn(),
}

vi.mock('@/stores/project', () => ({
  useProjectStore: Object.assign(
    (selector?: (state: typeof STORE_STATE) => unknown) =>
      selector ? selector(STORE_STATE) : STORE_STATE,
    {
      getState: () => STORE_STATE,
    }
  ),
}))

const VECTOR_SOURCE = {
  getFeatureById: vi.fn(() => null),
  on: vi.fn(),
  un: vi.fn(),
}

const STABLE_MAP = {
  addInteraction: vi.fn(),
  removeInteraction: vi.fn(),
  addLayer: vi.fn(),
  removeLayer: vi.fn(),
  on: vi.fn(),
  un: vi.fn(),
  forEachFeatureAtPixel: vi.fn(),
  getPixelFromCoordinate: vi.fn(),
  getViewport: vi.fn(() => ({ addEventListener: vi.fn(), removeEventListener: vi.fn() })),
}

const STABLE_TILE_GRID = {}

vi.mock('@/contexts/MapContext', () => ({
  useMap: vi.fn(() => ({
    map: STABLE_MAP,
    tileGrid: STABLE_TILE_GRID,
    serverZByOlZ: [],
    vectorSource: VECTOR_SOURCE,
    vectorLayer: {},
  })),
}))

describe('useMapInteractions', () => {
  it('returns null cursor state by default', () => {
    const { result } = renderHook(() =>
      useMapInteractions({
        colorLayer: null,
        undoManager: null,
        drawMode: 'none',
      })
    )

    expect(result.current.cursorCoords).toBeNull()
    expect(result.current.cursorElevation).toBeNull()
  })
})
