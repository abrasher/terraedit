import { describe, it, expect, vi } from 'vitest'
import { renderHook, act } from '@testing-library/react'

vi.mock('@renderer/lib/map-utils', () => ({
  getViewportElevationStats: vi.fn(() => ({ min: 100, max: 500 })),
}))

const setViewportElevationRange = vi.fn()
vi.mock('@renderer/stores/project', () => ({
  useProjectStore: vi.fn((selector: any) =>
    selector({
      colorRampLocked: false,
      setViewportElevationRange,
    })
  ),
}))

// Stable object references to prevent potential infinite re-render loops
const STABLE_MAP = {
  on: vi.fn(),
  un: vi.fn(),
  once: vi.fn(),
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

import { useColorRamp } from './useColorRamp'

describe('useColorRamp', () => {
  it('updates style variables on refresh even when locked is false', () => {
    const colorLayer = { updateStyleVariables: vi.fn() } as any
    const updateStyleVariables = vi.fn()

    const { result } = renderHook(() =>
      useColorRamp({
        colorLayer,
        elevationRange: [0, 1000],
        updateStyleVariables,
      })
    )

    act(() => {
      result.current.handleRefreshColorRamp()
    })

    expect(updateStyleVariables).toHaveBeenCalledWith({
      minElev: 100,
      q1: 200,
      q2: 300,
      q3: 400,
      maxElev: 500,
    })
    expect(setViewportElevationRange).toHaveBeenCalledWith([100, 500])
  })
})
