import { boundingExtent } from 'ol/extent'
import { useEffect, useMemo, useRef, useState } from 'react'
import 'ol/ol.css'

import type { ProjectOpenResponse } from '@renderer/lib/api/generated/schemas'
import { useProjectStore } from '@renderer/stores/project'
import { editFeatureToOlFeature } from '@renderer/lib/edits/convert'

import type { DrawMode } from './FloatingToolbar'
import { FloatingToolbar } from './FloatingToolbar'
import { SettingsSidebar } from './SettingsSidebar'
import { StatusBar } from './StatusBar'
import { ErrorDialog } from './ui/ErrorDialog'
import { getEditsSnapshot } from '@renderer/lib/edits/sync'
import {
  useColorRamp,
  useDrawingTools,
  useMapInitialization,
  useMapInteractions,
  useTileLayers,
  useUndoSystem,
} from '@renderer/hooks/map'

interface MapViewProps {
  project: ProjectOpenResponse
  onBackToStart: () => void
}

export function MapView({ project, onBackToStart }: MapViewProps) {
  const metadata = project.cogMetadata
  const projectInfo = project.project
  const elevationRange = useMemo<[number, number]>(
    () => [metadata.elevationRange.at(0) ?? 0, metadata.elevationRange.at(1) ?? 1000],
    [metadata.elevationRange]
  )
  const mapRef = useRef<HTMLDivElement>(null)

  const [drawMode, setDrawMode] = useState<DrawMode>('none')
  const [errorDialog, setErrorDialog] = useState<{
    isOpen: boolean
    title: string
    message: string
  }>({
    isOpen: false,
    title: '',
    message: '',
  })

  const didLoadEditsRef = useRef(false)

  const hillshadeEnabled = useProjectStore((state) => state.hillshadeEnabled)
  const setHillshadeEnabled = useProjectStore((state) => state.setHillshadeEnabled)
  const projectId = useProjectStore((state) => state.projectId)
  const layers = useProjectStore((state) => state.layers)
  const applyEditsSnapshot = useProjectStore((state) => state.applyEditsSnapshot)
  const editVersion = useProjectStore((state) => state.editVersion)
  const channelDefaults = useProjectStore((state) => state.channelDefaults)

  const {
    map,
    tileGrid,
    serverZByOlZ,
    vectorSource,
    vectorLayer,
    isLoading: isInitLoading,
    error: initError,
  } = useMapInitialization({ containerRef: mapRef, project })

  const { undoManager } = useUndoSystem({ vectorSource })

  const { colorLayer, isSwapping, updateStyleVariables } = useTileLayers({
    map,
    tileGrid,
    serverZByOlZ,
    projectId: projectInfo.projectId,
    projection: metadata.epsg,
    elevationRange,
    editVersion,
    hillshadeEnabled,
  })

  const { handleRefreshColorRamp } = useColorRamp({
    map,
    colorLayer,
    elevationRange,
    isMapInitialized: !!map,
    updateStyleVariables,
  })

  const { cursorCoords, cursorElevation } = useMapInteractions({
    map,
    vectorSource,
    colorLayer,
    undoManager,
    isMapInitialized: !!map,
  })

  useDrawingTools({
    map,
    vectorSource,
    undoManager,
    projectId,
    drawMode,
    channelDefaults,
    colorLayer,
    onDrawComplete: () => setDrawMode('none'),
    onError: (title, message) => setErrorDialog({ isOpen: true, title, message }),
  })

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

  // Load existing edits once map + undo are ready.
  useEffect(() => {
    if (!map || !undoManager) return
    if (didLoadEditsRef.current) return
    didLoadEditsRef.current = true
    let cancelled = false
    ;(async () => {
      try {
        const snapshot = await getEditsSnapshot()
        if (cancelled) return
        for (const feature of snapshot.features) {
          const olFeature = editFeatureToOlFeature(feature)
          vectorSource.addFeature(olFeature)
        }

        const layerTypes: Record<string, string> = {}
        const layerEnabled: Record<string, boolean> = {}
        for (const feature of snapshot.features) {
          const id = feature.properties.id
          if (id) {
            layerTypes[id] = feature.properties.type
            layerEnabled[id] = feature.properties.enabled
          }
        }

        applyEditsSnapshot(
          snapshot.layerOrder,
          snapshot.layerNames,
          layerTypes as Record<string, import('@renderer/lib/edits/types').EditType>,
          layerEnabled,
          snapshot.editVersion
        )
      } catch (e) {
        console.warn('[MapView] Failed to load edits from backend:', e)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [applyEditsSnapshot, map, undoManager, vectorSource])

  useEffect(() => {
    vectorLayer?.changed()
  }, [layers, vectorLayer])

  // Check if there are any berm edits (using layer.type from store)
  const hasBermEdits = layers.some((layer) => layer.type === 'berm')

  // Zoom to all berm edits
  const handleZoomToBerm = () => {
    if (!map) return

    // Collect all berm coordinates from OL features
    const bermCoordinates: number[][] = []
    const source = vectorSource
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
    map.getView().fit(extent, {
      padding: [50, 50, 50, 50],
      duration: 500,
      maxZoom: 16,
    })
  }

  useEffect(() => {
    if (!initError) return
    setErrorDialog({
      isOpen: true,
      title: 'Map Initialization Error',
      message: `Failed to initialize the map:\n\n${initError.message}`,
    })
  }, [initError])

  return (
    <div data-testid="map-view" data-map-initialized={!!map} className="relative h-full w-full">
      <div ref={mapRef} data-testid="map-container" className="h-full w-full" />

      <FloatingToolbar
        isLoading={isInitLoading || isSwapping}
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
