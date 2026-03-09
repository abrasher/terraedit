export interface TileLoadOptions {
  z: number
  x: number
  y: number
  projectId: string
  /** Composite terrain version for cache busting. */
  terrainVersion?: string
}

/**
 * Loads tile data from backend.
 *
 * Per edit-persistence spec:
 * - Tile cache busting MUST change whenever edit state changes
 * - The editVersion parameter invalidates tile cache when edits change
 */
export async function loadTile(options: TileLoadOptions): Promise<Float32Array> {
  const { z, x, y, projectId, terrainVersion } = options
  const backendUrl = await window.api.getBackendUrl()
  if (!backendUrl) throw new Error('Backend not available')

  // Include version in URL for cache busting.
  let url = `${backendUrl}/tiles/${z}/${x}/${y}?p=${projectId}`
  if (terrainVersion !== undefined) {
    url += `&v=${encodeURIComponent(terrainVersion)}`
  }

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
  const { z, x, y, projectId, terrainVersion } = options
  const backendUrl = await window.api.getBackendUrl()
  if (!backendUrl) throw new Error('Backend not available')
  let url = `${backendUrl}/tiles/${z}/${x}/${y}?p=${projectId}`
  if (terrainVersion !== undefined) {
    url += `&v=${encodeURIComponent(terrainVersion)}`
  }
  return url
}
