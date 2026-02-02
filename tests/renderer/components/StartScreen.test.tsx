import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { StartScreen } from '@renderer/components/StartScreen'
import { installMockWindowApi } from '@/test/utils/mockElectronApi'
import { mockFetchOnceJson } from '@/test/utils/mockFetch'

const listProjectsMock = vi.fn()

vi.mock('@renderer/lib/api/generated', () => ({
  listProjects: (...args: unknown[]) => listProjectsMock(...args),
  createProject: vi.fn(),
  dtmMetadata: vi.fn(),
  dtmToCog: vi.fn(),
  openProject: vi.fn(),
}))

describe('StartScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    listProjectsMock.mockReset()
  })

  it('renders projects from the listProjects call', async () => {
    listProjectsMock.mockResolvedValue({
      data: [
        {
          projectId: 'proj_123',
          name: 'Sample Project',
          updatedAt: 1_700_000_000_000,
          cogPath: '/data/terrain.cog.tif',
          epsg: 'EPSG:3857',
        },
      ],
      status: 200,
    })

    const cleanupMock = installMockWindowApi()
    const cleanupFetch = mockFetchOnceJson({ data: [], status: 200 })

    render(<StartScreen onCreateProject={vi.fn()} onOpenProject={vi.fn()} />)

    expect(await screen.findByTestId('project-name')).toHaveTextContent('Sample Project')

    cleanupMock()
    cleanupFetch()
  })
})
