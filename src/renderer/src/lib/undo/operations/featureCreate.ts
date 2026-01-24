/**
 * FeatureCreateOperation - Undoable feature creation.
 *
 * Captures the full EditFeature snapshot, layer name, and insert position.
 * Undo removes the feature from map and store.
 * Redo restores the feature at its original position.
 *
 * Per edit-persistence spec (realigned):
 * - OL feature is the source of truth for geometry/properties
 * - Store only tracks UI layer state (order, name, enabled)
 */

import { editFeatureToOlFeature } from '@renderer/lib/edits/convert'
import type { EditType } from '@renderer/lib/edits/types'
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

      // Remove from Zustand store (layer UI state only)
      ctx.store.removeLayer(featureId)
    },

    redo(ctx: UndoContext) {
      const featureId = state.feature.properties.id
      if (!featureId) {
        console.warn('[FeatureCreateOperation] Feature missing id')
        return
      }

      // Convert EditFeature to OpenLayers Feature (carries all properties)
      const olFeature = editFeatureToOlFeature(state.feature)

      // Add to OpenLayers (this is now the source of truth for geometry/properties)
      ctx.vectorSource.addFeature(olFeature)

      // Add to Zustand store at original position (UI layer state only)
      const editType: EditType = state.feature.properties.type === 'region' ? 'region' : 'berm'
      ctx.store.insertLayer(
        featureId,
        state.layerName,
        editType,
        state.feature.properties.enabled,
        state.insertIndex
      )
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
