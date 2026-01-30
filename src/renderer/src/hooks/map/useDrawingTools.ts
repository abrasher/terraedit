import { useEffect, useRef } from 'react'
import { Draw } from 'ol/interaction'
import type Map from 'ol/Map'
import type VectorSource from 'ol/source/Vector'
import type WebGLTileLayer from 'ol/layer/WebGLTile'
import type { LineString } from 'ol/geom'

import type { DrawMode } from '@renderer/components/FloatingToolbar'
import type { ChannelDefaults } from '@renderer/stores/project'
import type { UndoManager } from '@renderer/lib/undo'
import { createFeature as createFeatureWithUndo } from '@renderer/lib/undo'
import { useProjectStore } from '@renderer/stores/project'
import { applyChannelSampling } from '@renderer/lib/edits/channelSampling'
import { sampleCrossSection } from '@renderer/lib/api/generated'
import { getElevationAtCoordinate } from '@renderer/lib/map-utils'
import type { EditGeometry } from '@renderer/lib/edits/types'

export interface UseDrawingToolsProps {
  map: Map | null
  vectorSource: VectorSource
  undoManager: UndoManager | null
  projectId: string | null
  drawMode: DrawMode
  channelDefaults: ChannelDefaults
  colorLayer: WebGLTileLayer | null
  onDrawComplete: () => void
  onError: (title: string, message: string) => void
}

export function useDrawingTools({
  map,
  vectorSource,
  undoManager,
  projectId,
  drawMode,
  channelDefaults,
  colorLayer,
  onDrawComplete,
  onError,
}: UseDrawingToolsProps): void {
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

    const drawType = drawMode === 'polygon' ? 'Polygon' : 'LineString'
    const draw = new Draw({
      source: vectorSource,
      type: drawType,
    })

    draw.on('drawend', (event) => {
      const currentProjectId = projectIdRef.current
      const currentUndoManager = undoManagerRef.current
      if (!currentProjectId || !currentUndoManager) return
      const editType =
        drawMode === 'polygon' ? 'region' : drawMode === 'channel' ? 'channel' : 'berm'

      void (async () => {
        try {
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
            undoManager: currentUndoManager,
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
                currentUndoManager.getSyncQueue().enqueueFeatureSync(editFeature.properties.id!)
              }
            }
          }

          onDrawCompleteRef.current()
        } catch (e) {
          vectorSource.removeFeature(event.feature)
          const msg = e instanceof Error ? e.message : String(e)
          onErrorRef.current(
            'Failed to Save Edit',
            `Could not save your edit to the backend:\n\n${msg}`
          )
        }
      })()
    })

    map.addInteraction(draw)

    return () => {
      map.removeInteraction(draw)
    }
  }, [drawMode, map, vectorSource])
}
