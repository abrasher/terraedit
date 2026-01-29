import type Map from 'ol/Map'
import type TileGrid from 'ol/tilegrid/TileGrid'
import type WebGLTileLayer from 'ol/layer/WebGLTile'
import type DataTileSource from 'ol/source/DataTile'
import type VectorSource from 'ol/source/Vector'
import type VectorLayer from 'ol/layer/Vector'
import type { Feature } from 'ol'
import type { Geometry } from 'ol/geom'

export interface StyleVariables {
  minElev: number
  q1: number
  q2: number
  q3: number
  maxElev: number
  [key: string]: number
}

export interface TileLayerPair {
  color: WebGLTileLayer
  hillshade: WebGLTileLayer
  source: DataTileSource
}

export type {
  Map,
  TileGrid,
  WebGLTileLayer,
  DataTileSource,
  VectorSource,
  VectorLayer,
  Feature,
  Geometry,
}
