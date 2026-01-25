/**
 * Global registry for the UndoManager.
 *
 * Per edit-undo-redo spec, this registry allows menu actions to trigger
 * undo/redo without needing a direct reference to the UndoManager.
 *
 * Replaces: lib/interactions/undoRedoRegistry.ts
 */

import type { UndoManager } from './UndoManager'

let currentUndoManager: UndoManager | null = null
let changeListeners: Array<() => void> = []

/**
 * Register the UndoManager for global access.
 * Called when the undo system is initialized.
 */
export function registerUndoManager(undoManager: UndoManager): void {
  // Unsubscribe from previous if exists
  if (currentUndoManager) {
    // The old manager will be garbage collected
  }

  currentUndoManager = undoManager

  // Subscribe to changes and forward to our listeners
  undoManager.subscribe(() => {
    notifyListeners()
  })

  notifyListeners()
}

/**
 * Unregister the UndoManager.
 * Called when the map/project is closed.
 */
export function unregisterUndoManager(): void {
  currentUndoManager = null
  notifyListeners()
}

/**
 * Perform undo on the current UndoManager.
 * @returns true if undo was performed
 */
export function performUndo(): boolean {
  if (!currentUndoManager) {
    console.warn('[UndoManagerRegistry] No UndoManager registered')
    return false
  }
  return currentUndoManager.undo()
}

/**
 * Perform redo on the current UndoManager.
 * @returns true if redo was performed
 */
export function performRedo(): boolean {
  if (!currentUndoManager) {
    console.warn('[UndoManagerRegistry] No UndoManager registered')
    return false
  }
  return currentUndoManager.redo()
}

/**
 * Check if undo is available.
 */
export function canUndo(): boolean {
  return currentUndoManager?.canUndo ?? false
}

/**
 * Check if redo is available.
 */
export function canRedo(): boolean {
  return currentUndoManager?.canRedo ?? false
}

/**
 * Subscribe to changes in undo/redo availability.
 * @returns Unsubscribe function
 */
export function subscribeToChanges(listener: () => void): () => void {
  changeListeners.push(listener)
  return () => {
    changeListeners = changeListeners.filter((l) => l !== listener)
  }
}

function notifyListeners(): void {
  for (const listener of changeListeners) listener()
}

/**
 * Get the current UndoManager (for advanced use cases).
 */
export function getUndoManager(): UndoManager | null {
  return currentUndoManager
}

/**
 * Clear the undo history.
 * Called when project closes.
 */
export function clearUndoHistory(): void {
  currentUndoManager?.clear()
}
