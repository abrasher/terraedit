import OlMap from 'ol/Map'
import WebGLTileLayer from 'ol/layer/WebGLTile'

export interface ElevationStyle {
  color: unknown[]
  variables: {
    minElev: number
    q1: number
    q2: number
    q3: number
    maxElev: number
    [key: string]: number
  }
}

export interface HillshadeStyleOptions {
  sunEl?: number
  sunAz?: number
  vert?: number
  ambient?: number
}

/**
 * Dynamic color ramp using style variables
 * Variables will be updated based on viewport elevation range
 */
export function createElevationStyle(minElev: number, maxElev: number): ElevationStyle {
  const q1 = minElev + (maxElev - minElev) * 0.25
  const q2 = minElev + (maxElev - minElev) * 0.5
  const q3 = minElev + (maxElev - minElev) * 0.75

  return {
    color: [
      'interpolate',
      ['linear'],
      ['band', 1],
      ['var', 'minElev'],
      [0, 22, 55, 1], // Deep blue (low)
      ['var', 'q1'],
      [0, 128, 0, 1], // Green (lowland)
      ['var', 'q2'],
      [255, 255, 0, 1], // Yellow (mid)
      ['var', 'q3'],
      [139, 69, 19, 1], // Brown (highland)
      ['var', 'maxElev'],
      [255, 255, 255, 1], // White (peaks)
    ],
    variables: {
      minElev,
      q1,
      q2,
      q3,
      maxElev,
    },
  }
}

export function createHillshadedElevationStyle(
  minElev: number,
  maxElev: number,
  options: HillshadeStyleOptions = {}
): ElevationStyle {
  const q1 = minElev + (maxElev - minElev) * 0.25
  const q2 = minElev + (maxElev - minElev) * 0.5
  const q3 = minElev + (maxElev - minElev) * 0.75

  const variables: ElevationStyle['variables'] = {
    minElev,
    q1,
    q2,
    q3,
    maxElev,
    sunEl: options.sunEl ?? 45,
    sunAz: options.sunAz ?? 315,
    vert: options.vert ?? 1,
    ambient: options.ambient ?? 0.25,
  }

  // Hillshade (WebGL style expression).
  const dp = ['*', 2, ['resolution']]
  const z0x = ['*', ['var', 'vert'], ['band', 1, -1, 0]]
  const z1x = ['*', ['var', 'vert'], ['band', 1, 1, 0]]
  const dzdx = ['/', ['-', z1x, z0x], dp]
  const z0y = ['*', ['var', 'vert'], ['band', 1, 0, -1]]
  const z1y = ['*', ['var', 'vert'], ['band', 1, 0, 1]]
  const dzdy = ['/', ['-', z1y, z0y], dp]
  const slope = ['atan', ['sqrt', ['+', ['^', dzdx, 2], ['^', dzdy, 2]]]]
  const aspect = ['clamp', ['atan', ['-', 0, dzdx], dzdy], -Math.PI, Math.PI]
  const sunEl = ['*', Math.PI / 180, ['var', 'sunEl']]
  const sunAz = ['*', Math.PI / 180, ['var', 'sunAz']]

  const cosIncidence = [
    '+',
    ['*', ['sin', sunEl], ['cos', slope]],
    ['*', ['cos', sunEl], ['sin', slope], ['cos', ['-', sunAz, aspect]]],
  ]

  const shadeRaw = ['clamp', cosIncidence, 0, 1]
  const shade = [
    'clamp',
    ['+', ['var', 'ambient'], ['*', ['-', 1, ['var', 'ambient']], shadeRaw]],
    0,
    1,
  ]

  // Hypsometric tint per channel (so shading doesn't affect alpha).
  const z = ['band', 1]
  const r = [
    'interpolate',
    ['linear'],
    z,
    ['var', 'minElev'],
    0,
    ['var', 'q1'],
    0,
    ['var', 'q2'],
    255,
    ['var', 'q3'],
    139,
    ['var', 'maxElev'],
    255,
  ]
  const g = [
    'interpolate',
    ['linear'],
    z,
    ['var', 'minElev'],
    22,
    ['var', 'q1'],
    128,
    ['var', 'q2'],
    255,
    ['var', 'q3'],
    69,
    ['var', 'maxElev'],
    255,
  ]
  const b = [
    'interpolate',
    ['linear'],
    z,
    ['var', 'minElev'],
    55,
    ['var', 'q1'],
    0,
    ['var', 'q2'],
    0,
    ['var', 'q3'],
    19,
    ['var', 'maxElev'],
    255,
  ]

  return {
    color: ['color', ['*', r, shade], ['*', g, shade], ['*', b, shade], 1],
    variables,
  }
}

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
  console.log('[ColorRamp] getViewportElevationStats called')
  const size = map.getSize()
  console.log('[ColorRamp] Map size:', size)

  if (!size) {
    console.log('[ColorRamp] Early return: no map size')
    return null
  }

  const extent = map.getView().calculateExtent(size)
  console.log('[ColorRamp] Viewport extent:', extent)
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

  console.log('[ColorRamp] Sampling complete:', { validSamples, min, max })
  return validSamples > 0 ? { min, max } : null
}
