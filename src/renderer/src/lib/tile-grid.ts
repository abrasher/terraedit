import { TileGrid } from 'ol/tilegrid'
import type { CogMetadata } from '@renderer/lib/api/generated/schemas'

export function createTileGridFromMetadata(metadata: CogMetadata): TileGrid {
  const [minX = 0, minY = 0, maxX = 0, maxY = 0] = metadata.bounds
  const [resX = 1, resY = 1] = metadata.resolution
  const [width = 0, height = 0] = metadata.size
  const tileSize = 256
  const baseResolution = Math.max(Math.abs(resX), Math.abs(resY))
  const maxDimension = Math.max(width, height)

  // Guard: Clamp maxZoom to >= 0 to prevent negative values when maxDimension < tileSize
  const maxZoom = maxDimension > 0 ? Math.max(0, Math.ceil(Math.log2(maxDimension / tileSize))) : 0
  const resolutions = Array.from({ length: maxZoom + 1 }, (_, z) => baseResolution / Math.pow(2, z))

  return new TileGrid({
    extent: [minX, minY, maxX, maxY],
    tileSize,
    minZoom: 0,
    resolutions,
  })
}

export function getTileForCoordinate(
  lon: number,
  lat: number,
  zoom: number,
  metadata: CogMetadata
): { x: number; y: number } {
  const [minX = 0, minY = 0, maxX = 0, maxY = 0] = metadata.bounds
  const width = maxX - minX
  const height = maxY - minY

  // Guard: Handle invalid bounds (width or height <= 0)
  if (width <= 0 || height <= 0) {
    console.warn('[tile-grid] Invalid bounds detected, returning tile (0, 0)')
    return { x: 0, y: 0 }
  }

  const x = Math.floor(((lon - minX) / width) * Math.pow(2, zoom))
  const y = Math.floor(((maxY - lat) / height) * Math.pow(2, zoom))

  return { x, y }
}
