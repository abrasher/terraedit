import { useEffect, useRef } from 'react'
import { Draw } from 'ol/interaction'
import type WebGLTileLayer from 'ol/layer/WebGLTile'
import type { LineString } from 'ol/geom'

import type { DrawMode } from '@renderer/components/FloatingToolbar'
import type { BuildingFeature } from '@renderer/lib/api/generated/schemas'
import type { ChannelDefaults } from '@renderer/stores/project'
import type { UndoManager } from '@renderer/lib/undo'
import { createFeature as createFeatureWithUndo } from '@renderer/lib/undo'
import { useProjectStore } from '@renderer/stores/project'
import { useBuildingsStore } from '@renderer/stores/buildings'
import { applyChannelSampling } from '@renderer/lib/edits/channelSampling'
import { sampleCrossSection } from '@renderer/lib/api/generated'
import { getElevationAtCoordinate } from '@renderer/lib/map-utils'
import type { EditGeometry } from '@renderer/lib/edits/types'
import { buildingFeatureToOlFeature, writeBuildingGeometry } from '@renderer/lib/buildings/convert'
import { mutateCreateBuilding, mutateRemoveBuilding } from '@renderer/lib/buildings/mutations'
import { pushBuildingUndo } from '@renderer/lib/buildings/undo'
import { useMap } from '@renderer/contexts/MapContext'

export interface UseDrawingToolsProps {
  undoManager: UndoManager | null
  projectId: string | null
  drawMode: DrawMode
  channelDefaults: ChannelDefaults
  colorLayer: WebGLTileLayer | null
  onDrawComplete: () => void
  onError: (title: string, message: string) => void
}

export function useDrawingTools({
  undoManager,
  projectId,
  drawMode,
  channelDefaults,
  colorLayer,
  onDrawComplete,
  onError,
}: UseDrawingToolsProps): void {
  const { map, vectorSource, buildingsSource } = useMap()
  const buildingsLocked = useBuildingsStore((state) => state.layerLocked)
  // Use refs for values that shouldn't trigger effect re-runs but need latest values
  const colorLayerRef = useRef<WebGLTileLayer | null>(colorLayer)
  const onDrawCompleteRef = useRef(onDrawComplete)
  const onErrorRef = useRef(onError)
  const channelDefaultsRef = useRef(channelDefaults)
  const projectIdRef = useRef(projectId)
  const undoManagerRef = useRef(undoManager)

  useEffect(() => {
    colorLayerRef.current = colorLayer
  }, [colorLayer])

  useEffect(() => {
    onDrawCompleteRef.current = onDrawComplete
  }, [onDrawComplete])

  useEffect(() => {
    onErrorRef.current = onError
  }, [onError])

  useEffect(() => {
    channelDefaultsRef.current = channelDefaults
  }, [channelDefaults])

  useEffect(() => {
    projectIdRef.current = projectId
  }, [projectId])

  useEffect(() => {
    undoManagerRef.current = undoManager
  }, [undoManager])

  useEffect(() => {
    if (!map) return

    if (drawMode === 'none') return
    if (drawMode === 'building' && buildingsLocked) return

    const drawType = drawMode === 'polygon' || drawMode === 'building' ? 'Polygon' : 'LineString'
    const drawSource = drawMode === 'building' ? buildingsSource : vectorSource
    if (!drawSource) return
    const draw = new Draw({
      source: drawSource,
      type: drawType,
    })

    draw.on('drawend', (event) => {
      const currentProjectId = projectIdRef.current
      const currentUndoManager = undoManagerRef.current
      if (drawMode !== 'building' && (!currentProjectId || !currentUndoManager)) return
      const editType =
        drawMode === 'polygon' ? 'region' : drawMode === 'channel' ? 'channel' : 'berm'

      void (async () => {
        try {
          if (drawMode === 'building') {
            const geometry = event.feature.getGeometry()
            if (!geometry) {
              throw new Error('Building draw has no geometry')
            }

            const created = await mutateCreateBuilding({
              geometry: writeBuildingGeometry(geometry),
            })
            const store = useBuildingsStore.getState()
            store.upsertListItem(toBuildingSummary(created))
            store.upsertQueriedFeature(created)
            store.setSelectedBuildingId(created.properties.buildingId)

            let currentBuildingId = created.properties.buildingId
            const redoGeometry = created.geometry
            const redoHeightM = created.properties.heightM
            const redoEnabled = created.properties.enabled

            pushBuildingUndo(currentUndoManager, {
              label: `create-building:${currentBuildingId}`,
              undo: async () => {
                await mutateRemoveBuilding(currentBuildingId)
              },
              redo: async () => {
                const recreated = await mutateCreateBuilding({
                  geometry: redoGeometry,
                  heightM: redoHeightM,
                  enabled: redoEnabled,
                })
                currentBuildingId = recreated.properties.buildingId
                useBuildingsStore.getState().setSelectedBuildingId(currentBuildingId)
              },
            })

            drawSource.removeFeature(event.feature)
            drawSource.addFeature(buildingFeatureToOlFeature(created))
            onDrawCompleteRef.current()
            return
          }

          if (!currentProjectId || !currentUndoManager) return
          const ensuredUndoManager = currentUndoManager

          if (editType === 'channel') {
            const geometry = event.feature.getGeometry()
            if (geometry && geometry.getType() === 'LineString') {
              const coords = (geometry as LineString).getCoordinates()
              await applyChannelSampling({
                feature: event.feature,
                centerline: coords,
                defaults: channelDefaultsRef.current,
                sampleCrossSection,
              })
            }
          }

          const store = useProjectStore.getState()
          const editFeature = createFeatureWithUndo({
            olFeature: event.feature,
            type: editType,
            undoManager: ensuredUndoManager,
            vectorSource,
            store: store as Parameters<typeof createFeatureWithUndo>[0]['store'],
          })

          const geometry = editFeature.geometry as EditGeometry | undefined
          if (editType === 'berm' && geometry?.type === 'LineString') {
            const coords = geometry.coordinates
            const currentColorLayer = colorLayerRef.current
            if (coords.length >= 2 && currentColorLayer) {
              const start = coords[0] as [number, number]
              const end = coords.at(-1) as [number, number]
              const startElev = getElevationAtCoordinate(map, currentColorLayer, start)
              const endElev = getElevationAtCoordinate(map, currentColorLayer, end)
              if (startElev !== null && endElev !== null) {
                event.feature.set('elevations', [startElev, endElev])
                ensuredUndoManager.getSyncQueue().enqueueFeatureSync(editFeature.properties.id!)
              }
            }
          }

          onDrawCompleteRef.current()
        } catch (e) {
          drawSource.removeFeature(event.feature)
          const msg = e instanceof Error ? e.message : String(e)
          onErrorRef.current(
            drawMode === 'building' ? 'Failed to Save Building' : 'Failed to Save Edit',
            `Could not save your change to the backend:\n\n${msg}`
          )
        }
      })()
    })

    map.addInteraction(draw)

    return () => {
      map.removeInteraction(draw)
    }
  }, [buildingsLocked, buildingsSource, drawMode, map, vectorSource])
}

function toBuildingSummary(building: BuildingFeature) {
  return {
    buildingId: building.properties.buildingId,
    enabled: building.properties.enabled,
    heightM: building.properties.heightM,
    roofElevationM: building.properties.roofElevationM,
    heightOverridden: building.properties.heightOverridden,
    updatedAtMs: building.properties.updatedAtMs,
  }
}
