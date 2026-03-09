import { useEffect, useMemo, useRef } from 'react'

import type { ProjectOpenResponse } from '@renderer/lib/api/generated/schemas'
import { buildingsSnapshot, listBuildings, queryBuildings } from '@renderer/lib/api/generated'
import { useProjectStore } from '@renderer/stores/project'
import { useBuildingsStore } from '@renderer/stores/buildings'
import { editFeatureToOlFeature } from '@renderer/lib/edits/convert'
import { buildingFeatureToOlFeature } from '@renderer/lib/buildings/convert'
import { getEditsSnapshot } from '@renderer/lib/edits/sync'
import { useMap } from '@renderer/contexts/MapContext'

import type { DrawMode } from './FloatingToolbar'
import {
  useColorRamp,
  useBuildingInteractions,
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

  const { map, vectorSource, vectorLayer, buildingsSource, buildingsLayer } = useMap()

  const didLoadEditsRef = useRef(false)
  const didLoadBuildingsRef = useRef(false)

  const hillshadeEnabled = useProjectStore((state) => state.hillshadeEnabled)
  const projectId = useProjectStore((state) => state.projectId)
  const layers = useProjectStore((state) => state.layers)
  const applyEditsSnapshot = useProjectStore((state) => state.applyEditsSnapshot)
  const editVersion = useProjectStore((state) => state.editVersion)
  const channelDefaults = useProjectStore((state) => state.channelDefaults)
  const buildingsVersion = useBuildingsStore((state) => state.buildingsVersion)
  const layerLocked = useBuildingsStore((state) => state.layerLocked)
  const selectedBuildingId = useBuildingsStore((state) => state.selectedBuildingId)
  const queriedFeatures = useBuildingsStore((state) => state.queriedFeatures)
  const applyBuildingsSnapshot = useBuildingsStore((state) => state.applySnapshot)
  const setQueriedFeatures = useBuildingsStore((state) => state.setQueriedFeatures)
  const setListItems = useBuildingsStore((state) => state.setListItems)
  const setSelectedBuildingId = useBuildingsStore((state) => state.setSelectedBuildingId)

  const terrainVersion = `${editVersion}:${buildingsVersion}`

  const { undoManager } = useUndoSystem()

  const { colorLayer, hillshadeLayer, isSwapping, updateStyleVariables } = useTileLayers({
    projectId: projectInfo.projectId,
    projection: metadata.epsg,
    elevationRange,
    terrainVersion,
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

  useBuildingInteractions({
    drawMode,
    onError,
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

  // Load buildings metadata once map + undo are ready.
  useEffect(() => {
    if (!undoManager) return
    if (didLoadBuildingsRef.current) return
    didLoadBuildingsRef.current = true

    void (async () => {
      try {
        const snapshotResponse = await buildingsSnapshot()
        if (snapshotResponse.status === 200) {
          applyBuildingsSnapshot(snapshotResponse.data)
        }

        const listResponse = await listBuildings({ offset: 0, limit: 500 })
        if (listResponse.status === 200) {
          applyBuildingsSnapshot(listResponse.data.snapshot)
          setListItems(listResponse.data.items)
        }
      } catch (e) {
        console.warn('[MapContent] Failed to load buildings snapshot/list from backend:', e)
      }
    })()
  }, [applyBuildingsSnapshot, setListItems, undoManager])

  // Query building footprints for the current viewport while unlocked.
  useEffect(() => {
    if (!map || !buildingsLayer || !buildingsSource) return

    let cancelled = false
    buildingsLayer.setVisible(!layerLocked)

    if (layerLocked) {
      buildingsSource.clear()
      setQueriedFeatures([])
      return
    }

    const refreshForViewport = async () => {
      const size = map.getSize()
      if (!size) return
      const extent = map.getView().calculateExtent(size)
      const response = await queryBuildings({
        extentNative: [extent[0] ?? 0, extent[1] ?? 0, extent[2] ?? 0, extent[3] ?? 0],
        offset: 0,
        limit: 5000,
      })
      if (response.status !== 200) {
        return
      }
      if (cancelled) return

      applyBuildingsSnapshot(response.data.snapshot)
      setQueriedFeatures(response.data.items)
    }

    void refreshForViewport().catch((error) => {
      console.warn('[MapContent] Failed to query buildings:', error)
    })

    const onMoveEnd = () => {
      void refreshForViewport().catch((error) => {
        console.warn('[MapContent] Failed to query buildings on moveend:', error)
      })
    }

    map.on('moveend', onMoveEnd)
    return () => {
      cancelled = true
      map.un('moveend', onMoveEnd)
    }
  }, [
    applyBuildingsSnapshot,
    buildingsLayer,
    buildingsSource,
    layerLocked,
    map,
    setQueriedFeatures,
    terrainVersion,
  ])

  useEffect(() => {
    if (!buildingsSource) return

    buildingsSource.clear()
    for (const feature of queriedFeatures) {
      try {
        buildingsSource.addFeature(buildingFeatureToOlFeature(feature))
      } catch (error) {
        console.warn('[MapContent] Failed to render building feature:', error)
      }
    }

    if (selectedBuildingId) {
      const selectedFeature = buildingsSource.getFeatureById(selectedBuildingId)
      if (!selectedFeature) {
        setSelectedBuildingId(null)
      }
    }
  }, [buildingsSource, queriedFeatures, selectedBuildingId, setSelectedBuildingId])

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
