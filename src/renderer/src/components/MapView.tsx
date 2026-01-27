import { Draw, Select } from 'ol/interaction'
import { click } from 'ol/events/condition'
import VectorLayer from 'ol/layer/Vector'
import WebGLTileLayer from 'ol/layer/WebGLTile'
import Map from 'ol/Map'
import type MapBrowserEvent from 'ol/MapBrowserEvent'
import type { Types as MapBrowserEventTypes } from 'ol/MapBrowserEventType'
import DataTileSource from 'ol/source/DataTile'
import VectorSource from 'ol/source/Vector'
import { Circle as CircleStyle, Fill, Stroke, Style } from 'ol/style'
import { MultiPoint } from 'ol/geom'
import type { LineString, Polygon } from 'ol/geom'
import View from 'ol/View'
import { boundingExtent } from 'ol/extent'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { register } from 'ol/proj/proj4'
import { get as getProjection } from 'ol/proj'
import TileGrid from 'ol/tilegrid/TileGrid'
import proj4 from 'proj4'
import 'ol/ol.css'

import type { ProjectOpenResponse } from '@renderer/lib/api/generated/schemas'
import { sampleCrossSection } from '@renderer/lib/api/generated'
import { useProjectStore } from '@renderer/stores/project'
import { editFeatureToOlFeature } from '@renderer/lib/edits/convert'
import type { EditGeometry } from '@renderer/lib/edits/types'
import { applyChannelSampling } from '@renderer/lib/edits/channelSampling'

import type { DrawMode } from './FloatingToolbar'
import { FloatingToolbar } from './FloatingToolbar'
import { SettingsSidebar } from './SettingsSidebar'
import { StatusBar } from './StatusBar'
import { ErrorDialog } from './ui/ErrorDialog'
import {
  createElevationStyle,
  createHillshadedElevationStyle,
  getElevationAtCoordinate,
  getViewportElevationStats,
} from '@renderer/lib/map-utils'
import { loadTile } from '@renderer/lib/tile-loader'
import { getEditsSnapshot } from '@renderer/lib/edits/sync'
import {
  UndoManager,
  SyncQueue,
  registerUndoManager,
  unregisterUndoManager,
  createGeometryTriggerHandler,
  createFeature as createFeatureWithUndo,
} from '@renderer/lib/undo'
import { ModifyFeature } from '@renderer/lib/interactions/ModifyFeature'

interface MapViewProps {
  project: ProjectOpenResponse
  onBackToStart: () => void
}

