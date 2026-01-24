/**
 * Frontend types for terrain edits (matches backend schema).
 *
 * These types mirror the Rust structs in src-tauri/src/storage/edits.rs
 * to ensure proper serialization/deserialization across the Tauri boundary.
 */

import type {
  BermProperties as ApiBermProperties,
  EditFeature as ApiEditFeature,
  EditProperties as ApiEditProperties,
  RegionProperties as ApiRegionProperties,
} from '@renderer/lib/api/generated/schemas'

// Edit type discriminator
export type EditType = 'berm' | 'region'

// API-aligned edit types
export type BermProperties = ApiBermProperties
export type RegionProperties = ApiRegionProperties
export type EditProperties = ApiEditProperties
export type EditFeature = ApiEditFeature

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

// Helper type guards
export function isBermProperties(props: EditProperties): props is BermProperties {
  return props.type === 'berm'
}

export function isRegionProperties(props: EditProperties): props is RegionProperties {
  return props.type === 'region'
}

// Default values for new edits
export const DEFAULT_BERM_PROPERTIES: Omit<BermProperties, 'id' | 'createdAt'> = {
  enabled: true,
  type: 'berm',
  elevations: [], // Filled from terrain sampling when drawn
  topWidth: 5.0, // 5 meter wide top
  leftSlope: 2.0, // 2:1 slope
  rightSlope: 2.0, // 2:1 slope
}

export const DEFAULT_REGION_PROPERTIES: Omit<RegionProperties, 'id' | 'createdAt'> = {
  enabled: true,
  type: 'region',
  mode: 'absolute', // Set to absolute elevation by default
  elevation: 100.0, // 100 meters
  blendDistance: 0.0, // No blending yet
}
