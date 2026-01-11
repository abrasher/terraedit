import { get as getProjection, transform } from 'ol/proj'

export function transformCoordinates(
  coordinates: number[][],
  from: string,
  to: string
): number[][] {
  return coordinates.map((coord) => transform(coord, from, to))
}

export function ensureProjection(code: string) {
  try {
    return getProjection(code) || getProjection('EPSG:3857')
  } catch (error) {
    console.error(`Projection ${code} not found, falling back to EPSG:3857`)
    return getProjection('EPSG:3857')
  }
}
