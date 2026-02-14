import type { FeatureLike } from 'ol/Feature'
import { Circle as CircleStyle, Fill, Stroke, Style } from 'ol/style'
import { MultiPoint } from 'ol/geom'
import type { LineString, Polygon } from 'ol/geom'

import type { StyleVariables } from './types'

export interface ElevationStyle {
  color: unknown[]
  variables: StyleVariables
}

export interface HillshadeStyleOptions {
  sunEl?: number
  sunAz?: number
  vert?: number
  ambient?: number
}

/**
 * Dynamic color ramp using style variables.
 * Variables will be updated based on viewport elevation range.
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
      [0, 22, 55, 1],
      ['var', 'q1'],
      [0, 128, 0, 1],
      ['var', 'q2'],
      [255, 255, 0, 1],
      ['var', 'q3'],
      [139, 69, 19, 1],
      ['var', 'maxElev'],
      [255, 255, 255, 1],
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

  const variables: StyleVariables = {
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

export function editVectorStyle(feature: FeatureLike): Style {
  const editType = (feature as { get?: (k: string) => unknown })?.get?.('type') as
    | string
    | undefined
  const mode = (feature as { get?: (k: string) => unknown })?.get?.('mode') as
    | 'absolute'
    | 'relative'
    | undefined

  let strokeColor = '#ff6600'
  let fillColor = 'rgba(255, 102, 0, 0.2)'

  switch (editType) {
    case 'building':
      strokeColor = '#f59e0b'
      fillColor = 'rgba(245, 158, 11, 0.25)'
      break
    case 'berm':
      strokeColor = '#3b82f6'
      fillColor = 'rgba(59, 130, 246, 0.2)'
      break
    case 'region':
      if (mode === 'absolute') {
        strokeColor = '#ef4444'
        fillColor = 'rgba(239, 68, 68, 0.2)'
      } else {
        strokeColor = '#22c55e'
        fillColor = 'rgba(34, 197, 94, 0.2)'
      }
      break
    default:
      break
  }

  return new Style({
    stroke: new Stroke({ color: strokeColor, width: 3 }),
    fill: new Fill({ color: fillColor }),
  })
}

export function selectedEditStyle(feature: FeatureLike): Style[] {
  const geometry = (feature as { getGeometry?: () => unknown })?.getGeometry?.() as
    | { getType: () => string }
    | undefined

  if (!geometry) return []

  const editType = (feature as { get?: (k: string) => unknown })?.get?.('type') as
    | string
    | undefined
  const mode = (feature as { get?: (k: string) => unknown })?.get?.('mode') as
    | 'absolute'
    | 'relative'
    | undefined

  let strokeColor = '#ff6600'
  let fillColor = 'rgba(255, 102, 0, 0.2)'

  switch (editType) {
    case 'building':
      strokeColor = '#f59e0b'
      fillColor = 'rgba(245, 158, 11, 0.25)'
      break
    case 'berm':
      strokeColor = '#3b82f6'
      fillColor = 'rgba(59, 130, 246, 0.2)'
      break
    case 'region':
      if (mode === 'absolute') {
        strokeColor = '#ef4444'
        fillColor = 'rgba(239, 68, 68, 0.2)'
      } else {
        strokeColor = '#22c55e'
        fillColor = 'rgba(34, 197, 94, 0.2)'
      }
      break
    default:
      break
  }

  const baseStyle = new Style({
    stroke: new Stroke({ color: strokeColor, width: 4 }),
    fill: new Fill({ color: fillColor }),
  })

  const geomType = geometry.getType()
  let coordinates: number[][] = []
  if (geomType === 'LineString') {
    coordinates = ((geometry as unknown as LineString).getCoordinates() ?? []) as number[][]
  } else if (geomType === 'Polygon') {
    const rings = ((geometry as unknown as Polygon).getCoordinates() ?? []) as number[][][]
    coordinates = rings.flat()
  }

  const vertexStyle = new Style({
    geometry: new MultiPoint(coordinates),
    image: new CircleStyle({
      radius: 5,
      fill: new Fill({ color: '#ffffff' }),
      stroke: new Stroke({ color: strokeColor, width: 2 }),
    }),
  })

  return [baseStyle, vertexStyle]
}
