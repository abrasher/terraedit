import { TileGrid } from 'ol/tilegrid'
import type { CogMetadata } from '../types'

export function createTileGridFromMetadata(metadata: CogMetadata): TileGrid {
  return new TileGrid({
    extent: metadata.bounds,
    tileSize: metadata.tileSize,
    minZoom: 0,
    resolutions: metadata.zoomLevels.map((z) => 1 / Math.pow(2, z)),
  })
}

export function getTileForCoordinate(
  lon: number,
  lat: number,
  zoom: number,
  metadata: CogMetadata
): { x: number; y: number } {
  const width = metadata.bounds[2] - metadata.bounds[0]
  const height = metadata.bounds[3] - metadata.bounds[1]

  const x = Math.floor(((lon - metadata.bounds[0]) / width) * Math.pow(2, zoom))
  const y = Math.floor(((metadata.bounds[3] - lat) / height) * Math.pow(2, zoom))

  return { x, y }
}
