import { describe, it, expect, vi } from 'vitest'
import { render, waitFor } from '@testing-library/react'

// Create STABLE object references to prevent infinite re-render loops.
// Hooks like useTileLayers compute configKey from map/tileGrid refs - if these
// change every render, effects re-run infinitely causing OOM.
const STABLE_MAP = {} as any
const STABLE_TILE_GRID = {} as any
const STABLE_SERVER_Z = [0]
const STABLE_UNDO_MANAGER = {} as any
const STABLE_UPDATE_STYLE_VARS = vi.fn()
const STABLE_REFRESH_COLOR_RAMP = vi.fn()

const mocks = vi.hoisted(() => {
  const vectorSource = { addFeature: vi.fn(), getFeatureById: vi.fn(() => null) }
  return {
    getEditsSnapshot: vi.fn(),
    vectorSource,
    vectorLayer: { changed: vi.fn() },
    applyEditsSnapshot: vi.fn(),
    setProject: vi.fn(),
    storeState: {
      hillshadeEnabled: false,
      setHillshadeEnabled: vi.fn(),
      projectId: null as any,
      layers: [],
      applyEditsSnapshot: vi.fn(),
      editVersion: 1,
      channelDefaults: {},
    },
  }
})

vi.mock('@renderer/lib/edits/sync', () => ({ getEditsSnapshot: mocks.getEditsSnapshot }))

vi.mock('@renderer/hooks/map', () => ({
  useMapInitialization: () => ({
    map: STABLE_MAP,
    tileGrid: STABLE_TILE_GRID,
    serverZByOlZ: STABLE_SERVER_Z,
    vectorSource: mocks.vectorSource,
    vectorLayer: mocks.vectorLayer,
    isLoading: false,
    error: null,
  }),
  useUndoSystem: () => ({ undoManager: STABLE_UNDO_MANAGER }),
  useTileLayers: () => ({
    colorLayer: null,
    isSwapping: false,
    updateStyleVariables: STABLE_UPDATE_STYLE_VARS,
  }),
  useColorRamp: () => ({ handleRefreshColorRamp: STABLE_REFRESH_COLOR_RAMP }),
  useMapInteractions: () => ({ cursorCoords: null, cursorElevation: null }),
  useDrawingTools: () => {},
}))

vi.mock('@renderer/stores/project', () => ({
  useProjectStore: Object.assign((selector: any) => selector(mocks.storeState), {
    getState: () => ({ setProject: mocks.setProject }),
  }),
}))

// Stub child components to keep render light
vi.mock('@renderer/components/FloatingToolbar', () => ({
  FloatingToolbar: () => null,
}))
vi.mock('@renderer/components/SettingsSidebar', () => ({
  SettingsSidebar: () => null,
}))
vi.mock('@renderer/components/StatusBar', () => ({
  StatusBar: () => null,
}))
vi.mock('@renderer/components/ui/ErrorDialog', () => ({
  ErrorDialog: () => null,
}))

import { MapView } from './MapView'

describe('MapView', () => {
  it('loads edits only once (guarded)', async () => {
    mocks.getEditsSnapshot.mockResolvedValue({
      editVersion: 1,
      features: [
        {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: [
              [0, 0],
              [1, 1],
            ],
          },
          properties: { id: 'e1', type: 'berm', enabled: true, createdAt: Date.now() },
        },
      ],
      layerOrder: ['e1'],
      layerNames: { e1: 'Layer 1' },
    })

    const project = {
      cogMetadata: {
        bounds: [0, 0, 1, 1],
        elevationRange: [0, 100],
        epsg: 'EPSG:1234',
      },
      project: {
        projectId: 'p1',
        name: 'Test',
        cogPath: null,
        colorRampLocked: false,
        lockedElevationRange: null,
      },
    } as any

    const { rerender } = render(<MapView project={project} onBackToStart={() => {}} />)

    await waitFor(() => expect(mocks.getEditsSnapshot).toHaveBeenCalledTimes(1))
    expect(mocks.vectorSource.addFeature).toHaveBeenCalledTimes(1)
    expect(mocks.storeState.applyEditsSnapshot).toHaveBeenCalledTimes(1)

    rerender(<MapView project={project} onBackToStart={() => {}} />)

    // didLoadEditsRef prevents duplicate loads
    await waitFor(() => expect(mocks.getEditsSnapshot).toHaveBeenCalledTimes(1))
    expect(mocks.vectorSource.addFeature).toHaveBeenCalledTimes(1)
  })
})
