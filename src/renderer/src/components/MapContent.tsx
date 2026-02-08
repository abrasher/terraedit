import { useEffect, useMemo, useRef } from 'react'

import type { ProjectOpenResponse } from '@renderer/lib/api/generated/schemas'
import { useProjectStore } from '@renderer/stores/project'
import { editFeatureToOlFeature } from '@renderer/lib/edits/convert'
import { getEditsSnapshot } from '@renderer/lib/edits/sync'
import { useMap } from '@renderer/contexts/MapContext'

import type { DrawMode } from './FloatingToolbar'
import {
  useColorRamp,
  useDrawingTools,
  useMapInteractions,
  useTileLayers,
  useUndoSystem,
} from '@renderer/hooks/map'

interface MapContentProps {
  project: ProjectOpenResponse
  drawMode: DrawMode
  onDrawComplete: () => void
  onError: (title: string, message: string) => void
}

export interface MapContentResult {
  cursorCoords: { x: number; y: number } | null
  cursorElevation: number | null
  handleRefreshColorRamp: () => void
  isSwapping: boolean
  controlPointEditor:
    | import('@renderer/hooks/map/useMapInteractions').ControlPointEditorState
    | null
  closeControlPointEditor: () => void
  setControlPointAbsoluteElevation: (value: number) => void
  setControlPointRelativeElevation: (delta: number) => void
  deleteControlPoint: () => void
}

export function useMapContent({
  project,
  drawMode,
  onDrawComplete,
  onError,
}: MapContentProps): MapContentResult {
  const metadata = project.cogMetadata
  const projectInfo = project.project
  const elevationRange = useMemo<[number, number]>(
    () => [metadata.elevationRange.at(0) ?? 0, metadata.elevationRange.at(1) ?? 1000],
    [metadata.elevationRange]
  )

  const { map, vectorSource, vectorLayer } = useMap()

  const didLoadEditsRef = useRef(false)

  const hillshadeEnabled = useProjectStore((state) => state.hillshadeEnabled)
  const projectId = useProjectStore((state) => state.projectId)
  const layers = useProjectStore((state) => state.layers)
  const applyEditsSnapshot = useProjectStore((state) => state.applyEditsSnapshot)
  const editVersion = useProjectStore((state) => state.editVersion)
  const channelDefaults = useProjectStore((state) => state.channelDefaults)

  const { undoManager } = useUndoSystem()

  const { colorLayer, hillshadeLayer, isSwapping, updateStyleVariables } = useTileLayers({
    projectId: projectInfo.projectId,
    projection: metadata.epsg,
    elevationRange,
    editVersion,
    hillshadeEnabled,
  })

  // Use whichever terrain layer is currently visible for data sampling.
  // When hillshade is enabled, sampling against hidden color layer can return stale/null data.
  const activeElevationLayer = hillshadeEnabled ? (hillshadeLayer ?? colorLayer) : colorLayer

  const { handleRefreshColorRamp } = useColorRamp({
    colorLayer: activeElevationLayer,
    elevationRange,
    updateStyleVariables,
  })

  const {
    cursorCoords,
    cursorElevation,
    controlPointEditor,
    closeControlPointEditor,
    setControlPointAbsoluteElevation,
    setControlPointRelativeElevation,
    deleteControlPoint,
  } = useMapInteractions({
    colorLayer: activeElevationLayer,
    undoManager,
    drawMode,
  })

  useDrawingTools({
    undoManager,
    projectId,
    drawMode,
    channelDefaults,
    colorLayer: activeElevationLayer,
    onDrawComplete,
    onError,
  })

  // Load existing edits once map + undo are ready.
  // Note: We use didLoadEditsRef to ensure this runs only once, even with React StrictMode's
  // double-invoke of effects in development. We intentionally don't use a cancellation flag
  // because the ref-based guard is sufficient and avoids StrictMode interference.
  useEffect(() => {
    if (!undoManager) return
    if (didLoadEditsRef.current) return
    didLoadEditsRef.current = true

    void (async () => {
      try {
        const snapshot = await getEditsSnapshot()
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
        console.warn('[MapContent] Failed to load edits from backend:', e)
      }
    })()
  }, [applyEditsSnapshot, map, undoManager, vectorSource])

  useEffect(() => {
    vectorLayer?.changed()
  }, [layers, vectorLayer])

  return {
    cursorCoords,
    cursorElevation,
    handleRefreshColorRamp,
    isSwapping,
    controlPointEditor,
    closeControlPointEditor,
    setControlPointAbsoluteElevation,
    setControlPointRelativeElevation,
    deleteControlPoint,
  }
}
