import { describe, it, expect, vi } from 'vitest'
import { render, waitFor } from '@testing-library/react'
import { installMockWindowApi } from '@/test/utils/mockElectronApi'

const mocks = vi.hoisted(() => {
  const vectorSource = { addFeature: vi.fn(), getFeatureById: vi.fn(() => null) }
  const buildingsSource = { addFeature: vi.fn(), getFeatureById: vi.fn(() => null), clear: vi.fn() }
  return {
    getEditsSnapshot: vi.fn(),
    vectorSource,
    buildingsSource,
    vectorLayer: { changed: vi.fn() },
    buildingsLayer: { setVisible: vi.fn() },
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
vi.mock('@renderer/lib/api/generated', () => ({
  updateProject: vi.fn(async () => ({ status: 200, data: {} })),
  buildingsSnapshot: vi.fn(async () => ({
    status: 200,
    data: { buildingsVersion: 0, defaultHeightM: 5, layerLocked: false, totalCount: 0 },
  })),
  listBuildings: vi.fn(async () => ({
    status: 200,
    data: {
      items: [],
      snapshot: { buildingsVersion: 0, defaultHeightM: 5, layerLocked: false, totalCount: 0 },
      terrainVersion: '1:0',
    },
  })),
  queryBuildings: vi.fn(async () => ({
    status: 200,
    data: {
      items: [],
      snapshot: { buildingsVersion: 0, defaultHeightM: 5, layerLocked: false, totalCount: 0 },
      terrainVersion: '1:0',
    },
  })),
}))

const STABLE_MAP = {
  on: vi.fn(),
  un: vi.fn(),
  getSize: vi.fn(() => [1024, 768]),
  getView: vi.fn(() => ({
    calculateExtent: vi.fn(() => [0, 0, 1, 1]),
  })),
} as any
const STABLE_TILE_GRID = {} as any
const STABLE_SERVER_Z = [0]
const STABLE_SERVER_RES = [1]
const STABLE_UNDO_MANAGER = {} as any
const STABLE_COLOR_RAMP = { handleRefreshColorRamp: vi.fn() }
const STABLE_INTERACTIONS = {
  cursorCoords: null,
  cursorElevation: null,
  controlPointEditor: null,
  closeControlPointEditor: vi.fn(),
  setControlPointAbsoluteElevation: vi.fn(),
  setControlPointRelativeElevation: vi.fn(),
  deleteControlPoint: vi.fn(),
}
const STABLE_TILE_LAYERS = {
  colorLayer: null,
  isSwapping: false,
  updateStyleVariables: vi.fn(),
}

vi.mock('@renderer/hooks/map', () => ({
  useMapInitialization: () => ({
    map: STABLE_MAP,
    tileGrid: STABLE_TILE_GRID,
    serverZByOlZ: STABLE_SERVER_Z,
    serverResolutionByOlZ: STABLE_SERVER_RES,
    vectorSource: mocks.vectorSource,
    vectorLayer: mocks.vectorLayer,
    buildingsSource: mocks.buildingsSource,
    buildingsLayer: mocks.buildingsLayer,
    isLoading: false,
    error: null,
  }),
  useUndoSystem: () => ({ undoManager: STABLE_UNDO_MANAGER }),
  useTileLayers: () => STABLE_TILE_LAYERS,
  useColorRamp: () => STABLE_COLOR_RAMP,
  useMapInteractions: () => STABLE_INTERACTIONS,
  useBuildingInteractions: () => {},
  useDrawingTools: () => {},
}))

vi.mock('@renderer/stores/project', () => ({
  useProjectStore: Object.assign((selector: any) => selector(mocks.storeState), {
    getState: () => ({ setProject: mocks.setProject }),
  }),
}))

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

import { MapView } from '@renderer/components/MapView'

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

    const cleanupMock = installMockWindowApi()

    const { rerender } = render(<MapView project={project} onBackToStart={() => {}} />)

    await waitFor(() => expect(mocks.getEditsSnapshot).toHaveBeenCalledTimes(1))
    expect(mocks.vectorSource.addFeature).toHaveBeenCalledTimes(1)
    expect(mocks.storeState.applyEditsSnapshot).toHaveBeenCalledTimes(1)

    rerender(<MapView project={project} onBackToStart={() => {}} />)

    await waitFor(() => expect(mocks.getEditsSnapshot).toHaveBeenCalledTimes(1))
    expect(mocks.vectorSource.addFeature).toHaveBeenCalledTimes(1)

    cleanupMock()
  })
})
