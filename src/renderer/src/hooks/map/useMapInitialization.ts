import { useEffect, useMemo, useState } from 'react'
import Map from 'ol/Map'
import VectorLayer from 'ol/layer/Vector'
import View from 'ol/View'
import VectorSource from 'ol/source/Vector'
import TileGrid from 'ol/tilegrid/TileGrid'
import { register } from 'ol/proj/proj4'
import { get as getProjection } from 'ol/proj'
import proj4 from 'proj4'

import type { ProjectOpenResponse } from '@renderer/lib/api/generated/schemas'
import { editVectorStyle } from '@renderer/lib/map/styles'
import { makeViewResolutions } from '@renderer/lib/zoom-resolutions'

export interface UseMapInitializationProps {
  containerRef: React.RefObject<HTMLDivElement | null>
  project: ProjectOpenResponse
}

export interface UseMapInitializationResult {
  map: Map | null
  tileGrid: TileGrid | null
  serverZByOlZ: number[]
  serverResolutionByOlZ: number[]
  vectorSource: VectorSource
  vectorLayer: VectorLayer
  buildingsSource: VectorSource
  buildingsLayer: VectorLayer
  isLoading: boolean
  error: Error | null
}

export function useMapInitialization({
  containerRef,
  project,
}: UseMapInitializationProps): UseMapInitializationResult {
  const metadata = project.cogMetadata
  const savedExtent = useMemo<[number, number, number, number] | null>(() => {
    const candidate = project.project.lastExtent
    if (!candidate || candidate.length < 4) return null

    const parsed: [number, number, number, number] = [
      candidate.at(0) ?? 0,
      candidate.at(1) ?? 0,
      candidate.at(2) ?? 0,
      candidate.at(3) ?? 0,
    ]

    const isFiniteExtent = parsed.every((value) => Number.isFinite(value))
    if (!isFiniteExtent) return null
    if (parsed[0] >= parsed[2] || parsed[1] >= parsed[3]) return null
    return parsed
  }, [project.project.lastExtent])

  const bounds = useMemo<[number, number, number, number]>(
    () => [
      metadata.bounds.at(0) ?? 0,
      metadata.bounds.at(1) ?? 0,
      metadata.bounds.at(2) ?? 0,
      metadata.bounds.at(3) ?? 0,
    ],
    [metadata.bounds]
  )

  const [map, setMap] = useState<Map | null>(null)
  const [tileGrid, setTileGrid] = useState<TileGrid | null>(null)
  const [serverZByOlZ, setServerZByOlZ] = useState<number[]>([])
  const [serverResolutionByOlZ, setServerResolutionByOlZ] = useState<number[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<Error | null>(null)

  const vectorSource = useMemo(() => new VectorSource(), [])
  const buildingsSource = useMemo(() => new VectorSource(), [])
  const vectorLayer = useMemo(
    () =>
      new VectorLayer({
        source: vectorSource,
        style: editVectorStyle,
      }),
    [vectorSource]
  )
  const buildingsLayer = useMemo(
    () =>
      new VectorLayer({
        source: buildingsSource,
        style: editVectorStyle,
      }),
    [buildingsSource]
  )

  useEffect(() => {
    vectorLayer.setZIndex(10)
    buildingsLayer.setZIndex(9)
  }, [buildingsLayer, vectorLayer])

  useEffect(() => {
    if (!containerRef.current) return

    let cancelled = false
    let mapInstance: Map | null = null

    async function init() {
      try {
        setIsLoading(true)
        setError(null)

        const fetchWithTimeout = async (url: string, timeoutMs: number) => {
          const controller = new AbortController()
          const timeout = setTimeout(() => controller.abort(), timeoutMs)
          try {
            return await fetch(url, { signal: controller.signal })
          } finally {
            clearTimeout(timeout)
          }
        }

        const backendUrl = await window.api.getBackendUrl()
        if (!backendUrl) throw new Error('Backend not available')
        if (cancelled) return

        // Register projection if needed.
        const projectionCode = metadata.epsg
        if (projectionCode && !getProjection(projectionCode)) {
          // For tests/offline use-cases: don't block map init on epsg.io.
          // If we can't register the projection, OpenLayers will fall back.
          try {
            const epsgCode = projectionCode.replace('EPSG:', '')
            const resp = await fetchWithTimeout(`https://epsg.io/${epsgCode}.proj4`, 2000)
            if (resp.ok) {
              const proj4def = await resp.text()
              proj4.defs(projectionCode, proj4def)
              register(proj4)
              const proj = getProjection(projectionCode)
              proj?.setExtent(bounds)
            } else {
              console.warn(
                `[useMapInitialization] Failed to fetch projection definition: ${resp.statusText}`
              )
            }
          } catch (e) {
            console.warn('[useMapInitialization] Projection registration failed:', e)
          }
        }
        if (cancelled) return

        // Fetch tile metadata.
        const metadataResponse = await fetchWithTimeout(`${backendUrl}/tiles/metadata`, 15_000)
        if (!metadataResponse.ok) {
          throw new Error(`Failed to fetch tile metadata: ${metadataResponse.statusText}`)
        }

        const tileMetadata = (await metadataResponse.json()) as {
          zoom_levels: Array<{
            z: number
            tile_width: number
            origin: [number, number]
            pixel_size: [number, number]
          }>
        }

        const sorted = tileMetadata.zoom_levels
          .map((zl) => {
            const resolution = Math.abs(zl.pixel_size[0])
            return { serverZ: zl.z, resolution }
          })
          .filter((l) => Number.isFinite(l.resolution) && l.resolution > 0)
          .toSorted((a, b) => b.resolution - a.resolution)

        const resolutions: number[] = []
        const mapping: number[] = []
        const resolutionMapping: number[] = []
        for (const level of sorted) {
          const previous = resolutions.at(-1)
          if (previous !== undefined && level.resolution >= previous) continue
          resolutions.push(level.resolution)
          mapping.push(level.serverZ)
          resolutionMapping.push(level.resolution)
        }

        const viewResolutions = makeViewResolutions(resolutions)
        const syntheticLevels = viewResolutions.length - resolutions.length
        if (syntheticLevels > 0) {
          const fallbackServerZ = mapping.at(-1)
          const fallbackServerResolution = resolutions.at(-1)
          if (fallbackServerZ !== undefined) {
            mapping.push(...Array.from({ length: syntheticLevels }, () => fallbackServerZ))
          }
          if (fallbackServerResolution !== undefined) {
            resolutionMapping.push(
              ...Array.from({ length: syntheticLevels }, () => fallbackServerResolution)
            )
          }
        }

        const tileSize = tileMetadata.zoom_levels[0]?.tile_width || 512
        const origin = tileMetadata.zoom_levels[0]?.origin || [bounds[0], bounds[3]]

        const grid = new TileGrid({
          origin,
          resolutions: viewResolutions,
          tileSize: [tileSize, tileSize],
          extent: bounds,
        })

        if (cancelled) return

        const view = new View({
          projection: metadata.epsg,
          center: [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2],
          extent: bounds,
          resolutions: viewResolutions,
          resolution: viewResolutions[0],
        })

        mapInstance = new Map({
          target: containerRef.current!,
          layers: [buildingsLayer, vectorLayer],
          view,
          controls: [],
        })

        if (savedExtent) {
          mapInstance.updateSize()
          const size = mapInstance.getSize()
          if (size) {
            view.fit(savedExtent, { size, duration: 0, nearest: true })
          }
        }

        setServerZByOlZ(mapping)
        setServerResolutionByOlZ(resolutionMapping)
        setTileGrid(grid)
        setMap(mapInstance)

        // Ensure the map sizes itself after initial layout.
        setTimeout(() => {
          mapInstance?.updateSize()
        }, 100)

        setIsLoading(false)
      } catch (e) {
        const err = e instanceof Error ? e : new Error(String(e))
        setError(err)
        setIsLoading(false)
      }
    }

    void init()

    return () => {
      cancelled = true
      if (mapInstance) {
        mapInstance.setTarget(undefined)
      }
      setMap(null)
      setTileGrid(null)
      setServerZByOlZ([])
      setServerResolutionByOlZ([])
    }
  }, [bounds, buildingsLayer, containerRef, metadata.epsg, savedExtent, vectorLayer])

  return {
    map,
    tileGrid,
    serverZByOlZ,
    serverResolutionByOlZ,
    vectorSource,
    vectorLayer,
    buildingsSource,
    buildingsLayer,
    isLoading,
    error,
  }
}
