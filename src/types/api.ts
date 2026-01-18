/**
 * Shared TypeScript type definitions for IPC communication.
 * These types ensure type safety across the Electron IPC boundary.
 */

// Edit types (duplicated here to avoid cross-compilation issues with renderer imports)
export type EditType = 'berm' | 'region'

export interface BermProperties {
  id?: string
  created_at: number
  enabled: boolean
  type: 'berm'
  elevations: number[]
  top_width: number
  left_slope: number
  right_slope: number
}

export interface RegionProperties {
  id?: string
  created_at: number
  enabled: boolean
  type: 'region'
  mode: 'absolute' | 'relative'
  elevation: number
  blend_distance: number
}

export type EditProperties = BermProperties | RegionProperties

export interface GeoJSONLineString {
  type: 'LineString'
  coordinates: number[][]
}

export interface GeoJSONPolygon {
  type: 'Polygon'
  coordinates: number[][][]
}

export type EditGeometry = GeoJSONLineString | GeoJSONPolygon

export interface EditFeature {
  type: 'Feature'
  geometry: EditGeometry
  properties: EditProperties
}

// Project types (re-export from renderer - these work because they're simpler)
export type { Project, CogMetadata, CreateProjectInput } from '../renderer/src/lib/projects/types'

// API Response wrapper
export interface ApiResponse<T> {
  success: boolean
  data?: T
  error?: string
}

// DTM/COG conversion types
export interface ConvertDTMInput {
  inputPath: string
  projectName: string
}

export interface ConvertDTMResponse {
  success: boolean
  cogPath: string
  metadata: {
    width: number
    height: number
    bounds: [number, number, number, number]
    projection: string
    tileSize: number
    zoomLevels: number[]
    elevation_range: [number, number]
  }
}

export interface DTMMetadataInput {
  path: string
}

export interface DTMMetadataResponse {
  width: number
  height: number
  bounds: [number, number, number, number]
  projection: string
  elevation_range: [number, number]
}

// Project API types
export interface ProjectListResponse {
  projects: Array<{
    id: string
    name: string
    createdAt: string
    updatedAt: string
    dtmPath: string
    cogPath: string
  }>
}

export interface CreateProjectResponse {
  id: string
  name: string
  dtmPath: string
  cogPath: string
  createdAt: string
  updatedAt: string
  metadata: {
    width: number
    height: number
    bounds: [number, number, number, number]
    projection: string
    tileSize: number
    zoomLevels: number[]
    elevation_range: [number, number]
  }
}

export interface OpenProjectInput {
  projectId: string
}

export interface OpenProjectResponse {
  id: string
  name: string
  dtmPath: string
  cogPath: string
  createdAt: string
  updatedAt: string
  metadata: {
    width: number
    height: number
    bounds: [number, number, number, number]
    projection: string
    tileSize: number
    zoomLevels: number[]
    elevation_range: [number, number]
  }
}

// Edits API types per edit-persistence spec
// All edit endpoints operate on active project and return EditsSnapshot

/** Snapshot of all edit state, returned from all edit mutation endpoints */
export interface EditsSnapshot {
  /** Monotonically increasing version number that changes on any edit mutation */
  edit_version: number
  /** Canonical ordering of edits for UI display and edit application priority */
  layer_order: string[]
  /** User-visible names for each edit id */
  layer_names: Record<string, string>
  /** All edit features in the current session */
  features: EditFeature[]
}

export interface UpsertEditInput {
  feature: EditFeature
  layer_name?: string
}

export interface RemoveEditInput {
  edit_id: string
}

export interface SetLayerOrderInput {
  layer_ids: string[]
}

export interface RenameLayerInput {
  edit_id: string
  name: string
}

export interface ClearEditsInput {
  // Empty object per spec
}

// Dialog types
export interface OpenDialogOptions {
  title?: string
  defaultPath?: string
  buttonLabel?: string
  filters?: Array<{
    name: string
    extensions: string[]
  }>
  properties?: Array<'openFile' | 'openDirectory' | 'multiSelections' | 'showHiddenFiles'>
}

export interface OpenDialogResult {
  canceled: boolean
  filePaths: string[]
}

export interface SaveDialogOptions {
  title?: string
  defaultPath?: string
  buttonLabel?: string
  filters?: Array<{
    name: string
    extensions: string[]
  }>
}

export interface SaveDialogResult {
  canceled: boolean
  filePath?: string
}

// Test API types (only available in TEST_MODE)
export interface LoadTestProjectResponse {
  success: boolean
  path: string
}

export interface KillBackendResponse {
  success: boolean
  error?: string
}

export interface MockSlowResponseInput {
  endpoint: string
  delayMs: number
}

export interface MockSlowResponseResponse {
  success: boolean
  note?: string
}