export function MapView({ project, onBackToStart }: MapViewProps) {
  const metadata = project.cogMetadata
  const projectInfo = project.project
  const bounds = useMemo<[number, number, number, number]>(
    () => [
      metadata.bounds.at(0) ?? 0,
      metadata.bounds.at(1) ?? 0,
      metadata.bounds.at(2) ?? 0,
      metadata.bounds.at(3) ?? 0,
    ],
    [metadata.bounds]
  )
  const elevationRange = useMemo<[number, number]>(
    () => [metadata.elevationRange.at(0) ?? 0, metadata.elevationRange.at(1) ?? 1000],
    [metadata.elevationRange]
  )
  const mapRef = useRef<HTMLDivElement>(null)
  const mapInstance = useRef<Map | null>(null)
  const colorElevationLayerRef = useRef<WebGLTileLayer | null>(null)
  const hillshadedElevationLayerRef = useRef<WebGLTileLayer | null>(null)
  const dataSourceRef = useRef<DataTileSource | null>(null) // Store reference for tile cache invalidation
  const drawInteractionRef = useRef<Draw | null>(null)
  const vectorSourceRef = useRef<VectorSource>(new VectorSource())
  const vectorLayerRef = useRef<VectorLayer | null>(null)
  const updateInProgressRef = useRef(false)
  const mapInitializedRef = useRef(false) // Track when map + layer refs are ready
  const updateColorRampRef = useRef<(() => void) | null>(null) // Store latest updateColorRamp function
  const undoManagerRef = useRef<UndoManager | null>(null) // UndoManager for all undoable operations
  const syncQueueRef = useRef<SyncQueue | null>(null) // SyncQueue for backend persistence
  const modifyFeatureRef = useRef<ModifyFeature | null>(null) // ModifyFeature interaction

  const [drawMode, setDrawMode] = useState<DrawMode>('none')
  const [isLoading, setIsLoading] = useState(false)
  const [isMapInitialized, setIsMapInitialized] = useState(false) // State to trigger event listener setup
  const [cursorCoords, setCursorCoords] = useState<{ x: number; y: number } | null>(null)
  const [cursorElevation, setCursorElevation] = useState<number | null>(null)
  const [errorDialog, setErrorDialog] = useState<{
    isOpen: boolean
    title: string
    message: string
  }>({
    isOpen: false,
    title: '',
    message: '',
  })

  const hillshadeEnabled = useProjectStore((state) => state.hillshadeEnabled)
  const setHillshadeEnabled = useProjectStore((state) => state.setHillshadeEnabled)
  const hillshadeParams = useProjectStore((state) => state.hillshadeParams)
  const projectId = useProjectStore((state) => state.projectId)
  const layers = useProjectStore((state) => state.layers)
  const applyEditsSnapshot = useProjectStore((state) => state.applyEditsSnapshot)
  const editVersion = useProjectStore((state) => state.editVersion)
  const colorRampLocked = useProjectStore((state) => state.colorRampLocked)
  const setViewportElevationRange = useProjectStore((state) => state.setViewportElevationRange)
  const channelDefaults = useProjectStore((state) => state.channelDefaults)

  // State for undo/redo availability (for UI updates)
  const [, setCanUndo] = useState(false)
  const [, setCanRedo] = useState(false)

  // Refresh color ramp handler
  const handleRefreshColorRamp = useCallback(() => {
    const colorLayer = colorElevationLayerRef.current
    const hillshadeLayer = hillshadedElevationLayerRef.current
    const map = mapInstance.current

    if (!colorLayer || !hillshadeLayer || !map) return

    if (updateInProgressRef.current) return

    updateInProgressRef.current = true

    try {
      const stats = getViewportElevationStats(map, colorLayer)

      if (!stats) {
        console.warn('[ColorRamp] No valid elevation data found in viewport')
        return
      }

      const { min, max } = stats

      const globalRange = elevationRange
      if (max - min < 1 && globalRange) {
        setViewportElevationRange(globalRange)

        const [gMin, gMax] = globalRange
        const q1 = gMin + (gMax - gMin) * 0.25
        const q2 = gMin + (gMax - gMin) * 0.5
        const q3 = gMin + (gMax - gMin) * 0.75

        colorLayer.updateStyleVariables({
          minElev: gMin,
          q1,
          q2,
          q3,
          maxElev: gMax,
        })

        hillshadeLayer.updateStyleVariables({
          minElev: gMin,
          q1,
          q2,
          q3,
          maxElev: gMax,
        })

        return
      }

      setViewportElevationRange([min, max])

      const q1 = min + (max - min) * 0.25
      const q2 = min + (max - min) * 0.5
      const q3 = min + (max - min) * 0.75

      colorLayer.updateStyleVariables({
        minElev: min,
        q1,
        q2,
        q3,
        maxElev: max,
      })

      hillshadeLayer.updateStyleVariables({
        minElev: min,
        q1,
        q2,
        q3,
        maxElev: max,
      })

      console.log('[ColorRamp] Color ramp refreshed:', { min, max })
    } finally {
      updateInProgressRef.current = false
    }
  }, [elevationRange, setViewportElevationRange])

  // Add updateColorRamp function
  const updateColorRamp = useCallback(() => {
    console.log('[ColorRamp] updateColorRamp called')
    const colorLayer = colorElevationLayerRef.current
    const hillshadeLayer = hillshadedElevationLayerRef.current
    const map = mapInstance.current

    console.log('[ColorRamp] Refs state:', {
      hasColorLayer: !!colorLayer,
      hasHillshadeLayer: !!hillshadeLayer,
      hasMap: !!map,
      colorRampLocked,
    })

    if (!colorLayer || !hillshadeLayer || !map) {
      console.log('[ColorRamp] Early return: refs not ready')
      return
    }

    // Check if locked
    if (colorRampLocked) {
      console.log('[ColorRamp] Early return: color ramp is locked')
      return
    }

    // Check if another update is in progress
    if (updateInProgressRef.current) {
      console.log('[ColorRamp] Early return: update already in progress')
      return
    }

    updateInProgressRef.current = true

    try {
      console.log('[ColorRamp] Sampling viewport for elevation stats...')
      // Sample viewport for elevation stats
      const stats = getViewportElevationStats(map, colorLayer)

      if (!stats) {
        console.warn('[ColorRamp] No valid elevation data found in viewport')
        return
      }

      const { min, max } = stats
      console.log('[ColorRamp] Elevation stats:', { min, max })

      // Fall back to global range if elevation variance is too small
      const globalRange = elevationRange
      if (max - min < 1 && globalRange) {
        console.log('[ColorRamp] Elevation variance too small, using global range')
        setViewportElevationRange(globalRange)

        const [gMin, gMax] = globalRange
        const q1 = gMin + (gMax - gMin) * 0.25
        const q2 = gMin + (gMax - gMin) * 0.5
        const q3 = gMin + (gMax - gMin) * 0.75

        colorLayer.updateStyleVariables({
          minElev: gMin,
          q1,
          q2,
          q3,
          maxElev: gMax,
        })

        hillshadeLayer.updateStyleVariables({
          minElev: gMin,
          q1,
          q2,
          q3,
          maxElev: gMax,
        })

        return
      }

      // Update store
      setViewportElevationRange([min, max])

      // Calculate quartiles
      const q1 = min + (max - min) * 0.25
      const q2 = min + (max - min) * 0.5
      const q3 = min + (max - min) * 0.75

      // Update both layers
      colorLayer.updateStyleVariables({
        minElev: min,
        q1,
        q2,
        q3,
        maxElev: max,
      })

      hillshadeLayer.updateStyleVariables({
        minElev: min,
        q1,
        q2,
        q3,
        maxElev: max,
      })

      console.log('[ColorRamp] Color ramp updated:', { min, max })
    } finally {
      updateInProgressRef.current = false
    }
  }, [colorRampLocked, elevationRange, setViewportElevationRange])

  // Keep the ref updated with the latest updateColorRamp function
  useEffect(() => {
    updateColorRampRef.current = updateColorRamp
  }, [updateColorRamp])

  // Initialize project in store if not already set (fix race condition)
  useEffect(() => {
    if (!projectId && projectInfo.projectId) {
      const lockedRange: [number, number] | null =
        projectInfo.lockedElevationRange && projectInfo.lockedElevationRange.length >= 2
          ? [
              projectInfo.lockedElevationRange.at(0) ?? 0,
              projectInfo.lockedElevationRange.at(1) ?? 0,
            ]
          : null
      useProjectStore
        .getState()
        .setProject(
          projectInfo.projectId,
          projectInfo.name,
          projectInfo.cogPath ?? null,
          metadata.epsg,
          projectInfo.colorRampLocked ?? false,
          lockedRange
        )
    }
  }, [
    projectId,
    projectInfo.projectId,
    projectInfo.name,
    projectInfo.cogPath,
    metadata.epsg,
    projectInfo.colorRampLocked,
    projectInfo.lockedElevationRange,
  ])

  // Initialize map when component mounts
  useEffect(() => {
    if (!mapRef.current) return

    let cancelled = false
    async function initializeMap() {
      try {
        setIsLoading(true)

        const backendUrl = await window.api.getBackendUrl()
        if (!backendUrl) {
          throw new Error('Backend not available')
        }

        if (cancelled) return

        // Register the projection if it's not already known to OpenLayers
        const projectionCode = metadata.epsg
        if (projectionCode && !getProjection(projectionCode)) {
          console.log(`[MapView] Registering projection: ${projectionCode}`)
          try {
            // Fetch projection definition from epsg.io
            const epsgCode = projectionCode.replace('EPSG:', '')
            const response = await fetch(`https://epsg.io/${epsgCode}.proj4`)
            if (response.ok) {
              const proj4def = await response.text()
              console.log(`[MapView] Projection definition: ${proj4def}`)
              proj4.defs(projectionCode, proj4def)
              register(proj4)

              // Set the projection extent to the data bounds
              const projection = getProjection(projectionCode)
              if (projection) {
                projection.setExtent(bounds)
                console.log(`[MapView] Projection extent set to:`, bounds)
              }
              console.log(`[MapView] Projection registered successfully`)
            } else {
              throw new Error(`Failed to fetch projection definition: ${response.statusText}`)
            }
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error)
            console.error(`[MapView] Failed to register projection ${projectionCode}:`, error)
            throw new Error(`Unable to register projection ${projectionCode}: ${message}`)
          }
        }

        if (cancelled) return

        // Fetch tile metadata to get available zoom levels
        console.log('[MapView] Fetching tile metadata from backend')
        const metadataResponse = await fetch(`${backendUrl}/tiles/metadata`)
        if (!metadataResponse.ok) {
          throw new Error(`Failed to fetch tile metadata: ${metadataResponse.statusText}`)
        }
        const tileMetadata = (await metadataResponse.json()) as {
          zoom_levels: Array<{
            z: number
            tile_width: number
            tile_height: number
            tile_cols: number
            tile_rows: number
            image_width: number
            image_height: number
            origin: [number, number]
            pixel_size: [number, number]
          }>
        }
        console.log('[MapView] Tile metadata:', tileMetadata)

        if (cancelled) return

        // Calculate resolutions and sort them properly
        // Sort by resolution descending (highest resolution = smallest pixel size first)
        const sorted = tileMetadata.zoom_levels
          .map((zl) => {
            const resolution = Math.abs(zl.pixel_size[0])
            return { serverZ: zl.z, resolution }
          })
          .filter((l) => Number.isFinite(l.resolution) && l.resolution > 0)
          .toSorted((a, b) => b.resolution - a.resolution) // Descending

        // Remove duplicates and enforce strictly descending
        const resolutions: number[] = []
        const serverZByOlZ: number[] = []
        for (const level of sorted) {
          const previous = resolutions.at(-1)
          // Skip if duplicate or not strictly less than previous
          if (previous !== undefined && level.resolution >= previous) {
            continue
          }
          resolutions.push(level.resolution)
          serverZByOlZ.push(level.serverZ)
        }

        console.log('[MapView] Resolutions (descending):', resolutions)
        console.log('[MapView] Server Z mapping:', serverZByOlZ)

        // Get the tile size from the first zoom level
        const tileSize = tileMetadata.zoom_levels[0]?.tile_width || 512
        console.log('[MapView] Tile size:', tileSize)

        // Create a custom TileGrid that matches the COG's structure
        // The origin is the top-left corner of the data extent
        const origin = tileMetadata.zoom_levels[0]?.origin || [bounds[0], bounds[3]]
        console.log('[MapView] Tile grid origin:', origin)

        const tileGrid = new TileGrid({
          origin: origin,
          resolutions: resolutions,
          tileSize: [tileSize, tileSize],
          extent: bounds,
        })
        console.log('[MapView] Created custom TileGrid')

        const tileLoader = async (z: number, x: number, y: number) => {
          const serverZ = serverZByOlZ[z]
          if (serverZ === undefined) {
            throw new Error(`Invalid zoom level: ${z} (no mapping to server zoom)`)
          }

          return loadTile({
            z: serverZ,
            x,
            y,
            projectId: projectInfo.projectId,
          })
        }

        const dataSource = new DataTileSource({
          loader: tileLoader,
          tileGrid: tileGrid,
          projection: metadata.epsg,
          bandCount: 1,
          interpolate: false,
          wrapX: false,
          transition: 0,
        })
        // Store reference for tile cache invalidation on editVersion change
        dataSourceRef.current = dataSource

        console.log('[MapView] DataTileSource created with config:', {
          tileSize: tileSize,
          projection: metadata.epsg,
          bandCount: 1,
          resolutions: resolutions,
          origin: origin,
        })

        // Use elevation range from project metadata, fallback to defaults if not available
        const [minElev, maxElev] = elevationRange
        const colorElevationStyle = createElevationStyle(minElev, maxElev)
        const hillshadedElevationStyle = createHillshadedElevationStyle(minElev, maxElev)

        const colorElevationLayer = new WebGLTileLayer({
          source: dataSource,
          style: colorElevationStyle,
          visible: !hillshadeEnabled,
        })

        const hillshadedElevationLayer = new WebGLTileLayer({
          source: dataSource,
          style: hillshadedElevationStyle,
          visible: hillshadeEnabled,
        })

        console.log('[ColorRamp] Assigning layer refs')
        colorElevationLayerRef.current = colorElevationLayer
        hillshadedElevationLayerRef.current = hillshadedElevationLayer
        console.log('[ColorRamp] Layer refs assigned successfully')

        const vectorLayer = new VectorLayer({
          source: vectorSourceRef.current,
          style: function (feature) {
            // Read properties directly from OL feature (source of truth)
            const editType = feature.get('type') as string | undefined

            if (!editType) {
              return new Style({
                stroke: new Stroke({ color: '#ff6600', width: 3 }),
                fill: new Fill({ color: 'rgba(255, 102, 0, 0.2)' }),
              })
            }

            let strokeColor: string
            let fillColor: string

            switch (editType) {
              case 'berm':
                strokeColor = '#3b82f6'
                fillColor = 'rgba(59, 130, 246, 0.2)'
                break
              case 'region': {
                // Read mode from OL feature property
                const mode = feature.get('mode') as 'absolute' | 'relative' | undefined
                if (mode === 'absolute') {
                  strokeColor = '#ef4444'
                  fillColor = 'rgba(239, 68, 68, 0.2)'
                } else {
                  strokeColor = '#22c55e'
                  fillColor = 'rgba(34, 197, 94, 0.2)'
                }
                break
              }
              default:
                strokeColor = '#ff6600'
                fillColor = 'rgba(255, 102, 0, 0.2)'
            }

            return new Style({
              stroke: new Stroke({ color: strokeColor, width: 3 }),
              fill: new Fill({ color: fillColor }),
            })
          },
        })

        vectorLayerRef.current = vectorLayer

        if (cancelled) return

        console.log('[MapView] Creating map with projection:', metadata.epsg)
        console.log('[MapView] Map bounds:', bounds)
        console.log('[MapView] Map center:', [
          (bounds[0] + bounds[2]) / 2,
          (bounds[1] + bounds[3]) / 2,
        ])

        const map = new Map({
          target: mapRef.current!,
          layers: [colorElevationLayer, hillshadedElevationLayer, vectorLayer],
          view: new View({
            projection: metadata.epsg,
            center: [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2],
            extent: bounds,
            resolutions: resolutions,
            resolution: resolutions[0], // Start at the highest resolution (most zoomed in)
          }),
          controls: [],
        })

        console.log('[MapView] Map created successfully')
        console.log('[MapView] Map size:', map.getSize())
        console.log('[MapView] Map target:', map.getTarget())

        // Create SyncQueue and UndoManager for the new undo system
        // Per spec: "Frontend-orchestrated with backend sync via SyncQueue"
        const store = useProjectStore.getState()
        const syncQueue = new SyncQueue(store, vectorSourceRef.current)
        syncQueueRef.current = syncQueue

        const undoManager = new UndoManager(
          { vectorSource: vectorSourceRef.current, store },
          syncQueue
        )
        undoManagerRef.current = undoManager
        // Register globally so App.tsx menu handlers can access it
        registerUndoManager(undoManager)

        // Subscribe to undo/redo state changes for UI updates
        undoManager.subscribe(() => {
          setCanUndo(undoManager.canUndo)
          setCanRedo(undoManager.canRedo)
        })

        // Create Select interaction and wire up to selection state
        // Use 'click' condition for immediate response (default 'singleClick' has ~250ms delay)
        // Style shows the geometry with highlighted stroke + vertex dots
        const select = new Select({
          condition: click,
          style: function (feature) {
            const geometry = feature.getGeometry()
            if (!geometry) return []

            const editType = feature.get('type') as string | undefined

            // Determine colors based on edit type
            let strokeColor: string
            let fillColor: string

            switch (editType) {
              case 'berm':
                strokeColor = '#3b82f6'
                fillColor = 'rgba(59, 130, 246, 0.2)'
                break
              case 'region': {
                const mode = feature.get('mode') as 'absolute' | 'relative' | undefined
                if (mode === 'absolute') {
                  strokeColor = '#ef4444'
                  fillColor = 'rgba(239, 68, 68, 0.2)'
                } else {
                  strokeColor = '#22c55e'
                  fillColor = 'rgba(34, 197, 94, 0.2)'
                }
                break
              }
              default:
                strokeColor = '#ff6600'
                fillColor = 'rgba(255, 102, 0, 0.2)'
            }

            // Base style for the geometry (wider stroke for selected state)
            const baseStyle = new Style({
              stroke: new Stroke({ color: strokeColor, width: 4 }),
              fill: new Fill({ color: fillColor }),
            })

            // Extract vertex coordinates based on geometry type
            let coordinates: number[][] = []
            const geomType = geometry.getType()

            if (geomType === 'LineString') {
              coordinates = (geometry as LineString).getCoordinates()
            } else if (geomType === 'Polygon') {
              // Get all coordinates from exterior ring and holes
              const rings = (geometry as Polygon).getCoordinates()
              coordinates = rings.flat()
            }

            // Style for vertex dots
            const vertexStyle = new Style({
              geometry: new MultiPoint(coordinates),
              image: new CircleStyle({
                radius: 5,
                fill: new Fill({ color: '#ffffff' }),
                stroke: new Stroke({ color: strokeColor, width: 2 }),
              }),
            })

            return [baseStyle, vertexStyle]
          },
        })
        select.on('select', (e) => {
          const selected = e.selected[0]
          if (selected) {
            const id = selected.getId() as string
            useProjectStore.getState().setSelectedLayerId(id)
          } else {
            useProjectStore.getState().setSelectedLayerId(null)
          }
        })

        // Create ModifyFeature interaction that only modifies SELECTED features
        // This ensures single-click selects without inserting vertices
        // Per spec: "Pure OL event handling, no knowledge of undo system"
        const modifyFeature = new ModifyFeature({
          features: select.getFeatures(),
        })
        modifyFeatureRef.current = modifyFeature

        // Set up geometry trigger to record modifications
        // Per spec: "Triggers listen to OL events and push operations to UndoManager"
        modifyFeature.onModifyEnd(createGeometryTriggerHandler(undoManager))

        map.addInteraction(select)
        map.addInteraction(modifyFeature.getInteraction())

        mapInstance.current = map

        // Load existing edits from backend on project open
        // Per spec: "Full snapshot is used on project open to populate OpenLayers VectorSource and Zustand state"
        try {
          console.log('[MapView] Loading edits from backend...')
          const snapshot = await getEditsSnapshot()
          console.log('[MapView] Loaded edits snapshot:', {
            editVersion: snapshot.editVersion,
            featureCount: snapshot.features.length,
            layerOrder: snapshot.layerOrder,
          })

          // Populate OpenLayers vector source with features (source of truth for geometry)
          for (const feature of snapshot.features) {
            const olFeature = editFeatureToOlFeature(feature)
            vectorSourceRef.current.addFeature(olFeature)
          }

          // Build layer metadata from features for store
          const layerTypes: Record<string, string> = {}
          const layerEnabled: Record<string, boolean> = {}
          for (const feature of snapshot.features) {
            const id = feature.properties.id
            if (id) {
              layerTypes[id] = feature.properties.type
              layerEnabled[id] = feature.properties.enabled
            }
          }

          // Apply UI layer state to Zustand store
          applyEditsSnapshot(
            snapshot.layerOrder,
            snapshot.layerNames,
            layerTypes as Record<string, import('@renderer/lib/edits/types').EditType>,
            layerEnabled,
            snapshot.editVersion
          )
        } catch (e) {
          console.warn('[MapView] Failed to load edits from backend:', e)
          // Non-fatal - continue with empty edits
        }

        // Mark map as fully initialized (refs are ready)
        mapInitializedRef.current = true
        console.log('[ColorRamp] Map fully initialized, setting mapInitializedRef = true')
        setIsMapInitialized(true) // Trigger event listener setup

        // Force map to update size
        setTimeout(() => {
          map.updateSize()
          console.log('[MapView] Map size after update:', map.getSize())
        }, 100)

        setIsLoading(false)
      } catch (error) {
        console.error('Failed to initialize map:', error)
        const errorMessage = error instanceof Error ? error.message : String(error)
        setErrorDialog({
          isOpen: true,
          title: 'Map Initialization Error',
          message: `Failed to initialize the map:\n\n${errorMessage}`,
        })
        setIsLoading(false)
      }
    }

    void initializeMap()

    return () => {
      cancelled = true
      // Clean up undo system
      if (syncQueueRef.current) {
        syncQueueRef.current.clear()
      }
      unregisterUndoManager()
      if (mapInstance.current) {
        mapInstance.current.setTarget(undefined)
        mapInstance.current = null
      }
    }
  }, [
    applyEditsSnapshot,
    bounds,
    elevationRange,
    hillshadeEnabled,
    metadata.epsg,
    project,
    projectInfo.projectId,
  ])

  // Add moveend event listener for color ramp updates
  // This effect runs once when the map is initialized
  useEffect(() => {
    console.log('[ColorRamp] Event listener useEffect running, isMapInitialized:', isMapInitialized)
    const map = mapInstance.current
    console.log('[ColorRamp] Map instance exists:', !!map)

    if (!map || !isMapInitialized) {
      console.log('[ColorRamp] Early return: no map instance or not initialized')
      return
    }

    const handleMoveEnd = () => {
      console.log('[ColorRamp] moveend event fired')
      // Call the latest version of updateColorRamp from the ref
      if (updateColorRampRef.current) {
        updateColorRampRef.current()
      }
    }

    console.log('[ColorRamp] Attaching moveend listener')
    map.on('moveend', handleMoveEnd)

    // Trigger initial update after first render
    const handlePostRender = () => {
      console.log('[ColorRamp] postrender event fired')
      map.un('postrender', handlePostRender)
      // Call the latest version of updateColorRamp from the ref
      if (updateColorRampRef.current) {
        updateColorRampRef.current()
      }
    }

    console.log('[ColorRamp] Attaching one-time postrender listener')
    map.once('postrender', handlePostRender)

    return () => {
      console.log('[ColorRamp] Cleanup: removing listeners')
      map.un('moveend', handleMoveEnd)
    }
  }, [isMapInitialized]) // Only depend on initialization state, not on updateColorRamp

  // Handle Escape key to clear selection
  useEffect(() => {
    if (!isMapInitialized) return

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        useProjectStore.getState().setSelectedLayerId(null)
        // Also clear the OL Select interaction's selection
        const map = mapInstance.current
        if (map) {
          map.getInteractions().forEach((interaction) => {
            if (interaction instanceof Select) {
              interaction.getFeatures().clear()
            }
          })
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isMapInitialized])

  // Toggle between elevation and hillshaded styles
  useEffect(() => {
    const colorLayer = colorElevationLayerRef.current
    const hillshadeLayer = hillshadedElevationLayerRef.current
    if (!colorLayer || !hillshadeLayer) return

    colorLayer.setVisible(!hillshadeEnabled)
    hillshadeLayer.setVisible(hillshadeEnabled)
  }, [hillshadeEnabled])

  // Update hillshade lighting parameters
  useEffect(() => {
    if (!hillshadeEnabled) return

    const hillshadeLayer = hillshadedElevationLayerRef.current
    if (!hillshadeLayer) return

    hillshadeLayer.updateStyleVariables(hillshadeParams)
  }, [hillshadeParams, hillshadeEnabled])

  // Refresh tiles when editVersion changes (tile cache busting)
  // Per spec: "Tile cache busting MUST change whenever edit state changes"
  useEffect(() => {
    const dataSource = dataSourceRef.current
    if (!dataSource || !isMapInitialized) return

    console.log('[MapView] Edit version changed, refreshing tiles:', editVersion)
    // Clear the tile cache and force reload
    dataSource.refresh()
  }, [editVersion, isMapInitialized])

  // Update cursor coordinates and elevation on pointer move
  useEffect(() => {
    const map = mapInstance.current
    const colorLayer = colorElevationLayerRef.current
    if (!map || !colorLayer || !isMapInitialized) return

    const handlePointerMove = (event: MapBrowserEvent) => {
      const coord = event.coordinate
      if (coord) {
        const x = coord[0]
        const y = coord[1]
        if (x !== undefined && y !== undefined) {
          setCursorCoords({ x, y })
        }
      }

      // Sample elevation from tile data
      const pixel = event.pixel
      if (pixel) {
        const data = colorLayer.getData(pixel)
        if (data && 'length' in data && data.length > 0) {
          const elev = data[0]
          // Skip nodata values (often -9999 or NaN)
          if (elev !== undefined && Number.isFinite(elev) && elev > -9000) {
            setCursorElevation(elev)
          } else {
            setCursorElevation(null)
          }
        } else {
          setCursorElevation(null)
        }
      }
    }

    const handlePointerLeave = () => {
      setCursorCoords(null)
      setCursorElevation(null)
    }

    const pointerMoveEvent: MapBrowserEventTypes = 'pointermove'

    map.on(pointerMoveEvent, handlePointerMove)
    map.getViewport().addEventListener('pointerleave', handlePointerLeave)

    return () => {
      map.un(pointerMoveEvent, handlePointerMove)
      map.getViewport().removeEventListener('pointerleave', handlePointerLeave)
    }
  }, [isMapInitialized])

  // Trigger vector layer redraw when layers change (e.g., enabled toggled)
  // The OL features are already in the vector source - we just need to trigger a redraw
  useEffect(() => {
    const vectorLayer = vectorLayerRef.current
    if (!vectorLayer) return

    // Force redraw of vector layer to pick up style changes (e.g., enabled state)
    vectorLayer.changed()
  }, [layers])

  // Handle draw mode changes
  useEffect(() => {
    const map = mapInstance.current
    if (!map) return

    if (drawInteractionRef.current) {
      map.removeInteraction(drawInteractionRef.current)
      drawInteractionRef.current = null
    }

    if (drawMode === 'none') return

    const drawType = drawMode === 'polygon' ? 'Polygon' : 'LineString'
    const draw = new Draw({
      source: vectorSourceRef.current,
      type: drawType,
    })

    draw.on('drawend', (event) => {
      const undoManager = undoManagerRef.current
      if (!projectId || !undoManager) return
      const editType = drawMode === 'polygon' ? 'region' : drawMode === 'channel' ? 'channel' : 'berm'

      void (async () => {
        try {
          if (editType === 'channel') {
            const geometry = event.feature.getGeometry()
            if (geometry && geometry.getType() === 'LineString') {
              const coords = (geometry as LineString).getCoordinates()
              await applyChannelSampling({
                feature: event.feature,
                centerline: coords,
                defaults: channelDefaults,
                sampleCrossSection,
              })
            }
          }

          // Use the new createFeature trigger which handles:
          // 1. Converting OL feature to EditFeature
          // 2. Adding to store
          // 3. Recording undo operation
          // 4. Syncing to backend
          const store = useProjectStore.getState()
          const editFeature = createFeatureWithUndo({
            olFeature: event.feature,
            type: editType,
            undoManager,
            vectorSource: vectorSourceRef.current,
            store: store as Parameters<typeof createFeatureWithUndo>[0]['store'],
          })

          // Sample elevations for berms after feature is created
          const geometry = editFeature.geometry as EditGeometry | undefined
          if (editType === 'berm' && geometry?.type === 'LineString') {
            const map = mapInstance.current
            const elevationLayer = colorElevationLayerRef.current
            if (map && elevationLayer) {
              const coords = geometry.coordinates
              if (coords.length >= 2) {
                const start = coords[0] as [number, number]
                const end = coords.at(-1) as [number, number]
                const startElev = getElevationAtCoordinate(map, elevationLayer, start)
                const endElev = getElevationAtCoordinate(map, elevationLayer, end)
                if (startElev !== null && endElev !== null) {
                  // Update the OL feature with sampled elevations (OL is source of truth)
                  event.feature.set('elevations', [startElev, endElev])
                  // Re-sync with updated elevations
                  undoManager.getSyncQueue().enqueueFeatureSync(editFeature.properties.id!)
                }
              }
            }
          }

          setDrawMode('none')
        } catch (e) {
          vectorSourceRef.current.removeFeature(event.feature)
          const msg = e instanceof Error ? e.message : String(e)
          console.error('Failed to create edit:', msg)
          setErrorDialog({
            isOpen: true,
            title: 'Failed to Save Edit',
            message: `Could not save your edit to the backend:\n\n${msg}`,
          })
        }
      })()
    })

    map.addInteraction(draw)
    drawInteractionRef.current = draw

    return () => {
      if (drawInteractionRef.current) {
        map.removeInteraction(drawInteractionRef.current)
      }
    }
  }, [drawMode, projectId, channelDefaults])

  // Check if there are any berm edits (using layer.type from store)
  const hasBermEdits = layers.some((layer) => layer.type === 'berm')

  // Zoom to all berm edits
  const handleZoomToBerm = () => {
    if (!mapInstance.current) return

    // Collect all berm coordinates from OL features
    const bermCoordinates: number[][] = []
    const source = vectorSourceRef.current
    for (const layer of layers) {
      if (layer.type !== 'berm') continue
      const olFeature = source.getFeatureById(layer.id)
      if (!olFeature) continue
      const geom = olFeature.getGeometry()
      if (geom && geom.getType() === 'LineString') {
        const coords = (geom as import('ol/geom').LineString).getCoordinates()
        bermCoordinates.push(...coords)
      }
    }

    if (bermCoordinates.length === 0) return

    // Calculate extent from all berm coordinates
    const extent = boundingExtent(bermCoordinates)

    // Zoom to extent with padding
    mapInstance.current.getView().fit(extent, {
      padding: [50, 50, 50, 50],
      duration: 500,
      maxZoom: 16,
    })
  }

  return (
    <div
      data-testid="map-view"
      data-map-initialized={isMapInitialized}
      className="relative h-full w-full"
    >
      <div ref={mapRef} data-testid="map-container" className="h-full w-full" />

      <FloatingToolbar
        isLoading={isLoading}
        hasDTM={metadata.bounds.length > 0}
        canZoomToBerm={hasBermEdits}
        drawMode={drawMode}
        isHillshadeEnabled={hillshadeEnabled}
        onOpenDTM={onBackToStart}
        onZoomToBerm={handleZoomToBerm}
        onDrawModeChange={setDrawMode}
        onHillshadeToggle={() => setHillshadeEnabled(!hillshadeEnabled)}
      />

      <SettingsSidebar />

      <div
        data-testid="project-name-display"
        className="absolute top-4 left-20 rounded-md border border-slate-800 bg-slate-900/90 px-3 py-1 text-sm text-slate-200 shadow-lg backdrop-blur-sm"
      >
        {projectInfo.name}
      </div>

      <StatusBar
        cursorCoords={cursorCoords}
        cursorElevation={cursorElevation}
        onRefreshColorRamp={handleRefreshColorRamp}
      />

      {/* Error dialog */}
      <ErrorDialog
        isOpen={errorDialog.isOpen}
        title={errorDialog.title}
        message={errorDialog.message}
        onClose={() => setErrorDialog({ isOpen: false, title: '', message: '' })}
      />
    </div>
  )
}
