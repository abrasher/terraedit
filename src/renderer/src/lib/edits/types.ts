/**
 * Frontend types for terrain edits (matches backend schema).
 *
 * These types mirror the Rust structs in src-tauri/src/storage/edits.rs
 * to ensure proper serialization/deserialization across the Tauri boundary.
 */

// Edit type discriminator
export type EditType = 'berm' | 'region'

// Berm properties (LineString geometry)
export interface BermProperties {
  id?: string // Optional, backend injects if missing
  created_at: number // milliseconds since epoch
  enabled: boolean
  type: 'berm'
  elevations: number[] // Height values along the line
  top_width: number // Width of flat top (meters)
  left_slope: number // Left slope ratio (e.g., 2.0 = 2:1)
  right_slope: number // Right slope ratio
}

// Region properties (Polygon geometry)
export interface RegionProperties {
  id?: string // Optional, backend injects if missing
  created_at: number // milliseconds since epoch
  enabled: boolean
  type: 'region'
  mode: 'absolute' | 'relative' // How elevation is applied
  elevation: number // Target elevation (meters)
  blend_distance: number // Edge blending distance (meters, currently unused)
}

// Union of all edit property types
export type EditProperties = BermProperties | RegionProperties

// GeoJSON geometry types (simplified for our use case)
export interface GeoJSONLineString {
  type: 'LineString'
  coordinates: number[][] // Array of [lon, lat] pairs
}

export interface GeoJSONPolygon {
  type: 'Polygon'
  coordinates: number[][][] // Array of rings, each ring is array of [lon, lat] pairs
}

export type EditGeometry = GeoJSONLineString | GeoJSONPolygon

// GeoJSON Feature for an edit
export interface EditFeature {
  type: 'Feature'
  geometry: EditGeometry
  properties: EditProperties
}

// Project layer representation (frontend state)
export interface ProjectLayer {
  id: string // Matches EditFeature.properties.id
  type: EditType
  name: string // Display name (e.g., "Berm 1", "Region 2")
}

// Helper type guards
export function isBermProperties(props: EditProperties): props is BermProperties {
  return props.type === 'berm'
}

export function isRegionProperties(props: EditProperties): props is RegionProperties {
  return props.type === 'region'
}

// Default values for new edits
export const DEFAULT_BERM_PROPERTIES: Omit<BermProperties, 'id' | 'created_at'> = {
  enabled: true,
  type: 'berm',
  elevations: [100], // Single elevation value (simple model)
  top_width: 5.0, // 5 meter wide top
  left_slope: 2.0, // 2:1 slope
  right_slope: 2.0, // 2:1 slope
}

export const DEFAULT_REGION_PROPERTIES: Omit<RegionProperties, 'id' | 'created_at'> = {
  enabled: true,
  type: 'region',
  mode: 'absolute', // Set to absolute elevation by default
  elevation: 100.0, // 100 meters
  blend_distance: 0.0, // No blending yet
}
