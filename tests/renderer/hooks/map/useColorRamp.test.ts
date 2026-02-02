import { describe, it, expect, vi } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useColorRamp } from '@/hooks/map/useColorRamp'
import type { StyleVariables } from '@/lib/map/types'

const STABLE_MAP = {
  on: vi.fn(),
  un: vi.fn(),
  once: vi.fn(),
}

const STABLE_TILE_GRID = {}

vi.mock('@/lib/map-utils', () => ({
  getViewportElevationStats: vi.fn(() => ({ min: 100, max: 500 })),
}))

const setViewportElevationRange = vi.fn()
vi.mock('@/stores/project', () => ({
  useProjectStore: vi.fn((selector: any) =>
    selector({
      colorRampLocked: false,
      setViewportElevationRange,
    })
  ),
}))

vi.mock('@/contexts/MapContext', () => ({
  useMap: () => ({
    map: STABLE_MAP,
    tileGrid: STABLE_TILE_GRID,
    serverZByOlZ: [],
    vectorSource: {},
    vectorLayer: {},
  }),
}))

describe('useColorRamp', () => {
  it('updates style variables on refresh even when locked is false', () => {
    const colorLayer = { updateStyleVariables: vi.fn() } as any
    const updateStyleVariables = vi.fn()

    const { result } = renderHook(() =>
      useColorRamp({
        colorLayer,
        elevationRange: [0, 1000] as [number, number],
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
    } satisfies StyleVariables)
    expect(setViewportElevationRange).toHaveBeenCalledWith([100, 500])
  })
})
