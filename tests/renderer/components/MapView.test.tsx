import { describe, it, expect, vi } from 'vitest'
import { render, waitFor } from '@testing-library/react'
import { installMockWindowApi } from '@/test/utils/mockElectronApi'
import { mockFetchOnceJson } from '@/test/utils/mockFetch'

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
    map: {} as any,
    tileGrid: {} as any,
    serverZByOlZ: [0],
    vectorSource: mocks.vectorSource,
    vectorLayer: mocks.vectorLayer,
    isLoading: false,
    error: null,
  }),
  useUndoSystem: () => ({ undoManager: {} as any }),
  useTileLayers: () => ({
    colorLayer: null,
    isSwapping: false,
    updateStyleVariables: vi.fn(),
  }),
  useColorRamp: () => ({ handleRefreshColorRamp: vi.fn() }),
  useMapInteractions: () => ({ cursorCoords: null, cursorElevation: null }),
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
