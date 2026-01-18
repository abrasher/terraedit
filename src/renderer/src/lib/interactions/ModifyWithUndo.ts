/**
 * Wrapper around OpenLayers Modify interaction that integrates with UndoRedo.
 *
 * This wrapper:
 * - Captures geometry before modification starts (on pointerdown)
 * - Pushes change to UndoRedo stack on modification end (on pointerup)
 * - Fires 'modifyend' event that triggers backend sync
 *
 * Adapted from ol-ext's ModifyFeature approach.
 */

import { Modify } from 'ol/interaction'
import type VectorSource from 'ol/source/Vector'
import type Feature from 'ol/Feature'
import type { Geometry } from 'ol/geom'
import type { UndoRedo } from './UndoRedo'
import GeoJSON from 'ol/format/GeoJSON'

export interface ModifyWithUndoOptions {
  /** Vector source containing features to modify */
  source: VectorSource<Feature<Geometry>>
  /** UndoRedo interaction to push changes to */
  undoRedo: UndoRedo
  /** Pixel tolerance for considering pointer close to a segment. Default: 10 */
  pixelTolerance?: number
  /** Callback when modification ends - use for backend sync */
  onModifyEnd?: (feature: Feature<Geometry>, featureId: string) => void
}

// GeoJSON format for serializing geometry for comparison
const geoJSONFormat = new GeoJSON()

/**
 * Serialize geometry to JSON string for comparison.
 * Uses GeoJSON format which works for all geometry types.
 */
function serializeGeometry(geom: Geometry): string {
  return JSON.stringify(geoJSONFormat.writeGeometryObject(geom))
}

/**
 * Create a Modify interaction that integrates with UndoRedo.
 *
 * Usage:
 * ```typescript
 * const undoRedo = new UndoRedo()
 * const modify = createModifyWithUndo({
 *   source: vectorSource,
 *   undoRedo,
 *   onModifyEnd: (feature, featureId) => {
 *     // Sync to backend
 *     scheduleBackendSync(featureId)
 *   }
 * })
 * map.addInteraction(modify)
 * ```
 */
export function createModifyWithUndo(options: ModifyWithUndoOptions): Modify {
  const { source, undoRedo, pixelTolerance = 10, onModifyEnd } = options

  // Track geometry before modification
  const modifyingFeatures: Map<string, Geometry> = new Map()

  const modify = new Modify({
    source,
    pixelTolerance,
  })

  // Capture geometry before modification starts
  // Note: modifystart/modifyend events are typed as BaseEvent in OL types
  // but actually provide a features collection
  modify.on('modifystart', (event) => {
    modifyingFeatures.clear()

    // Type assertion - OL modify events have features property
    const features = (
      event as unknown as { features: { forEach: (fn: (f: Feature<Geometry>) => void) => void } }
    ).features
    features.forEach((feature) => {
      const id = feature.get('id') as string | undefined
      if (id) {
        const geom = feature.getGeometry()
        if (geom) {
          modifyingFeatures.set(id, geom.clone())
        }
      }
    })
  })

  // Push to undo stack and trigger sync on modification end
  modify.on('modifyend', (event) => {
    // Type assertion - OL modify events have features property
    const features = (
      event as unknown as { features: { forEach: (fn: (f: Feature<Geometry>) => void) => void } }
    ).features
    features.forEach((feature) => {
      const id = feature.get('id') as string | undefined
      if (!id) return

      const beforeGeom = modifyingFeatures.get(id)
      const afterGeom = feature.getGeometry()

      if (beforeGeom && afterGeom) {
        // Only push if geometry actually changed
        const beforeStr = serializeGeometry(beforeGeom)
        const afterStr = serializeGeometry(afterGeom)

        if (beforeStr !== afterStr) {
          undoRedo.pushChange(id, feature, beforeGeom, afterGeom)

          // Trigger backend sync callback
          if (onModifyEnd) {
            onModifyEnd(feature, id)
          }
        }
      }
    })

    modifyingFeatures.clear()
  })

  return modify
}

export default createModifyWithUndo
