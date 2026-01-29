import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type Map from 'ol/Map'
import type TileGrid from 'ol/tilegrid/TileGrid'
import type WebGLTileLayer from 'ol/layer/WebGLTile'
import type DataTileSource from 'ol/source/DataTile'

import { TileLayerManager } from '@renderer/lib/map/tile-layer-manager'
import type { StyleVariables } from '@renderer/lib/map/types'
import { useProjectStore } from '@renderer/stores/project'

export interface UseTileLayersProps {
  map: Map | null
  tileGrid: TileGrid | null
  serverZByOlZ: number[]
  projectId: string
  projection: string
  elevationRange: [number, number]
  editVersion: number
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
  map,
  tileGrid,
  serverZByOlZ,
  projectId,
  projection,
  elevationRange,
  editVersion,
  hillshadeEnabled,
}: UseTileLayersProps): UseTileLayersResult {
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
    return `${projectId}|${projection}|${elevationRange[0]}|${elevationRange[1]}|${serverZByOlZ.length}`
  }, [elevationRange, map, projection, projectId, serverZByOlZ.length, tileGrid])

  useEffect(() => {
    if (!map || !tileGrid || !configKey) return

    const manager = new TileLayerManager({
      map,
      tileGrid,
      projection,
      projectId,
      elevationRange,
      serverZByOlZ,
      initialEditVersion: editVersion,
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
    // Note: editVersion is intentionally excluded - it's handled by a separate effect
    // that calls manager.updateEditVersion() for smooth crossfade transitions
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configKey, elevationRange, map, projection, projectId, serverZByOlZ, tileGrid])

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
      await manager.updateEditVersion(editVersion)
      if (cancelled) return
      setLayers({
        color: manager.getColorLayer(),
        hillshade: manager.getHillshadeLayer(),
        source: manager.getDataSource(),
        isSwapping: manager.getIsSwapping(),
      })
    })()

    return () => {
      cancelled = true
    }
  }, [editVersion])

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
