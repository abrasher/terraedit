import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { DebugPanel } from './DebugPanel'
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

describe('DebugPanel', () => {
  it('renders viewport stats', () => {
    vi.mocked(useProjectStore).mockImplementation((selector) =>
      selector({
        viewportStats: { min: 100.5, max: 500.25 },
      } as unknown as ReturnType<typeof useProjectStore.getState>)
    )

    render(<DebugPanel api={mockPanelApi} containerApi={mockContainerApi} params={{}} />)

    expect(screen.getByText('Min Elevation')).toBeInTheDocument()
    expect(screen.getByText('100.50 m')).toBeInTheDocument()
    expect(screen.getByText('Max Elevation')).toBeInTheDocument()
    expect(screen.getByText('500.25 m')).toBeInTheDocument()
  })

  it('renders placeholder when no stats', () => {
    vi.mocked(useProjectStore).mockImplementation((selector) =>
      selector({
        viewportStats: null,
      } as unknown as ReturnType<typeof useProjectStore.getState>)
    )

    render(<DebugPanel api={mockPanelApi} containerApi={mockContainerApi} params={{}} />)

    expect(screen.getAllByText('—')).toHaveLength(2)
  })
})
