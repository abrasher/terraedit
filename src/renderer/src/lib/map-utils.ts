import OlMap from 'ol/Map'
import WebGLTileLayer from 'ol/layer/WebGLTile'

export type { ElevationStyle, HillshadeStyleOptions } from './map/styles'
export { createElevationStyle, createHillshadedElevationStyle } from './map/styles'

export function getElevationAtCoordinate(
  map: OlMap,
  elevationLayer: WebGLTileLayer,
  coordinate: [number, number]
): number | null {
  const pixel = map.getPixelFromCoordinate(coordinate)
  if (!pixel) {
    return null
  }

  const data = elevationLayer.getData(pixel)
  if (data && 'length' in data && data.length > 0) {
    const elevation = data[0]
    if (elevation !== undefined && Number.isFinite(elevation) && elevation > -9000) {
      return elevation
    }
  }

  return null
}

/**
 * Sample viewport to get elevation min/max statistics
 * Uses a grid-based sampling strategy for performance
 *
 * @param map - OpenLayers map instance
 * @param elevationLayer - WebGL tile layer containing elevation data
 * @returns Min/max elevation or null if no valid data found
 */
export function getViewportElevationStats(
  map: OlMap,
  elevationLayer: WebGLTileLayer
): { min: number; max: number } | null {
  const size = map.getSize()

  if (!size) {
    return null
  }

  const extent = map.getView().calculateExtent(size)
  const [minX = 0, minY = 0, maxX = 0, maxY = 0] = extent
  const width = maxX - minX
  const height = maxY - minY

  // Sample 10x10 grid across viewport (100 points)
  const gridSize = 10
  let min = Infinity
  let max = -Infinity
  let validSamples = 0

  for (let i = 0; i < gridSize; i++) {
    for (let j = 0; j < gridSize; j++) {
      const coord: [number, number] = [
        minX + (width * i) / gridSize,
        minY + (height * j) / gridSize,
      ]
      const pixel = map.getPixelFromCoordinate(coord)
      if (pixel === null || pixel === undefined) continue

      const data = elevationLayer.getData(pixel)

      // Use type guard for DataView compatibility
      if (data && 'length' in data && data.length > 0) {
        const elevation = data[0] // First band is elevation
        // Skip nodata values (often -9999 or NaN)
        if (elevation !== undefined && Number.isFinite(elevation) && elevation > -9000) {
          min = Math.min(min, elevation)
          max = Math.max(max, elevation)
          validSamples++
        }
      }
    }
  }

  return validSamples > 0 ? { min, max } : null
}
