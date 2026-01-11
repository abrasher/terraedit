export interface Project {
  id: string
  name: string
  createdAt: string
  updatedAt: string
  dtmPath: string
  cogPath: string
  metadata: CogMetadata
  editVersion: number
}

export interface CogMetadata {
  width: number
  height: number
  bounds: [number, number, number, number]
  projection: string
  tileSize: number
  zoomLevels: number[]
}

export interface Edit {
  id: string
  type: EditType
  geometry: GeoJSON.Geometry
  properties: Record<string, number>
  createdAt: string
  updatedAt: string
}

export type EditType = 'berm' | 'cut' | 'fill'
