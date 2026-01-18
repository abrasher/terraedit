/**
 * ReorderOperation - Undoable layer reorder.
 *
 * Captures before/after layer order arrays.
 * Restores layer order on undo/redo and syncs to backend.
 */

import type { UndoableOperation, ReorderState, UndoContext, SyncQueue } from '../types'

/**
 * Create a layer reorder operation.
 *
 * @param state - Before/after layer order arrays
 * @returns UndoableOperation for layer reorder
 */
export function reorderOperation(state: ReorderState): UndoableOperation<ReorderState> {
  return {
    type: 'reorder',
    state,

    undo(ctx: UndoContext) {
      ctx.store.setLayerOrder(state.before)
    },

    redo(ctx: UndoContext) {
      ctx.store.setLayerOrder(state.after)
    },

    syncUndo(queue: SyncQueue) {
      queue.enqueueLayerOrder()
    },

    syncRedo(queue: SyncQueue) {
      queue.enqueueLayerOrder()
    },
  }
}
