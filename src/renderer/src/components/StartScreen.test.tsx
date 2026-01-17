import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { StartScreen } from './StartScreen'

const mockUseListProjects = vi.fn()

vi.mock('@renderer/lib/api/generated', () => ({
  useListProjects: () => mockUseListProjects(),
}))

vi.mock('@renderer/lib/projects/api', () => ({
  createProject: vi.fn(),
  getDTMMetadata: vi.fn(),
  convertDTMToCOG: vi.fn(),
  selectDTMFile: vi.fn(),
  openProject: vi.fn(),
}))

// TODO: Re-enable after edit-persistence spec implementation
describe.skip('StartScreen', () => {
  beforeEach(() => {
    mockUseListProjects.mockReset()
  })

  it('renders projects from the list hook', () => {
    mockUseListProjects.mockReturnValue({
      data: [
        {
          project_id: 'proj_123',
          name: 'Sample Project',
          updated_at: 1700000000000,
          cog_path: '/data/terrain.cog.tif',
          epsg: 'EPSG:3857',
        },
      ],
      isLoading: false,
      error: null,
    })

    render(<StartScreen onCreateProject={vi.fn()} onOpenProject={vi.fn()} />)

    expect(screen.getByTestId('project-name')).toHaveTextContent('Sample Project')
  })
})
