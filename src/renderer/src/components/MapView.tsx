import { useEffect, useMemo, useRef, useState } from 'react'
import 'ol/ol.css'

import { updateProject } from '@renderer/lib/api/generated'
import type { ProjectOpenResponse } from '@renderer/lib/api/generated/schemas'
import { useProjectStore } from '@renderer/stores/project'
import { MapProvider } from '@renderer/contexts/MapContext'

import type { DrawMode } from './FloatingToolbar'
import { FloatingToolbar } from './FloatingToolbar'
import { SettingsSidebar } from './SettingsSidebar'
import { StatusBar } from './StatusBar'
import { ErrorDialog } from './ui/ErrorDialog'
import { RegionControlPointEditorOverlay } from './RegionControlPointEditorOverlay'
import { BuildingInspectorOverlay } from './BuildingInspectorOverlay'
import { useMapInitialization } from '@renderer/hooks/map'
import { useMapContent, type MapContentResult } from './MapContent'
import type { Theme } from '@renderer/hooks/useTheme'
import { ThemeToggle } from './ThemeToggle'

interface MapViewProps {
  project: ProjectOpenResponse
  theme?: Theme
  onToggleTheme?: () => void
  onBackToStart: () => void
}

/** Inner component that uses map context - only rendered when map is ready */
function MapContentWrapper({
  project,
  drawMode,
  onDrawComplete,
  onError,
  onResult,
}: {
  project: ProjectOpenResponse
  drawMode: DrawMode
  onDrawComplete: () => void
  onError: (title: string, message: string) => void
  onResult: (result: MapContentResult) => void
}) {
  const result = useMapContent({
    project,
    drawMode,
    onDrawComplete,
    onError,
  })

  // Pass results back up to parent
  useEffect(() => {
    onResult(result)
  }, [result, onResult])

  return null
}

