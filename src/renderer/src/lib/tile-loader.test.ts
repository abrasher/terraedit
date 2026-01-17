import { describe, it, expect, beforeEach, vi } from 'vitest'
import { loadTile, getTileURL } from './tile-loader'

const mockWindow = {
  api: {
    getBackendUrl: vi.fn(() => Promise.resolve('http://localhost:54321')),
  },
}

Object.assign(window, mockWindow)

// TODO: Re-enable after edit-persistence spec implementation
describe.skip('tile-loader', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('fetch', vi.fn())
  })

  it('constructs correct tile URL', async () => {
    const url = await getTileURL({
      z: 10,
      x: 256,
      y: 256,
      projectId: 'proj123',
    })

    expect(url).toBe('http://localhost:54321/tiles/10/256/256?p=proj123')
  })

  it('loads tile data from backend', async () => {
    const mockData = new Float32Array(256 * 256).buffer
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      arrayBuffer: async () => mockData,
    } as Response)

    const tile = await loadTile({
      z: 10,
      x: 256,
      y: 256,
      projectId: 'proj123',
    })

    expect(tile).toBeInstanceOf(Float32Array)
    expect(tile.length).toBe(256 * 256)
  })

  it('throws error on failed fetch', async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: false,
      status: 404,
      statusText: 'Not Found',
    } as Response)

    await expect(
      loadTile({
        z: 10,
        x: 256,
        y: 256,
        projectId: 'proj123',
      })
    ).rejects.toThrow('Tile load failed')
  })
})
