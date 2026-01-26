import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { Workspace } from './Workspace'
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

    // Check that Dockview tabs are present for all panels
    expect(screen.getByText('Map')).toBeInTheDocument()
    expect(screen.getByText('Layers')).toBeInTheDocument()
    expect(screen.getByText('Terrain')).toBeInTheDocument()
    expect(screen.getByText('Debug')).toBeInTheDocument()
  })

  it('clears corrupted storage and loads default layout', async () => {
    localStorageMock.getItem.mockReturnValueOnce('invalid json{')

    render(<Workspace project={mockProject} onBackToStart={mockOnBackToStart} />)

    await waitFor(() => {
      expect(localStorageMock.removeItem).toHaveBeenCalledWith('dockview.layout.v1')
      expect(screen.getByTestId('map-view')).toBeInTheDocument()
    })
  })

  it('attempts to load saved layout from localStorage', async () => {
    // Provide valid JSON that will fail Dockview's fromJSON (missing required fields)
    // This tests that we attempt to load and gracefully fall back
    localStorageMock.getItem.mockReturnValueOnce('{"panels":[]}')

    render(<Workspace project={mockProject} onBackToStart={mockOnBackToStart} />)

    // Should have attempted to read from localStorage
    await waitFor(() => {
      expect(localStorageMock.getItem).toHaveBeenCalledWith('dockview.layout.v1')
    })

    // Should still render the default layout after failed load
    await waitFor(() => {
      expect(screen.getByTestId('map-view')).toBeInTheDocument()
    })
  })
})
