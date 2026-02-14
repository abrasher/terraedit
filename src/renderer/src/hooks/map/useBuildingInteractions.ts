import { useEffect, useRef } from 'react'
import Collection from 'ol/Collection'
import type Feature from 'ol/Feature'
import type Geometry from 'ol/geom/Geometry'
import { Select, Translate } from 'ol/interaction'
import { click } from 'ol/events/condition'

import { selectedEditStyle } from '@renderer/lib/map/styles'
import { useBuildingsStore } from '@renderer/stores/buildings'
import { writeBuildingGeometry } from '@renderer/lib/buildings/convert'
import type { DrawMode } from '@renderer/components/FloatingToolbar'
import { getUndoManager } from '@renderer/lib/undo'
import { mutateUpdateBuildingGeometry } from '@renderer/lib/buildings/mutations'
import { pushBuildingUndo } from '@renderer/lib/buildings/undo'
import { useMap } from '@renderer/contexts/MapContext'

interface UseBuildingInteractionsProps {
  drawMode: DrawMode
  onError: (title: string, message: string) => void
}

function toBuildingId(feature: Feature<Geometry>): string | null {
  const byProperty: unknown = feature.get('buildingId')
  if (typeof byProperty === 'string' && byProperty.length > 0) return byProperty
  const byId = feature.getId()
  return typeof byId === 'string' && byId.length > 0 ? byId : null
}

export function useBuildingInteractions({ drawMode, onError }: UseBuildingInteractionsProps): void {
  const { map, buildingsLayer, buildingsSource } = useMap()
  const selectedBuildingId = useBuildingsStore((state) => state.selectedBuildingId)
  const setSelectedBuildingId = useBuildingsStore((state) => state.setSelectedBuildingId)
  const layerLocked = useBuildingsStore((state) => state.layerLocked)

  const beforeGeometryRef = useRef<Geometry | null>(null)
  const movingFeatureIdRef = useRef<string | null>(null)

  // Keep selected building visually highlighted.
  useEffect(() => {
    if (!buildingsSource) return
    const features = buildingsSource.getFeatures()
    for (const feature of features) {
      const buildingId = toBuildingId(feature)
      if (!buildingId) continue
      if (buildingId === selectedBuildingId) {
        feature.setStyle(selectedEditStyle)
      } else {
        feature.setStyle(undefined)
      }
    }
  }, [buildingsSource, selectedBuildingId])

  // Click selection for building footprints.
  useEffect(() => {
    if (!map || !buildingsLayer || layerLocked) return
    if (drawMode !== 'none') return

    const select = new Select({
      condition: click,
      layers: [buildingsLayer],
    })

    const onSelect = () => {
      const picked = select.getFeatures().item(0) as Feature<Geometry> | undefined
      if (!picked) {
        setSelectedBuildingId(null)
        return
      }
      const id = toBuildingId(picked)
      setSelectedBuildingId(id)
    }

    select.on('select', onSelect)
    map.addInteraction(select)

    return () => {
      map.removeInteraction(select)
    }
  }, [buildingsLayer, drawMode, layerLocked, map, setSelectedBuildingId])

  // Translate selected building as a full polygon.
  useEffect(() => {
    if (!map || !buildingsSource || layerLocked) return
    if (drawMode !== 'none') return

    const selectedFeatures = new Collection<Feature<Geometry>>()
    if (selectedBuildingId) {
      const selected = buildingsSource.getFeatureById(selectedBuildingId)
      if (selected) {
        selectedFeatures.push(selected)
      }
    }

    const translate = new Translate({
      features: selectedFeatures,
    })

    translate.on('translatestart', (event) => {
      const feature = event.features.item(0) as Feature<Geometry> | undefined
      if (!feature) return
      const geometry = feature.getGeometry()
      if (!geometry) return
      beforeGeometryRef.current = geometry.clone()
      movingFeatureIdRef.current = toBuildingId(feature)
    })

    translate.on('translateend', (event) => {
      const feature = event.features.item(0) as Feature<Geometry> | undefined
      const movingId = movingFeatureIdRef.current
      if (!feature || !movingId) {
        beforeGeometryRef.current = null
        movingFeatureIdRef.current = null
        return
      }

      const geometry = feature.getGeometry()
      if (!geometry) {
        beforeGeometryRef.current = null
        movingFeatureIdRef.current = null
        return
      }

      const rollback = beforeGeometryRef.current?.clone() ?? null

      void (async () => {
        try {
          const beforeGeometry = rollback ? writeBuildingGeometry(rollback) : null
          const afterGeometry = writeBuildingGeometry(geometry)

          await mutateUpdateBuildingGeometry({
            buildingId: movingId,
            geometry: afterGeometry,
          })

          if (beforeGeometry) {
            const undoManager = getUndoManager()
            pushBuildingUndo(undoManager, {
              label: `move-building:${movingId}`,
              undo: async () => {
                await mutateUpdateBuildingGeometry({
                  buildingId: movingId,
                  geometry: beforeGeometry,
                })
              },
              redo: async () => {
                await mutateUpdateBuildingGeometry({
                  buildingId: movingId,
                  geometry: afterGeometry,
                })
              },
            })
          }
        } catch (error) {
          if (rollback) {
            feature.setGeometry(rollback)
          }
          const message = error instanceof Error ? error.message : String(error)
          onError('Move Building Failed', message)
        } finally {
          beforeGeometryRef.current = null
          movingFeatureIdRef.current = null
        }
      })()
    })

    map.addInteraction(translate)

    return () => {
      map.removeInteraction(translate)
    }
  }, [
    buildingsSource,
    drawMode,
    layerLocked,
    map,
    onError,
    selectedBuildingId,
  ])
}
