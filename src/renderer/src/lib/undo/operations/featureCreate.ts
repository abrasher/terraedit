/**
 * FeatureCreateOperation - Undoable feature creation.
 *
 * Captures the full EditFeature snapshot, layer name, and insert position.
 * Undo removes the feature from map and store.
 * Redo restores the feature at its original position.
 */

import { editFeatureToOlFeature } from '@renderer/lib/edits/convert'
import type { UndoableOperation, FeatureCreateState, UndoContext, SyncQueue } from '../types'

/**
 * Create a feature creation operation.
 *
 * @param state - Feature snapshot, layer name, and insert index
 * @returns UndoableOperation for feature creation
 */
export function featureCreateOperation(
  state: FeatureCreateState
): UndoableOperation<FeatureCreateState> {
  return {
    type: 'feature_create',
    state,

    undo(ctx: UndoContext) {
      const featureId = state.feature.properties.id
      if (!featureId) {
        console.warn('[FeatureCreateOperation] Feature missing id')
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

    redo(ctx: UndoContext) {
      const featureId = state.feature.properties.id
      if (!featureId) {
        console.warn('[FeatureCreateOperation] Feature missing id')
        return
      }

      // Convert EditFeature to OpenLayers Feature
      const olFeature = editFeatureToOlFeature(state.feature)

      // Add to OpenLayers
      ctx.vectorSource.addFeature(olFeature)

      // Add to Zustand store at original position
      ctx.store.insertLayer(featureId, state.layerName, state.insertIndex)

      // Also add the edit to editsById
      ctx.store.upsertEdit(state.feature, state.layerName)
    },

    syncUndo(queue: SyncQueue) {
      const featureId = state.feature.properties.id
      if (featureId) {
        queue.enqueueRemove(featureId)
      }
    },

    syncRedo(queue: SyncQueue) {
      const featureId = state.feature.properties.id
      if (featureId) {
        queue.enqueueFeatureSync(featureId)
        queue.enqueueLayerOrder()
      }
    },
  }
}
