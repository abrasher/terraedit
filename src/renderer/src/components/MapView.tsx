import { Draw, Modify, Select } from 'ol/interaction'
import VectorLayer from 'ol/layer/Vector'
import WebGLTileLayer from 'ol/layer/WebGLTile'
import Map from 'ol/Map'
import DataTileSource from 'ol/source/DataTile'
import VectorSource from 'ol/source/Vector'
import { Fill, Stroke, Style } from 'ol/style'
import View from 'ol/View'
import { boundingExtent } from 'ol/extent'
import { useEffect, useRef, useState } from 'react'
import 'ol/ol.css'

import type { Project } from '@renderer/lib/projects/types'
import { useProjectStore } from '@renderer/stores/project'
import { olFeatureToEditFeature, editFeatureToOlFeature } from '@renderer/lib/edits/convert'
import type { EditProperties } from '@renderer/lib/edits/types'
import type { DrawMode } from './FloatingToolbar'
import { FloatingToolbar } from './FloatingToolbar'
import { EditLayersPanel } from './EditLayersPanel'
import { ErrorDialog } from './ui/ErrorDialog'
import { createElevationStyle, createHillshadedElevationStyle } from '@renderer/lib/map-utils'
import { loadTile } from '@renderer/lib/tile-loader'

interface MapViewProps {
  project: Project
  onBackToStart: () => void
}

export function MapView({ project, onBackToStart }: MapViewProps) {
  const mapRef = useRef<HTMLDivElement>(null)
  const mapInstance = useRef<Map | null>(null)
  const colorElevationLayerRef = useRef<WebGLTileLayer | null>(null)
  const hillshadedElevationLayerRef = useRef<WebGLTileLayer | null>(null)
  const drawInteractionRef = useRef<Draw | null>(null)
  const vectorSourceRef = useRef<VectorSource>(new VectorSource())
  const vectorLayerRef = useRef<VectorLayer | null>(null)

  const [drawMode, setDrawMode] = useState<DrawMode>('none')
  const [isHillshadeEnabled, setIsHillshadeEnabled] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [errorDialog, setErrorDialog] = useState<{ isOpen: boolean; title: string; message: string }>({
    isOpen: false,
    title: '',
    message: '',
  })

  const hillshadeEnabled = useProjectStore((state) => state.hillshadeEnabled)
  const setHillshadeEnabled = useProjectStore((state) => state.setHillshadeEnabled)
  const projectId = useProjectStore((state) => state.projectId)
  const editVersion = useProjectStore((state) => state.editVersion)
  const layers = useProjectStore((state) => state.layers)
  const editsById = useProjectStore((state) => state.editsById)
  const upsertEdit = useProjectStore((state) => state.upsertEdit)

  const api = window as unknown as {
    api: { getBackendUrl: () => Promise<string>; upsertEdit: any; deleteEdit: any }
  }

  // Initialize project in store if not already set (fix race condition)
  useEffect(() => {
    if (!projectId && project.id) {
      useProjectStore
        .getState()
        .setProject(project.id, project.name, project.cogPath, project.metadata.projection)
    }
  }, [projectId, project.id, project.name, project.cogPath, project.metadata.projection])

  // Sync hillshade state
  useEffect(() => {
    setIsHillshadeEnabled(hillshadeEnabled)
  }, [hillshadeEnabled])

  // Initialize map when component mounts
  useEffect(() => {
    if (!mapRef.current || !project.metadata) return

    let cancelled = false
    const metadata = project.metadata

    async function initializeMap() {
      try {
        setIsLoading(true)

        const backendUrl = await api.api.getBackendUrl()
        if (!backendUrl) {
          throw new Error('Backend not available')
        }

        if (cancelled) return

        const tileLoader = async (z: number, x: number, y: number) => {
          return loadTile({
            z,
            x,
            y,
            projectId: project.id,
            version: editVersion || 0,
          })
        }

        const dataSource = new DataTileSource({
          loader: tileLoader,
          tileSize: [metadata.tileSize, metadata.tileSize],
          projection: metadata.projection,
          bandCount: 1,
          interpolate: false,
          wrapX: false,
          transition: 0,
        })

        // Use elevation range from project metadata, fallback to defaults if not available
        const [minElev, maxElev] = project.metadata.elevation_range ?? [0, 1000]
        const colorElevationStyle = createElevationStyle(minElev, maxElev)
        const hillshadedElevationStyle = createHillshadedElevationStyle(minElev, maxElev)

        const colorElevationLayer = new WebGLTileLayer({
          source: dataSource,
          style: colorElevationStyle,
          visible: !isHillshadeEnabled,
        })

        const hillshadedElevationLayer = new WebGLTileLayer({
          source: dataSource,
          style: hillshadedElevationStyle,
          visible: isHillshadeEnabled,
        })

        colorElevationLayerRef.current = colorElevationLayer
        hillshadedElevationLayerRef.current = hillshadedElevationLayer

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
            zoom: 2,
          }),
          controls: [],
        })

        const select = new Select()
        const modify = new Modify({ source: vectorSourceRef.current })

        map.addInteraction(select)
        map.addInteraction(modify)

        mapInstance.current = map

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
      if (mapInstance.current) {
        mapInstance.current.setTarget(undefined)
        mapInstance.current = null
      }
    }
  }, [project])

  // Toggle between elevation and hillshaded styles
  useEffect(() => {
    const colorLayer = colorElevationLayerRef.current
    const hillshadeLayer = hillshadedElevationLayerRef.current
    if (!colorLayer || !hillshadeLayer) return

    colorLayer.setVisible(!isHillshadeEnabled)
    hillshadeLayer.setVisible(isHillshadeEnabled)
  }, [isHillshadeEnabled])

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

        const response = await api.api.upsertEdit(projectId, editFeature)

        useProjectStore.getState().setEditVersion(response.edit_version || editVersion || 0)

        if (response.canonical_feature) {
          upsertEdit(response.canonical_feature, undefined)
        } else {
          upsertEdit(editFeature, undefined)
        }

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
  }, [drawMode, projectId, editVersion, upsertEdit])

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
        isHillshadeEnabled={isHillshadeEnabled}
        onOpenDTM={onBackToStart}
        onZoomToBerm={handleZoomToBerm}
        onDrawModeChange={setDrawMode}
        onHillshadeToggle={() => setHillshadeEnabled(!isHillshadeEnabled)}
      />

      <div className="absolute top-0 right-0 h-2/3 w-64 overflow-hidden rounded-lg border border-slate-800 bg-slate-900/95 shadow-xl backdrop-blur-sm">
        <EditLayersPanel />
      </div>

      <div
        data-testid="project-name-display"
        className="absolute top-4 left-20 rounded-md border border-slate-800 bg-slate-900/90 px-3 py-1 text-sm text-slate-200 shadow-lg backdrop-blur-sm"
      >
        {project.name}
      </div>

      <div
        data-testid="edit-version"
        className="absolute bottom-4 left-4 rounded-md border border-slate-800 bg-slate-900/90 px-3 py-1 font-mono text-xs text-slate-400 shadow-lg backdrop-blur-sm"
      >
        v{editVersion ?? 0}
      </div>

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
