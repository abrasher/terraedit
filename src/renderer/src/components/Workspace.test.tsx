import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { Workspace, WorkspaceHandle } from './Workspace'
import type { ProjectOpenResponse } from '@renderer/lib/api/generated/schemas'

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {}
  return {
    getItem: vi.fn((key: string) => store[key] || null),
    setItem: vi.fn((key: string, value: string) => {
      store[key] = value
    }),
    removeItem: vi.fn((key: string) => {
      delete store[key]
    }),
    clear: vi.fn(() => {
      store = {}
    }),
    _getStore: () => store,
  }
})()
Object.defineProperty(globalThis, 'localStorage', { value: localStorageMock })

// Mock ResizeObserver (required by Dockview)
class MockResizeObserver {
  observe = vi.fn()
  unobserve = vi.fn()
  disconnect = vi.fn()
}
globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver

const mockProject: ProjectOpenResponse = {
  project: {
    projectId: 'test-project',
    name: 'Test Project',
    sourceDtmPath: '/path/to/dtm.tif',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    schemaVersion: 1,
    layers: [],
    hillshadeEnabled: false,
  },
  cogMetadata: {
    path: '/path/to/cog.tif',
    epsg: 'EPSG:32632',
    bounds: [0, 0, 1000, 1000],
    resolution: [1, 1],
    size: [1000, 1000],
    elevationRange: [0, 100],
  },
}
const mockOnBackToStart = vi.fn()

describe('Workspace', () => {
  beforeEach(() => {
    localStorageMock.clear()
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders Dockview with default layout', async () => {
    render(<Workspace project={mockProject} onBackToStart={mockOnBackToStart} />)

    // Dockview should initialize and render the Map panel (which uses renderer='always')
    await waitFor(() => {
      expect(screen.getByTestId('map-view')).toBeInTheDocument()
    })

    // Map panel header is hidden, so no "Map" tab visible
    // Side panel tabs should be present
    expect(screen.getByText('Layers')).toBeInTheDocument()
    expect(screen.getByText('Terrain')).toBeInTheDocument()
    expect(screen.getByText('Debug')).toBeInTheDocument()
  })
})

describe('Workspace panel methods', () => {
  beforeEach(() => {
    localStorageMock.clear()
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('showPanel activates existing panel', async () => {
    const ref = createRef<WorkspaceHandle>()
    render(<Workspace ref={ref} project={mockProject} onBackToStart={mockOnBackToStart} />)

    await waitFor(() => {
      expect(screen.getByTestId('map-view')).toBeInTheDocument()
    })

    // Panel should already exist, showPanel should just activate it
    ref.current?.showPanel('panel-layers')

    // Verify panel is still present (not duplicated)
    expect(screen.getAllByText('Layers')).toHaveLength(1)
  })

  it('resetLayout clears and rebuilds default layout', async () => {
    const ref = createRef<WorkspaceHandle>()
    render(<Workspace ref={ref} project={mockProject} onBackToStart={mockOnBackToStart} />)

    await waitFor(() => {
      expect(screen.getByTestId('map-view')).toBeInTheDocument()
    })

    ref.current?.resetLayout()

    // Should clear any stale layout data and rebuild
    await waitFor(() => {
      expect(screen.getByTestId('map-view')).toBeInTheDocument()
    })
  })

  it('exposes showPanel and resetLayout through ref', async () => {
    const ref = createRef<WorkspaceHandle>()
    render(<Workspace ref={ref} project={mockProject} onBackToStart={mockOnBackToStart} />)

    await waitFor(() => {
      expect(ref.current).not.toBeNull()
    })

    expect(typeof ref.current?.showPanel).toBe('function')
    expect(typeof ref.current?.resetLayout).toBe('function')
  })
})
