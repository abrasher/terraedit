/**
 * Convert OpenLayers Feature to EditFeature for backend sync.
 *
 * This helper converts OL features (from draw/modify interactions) into
 * EditFeature format that matches the backend schema and includes default properties.
 */

import type { Feature } from 'ol'
import type { Geometry } from 'ol/geom'
import OlFeature from 'ol/Feature'
import GeoJSON from 'ol/format/GeoJSON'
import {
  DEFAULT_BERM_PROPERTIES,
  DEFAULT_REGION_PROPERTIES,
  type EditFeature,
  type EditType,
} from './types'

// OL GeoJSON format instance
const olFormat = new GeoJSON()

/**
 * Convert OpenLayers Feature to EditFeature with default properties.
 *
 * @param olFeature - OpenLayers Feature from draw/modify interaction
 * @param editType - Type of edit ('berm' or 'region')
 * @returns EditFeature compatible with backend schema
 */
export function olFeatureToEditFeature(
  olFeature: Feature<Geometry>,
  editType: EditType
): EditFeature {
  const geometry = olFeature.getGeometry()
  if (!geometry) {
    throw new Error('olFeatureToEditFeature: feature has no geometry')
  }

  // Convert OL geometry to GeoJSON
  const geoJSONGeometry = olFormat.writeGeometryObject(geometry) as
    | { type: 'LineString'; coordinates: number[][] }
    | { type: 'Polygon'; coordinates: number[][][] }

  // Get default properties based on edit type
  const defaultProperties =
    editType === 'berm' ? DEFAULT_BERM_PROPERTIES : DEFAULT_REGION_PROPERTIES

  // Build EditFeature with defaults
  // Note: id is omitted - backend will inject it
  return {
    type: 'Feature',
    geometry: geoJSONGeometry,
    properties: {
      ...defaultProperties,
      created_at: Date.now(),
    },
  }
}

/**
 * Convert EditFeature back to OpenLayers Feature for rendering.
 *
 * @param editFeature - EditFeature from store
 * @returns OpenLayers Feature with id set as property
 */
export function editFeatureToOlFeature(editFeature: EditFeature): Feature<Geometry> {
  const olFeature = new OlFeature({
    geometry: olFormat.readGeometry(editFeature.geometry),
  })

  // Set id as OL feature property for tracking
  olFeature.set('id', editFeature.properties.id)

  return olFeature
}
