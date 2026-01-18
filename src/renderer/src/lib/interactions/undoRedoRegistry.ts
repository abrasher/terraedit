/**
 * Global registry for the UndoRedo interaction.
 *
 * Per edit-persistence spec, undo/redo is implemented entirely in the frontend
 * at the OpenLayers level. This registry allows the App component to trigger
 * undo/redo from menu actions without needing a direct reference to the interaction.
 */

import type { UndoRedo } from './UndoRedo'

let currentUndoRedo: UndoRedo | null = null
let changeListeners: Array<() => void> = []

/**
 * Register the UndoRedo interaction for global access.
 * Called by MapView when the interaction is created.
 */
export function registerUndoRedo(undoRedo: UndoRedo): void {
  currentUndoRedo = undoRedo
  notifyListeners()
}

/**
 * Unregister the UndoRedo interaction.
 * Called by MapView when unmounting.
 */
export function unregisterUndoRedo(): void {
  currentUndoRedo = null
  notifyListeners()
}

/**
 * Perform undo on the current UndoRedo interaction.
 * Returns true if undo was performed.
 */
export function performUndo(): boolean {
  if (!currentUndoRedo) {
    console.warn('[UndoRedoRegistry] No UndoRedo interaction registered')
    return false
  }
  return currentUndoRedo.undo()
}

/**
 * Perform redo on the current UndoRedo interaction.
 * Returns true if redo was performed.
 */
export function performRedo(): boolean {
  if (!currentUndoRedo) {
    console.warn('[UndoRedoRegistry] No UndoRedo interaction registered')
    return false
  }
  return currentUndoRedo.redo()
}

/**
 * Check if undo is available.
 */
export function canUndo(): boolean {
  return currentUndoRedo?.hasUndo() ?? false
}

/**
 * Check if redo is available.
 */
export function canRedo(): boolean {
  return currentUndoRedo?.hasRedo() ?? false
}

/**
 * Subscribe to changes in undo/redo availability.
 * Returns unsubscribe function.
 */
export function subscribeToChanges(listener: () => void): () => void {
  changeListeners.push(listener)
  return () => {
    changeListeners = changeListeners.filter((l) => l !== listener)
  }
}

function notifyListeners(): void {
  changeListeners.forEach((listener) => listener())
}

/**
 * Get the current UndoRedo interaction (for advanced use cases).
 */
export function getUndoRedo(): UndoRedo | null {
  return currentUndoRedo
}
