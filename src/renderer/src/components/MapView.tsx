import { Draw, Select } from 'ol/interaction'
import VectorLayer from 'ol/layer/Vector'
import WebGLTileLayer from 'ol/layer/WebGLTile'
import Map from 'ol/Map'
import DataTileSource from 'ol/source/DataTile'
import VectorSource from 'ol/source/Vector'
import { Fill, Stroke, Style } from 'ol/style'
import View from 'ol/View'
import { boundingExtent } from 'ol/extent'
import { useCallback, useEffect, useRef, useState } from 'react'
import { register } from 'ol/proj/proj4'
import { get as getProjection } from 'ol/proj'
import TileGrid from 'ol/tilegrid/TileGrid'
import proj4 from 'proj4'
import 'ol/ol.css'

import type { Project } from '@renderer/lib/projects/types'
import { useProjectStore } from '@renderer/stores/project'
import {
  olFeatureToEditFeature,
  editFeatureToOlFeature,
  extractEditFeatureFromOl,
} from '@renderer/lib/edits/convert'
import type { EditProperties } from '@renderer/lib/edits/types'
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
import { UndoRedo } from '@renderer/lib/interactions/UndoRedo'
import { createModifyWithUndo } from '@renderer/lib/interactions/ModifyWithUndo'
import {
  getEditsSnapshot,
  scheduleFeatureSync,
  syncFeatureImmediately,
} from '@renderer/lib/edits/sync'
import { registerUndoRedo, unregisterUndoRedo } from '@renderer/lib/interactions/undoRedoRegistry'

interface MapViewProps {
  project: Project
  onBackToStart: () => void
}

