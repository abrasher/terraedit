import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useDrawingTools } from '@/hooks/map/useDrawingTools'
import type { UndoManager } from '@/lib/undo'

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

vi.mock('@/lib/undo', () => ({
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

vi.mock('@/lib/map-utils', () => ({
  getElevationAtCoordinate: vi.fn(() => 123),
}))

vi.mock('@/lib/edits/channelSampling', () => ({
  applyChannelSampling: vi.fn(),
}))

vi.mock('@/lib/api/generated', () => ({
  sampleCrossSection: vi.fn(),
}))

vi.mock('@/stores/project', () => ({
  useProjectStore: { getState: () => ({}) },
}))

const mockMap = {
  addInteraction: vi.fn(),
  removeInteraction: vi.fn(),
}

const mockVectorSource = {
  removeFeature: vi.fn(),
}

vi.mock('@/contexts/MapContext', () => ({
  useMap: () => ({
    map: mockMap,
    tileGrid: {},
    serverZByOlZ: [],
    vectorSource: mockVectorSource,
    vectorLayer: {},
  }),
}))

describe('useDrawingTools', () => {
  beforeEach(() => {
    lastDrawendHandler = null
    mockMap.addInteraction.mockClear()
    mockMap.removeInteraction.mockClear()
  })

  it('does not recreate draw interaction when colorLayer changes', () => {
    const undoManager = {
      getSyncQueue: vi.fn(() => ({ enqueueFeatureSync: vi.fn() })),
    } as unknown as UndoManager

    const baseProps = {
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

    expect(mockMap.addInteraction).toHaveBeenCalledTimes(1)
    expect(mockMap.removeInteraction).toHaveBeenCalledTimes(0)

    act(() => {
      rerender({ colorLayer: { id: 'layer-1' } as any })
    })

    expect(mockMap.addInteraction).toHaveBeenCalledTimes(1)
    expect(mockMap.removeInteraction).toHaveBeenCalledTimes(0)
  })

  it('uses latest colorLayer when computing berm endpoint elevations', async () => {
    const enqueueFeatureSync = vi.fn()
    const undoManager = {
      getSyncQueue: vi.fn(() => ({ enqueueFeatureSync })),
    } as unknown as UndoManager

    const feature = {
      set: vi.fn(),
      getGeometry: vi.fn(() => ({
        getType: vi.fn(() => 'LineString'),
        getCoordinates: vi.fn(() => [[0, 0]]),
      })),
    } as any

    const { rerender } = renderHook(
      ({ colorLayer }) =>
        useDrawingTools({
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

    await act(async () => {
      lastDrawendHandler?.({ feature })
    })

    expect(feature.set).toHaveBeenCalledWith('elevations', [123, 123])
    expect(enqueueFeatureSync).toHaveBeenCalledWith('edit-1')
  })
})
