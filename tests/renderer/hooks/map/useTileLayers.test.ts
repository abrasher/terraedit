import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useTileLayers } from '@/hooks/map/useTileLayers'

const mocks = vi.hoisted(() => {
  const manager = {
    initialize: vi.fn(),
    dispose: vi.fn(),
    getColorLayer: vi.fn(() => ({ kind: 'color' })),
    getHillshadeLayer: vi.fn(() => ({ kind: 'hillshade' })),
    getDataSource: vi.fn(() => ({ kind: 'source' })),
    getIsSwapping: vi.fn(() => false),
    setHillshadeEnabled: vi.fn(),
    setHillshadeStyleVariables: vi.fn(),
    updateTerrainVersion: vi.fn(async () => {}),
    updateStyleVariables: vi.fn(),
  }
  return {
    storeState: { hillshadeParams: { sunEl: 45 } as any },
    manager,
    created: vi.fn(),
  }
})

vi.mock('@/stores/project', () => ({
  useProjectStore: vi.fn((selector: any) => selector(mocks.storeState)),
}))

vi.mock('@/lib/map/tile-layer-manager', () => ({
  TileLayerManager: class {
    constructor() {
      mocks.created()
      Object.assign(this, mocks.manager)
    }
  },
}))

const STABLE_MAP = { kind: 'map' }
const STABLE_TILE_GRID = { kind: 'grid' }
const STABLE_VECTOR_SOURCE = {}
const STABLE_VECTOR_LAYER = {}
const STABLE_SERVER_Z = [0, 1, 2]
const STABLE_SERVER_RES = [4, 2, 1]

vi.mock('@/contexts/MapContext', () => ({
  useMap: vi.fn(() => ({
    map: STABLE_MAP,
    tileGrid: STABLE_TILE_GRID,
    serverZByOlZ: STABLE_SERVER_Z,
    serverResolutionByOlZ: STABLE_SERVER_RES,
    vectorSource: STABLE_VECTOR_SOURCE,
    vectorLayer: STABLE_VECTOR_LAYER,
  })),
}))

describe.skip('useTileLayers (async effects)', () => {
  beforeEach(() => {
    mocks.storeState.hillshadeParams = { sunEl: 45 }
    mocks.created.mockClear()
    mocks.manager.initialize.mockClear()
    mocks.manager.dispose.mockClear()
    mocks.manager.setHillshadeEnabled.mockClear()
    mocks.manager.setHillshadeStyleVariables.mockClear()
  })

  it('does not recreate TileLayerManager when hillshade settings change', async () => {
    const baseProps = {
      projectId: 'p1',
      projection: 'EPSG:1234',
      elevationRange: [0, 100] as [number, number],
      terrainVersion: '1:0',
      hillshadeEnabled: false,
    }

    const { rerender } = renderHook((props) => useTileLayers(props as any), {
      initialProps: baseProps,
    })

    await act(async () => {})

    expect(mocks.created).toHaveBeenCalledTimes(1)

    act(() => {
      mocks.storeState.hillshadeParams = { sunEl: 20 }
      rerender({ ...baseProps, hillshadeEnabled: true })
    })

    await act(async () => {})

    expect(mocks.created).toHaveBeenCalledTimes(1)
    expect(mocks.manager.dispose).toHaveBeenCalledTimes(0)
    expect(mocks.manager.setHillshadeEnabled).toHaveBeenCalledWith(true)
    expect(mocks.manager.setHillshadeStyleVariables).toHaveBeenCalledWith({ sunEl: 20 })
  })
})
