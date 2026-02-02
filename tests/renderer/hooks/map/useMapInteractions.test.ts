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
vi.mock('@/lib/undo', () => ({ createGeometryTriggerHandler: vi.fn(() => vi.fn()) }))
vi.mock('@/stores/project', () => ({
  useProjectStore: { getState: vi.fn(() => ({ setSelectedLayerId: vi.fn() })) },
}))

const mockMap = {
  addInteraction: vi.fn(),
  removeInteraction: vi.fn(),
  on: vi.fn(),
  un: vi.fn(),
  getViewport: vi.fn(() => ({ addEventListener: vi.fn(), removeEventListener: vi.fn() })),
}

vi.mock('@/contexts/MapContext', () => ({
  useMap: vi.fn(() => ({
    map: mockMap,
    tileGrid: {},
    serverZByOlZ: [],
    vectorSource: {},
    vectorLayer: {},
  })),
}))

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
