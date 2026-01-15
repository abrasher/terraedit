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
  const api = window as unknown as { api: { getBackendUrl: () => Promise<string | null> } }
  const backendUrl = await api.api.getBackendUrl()
  if (!backendUrl) throw new Error('Backend not available')
  const url = `${backendUrl}/tiles/${z}/${x}/${y}?p=${projectId}&v=${version}`

  console.log(`Loading tile: ${url}`)

  const response = await fetch(url)

  if (!response.ok) {
    console.error(`Tile load failed: ${response.status} ${response.statusText} for ${url}`)
    throw new Error(`Tile load failed: ${response.status} ${response.statusText}`)
  }

  const arrayBuffer = await response.arrayBuffer()
  console.log(`Tile loaded successfully: ${url}, size: ${arrayBuffer.byteLength} bytes`)

  return new Float32Array(arrayBuffer)
}

/**
 * Gets the URL for a tile. Note: this is now async because it needs to fetch backend URL.
 */
export async function getTileURL(options: TileLoadOptions): Promise<string> {
  const { z, x, y, projectId, version } = options
  const api = window as unknown as { api: { getBackendUrl: () => Promise<string | null> } }
  const backendUrl = await api.api.getBackendUrl()
  if (!backendUrl) throw new Error('Backend not available')
  return `${backendUrl}/tiles/${z}/${x}/${y}?p=${projectId}&v=${version}`
}
