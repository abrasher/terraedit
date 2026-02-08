/**
 * Frontend types for terrain edits (matches backend schema).
 *
 * These types mirror the Rust structs in rust-backend/src/editing/
 * to ensure proper serialization/deserialization.
 */

import type {
  BermProperties as ApiBermProperties,
  ChannelProperties as ApiChannelProperties,
  EditFeature as ApiEditFeature,
  EditProperties as ApiEditProperties,
  RegionProperties as ApiRegionProperties,
} from '@renderer/lib/api/generated/schemas'

// Edit type discriminator
export type EditType = 'berm' | 'region' | 'channel'

// API-aligned edit types
export type BermProperties = ApiBermProperties
export type ChannelProperties = ApiChannelProperties
export type RegionProperties = ApiRegionProperties
export type EditProperties = ApiEditProperties
export type EditFeature = ApiEditFeature

export interface RegionControlPoint {
  id: string
  x: number
  y: number
  elevation: number
}

// Cross-section types (shared with backend schema)
export interface CrossSectionPoint {
  offset: number
  elevation: number
}

export interface CrossSection {
  points: CrossSectionPoint[]
}

export type ChannelMode = 'cut' | 'fill'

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

export function isChannelProperties(props: EditProperties): props is ChannelProperties {
  return props.type === 'channel'
}

// Default values for new edits
export const DEFAULT_BERM_PROPERTIES: Omit<BermProperties, 'id' | 'createdAt'> = {
  enabled: true,
  type: 'berm',
  elevations: [], // Filled from terrain sampling when drawn
  topWidth: 5, // 5 meter wide top
  leftSlope: 2, // 2:1 slope
  rightSlope: 2, // 2:1 slope
}

export const DEFAULT_REGION_PROPERTIES: Omit<RegionProperties, 'id' | 'createdAt'> = {
  enabled: true,
  type: 'region',
  mode: 'absolute', // Set to absolute elevation by default
  elevation: 100, // 100 meters
  blendDistance: 5, // Blend edge into surrounding terrain
  controlPoints: [],
}

export const DEFAULT_CHANNEL_PROPERTIES: Omit<ChannelProperties, 'id' | 'createdAt'> = {
  enabled: true,
  type: 'channel',
  mode: 'cut',
  startCrossSection: {
    points: [
      { offset: -5, elevation: 0 },
      { offset: 0, elevation: 0 },
      { offset: 5, elevation: 0 },
    ],
  },
  endCrossSection: {
    points: [
      { offset: -5, elevation: 0 },
      { offset: 0, elevation: 0 },
      { offset: 5, elevation: 0 },
    ],
  },
}
