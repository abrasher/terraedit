import { createContext, useContext, type ReactNode } from 'react'
import type Map from 'ol/Map'
import type TileGrid from 'ol/tilegrid/TileGrid'
import type VectorSource from 'ol/source/Vector'
import type VectorLayer from 'ol/layer/Vector'

export interface MapContextValue {
  map: Map
  tileGrid: TileGrid
  serverZByOlZ: number[]
  serverResolutionByOlZ: number[]
  vectorSource: VectorSource
  vectorLayer: VectorLayer
  buildingsSource?: VectorSource
  buildingsLayer?: VectorLayer
}

const MapContext = createContext<MapContextValue | null>(null)

export function useMap(): MapContextValue {
  const context = useContext(MapContext)
  if (!context) {
    throw new Error('useMap must be used within a MapProvider')
  }
  return context
}

// Optional: for cases where map might not be ready
export function useMapOptional(): MapContextValue | null {
  return useContext(MapContext)
}

interface MapProviderProps {
  value: MapContextValue
  children: ReactNode
}

export function MapProvider({ value, children }: MapProviderProps) {
  return <MapContext.Provider value={value}>{children}</MapContext.Provider>
}
