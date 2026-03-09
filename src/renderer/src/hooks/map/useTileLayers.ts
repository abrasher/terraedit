import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type WebGLTileLayer from 'ol/layer/WebGLTile'
import type DataTileSource from 'ol/source/DataTile'

import { TileLayerManager } from '@renderer/lib/map/tile-layer-manager'
import type { StyleVariables } from '@renderer/lib/map/types'
import { useProjectStore } from '@renderer/stores/project'
import { useMap } from '@renderer/contexts/MapContext'

export interface UseTileLayersProps {
  projectId: string
  projection: string
  elevationRange: [number, number]
  terrainVersion: string
  hillshadeEnabled: boolean
}

export interface UseTileLayersResult {
  colorLayer: WebGLTileLayer | null
  hillshadeLayer: WebGLTileLayer | null
  dataSource: DataTileSource | null
  isSwapping: boolean
  updateStyleVariables: (vars: StyleVariables) => void
}

export function useTileLayers({
  projectId,
  projection,
  elevationRange,
  terrainVersion,
  hillshadeEnabled,
}: UseTileLayersProps): UseTileLayersResult {
  const { map, tileGrid, serverZByOlZ, serverResolutionByOlZ } = useMap()
  const hillshadeParams = useProjectStore((s) => s.hillshadeParams)

  const managerRef = useRef<TileLayerManager | null>(null)
  const [layers, setLayers] = useState<{
    color: WebGLTileLayer | null
    hillshade: WebGLTileLayer | null
    source: DataTileSource | null
    isSwapping: boolean
  }>({ color: null, hillshade: null, source: null, isSwapping: false })

  const configKey = useMemo(() => {
    if (!map || !tileGrid) return null
    return `${projectId}|${projection}|${elevationRange[0]}|${elevationRange[1]}|${serverZByOlZ.length}|${serverResolutionByOlZ.length}`
  }, [
    elevationRange,
    map,
    projection,
    projectId,
    serverResolutionByOlZ.length,
    serverZByOlZ.length,
    tileGrid,
  ])

  useEffect(() => {
    if (!map || !tileGrid || !configKey) return

    const manager = new TileLayerManager({
      map,
      tileGrid,
      projection,
      projectId,
      elevationRange,
      serverZByOlZ,
      serverResolutionByOlZ,
      initialTerrainVersion: terrainVersion,
      hillshadeEnabled,
      hillshadeStyleVariables: hillshadeParams,
      onSwapError: (err) => {
        console.warn('[useTileLayers] swap failed:', err)
      },
    })

    manager.initialize()
    managerRef.current = manager

    setLayers({
      color: manager.getColorLayer(),
      hillshade: manager.getHillshadeLayer(),
      source: manager.getDataSource(),
      isSwapping: manager.getIsSwapping(),
    })

    return () => {
      manager.dispose()
      managerRef.current = null
      setLayers({ color: null, hillshade: null, source: null, isSwapping: false })
    }
    // terrainVersion intentionally excluded: changes are handled by a separate effect (below)
    // that calls manager.updateTerrainVersion() for smooth crossfade tile transitions.
    // Including it here would recreate the entire TileLayerManager on every terrain change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    configKey,
    elevationRange,
    map,
    projection,
    projectId,
    serverResolutionByOlZ,
    serverZByOlZ,
    tileGrid,
  ])

  useEffect(() => {
    const manager = managerRef.current
    if (!manager) return
    manager.setHillshadeEnabled(hillshadeEnabled)
    setLayers((s) => ({
      ...s,
      color: manager.getColorLayer(),
      hillshade: manager.getHillshadeLayer(),
    }))
  }, [hillshadeEnabled])

  useEffect(() => {
    const manager = managerRef.current
    if (!manager) return
    manager.setHillshadeStyleVariables(hillshadeParams)
  }, [hillshadeParams])

  useEffect(() => {
    const manager = managerRef.current
    if (!manager) return
    let cancelled = false
    ;(async () => {
      setLayers((s) => ({ ...s, isSwapping: true }))
      await manager.updateTerrainVersion(terrainVersion)
      if (cancelled) return
      setLayers({
        color: manager.getColorLayer(),
        hillshade: manager.getHillshadeLayer(),
        source: manager.getDataSource(),
        isSwapping: manager.getIsSwapping(),
      })
    })().catch((err: unknown) => {
      console.error('Failed to update tile layers:', err)
    })

    return () => {
      cancelled = true
    }
  }, [terrainVersion])

  const updateStyleVariables = useCallback((vars: StyleVariables) => {
    managerRef.current?.updateStyleVariables(vars)
  }, [])

  return {
    colorLayer: layers.color,
    hillshadeLayer: layers.hillshade,
    dataSource: layers.source,
    isSwapping: layers.isSwapping,
    updateStyleVariables,
  }
}
