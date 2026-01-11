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
  editVersion: number
}

// Edits API types
export interface UpsertEditInput {
  projectId: string
  edit: EditFeature
}

export interface UpsertEditResponse {
  success: boolean
  editVersion: number
}

export interface DeleteEditInput {
  projectId: string
  editId: string
}

export interface DeleteEditResponse {
  success: boolean
  editVersion: number
}

export interface ListEditsResponse {
  edits: EditFeature[]
  editVersion: number
}

export interface SetLayerOrderInput {
  project_id: string
  layer_ids: string[]
}

export interface SetLayerOrderResponse {
  success: boolean
  editVersion: number
}

export interface ClearEditsInput {
  project_id: string
}

export interface ClearEditsResponse {
  success: boolean
  editVersion: number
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
