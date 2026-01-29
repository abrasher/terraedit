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

import { useColorRamp } from './useColorRamp'

describe('useColorRamp', () => {
  it('updates style variables on refresh even when locked is false', () => {
    const map = {
      on: vi.fn(),
      un: vi.fn(),
      once: vi.fn(),
    } as any
    const colorLayer = { updateStyleVariables: vi.fn() } as any
    const updateStyleVariables = vi.fn()

    const { result } = renderHook(() =>
      useColorRamp({
        map,
        colorLayer,
        elevationRange: [0, 1000],
        isMapInitialized: true,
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
