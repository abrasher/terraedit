import Feature from 'ol/Feature'
import GeoJSON from 'ol/format/GeoJSON'
import type Geometry from 'ol/geom/Geometry'

import type { BuildingFeature } from '@renderer/lib/api/generated/schemas'

const format = new GeoJSON()

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function buildingFeatureToOlFeature(building: BuildingFeature): Feature<Geometry> {
  const geometry = format.readGeometry(building.geometry as object)
  const feature = new Feature({ geometry })
  const properties = building.properties

  feature.setId(properties.buildingId)
  feature.set('buildingId', properties.buildingId)
  feature.set('enabled', properties.enabled)
  feature.set('heightM', properties.heightM)
  feature.set('sourceHeightM', properties.sourceHeightM ?? null)
  feature.set('heightOverridden', properties.heightOverridden)
  feature.set('baseGroundM', properties.baseGroundM)
  feature.set('roofElevationM', properties.roofElevationM)
  feature.set('geometryHash', properties.geometryHash)
  feature.set('sourceImportId', properties.sourceImportId ?? null)
  feature.set('sourceFeatureId', properties.sourceFeatureId ?? null)
  feature.set('createdAtMs', properties.createdAtMs)
  feature.set('updatedAtMs', properties.updatedAtMs)
  feature.set('type', 'building')

  return feature
}

export function writeBuildingGeometry(geometry: Geometry): unknown {
  return format.writeGeometryObject(geometry)
}

export function getBuildingId(value: unknown): string | null {
  if (!isObject(value)) return null
  const maybeId = value.buildingId
  return typeof maybeId === 'string' ? maybeId : null
}

