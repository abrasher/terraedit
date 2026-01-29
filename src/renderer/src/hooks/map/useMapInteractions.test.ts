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

import { useMapInteractions } from './useMapInteractions'

describe('useMapInteractions', () => {
  it('returns null cursor state by default', () => {
    const map = {
      addInteraction: vi.fn(),
      removeInteraction: vi.fn(),
      on: vi.fn(),
      un: vi.fn(),
      getViewport: () => ({ addEventListener: vi.fn(), removeEventListener: vi.fn() }),
    } as any

    const { result } = renderHook(() =>
      useMapInteractions({
        map,
        vectorSource: {} as any,
        colorLayer: null,
        undoManager: null,
        isMapInitialized: true,
      })
    )

    expect(result.current.cursorCoords).toBeNull()
    expect(result.current.cursorElevation).toBeNull()
  })
})
