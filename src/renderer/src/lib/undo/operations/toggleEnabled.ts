/**
 * ToggleEnabledOperation - Undoable enable/disable toggle.
 *
 * Captures before/after enabled state.
 * Restores enabled state on undo/redo and syncs to backend.
 */

import type { Feature } from 'ol'
import type { Geometry } from 'ol/geom'
import type { UndoableOperation, ToggleEnabledState, UndoContext, SyncQueue } from '../types'

/**
 * Create an enable/disable toggle operation.
 *
 * @param state - Feature ID and before/after enabled states
 * @returns UndoableOperation for enable/disable toggle
 */
export function toggleEnabledOperation(
  state: ToggleEnabledState
): UndoableOperation<ToggleEnabledState> {
  return {
    type: 'toggle_enabled',
    state,

    undo(ctx: UndoContext) {
      // Update OpenLayers feature property
      const feature = ctx.vectorSource.getFeatureById(state.featureId) as Feature<Geometry> | null
      if (feature) {
        feature.set('enabled', state.before)
      }

      // Update Zustand store
      ctx.store.updateLayerEnabled(state.featureId, state.before)
    },

    redo(ctx: UndoContext) {
      // Update OpenLayers feature property
      const feature = ctx.vectorSource.getFeatureById(state.featureId) as Feature<Geometry> | null
      if (feature) {
        feature.set('enabled', state.after)
      }

      // Update Zustand store
      ctx.store.updateLayerEnabled(state.featureId, state.after)
    },

    syncUndo(queue: SyncQueue) {
      queue.enqueueFeatureSync(state.featureId)
    },

    syncRedo(queue: SyncQueue) {
      queue.enqueueFeatureSync(state.featureId)
    },
  }
}
