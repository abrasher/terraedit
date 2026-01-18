/**
 * FeatureDeleteOperation - Undoable feature deletion.
 *
 * Captures the full EditFeature snapshot, layer name, and position before deletion.
 * Undo restores the feature to map and store at its original position.
 * Redo removes the feature again.
 */

import { editFeatureToOlFeature } from '@renderer/lib/edits/convert'
import type { UndoableOperation, FeatureDeleteState, UndoContext, SyncQueue } from '../types'

/**
 * Create a feature deletion operation.
 *
 * @param state - Feature snapshot, layer name, and previous index
 * @returns UndoableOperation for feature deletion
 */
export function featureDeleteOperation(
  state: FeatureDeleteState
): UndoableOperation<FeatureDeleteState> {
  return {
    type: 'feature_delete',
    state,

    undo(ctx: UndoContext) {
      const featureId = state.feature.properties.id
      if (!featureId) {
        console.warn('[FeatureDeleteOperation] Feature missing id')
        return
      }

      // Convert EditFeature to OpenLayers Feature
      const olFeature = editFeatureToOlFeature(state.feature)

      // Add to OpenLayers
      ctx.vectorSource.addFeature(olFeature)

      // Add to Zustand store at original position
      ctx.store.insertLayer(featureId, state.layerName, state.previousIndex)

      // Also add the edit to editsById
      ctx.store.upsertEdit(state.feature, state.layerName)
    },

    redo(ctx: UndoContext) {
      const featureId = state.feature.properties.id
      if (!featureId) {
        console.warn('[FeatureDeleteOperation] Feature missing id')
        return
      }

      // Remove from OpenLayers
      const feature = ctx.vectorSource.getFeatureById(featureId)
      if (feature) {
        ctx.vectorSource.removeFeature(feature)
      }

      // Remove from Zustand store
      ctx.store.removeLayer(featureId)
    },

    syncUndo(queue: SyncQueue) {
      const featureId = state.feature.properties.id
      if (featureId) {
        queue.enqueueFeatureSync(featureId)
        queue.enqueueLayerOrder()
      }
    },

    syncRedo(queue: SyncQueue) {
      const featureId = state.feature.properties.id
      if (featureId) {
        queue.enqueueRemove(featureId)
      }
    },
  }
}
