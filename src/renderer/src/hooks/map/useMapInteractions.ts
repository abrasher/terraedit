import { useEffect, useMemo, useState } from 'react'
import type Map from 'ol/Map'
import type VectorSource from 'ol/source/Vector'
import type WebGLTileLayer from 'ol/layer/WebGLTile'
import type MapBrowserEvent from 'ol/MapBrowserEvent'
import type { Types as MapBrowserEventTypes } from 'ol/MapBrowserEventType'
import { Select } from 'ol/interaction'
import { click } from 'ol/events/condition'

import { ModifyFeature } from '@renderer/lib/interactions/ModifyFeature'
import { createGeometryTriggerHandler } from '@renderer/lib/undo'
import type { UndoManager } from '@renderer/lib/undo'
import { useProjectStore } from '@renderer/stores/project'
import { selectedEditStyle } from '@renderer/lib/map/styles'

export interface UseMapInteractionsProps {
  map: Map | null
  vectorSource: VectorSource
  colorLayer: WebGLTileLayer | null
  undoManager: UndoManager | null
  isMapInitialized: boolean
}

export interface UseMapInteractionsResult {
  cursorCoords: { x: number; y: number } | null
  cursorElevation: number | null
}

export function useMapInteractions({
  map,
  vectorSource,
  colorLayer,
  undoManager,
  isMapInitialized,
}: UseMapInteractionsProps): UseMapInteractionsResult {
  const [cursorCoords, setCursorCoords] = useState<{ x: number; y: number } | null>(null)
  const [cursorElevation, setCursorElevation] = useState<number | null>(null)

  const select = useMemo(() => {
    return new Select({
      condition: click,
      style: selectedEditStyle,
    })
  }, [])

  useEffect(() => {
    if (!map || !isMapInitialized) return

    const onSelect = (e: any) => {
      const selected = e.selected?.[0]
      if (selected) {
        const id = selected.getId() as string
        useProjectStore.getState().setSelectedLayerId(id)
      } else {
        useProjectStore.getState().setSelectedLayerId(null)
      }
    }

    select.on('select', onSelect)
    map.addInteraction(select)

    const modifyFeature = new ModifyFeature({ features: select.getFeatures() })
    if (undoManager) {
      modifyFeature.onModifyEnd(createGeometryTriggerHandler(undoManager))
    }
    map.addInteraction(modifyFeature.getInteraction())

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      useProjectStore.getState().setSelectedLayerId(null)
      select.getFeatures().clear()
    }
    document.addEventListener('keydown', onKeyDown)

    return () => {
      document.removeEventListener('keydown', onKeyDown)
      select.un('select', onSelect)
      map.removeInteraction(select)
      map.removeInteraction(modifyFeature.getInteraction())
    }
  }, [isMapInitialized, map, select, undoManager])

  useEffect(() => {
    if (!map || !colorLayer || !isMapInitialized) return

    const handlePointerMove = (event: MapBrowserEvent) => {
      const coord = event.coordinate
      if (coord) {
        const x = coord[0]
        const y = coord[1]
        if (x !== undefined && y !== undefined) setCursorCoords({ x, y })
      }

      const pixel = event.pixel
      if (pixel) {
        const data = colorLayer.getData(pixel)
        if (data && 'length' in data && data.length > 0) {
          const elev = data[0]
          if (elev !== undefined && Number.isFinite(elev) && elev > -9000) setCursorElevation(elev)
          else setCursorElevation(null)
        } else {
          setCursorElevation(null)
        }
      }
    }

    const handlePointerLeave = () => {
      setCursorCoords(null)
      setCursorElevation(null)
    }

    const pointerMoveEvent: MapBrowserEventTypes = 'pointermove'
    map.on(pointerMoveEvent, handlePointerMove)
    map.getViewport().addEventListener('pointerleave', handlePointerLeave)

    return () => {
      map.un(pointerMoveEvent, handlePointerMove)
      map.getViewport().removeEventListener('pointerleave', handlePointerLeave)
    }
  }, [colorLayer, isMapInitialized, map])

  // Preserve API shape; vectorSource is currently unused here but kept for future.
  void vectorSource

  return { cursorCoords, cursorElevation }
}
