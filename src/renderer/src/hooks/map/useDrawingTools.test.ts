import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

let lastDrawendHandler: ((event: any) => void) | null = null

vi.mock('ol/interaction', () => {
  return {
    Draw: class {
      on = vi.fn((eventName: string, handler: any) => {
        if (eventName === 'drawend') {
          lastDrawendHandler = handler
        }
      })
    },
  }
})

vi.mock('@renderer/lib/undo', () => ({
  createFeature: vi.fn(() => ({
    geometry: {
      type: 'LineString',
      coordinates: [
        [0, 0],
        [1, 1],
      ],
    },
    properties: { id: 'edit-1' },
  })),
}))

vi.mock('@renderer/lib/map-utils', () => ({
  getElevationAtCoordinate: vi.fn(() => 123),
}))

vi.mock('@renderer/lib/edits/channelSampling', () => ({
  applyChannelSampling: vi.fn(),
}))

vi.mock('@renderer/lib/api/generated', () => ({
  sampleCrossSection: vi.fn(),
}))

vi.mock('@renderer/stores/project', () => ({
  useProjectStore: { getState: () => ({}) },
}))

import { useDrawingTools } from './useDrawingTools'

describe('useDrawingTools', () => {
  beforeEach(() => {
    lastDrawendHandler = null
  })

  it('does not recreate draw interaction when colorLayer changes', () => {
    const map = {
      addInteraction: vi.fn(),
      removeInteraction: vi.fn(),
    } as any

    const vectorSource = {
      removeFeature: vi.fn(),
    } as any

    const undoManager = {
      getSyncQueue: () => ({ enqueueFeatureSync: vi.fn() }),
    } as any

    const baseProps = {
      map,
      vectorSource,
      undoManager,
      projectId: 'p1',
      drawMode: 'linestring' as const,
      channelDefaults: {} as any,
      onDrawComplete: vi.fn(),
      onError: vi.fn(),
    }

    const { rerender } = renderHook(
      ({ colorLayer }) => useDrawingTools({ ...baseProps, colorLayer }),
      { initialProps: { colorLayer: null as any } }
    )

    expect(map.addInteraction).toHaveBeenCalledTimes(1)
    expect(map.removeInteraction).toHaveBeenCalledTimes(0)

    act(() => {
      rerender({ colorLayer: { id: 'layer-1' } as any })
    })

    // colorLayer changes should not tear down / recreate Draw
    expect(map.addInteraction).toHaveBeenCalledTimes(1)
    expect(map.removeInteraction).toHaveBeenCalledTimes(0)
  })

  it('uses latest colorLayer when computing berm endpoint elevations', async () => {
    const map = {
      addInteraction: vi.fn(),
      removeInteraction: vi.fn(),
    } as any

    const vectorSource = {
      removeFeature: vi.fn(),
    } as any

    const enqueueFeatureSync = vi.fn()
    const undoManager = {
      getSyncQueue: () => ({ enqueueFeatureSync }),
    } as any

    const feature = {
      set: vi.fn(),
      getGeometry: vi.fn(() => ({ getType: () => 'LineString', getCoordinates: () => [[0, 0]] })),
    } as any

    const { rerender } = renderHook(
      ({ colorLayer }) =>
        useDrawingTools({
          map,
          vectorSource,
          undoManager,
          projectId: 'p1',
          drawMode: 'linestring',
          channelDefaults: {} as any,
          colorLayer,
          onDrawComplete: vi.fn(),
          onError: vi.fn(),
        }),
      { initialProps: { colorLayer: null as any } }
    )

    act(() => {
      rerender({ colorLayer: { id: 'layer-2' } as any })
    })

    // Invoke drawend handler and ensure it sees latest colorLayer via ref
    await act(async () => {
      await lastDrawendHandler?.({ feature })
    })

    expect(feature.set).toHaveBeenCalledWith('elevations', [123, 123])
    expect(enqueueFeatureSync).toHaveBeenCalledWith('edit-1')
  })
})