export function MapView({ project, onBackToStart }: MapViewProps) {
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
  const updateColorRampRef = useRef<(() => Promise<void>) | null>(null) // Store latest updateColorRamp function
  const undoRedoRef = useRef<UndoRedo | null>(null) // UndoRedo interaction for geometry changes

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
  const editsById = useProjectStore((state) => state.editsById)
  const upsertEdit = useProjectStore((state) => state.upsertEdit)
  const setEditsFromSnapshot = useProjectStore((state) => state.setEditsFromSnapshot)
  const editVersion = useProjectStore((state) => state.editVersion)
  const colorRampLocked = useProjectStore((state) => state.colorRampLocked)
  const setViewportElevationRange = useProjectStore((state) => state.setViewportElevationRange)

  // State for undo/redo availability (for UI updates)
  const [, setCanUndo] = useState(false)
  const [, setCanRedo] = useState(false)

  // Refresh color ramp handler
  const handleRefreshColorRamp = useCallback(async () => {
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

      const globalRange = project.metadata.elevation_range
      if (max - min < 1.0 && globalRange) {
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
  }, [project.metadata.elevation_range, setViewportElevationRange])

  // Add updateColorRamp function
  const updateColorRamp = useCallback(async () => {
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
      const globalRange = project.metadata.elevation_range
      if (max - min < 1.0 && globalRange) {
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
  }, [colorRampLocked, project.metadata.elevation_range, setViewportElevationRange])

  // Keep the ref updated with the latest updateColorRamp function
  useEffect(() => {
    updateColorRampRef.current = updateColorRamp
  }, [updateColorRamp])

  // Initialize project in store if not already set (fix race condition)
  useEffect(() => {
    if (!projectId && project.id) {
      useProjectStore
        .getState()
        .setProject(
          project.id,
          project.name,
          project.cogPath,
          project.metadata.projection,
          project.colorRampLocked ?? false,
          project.lockedElevationRange ?? null
        )
    }
  }, [
    projectId,
    project.id,
    project.name,
    project.cogPath,
    project.metadata.projection,
    project.colorRampLocked,
    project.lockedElevationRange,
  ])

  // Initialize map when component mounts
  useEffect(() => {
    if (!mapRef.current || !project.metadata) return

    let cancelled = false
    const metadata = project.metadata

    async function initializeMap() {
      try {
        setIsLoading(true)

        const backendUrl = await window.api.getBackendUrl()
        if (!backendUrl) {
          throw new Error('Backend not available')
        }

        if (cancelled) return

        // Register the projection if it's not already known to OpenLayers
        const projectionCode = metadata.projection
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
                projection.setExtent(metadata.bounds)
                console.log(`[MapView] Projection extent set to:`, metadata.bounds)
              }
              console.log(`[MapView] Projection registered successfully`)
            } else {
              throw new Error(`Failed to fetch projection definition: ${response.statusText}`)
            }
          } catch (error) {
            console.error(`[MapView] Failed to register projection ${projectionCode}:`, error)
            throw new Error(`Unable to register projection ${projectionCode}: ${error}`)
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
          .sort((a, b) => b.resolution - a.resolution) // Descending

        // Remove duplicates and enforce strictly descending
        const resolutions: number[] = []
        const serverZByOlZ: number[] = []
        for (const level of sorted) {
          const previous = resolutions[resolutions.length - 1]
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
        const origin = tileMetadata.zoom_levels[0]?.origin || [
          metadata.bounds[0],
          metadata.bounds[3],
        ]
        console.log('[MapView] Tile grid origin:', origin)

        const tileGrid = new TileGrid({
          origin: origin,
          resolutions: resolutions,
          tileSize: [tileSize, tileSize],
          extent: metadata.bounds,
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
            projectId: project.id,
          })
        }

        const dataSource = new DataTileSource({
          loader: tileLoader,
          tileGrid: tileGrid,
          projection: metadata.projection,
          bandCount: 1,
          interpolate: false,
          wrapX: false,
          transition: 0,
        })
        // Store reference for tile cache invalidation on editVersion change
        dataSourceRef.current = dataSource

        console.log('[MapView] DataTileSource created with config:', {
          tileSize: tileSize,
          projection: metadata.projection,
          bandCount: 1,
          resolutions: resolutions,
          origin: origin,
        })

        // Use elevation range from project metadata, fallback to defaults if not available
        const [minElev, maxElev] = project.metadata.elevation_range ?? [0, 1000]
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
            const editType = feature.get('type') as string
            const editProps = editsById[feature.get('id') as string]?.properties

            if (!editProps) {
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
              case 'region':
                const regionProps = editProps as Extract<EditProperties, { type: 'region' }>
                if (regionProps.mode === 'absolute') {
                  strokeColor = '#ef4444'
                  fillColor = 'rgba(239, 68, 68, 0.2)'
                } else {
                  strokeColor = '#22c55e'
                  fillColor = 'rgba(34, 197, 94, 0.2)'
                }
                break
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

        console.log('[MapView] Creating map with projection:', metadata.projection)
        console.log('[MapView] Map bounds:', metadata.bounds)
        console.log('[MapView] Map center:', [
          (metadata.bounds[0] + metadata.bounds[2]) / 2,
          (metadata.bounds[1] + metadata.bounds[3]) / 2,
        ])

        const map = new Map({
          target: mapRef.current!,
          layers: [colorElevationLayer, hillshadedElevationLayer, vectorLayer],
          view: new View({
            projection: metadata.projection,
            center: [
              (metadata.bounds[0] + metadata.bounds[2]) / 2,
              (metadata.bounds[1] + metadata.bounds[3]) / 2,
            ],
            extent: metadata.bounds,
            resolutions: resolutions,
            resolution: resolutions[0], // Start at the highest resolution (most zoomed in)
          }),
          controls: [],
        })

        console.log('[MapView] Map created successfully')
        console.log('[MapView] Map size:', map.getSize())
        console.log('[MapView] Map target:', map.getTarget())

        // Create UndoRedo interaction for geometry changes
        const undoRedo = new UndoRedo({ maxLength: 100 })
        undoRedoRef.current = undoRedo
        // Register globally so App.tsx menu handlers can access it
        registerUndoRedo(undoRedo)

        // Create Select interaction
        const select = new Select()

        // Create Modify interaction with UndoRedo integration
        // Per spec: "Backend sync happens on mouse up after geometry changes"
        const modify = createModifyWithUndo({
          source: vectorSourceRef.current,
          undoRedo,
          onModifyEnd: (feature, featureId) => {
            console.log('[MapView] Modify end for feature:', featureId)
            // Get stored properties and build EditFeature
            const storedEdit = useProjectStore.getState().editsById[featureId]
            if (storedEdit) {
              const updatedFeature = extractEditFeatureFromOl(feature, storedEdit.properties)
              // Update geometry in store
              useProjectStore.getState().updateEditGeometry(featureId, updatedFeature.geometry)
              // Schedule backend sync (debounced for rapid changes)
              scheduleFeatureSync(updatedFeature, { debounceMs: 150 })
            }
            // Update undo/redo state
            setCanUndo(undoRedo.hasUndo())
            setCanRedo(undoRedo.hasRedo())
          },
        })

        // Listen for undo/redo events to sync to backend
        // Per spec: "After undo/redo, the geometry has changed and tiles need to update"
        undoRedo.onUndo((e) => {
          console.log('[MapView] Undo for feature:', e.entry.featureId)
          const storedEdit = useProjectStore.getState().editsById[e.entry.featureId]
          if (storedEdit) {
            // Get updated geometry from the feature after undo
            const updatedFeature = extractEditFeatureFromOl(e.entry.feature, storedEdit.properties)
            useProjectStore
              .getState()
              .updateEditGeometry(e.entry.featureId, updatedFeature.geometry)
            // Schedule backend sync
            scheduleFeatureSync(updatedFeature, { debounceMs: 150 })
          }
          setCanUndo(undoRedo.hasUndo())
          setCanRedo(undoRedo.hasRedo())
        })

        undoRedo.onRedo((e) => {
          console.log('[MapView] Redo for feature:', e.entry.featureId)
          const storedEdit = useProjectStore.getState().editsById[e.entry.featureId]
          if (storedEdit) {
            const updatedFeature = extractEditFeatureFromOl(e.entry.feature, storedEdit.properties)
            useProjectStore
              .getState()
              .updateEditGeometry(e.entry.featureId, updatedFeature.geometry)
            scheduleFeatureSync(updatedFeature, { debounceMs: 150 })
          }
          setCanUndo(undoRedo.hasUndo())
          setCanRedo(undoRedo.hasRedo())
        })

        map.addInteraction(select)
        map.addInteraction(modify)
        map.addInteraction(undoRedo)

        mapInstance.current = map

        // Load existing edits from backend on project open
        // Per spec: "Full snapshot is used on project open to populate OpenLayers VectorSource and Zustand state"
        try {
          console.log('[MapView] Loading edits from backend...')
          const snapshot = await getEditsSnapshot()
          console.log('[MapView] Loaded edits snapshot:', {
            editVersion: snapshot.edit_version,
            featureCount: snapshot.features.length,
            layerOrder: snapshot.layer_order,
          })
          setEditsFromSnapshot(
            snapshot.features,
            snapshot.layer_order,
            snapshot.layer_names,
            snapshot.edit_version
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
      // Unregister UndoRedo from global registry
      unregisterUndoRedo()
      if (mapInstance.current) {
        mapInstance.current.setTarget(undefined)
        mapInstance.current = null
      }
    }
  }, [project])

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
        void updateColorRampRef.current()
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
        void updateColorRampRef.current()
      }
    }

    console.log('[ColorRamp] Attaching one-time postrender listener')
    map.once('postrender', handlePostRender)

    return () => {
      console.log('[ColorRamp] Cleanup: removing listeners')
      map.un('moveend', handleMoveEnd)
    }
  }, [isMapInitialized]) // Only depend on initialization state, not on updateColorRamp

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

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const handlePointerMove = (event: any) => {
      const coord = event.coordinate
      if (coord) {
        setCursorCoords({ x: coord[0], y: coord[1] })
      }

      // Sample elevation from tile data
      const pixel = event.pixel
      if (pixel) {
        const data = colorLayer.getData(pixel)
        if (data && 'length' in data && data.length > 0) {
          const elev = data[0]
          // Skip nodata values (often -9999 or NaN)
          if (isFinite(elev) && elev > -9000) {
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

    map.on('pointermove', handlePointerMove)
    map.getViewport().addEventListener('pointerleave', handlePointerLeave)

    return () => {
      map.un('pointermove', handlePointerMove)
      map.getViewport().removeEventListener('pointerleave', handlePointerLeave)
    }
  }, [isMapInitialized])

  // Sync vector source with project store edits
  useEffect(() => {
    const source = vectorSourceRef.current
    if (!source) return

    source.clear()

    for (const layer of layers) {
      const edit = editsById[layer.id]
      if (!edit || !edit.properties.enabled) continue

      try {
        const olFeature = editFeatureToOlFeature(edit)
        olFeature.set('type', edit.properties.type)
        source.addFeature(olFeature)
      } catch (e) {
        console.error('Failed to add feature to vector source:', e)
      }
    }
  }, [layers, editsById])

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

    draw.on('drawend', async (event) => {
      if (!projectId) return

      const editType = drawType === 'Polygon' ? 'region' : 'berm'

      try {
        const editFeature = olFeatureToEditFeature(event.feature, editType)

        if (editType === 'berm' && editFeature.geometry.type === 'LineString') {
          const map = mapInstance.current
          const elevationLayer = colorElevationLayerRef.current
          if (map && elevationLayer) {
            const coords = editFeature.geometry.coordinates
            if (coords.length >= 2) {
              const start = coords[0] as [number, number]
              const end = coords[coords.length - 1] as [number, number]
              const startElev = getElevationAtCoordinate(map, elevationLayer, start)
              const endElev = getElevationAtCoordinate(map, elevationLayer, end)
              if (startElev !== null && endElev !== null) {
                if (editFeature.properties.type === 'berm') {
                  editFeature.properties.elevations = [startElev, endElev]
                }
              }
            }
          }
        }

        // Sync to backend and update store
        // Backend updates edit_version for tile cache busting
        await syncFeatureImmediately(editFeature)
        // Update local store with the feature
        upsertEdit(editFeature, undefined)

        setDrawMode('none')
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        console.error('Failed to upsert edit:', msg)
        setErrorDialog({
          isOpen: true,
          title: 'Failed to Save Edit',
          message: `Could not save your edit to the backend:\n\n${msg}`,
        })
      }
    })

    map.addInteraction(draw)
    drawInteractionRef.current = draw

    return () => {
      if (drawInteractionRef.current) {
        map.removeInteraction(drawInteractionRef.current)
      }
    }
  }, [drawMode, projectId, upsertEdit])

  // Check if there are any berm edits
  const hasBermEdits = layers.some((layer) => {
    const edit = editsById[layer.id]
    return edit?.properties.type === 'berm'
  })

  // Zoom to all berm edits
  const handleZoomToBerm = () => {
    if (!mapInstance.current) return

    // Collect all berm coordinates
    const bermCoordinates: number[][] = []
    layers.forEach((layer) => {
      const edit = editsById[layer.id]
      if (edit?.properties.type === 'berm' && edit.geometry.type === 'LineString') {
        bermCoordinates.push(...edit.geometry.coordinates)
      }
    })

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
    <div data-testid="map-view" className="relative h-full w-full">
      <div ref={mapRef} data-testid="map-container" className="h-full w-full" />

      <FloatingToolbar
        isLoading={isLoading}
        hasDTM={!!project.metadata}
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
        {project.name}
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
