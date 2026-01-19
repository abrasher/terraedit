/**
 * RenameOperation - Undoable layer rename.
 *
 * Captures before/after layer names.
 * Restores name on undo/redo and syncs to backend.
 */

import type { UndoableOperation, RenameState, UndoContext, SyncQueue } from '../types'

/**
 * Create a layer rename operation.
 *
 * @param state - Feature ID and before/after names
 * @returns UndoableOperation for layer rename
 */
export function renameOperation(state: RenameState): UndoableOperation<RenameState> {
  return {
    type: 'rename',
    state,

    undo(ctx: UndoContext) {
      ctx.store.renameLayer(state.featureId, state.before)
    },

    redo(ctx: UndoContext) {
      ctx.store.renameLayer(state.featureId, state.after)
    },

    syncUndo(queue: SyncQueue) {
      queue.enqueueRename(state.featureId, state.before)
    },

    syncRedo(queue: SyncQueue) {
      queue.enqueueRename(state.featureId, state.after)
    },
  }
}
