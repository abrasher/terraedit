export interface TileLoadOptions {
  z: number
  x: number
  y: number
  projectId: string
  version: number
}

/**
 * Loads tile data from backend
 */
export async function loadTile(options: TileLoadOptions): Promise<Float32Array> {
  const { z, x, y, projectId, version } = options
  const api = window as unknown as { api: { getBackendUrl: () => Promise<string> } }
  const backendUrl = await api.api.getBackendUrl()
  const url = `${backendUrl}/tiles/${z}/${x}/${y}?p=${projectId}&v=${version}`

  const response = await fetch(url)

  if (!response.ok) {
    throw new Error(`Tile load failed: ${response.status} ${response.statusText}`)
  }

  const arrayBuffer = await response.arrayBuffer()

  return new Float32Array(arrayBuffer)
}

/**
 * Gets the URL for a tile. Note: this is now async because it needs to fetch backend URL.
 */
export async function getTileURL(options: TileLoadOptions): Promise<string> {
  const { z, x, y, projectId, version } = options
  const api = window as unknown as { api: { getBackendUrl: () => Promise<string> } }
  const backendUrl = await api.api.getBackendUrl()
  return `${backendUrl}/tiles/${z}/${x}/${y}?p=${projectId}&v=${version}`
}
