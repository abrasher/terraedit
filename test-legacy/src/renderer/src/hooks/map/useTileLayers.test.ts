import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

// Create STABLE object references for useMap mock to prevent infinite re-renders
// The main effect in useTileLayers depends on map and tileGrid, so these must be stable
const STABLE_MAP = { kind: 'map' }
const STABLE_GRID = { kind: 'grid' }
const STABLE_SERVER_Z = [0, 1, 2]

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
    updateEditVersion: vi.fn(async () => {}),
    updateStyleVariables: vi.fn(),
  }
  return {
    storeState: { hillshadeParams: { sunEl: 45 } as any },
    manager,
    created: vi.fn(),
  }
})

vi.mock('@renderer/stores/project', () => ({
  useProjectStore: (selector: any) => selector(mocks.storeState),
}))

vi.mock('@renderer/lib/map/tile-layer-manager', () => ({
  TileLayerManager: class {
    constructor() {
      mocks.created()
      return mocks.manager
    }
  },
}))

vi.mock('@renderer/contexts/MapContext', () => ({
  useMap: () => ({
    map: STABLE_MAP,
    tileGrid: STABLE_GRID,
    serverZByOlZ: STABLE_SERVER_Z,
    vectorSource: {},
    vectorLayer: {},
  }),
}))

import { useTileLayers } from './useTileLayers'

describe('useTileLayers', () => {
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
      editVersion: 1,
      hillshadeEnabled: false,
    }

    const { rerender } = renderHook((props) => useTileLayers(props as any), {
      initialProps: baseProps,
    })

    // Flush initial async effects (editVersion swap)
    await act(async () => {})

    expect(mocks.created).toHaveBeenCalledTimes(1)

    act(() => {
      mocks.storeState.hillshadeParams = { sunEl: 20 }
      rerender({ ...baseProps, hillshadeEnabled: true })
    })

    await act(async () => {})

    // Manager should not be disposed/recreated; incremental setters should run.
    expect(mocks.created).toHaveBeenCalledTimes(1)
    expect(mocks.manager.dispose).toHaveBeenCalledTimes(0)
    expect(mocks.manager.setHillshadeEnabled).toHaveBeenCalledWith(true)
    expect(mocks.manager.setHillshadeStyleVariables).toHaveBeenCalledWith({ sunEl: 20 })
  })
})
