export interface Project {
  id: string
  name: string
  createdAt: string
  updatedAt: string
  dtmPath: string
  cogPath: string
  metadata: CogMetadata
  editVersion: number
  colorRampLocked?: boolean
  lockedElevationRange?: [number, number] | null
}

export interface CogMetadata {
  width: number
  height: number
  bounds: [number, number, number, number]
  projection: string
  tileSize: number
  zoomLevels: number[]
  elevation_range?: [number, number] // [min_elevation, max_elevation] from backend
}

export interface CreateProjectInput {
  name: string
  dtmPath: string
}
