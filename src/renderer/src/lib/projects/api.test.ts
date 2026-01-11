import { describe, it, expect, vi, beforeEach } from 'vitest'
import { listProjects, createProject, openProject, getDTMMetadata, convertDTMToCOG } from './api'

const mockWindow = {
  electron: {
    ipcRenderer: {
      invoke: vi.fn(),
    },
  },
  api: {
    'api/projects/list': vi.fn(),
    'api/projects/create': vi.fn(),
    'api/projects/open': vi.fn(),
    'api/dtm/metadata': vi.fn(),
    'api/cog/convert': vi.fn(),
  },
}

Object.assign(window, mockWindow)

describe('project API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('lists projects', async () => {
    const mockBackendProjects = [{ project_id: '1', name: 'Test', updated_at: 1700000000000 }]
    mockWindow.api['api/projects/list'].mockResolvedValue(mockBackendProjects)

    const result = await listProjects()
    expect(result[0].id).toBe('1')
    expect(result[0].name).toBe('Test')
    expect(mockWindow.api['api/projects/list']).toHaveBeenCalled()
  })

  it('creates project', async () => {
    const mockResponse = {
      project: {
        project_id: '2',
        name: 'New',
        created_at: 1700000000000,
        updated_at: 1700000000000,
        source_dtm_path: '/test.tif',
        cog_path: '/test.cog.tif',
      },
      cog_metadata: { width: 100, height: 100 },
    }
    mockWindow.api['api/projects/create'].mockResolvedValue(mockResponse)

    const result = await createProject({ name: 'New', dtmPath: '/test.tif' })
    expect(result.id).toBe('2')
    expect(result.name).toBe('New')
    expect(mockWindow.api['api/projects/create']).toHaveBeenCalledWith({
      name: 'New',
      dtmPath: '/test.tif',
    })
  })

  it('opens project', async () => {
    const mockResponse = {
      project: {
        project_id: '3',
        name: 'Test Project',
        created_at: 1700000000000,
        updated_at: 1700000000000,
        source_dtm_path: '/test.tif',
        cog_path: '/test.cog.tif',
      },
      cog_metadata: { width: 100, height: 100 },
    }
    mockWindow.api['api/projects/open'].mockResolvedValue(mockResponse)

    const result = await openProject('3')
    expect(result.id).toBe('3')
    expect(result.name).toBe('Test Project')
    expect(mockWindow.api['api/projects/open']).toHaveBeenCalledWith({ projectId: '3' })
  })

  it('gets DTM metadata', async () => {
    const mockMetadata = {
      width: 256,
      height: 256,
      bounds: [0, 0, 256, 256],
      projection: 'EPSG:3857',
      tileSize: 256,
      zoomLevels: [0, 1, 2],
    }
    mockWindow.api['api/dtm/metadata'].mockResolvedValue(mockMetadata)

    const result = await getDTMMetadata('/test.tif')
    expect(result.width).toBe(256)
    expect(result.height).toBe(256)
    expect(mockWindow.api['api/dtm/metadata']).toHaveBeenCalledWith({ path: '/test.tif' })
  })

  it('converts DTM to COG', async () => {
    const mockResponse = { success: true, cogPath: '/test.cog.tif' }
    mockWindow.api['api/cog/convert'].mockResolvedValue(mockResponse)

    const result = await convertDTMToCOG({ inputPath: '/test.tif', projectName: 'Test' })
    expect(result.success).toBe(true)
    expect(result.cogPath).toBe('/test.cog.tif')
    expect(mockWindow.api['api/cog/convert']).toHaveBeenCalledWith({
      inputPath: '/test.tif',
      projectName: 'Test',
    })
  })
})
