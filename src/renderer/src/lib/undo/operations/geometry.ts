/**
 * GeometryOperation - Undoable geometry modification.
 *
 * Captures before/after geometry snapshots from ModifyFeature interaction.
 * Restores geometry on undo/redo and syncs to backend.
 *
 * Per edit-persistence spec (realigned):
 * - Geometry operations only mutate OL geometry (no store update needed)
 * - SyncQueue reads from OL feature at execution time
 */

import type { UndoableOperation, GeometryState, UndoContext, SyncQueue } from '../types'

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
      // Only mutate OL geometry - SyncQueue reads from OL at execution time
      feature.setGeometry(state.before.clone())
    },

    redo(ctx: UndoContext) {
      const feature = ctx.vectorSource.getFeatureById(state.featureId)
      if (!feature) {
        console.warn('[GeometryOperation] Feature not found for redo:', state.featureId)
        return
      }
      // Only mutate OL geometry - SyncQueue reads from OL at execution time
      feature.setGeometry(state.after.clone())
    },

    syncUndo(queue: SyncQueue) {
      queue.enqueueFeatureSync(state.featureId)
    },

    syncRedo(queue: SyncQueue) {
      queue.enqueueFeatureSync(state.featureId)
    },
  }
}
