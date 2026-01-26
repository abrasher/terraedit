import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { TerrainPanel } from './TerrainPanel'
import { useProjectStore } from '@renderer/stores/project'

// Mock the store
vi.mock('@renderer/stores/project', () => ({
  useProjectStore: vi.fn(),
}))

// Mock panel API
const mockPanelApi = {
  onDidDimensionsChange: vi.fn(() => ({ dispose: vi.fn() })),
  onDidVisibilityChange: vi.fn(() => ({ dispose: vi.fn() })),
} as unknown as import('dockview').DockviewPanelApi

const mockContainerApi = {} as unknown as import('dockview').DockviewApi

describe('TerrainPanel', () => {
  beforeEach(() => {
    vi.mocked(useProjectStore).mockImplementation((selector) =>
      selector({
        hillshadeParams: { sunEl: 45, sunAz: 315, vert: 1.5, ambient: 0.2 },
        setHillshadeParams: vi.fn(),
      } as unknown as ReturnType<typeof useProjectStore.getState>)
    )
  })

  it('renders hillshade sliders', () => {
    render(<TerrainPanel api={mockPanelApi} containerApi={mockContainerApi} params={{}} />)

    // Check for label text (the labels exist but are associated with non-labellable span sliders)
    expect(screen.getByText('Sun Elevation')).toBeInTheDocument()
    expect(screen.getByText('Sun Azimuth')).toBeInTheDocument()
    expect(screen.getByText('Vertical Exaggeration')).toBeInTheDocument()
    expect(screen.getByText('Ambient')).toBeInTheDocument()

    // Check for sliders via role
    const sliders = screen.getAllByRole('slider')
    expect(sliders).toHaveLength(4)
  })

  it('displays current values', () => {
    render(<TerrainPanel api={mockPanelApi} containerApi={mockContainerApi} params={{}} />)

    expect(screen.getByText('45°')).toBeInTheDocument()
    expect(screen.getByText('315°')).toBeInTheDocument()
    expect(screen.getByText('1.5×')).toBeInTheDocument()
    expect(screen.getByText('0.20')).toBeInTheDocument()
  })
})
