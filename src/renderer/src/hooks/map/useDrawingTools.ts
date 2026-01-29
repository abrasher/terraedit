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
  const colorLayerRef = useRef<WebGLTileLayer | null>(colorLayer)

  useEffect(() => {
    colorLayerRef.current = colorLayer
  }, [colorLayer])

  useEffect(() => {
    if (!map) return

    if (drawMode === 'none') return

    const drawType = drawMode === 'polygon' ? 'Polygon' : 'LineString'
    const draw = new Draw({
      source: vectorSource,
      type: drawType,
    })

    draw.on('drawend', (event) => {
      if (!projectId || !undoManager) return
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
                defaults: channelDefaults,
                sampleCrossSection,
              })
            }
          }

          const store = useProjectStore.getState()
          const editFeature = createFeatureWithUndo({
            olFeature: event.feature,
            type: editType,
            undoManager,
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
                undoManager.getSyncQueue().enqueueFeatureSync(editFeature.properties.id!)
              }
            }
          }

          onDrawComplete()
        } catch (e) {
          vectorSource.removeFeature(event.feature)
          const msg = e instanceof Error ? e.message : String(e)
          onError('Failed to Save Edit', `Could not save your edit to the backend:\n\n${msg}`)
        }
      })()
    })

    map.addInteraction(draw)

    return () => {
      map.removeInteraction(draw)
    }
  }, [
    channelDefaults,
    drawMode,
    map,
    onDrawComplete,
    onError,
    projectId,
    undoManager,
    vectorSource,
  ])
}
