/**
 * GeometryOperation - Undoable geometry modification.
 *
 * Captures before/after geometry snapshots from ModifyFeature interaction.
 * Restores geometry on undo/redo and syncs to backend.
 */

import GeoJSON from 'ol/format/GeoJSON'
import type { EditGeometry } from '@renderer/lib/edits/types'
import type { UndoableOperation, GeometryState, UndoContext, SyncQueue } from '../types'

const geoJSONFormat = new GeoJSON()

/**
 * Create a geometry modification operation.
 *
 * @param state - Before/after geometry snapshots
 * @returns UndoableOperation for geometry change
 */
export function geometryOperation(state: GeometryState): UndoableOperation<GeometryState> {
  return {
    type: 'geometry',
    state,

    undo(ctx: UndoContext) {
      const feature = ctx.vectorSource.getFeatureById(state.featureId)
      if (!feature) {
        console.warn('[GeometryOperation] Feature not found for undo:', state.featureId)
        return
      }
      feature.setGeometry(state.before.clone())

      // Also update the store's geometry copy
      const geoJSON = geoJSONFormat.writeGeometryObject(state.before) as EditGeometry
      ctx.store.updateEditGeometry(state.featureId, geoJSON)
    },

    redo(ctx: UndoContext) {
      const feature = ctx.vectorSource.getFeatureById(state.featureId)
      if (!feature) {
        console.warn('[GeometryOperation] Feature not found for redo:', state.featureId)
        return
      }
      feature.setGeometry(state.after.clone())

      // Also update the store's geometry copy
      const geoJSON = geoJSONFormat.writeGeometryObject(state.after) as EditGeometry
      ctx.store.updateEditGeometry(state.featureId, geoJSON)
    },

    syncUndo(queue: SyncQueue) {
      queue.enqueueFeatureSync(state.featureId)
    },

    syncRedo(queue: SyncQueue) {
      queue.enqueueFeatureSync(state.featureId)
    },
  }
}
