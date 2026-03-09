import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getCenter } from 'ol/extent'

import type { ProjectOpenResponse } from '@renderer/lib/api/generated/schemas'
import { buildingsSnapshot, queryBuildings } from '@renderer/lib/api/generated'
import { useProjectStore } from '@renderer/stores/project'
import { useBuildingsStore } from '@renderer/stores/buildings'
import { editFeatureToOlFeature } from '@renderer/lib/edits/convert'
import { buildingFeatureToOlFeature } from '@renderer/lib/buildings/convert'
import { getEditsSnapshot } from '@renderer/lib/edits/sync'
import { useMap } from '@renderer/contexts/MapContext'
import {
  mutateClearBuildingHeightOverride,
  mutateCreateBuilding,
  mutateRemoveBuilding,
  mutateSetBuildingEnabled,
  mutateSetBuildingHeight,
} from '@renderer/lib/buildings/mutations'
import { listBuildingGroups } from '@renderer/lib/buildings/api'
import { getUndoManager } from '@renderer/lib/undo'
import { pushBuildingUndo } from '@renderer/lib/buildings/undo'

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
  buildingInspector: {
    buildingId: string
    enabled: boolean
    heightM: number
    roofElevationM: number
    heightOverridden: boolean
    sourceHeightM: number | null
    sourceImportId: string | null
    pixel: { x: number; y: number }
  } | null
  closeBuildingInspector: () => void
  setBuildingInspectorHeight: (heightM: number) => void
  clearBuildingInspectorHeightOverride: () => void
  toggleBuildingInspectorEnabled: () => void
  removeBuildingFromInspector: () => void
  isBuildingInspectorPending: boolean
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
  const setGroupItems = useBuildingsStore((state) => state.setGroupItems)
  const setSelectedBuildingId = useBuildingsStore((state) => state.setSelectedBuildingId)

  const [buildingInspector, setBuildingInspector] =
    useState<MapContentResult['buildingInspector']>(null)
  const [isBuildingInspectorPending, setIsBuildingInspectorPending] = useState(false)

  const terrainVersion = `${editVersion}:${buildingsVersion}`

  const { undoManager } = useUndoSystem()

  const refreshBuildingGroups = useCallback(async () => {
    const groupsResponse = await listBuildingGroups()
    if (groupsResponse.status !== 200) {
      throw new Error('Failed to load building groups')
    }
    applyBuildingsSnapshot(groupsResponse.data.snapshot)
    setGroupItems(groupsResponse.data.groups)
  }, [applyBuildingsSnapshot, setGroupItems])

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

        await refreshBuildingGroups()
      } catch (e) {
        console.warn('[MapContent] Failed to load buildings snapshot/groups from backend:', e)
      }
    })()
  }, [applyBuildingsSnapshot, refreshBuildingGroups, undoManager])

  useEffect(() => {
    if (!undoManager) return
    if (!didLoadBuildingsRef.current) return

    void refreshBuildingGroups().catch((error) => {
      console.warn('[MapContent] Failed to refresh building groups:', error)
    })
  }, [buildingsVersion, refreshBuildingGroups, undoManager])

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
    if (!map || !buildingsSource || drawMode !== 'none' || layerLocked || !selectedBuildingId) {
      setBuildingInspector(null)
      return
    }

    const updateInspector = () => {
      const selected = queriedFeatures.find(
        (feature) => feature.properties.buildingId === selectedBuildingId
      )
      const selectedOlFeature = buildingsSource.getFeatureById(selectedBuildingId)
      const geometry = selectedOlFeature?.getGeometry()
      if (!selected || !geometry) {
        setBuildingInspector(null)
        return
      }

      const center = getCenter(geometry.getExtent())
      const pixel = map.getPixelFromCoordinate(center)
      setBuildingInspector({
        buildingId: selected.properties.buildingId,
        enabled: selected.properties.enabled,
        heightM: selected.properties.heightM,
        roofElevationM: selected.properties.roofElevationM,
        heightOverridden: selected.properties.heightOverridden,
        sourceHeightM: selected.properties.sourceHeightM ?? null,
        sourceImportId: selected.properties.sourceImportId ?? null,
        pixel: { x: pixel.at(0) ?? 0, y: pixel.at(1) ?? 0 },
      })
    }

    updateInspector()
    map.on('moveend', updateInspector)
    return () => {
      map.un('moveend', updateInspector)
    }
  }, [buildingsSource, drawMode, layerLocked, map, queriedFeatures, selectedBuildingId])

  const closeBuildingInspector = useCallback(() => {
    setSelectedBuildingId(null)
    setBuildingInspector(null)
  }, [setSelectedBuildingId])

  const toggleBuildingInspectorEnabled = useCallback(() => {
    if (!buildingInspector || isBuildingInspectorPending) return

    setIsBuildingInspectorPending(true)
    void (async () => {
      try {
        const beforeEnabled = buildingInspector.enabled
        await mutateSetBuildingEnabled({
          buildingId: buildingInspector.buildingId,
          enabled: !beforeEnabled,
        })

        const undoManager = getUndoManager()
        pushBuildingUndo(undoManager, {
          label: `set-building-enabled:${buildingInspector.buildingId}`,
          undo: async () => {
            await mutateSetBuildingEnabled({
              buildingId: buildingInspector.buildingId,
              enabled: beforeEnabled,
            })
          },
          redo: async () => {
            await mutateSetBuildingEnabled({
              buildingId: buildingInspector.buildingId,
              enabled: !beforeEnabled,
            })
          },
        })

        await refreshBuildingGroups()
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        onError('Update Failed', message)
      } finally {
        setIsBuildingInspectorPending(false)
      }
    })()
  }, [buildingInspector, isBuildingInspectorPending, onError, refreshBuildingGroups])

  const setBuildingInspectorHeight = useCallback(
    (heightM: number) => {
      if (!buildingInspector || isBuildingInspectorPending) return
      if (!Number.isFinite(heightM) || heightM <= 0) {
        onError('Invalid Height', 'Height must be a positive number (meters).')
        return
      }

      setIsBuildingInspectorPending(true)
      void (async () => {
        try {
          const beforeHeight = buildingInspector.heightM
          const beforeOverridden = buildingInspector.heightOverridden

          await mutateSetBuildingHeight({
            buildingId: buildingInspector.buildingId,
            heightM,
          })

          const undoManager = getUndoManager()
          pushBuildingUndo(undoManager, {
            label: `set-building-height:${buildingInspector.buildingId}`,
            undo: async () => {
              if (beforeOverridden) {
                await mutateSetBuildingHeight({
                  buildingId: buildingInspector.buildingId,
                  heightM: beforeHeight,
                })
              } else {
                await mutateClearBuildingHeightOverride(buildingInspector.buildingId)
              }
            },
            redo: async () => {
              await mutateSetBuildingHeight({
                buildingId: buildingInspector.buildingId,
                heightM,
              })
            },
          })

          await refreshBuildingGroups()
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          onError('Height Update Failed', message)
        } finally {
          setIsBuildingInspectorPending(false)
        }
      })()
    },
    [buildingInspector, isBuildingInspectorPending, onError, refreshBuildingGroups]
  )

  const clearBuildingInspectorHeightOverride = useCallback(() => {
    if (!buildingInspector || isBuildingInspectorPending) return
    if (!buildingInspector.heightOverridden) return

    setIsBuildingInspectorPending(true)
    void (async () => {
      try {
        const beforeHeight = buildingInspector.heightM

        await mutateClearBuildingHeightOverride(buildingInspector.buildingId)

        const undoManager = getUndoManager()
        pushBuildingUndo(undoManager, {
          label: `clear-building-height-override:${buildingInspector.buildingId}`,
          undo: async () => {
            await mutateSetBuildingHeight({
              buildingId: buildingInspector.buildingId,
              heightM: beforeHeight,
            })
          },
          redo: async () => {
            await mutateClearBuildingHeightOverride(buildingInspector.buildingId)
          },
        })

        await refreshBuildingGroups()
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        onError('Clear Override Failed', message)
      } finally {
        setIsBuildingInspectorPending(false)
      }
    })()
  }, [buildingInspector, isBuildingInspectorPending, onError, refreshBuildingGroups])

  const removeBuildingFromInspector = useCallback(() => {
    if (!buildingInspector || isBuildingInspectorPending) return

    setIsBuildingInspectorPending(true)
    void (async () => {
      try {
        const backupFeature = queriedFeatures.find(
          (feature) => feature.properties.buildingId === buildingInspector.buildingId
        )

        let currentBuildingId = buildingInspector.buildingId
        await mutateRemoveBuilding(currentBuildingId)

        if (backupFeature) {
          const restoreGeometry = backupFeature.geometry
          const restoreHeightM = backupFeature.properties.heightM
          const restoreEnabled = backupFeature.properties.enabled

          const undoManager = getUndoManager()
          pushBuildingUndo(undoManager, {
            label: `remove-building:${buildingInspector.buildingId}`,
            undo: async () => {
              const recreated = await mutateCreateBuilding({
                geometry: restoreGeometry,
                heightM: restoreHeightM,
                enabled: restoreEnabled,
              })
              currentBuildingId = recreated.properties.buildingId
            },
            redo: async () => {
              await mutateRemoveBuilding(currentBuildingId)
            },
          })
        }

        setSelectedBuildingId(null)
        setBuildingInspector(null)
        await refreshBuildingGroups()
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        onError('Remove Failed', message)
      } finally {
        setIsBuildingInspectorPending(false)
      }
    })()
  }, [
    buildingInspector,
    isBuildingInspectorPending,
    onError,
    queriedFeatures,
    refreshBuildingGroups,
    setSelectedBuildingId,
  ])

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
    buildingInspector,
    closeBuildingInspector,
    setBuildingInspectorHeight,
    clearBuildingInspectorHeightOverride,
    toggleBuildingInspectorEnabled,
    removeBuildingFromInspector,
    isBuildingInspectorPending,
  }
}