export function MapView({ project, theme = 'dark', onToggleTheme, onBackToStart }: MapViewProps) {
  const metadata = project.cogMetadata
  const projectInfo = project.project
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

  // Track which initError was dismissed (by reference)
  const [dismissedError, setDismissedError] = useState<Error | null>(null)

  // Results from MapContent
  const [contentResult, setContentResult] = useState<MapContentResult>({
    cursorCoords: null,
    cursorElevation: null,
    handleRefreshColorRamp: () => {},
    isSwapping: false,
    controlPointEditor: null,
    closeControlPointEditor: () => {},
    setControlPointAbsoluteElevation: () => {},
    setControlPointRelativeElevation: () => {},
    deleteControlPoint: () => {},
    buildingInspector: null,
    closeBuildingInspector: () => {},
    setBuildingInspectorHeight: () => {},
    clearBuildingInspectorHeightOverride: () => {},
    toggleBuildingInspectorEnabled: () => {},
    removeBuildingFromInspector: () => {},
    isBuildingInspectorPending: false,
  })

  const hillshadeEnabled = useProjectStore((state) => state.hillshadeEnabled)
  const setHillshadeEnabled = useProjectStore((state) => state.setHillshadeEnabled)
  const projectId = useProjectStore((state) => state.projectId)

  const {
    map,
    tileGrid,
    serverZByOlZ,
    serverResolutionByOlZ,
    vectorSource,
    vectorLayer,
    buildingsSource,
    buildingsLayer,
    isLoading: isInitLoading,
    error: initError,
  } = useMapInitialization({ containerRef: mapRef, project })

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
      const rasterRange: [number, number] =
        metadata.elevationRange.length >= 2
          ? [metadata.elevationRange.at(0) ?? 0, metadata.elevationRange.at(1) ?? 1000]
          : [0, 1000]
      useProjectStore
        .getState()
        .setProject(
          projectInfo.projectId,
          projectInfo.name,
          projectInfo.cogPath ?? null,
          metadata.epsg,
          projectInfo.colorRampLocked ?? false,
          lockedRange,
          rasterRange
        )
    }
  }, [
    projectId,
    projectInfo.projectId,
    projectInfo.name,
    projectInfo.cogPath,
    metadata.epsg,
    metadata.elevationRange,
    projectInfo.colorRampLocked,
    projectInfo.lockedElevationRange,
  ])

  useEffect(() => {
    if (!map || !projectInfo.projectId) return

    let persistTimeout: ReturnType<typeof setTimeout> | null = null

    const persistViewport = () => {
      const size = map.getSize()
      if (!size) return

      const extent = map.getView().calculateExtent(size)
      const lastExtent: [number, number, number, number] = [
        extent[0] ?? 0,
        extent[1] ?? 0,
        extent[2] ?? 0,
        extent[3] ?? 0,
      ]

      useProjectStore.getState().setLastExtent(lastExtent)
      void updateProject({
        projectId: projectInfo.projectId,
        lastExtent,
      }).catch((error) => {
        console.error('Failed to persist map viewport:', error)
      })
    }

    const handleMoveEnd = () => {
      if (persistTimeout) {
        clearTimeout(persistTimeout)
      }

      persistTimeout = setTimeout(() => {
        persistViewport()
        persistTimeout = null
      }, 5000)
    }

    map.on('moveend', handleMoveEnd)

    return () => {
      map.un('moveend', handleMoveEnd)
      if (persistTimeout) {
        clearTimeout(persistTimeout)
      }
    }
  }, [map, projectInfo.projectId])

  // Compute effective dialog state - show initError if not dismissed
  const effectiveErrorDialog = useMemo(() => {
    // Show init error if present and not dismissed (compare by reference)
    if (initError && initError !== dismissedError) {
      return {
        isOpen: true,
        title: 'Map Initialization Error',
        message: `Failed to initialize the map:\n\n${initError.message}`,
      }
    }
    return errorDialog
  }, [initError, dismissedError, errorDialog])

  const handleDrawComplete = () => setDrawMode('none')
  const handleError = (title: string, message: string) =>
    setErrorDialog({ isOpen: true, title, message })

  const handleCloseErrorDialog = () => {
    if (initError && initError !== dismissedError) {
      setDismissedError(initError)
    } else {
      setErrorDialog({ isOpen: false, title: '', message: '' })
    }
  }

  return (
    <div data-testid="map-view" data-map-initialized={!!map} className="relative h-full w-full">
      <div ref={mapRef} data-testid="map-container" className="h-full w-full" />

      {/* Render map-dependent hooks inside provider when map is ready */}
      {map && tileGrid && (
        <MapProvider
          value={{
            map,
            tileGrid,
            serverZByOlZ,
            serverResolutionByOlZ,
            vectorSource,
            vectorLayer,
            buildingsSource,
            buildingsLayer,
          }}
        >
          <MapContentWrapper
            project={project}
            drawMode={drawMode}
            onDrawComplete={handleDrawComplete}
            onError={handleError}
            onResult={setContentResult}
          />
        </MapProvider>
      )}

      <FloatingToolbar
        isLoading={isInitLoading || contentResult.isSwapping}
        hasDTM={metadata.bounds.length > 0}
        drawMode={drawMode}
        isHillshadeEnabled={hillshadeEnabled}
        onOpenDTM={onBackToStart}
        onDrawModeChange={setDrawMode}
        onHillshadeToggle={() => setHillshadeEnabled(!hillshadeEnabled)}
      />

      <SettingsSidebar drawMode={drawMode} onDrawModeChange={setDrawMode} onError={handleError} />

      <div className="absolute top-4 left-20 z-20 flex items-center gap-2">
        <div
          data-testid="project-name-display"
          className="border-border/70 bg-card/90 text-foreground rounded-md border px-3 py-1 text-sm shadow-lg backdrop-blur-sm"
        >
          {projectInfo.name}
        </div>
        <ThemeToggle
          theme={theme}
          onToggle={onToggleTheme ?? (() => undefined)}
          compact
          data-testid="map-theme-toggle"
        />
      </div>

      <StatusBar
        cursorCoords={contentResult.cursorCoords}
        cursorElevation={contentResult.cursorElevation}
        onRefreshColorRamp={contentResult.handleRefreshColorRamp}
      />

      <RegionControlPointEditorOverlay
        editor={contentResult.controlPointEditor}
        onClose={contentResult.closeControlPointEditor}
        onSetAbsolute={contentResult.setControlPointAbsoluteElevation}
        onSetRelative={contentResult.setControlPointRelativeElevation}
        onDelete={contentResult.deleteControlPoint}
      />

      <BuildingInspectorOverlay
        inspector={contentResult.buildingInspector}
        isPending={contentResult.isBuildingInspectorPending}
        onClose={contentResult.closeBuildingInspector}
        onToggleEnabled={contentResult.toggleBuildingInspectorEnabled}
        onSetHeight={contentResult.setBuildingInspectorHeight}
        onClearHeightOverride={contentResult.clearBuildingInspectorHeightOverride}
        onRemove={contentResult.removeBuildingFromInspector}
      />

      {/* Error dialog */}
      <ErrorDialog
        isOpen={effectiveErrorDialog.isOpen}
        title={effectiveErrorDialog.title}
        message={effectiveErrorDialog.message}
        onClose={handleCloseErrorDialog}
      />
    </div>
  )
}
