/**
 * PropertyChangeOperation - Undoable property change.
 *
 * Captures before/after property values for berm parameters like topWidth, slopes.
 * Restores property value on undo/redo and syncs to backend.
 */

import type {
  UndoableOperation,
  PropertyChangeState,
  BatchPropertyChangeState,
  UndoContext,
  SyncQueue,
} from '../types'

/**
 * Create a single property change operation.
 *
 * @param state - Feature ID, property key, and before/after values
 * @returns UndoableOperation for property change
 */
export function propertyChangeOperation(
  state: PropertyChangeState
): UndoableOperation<PropertyChangeState> {
  return {
    type: 'property_change',
    state,

    undo(ctx: UndoContext) {
      // Update OpenLayers feature property
      const feature = ctx.vectorSource.getFeatureById(state.featureId)
      if (feature) {
        feature.set(state.property, state.before)
      }
    },

    redo(ctx: UndoContext) {
      // Update OpenLayers feature property
      const feature = ctx.vectorSource.getFeatureById(state.featureId)
      if (feature) {
        feature.set(state.property, state.after)
      }
    },

    syncUndo(queue: SyncQueue) {
      queue.enqueueFeatureSync(state.featureId)
    },

    syncRedo(queue: SyncQueue) {
      queue.enqueueFeatureSync(state.featureId)
    },
  }
}

/**
 * Create a batch property change operation for multiple properties.
 * Useful for linked slopes where both change at once.
 *
 * @param state - Feature ID and map of property changes
 * @returns UndoableOperation for batch property change
 */
export function batchPropertyChangeOperation(
  state: BatchPropertyChangeState
): UndoableOperation<BatchPropertyChangeState> {
  return {
    type: 'property_change',
    state,

    undo(ctx: UndoContext) {
      const feature = ctx.vectorSource.getFeatureById(state.featureId)
      if (feature) {
        for (const [property, { before }] of Object.entries(state.changes)) {
          feature.set(property, before)
        }
      }
    },

    redo(ctx: UndoContext) {
      const feature = ctx.vectorSource.getFeatureById(state.featureId)
      if (feature) {
        for (const [property, { after }] of Object.entries(state.changes)) {
          feature.set(property, after)
        }
      }
    },

    syncUndo(queue: SyncQueue) {
      queue.enqueueFeatureSync(state.featureId)
    },

    syncRedo(queue: SyncQueue) {
      queue.enqueueFeatureSync(state.featureId)
    },
  }
}
