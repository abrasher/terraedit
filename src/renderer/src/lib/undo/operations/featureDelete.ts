/**
 * FeatureDeleteOperation - Undoable feature deletion.
 *
 * Captures the full EditFeature snapshot, layer name, and position before deletion.
 * Undo restores the feature to map and store at its original position.
 * Redo removes the feature again.
 *
 * Per edit-persistence spec (realigned):
 * - OL feature is the source of truth for geometry/properties
 * - Store only tracks UI layer state (order, name, enabled)
 */

import { editFeatureToOlFeature } from '@renderer/lib/edits/convert'
import type { EditType } from '@renderer/lib/edits/types'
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
        state.previousIndex
      )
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

      // Remove from Zustand store (layer UI state only)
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
