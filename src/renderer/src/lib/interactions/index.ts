/**
 * Custom OpenLayers interactions for TerraEdit.
 *
 * These interactions implement the edit-persistence spec requirements:
 * - Undo/redo at OpenLayers level (instant, no backend round-trip)
 * - Backend sync on mouse up after geometry changes
 */

export { UndoRedo, type UndoEntry, type UndoRedoOptions, UndoRedoEvent } from './UndoRedo'
export { createModifyWithUndo, type ModifyWithUndoOptions } from './ModifyWithUndo'
