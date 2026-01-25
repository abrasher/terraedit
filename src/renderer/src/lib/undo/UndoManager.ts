/**
 * UndoManager - Stack management for the unified undo/redo system.
 *
 * Per edit-undo-redo spec:
 * - Single unified stack for all undoable operations
 * - Frontend-orchestrated, backend has no knowledge of undo history
 * - Synchronous undo/redo with background backend sync via SyncQueue
 * - Re-entrancy guard to prevent recording during undo/redo
 * - Maximum stack size with oldest-first eviction
 */

import type { UndoableOperation, UndoContext, SyncQueue } from './types'

/** Maximum number of operations to keep in the undo stack */
export const MAX_STACK_SIZE = 100

/**
 * Listener function called when undo/redo availability changes.
 */
export type UndoChangeListener = () => void

/**
 * UndoManager holds stacks of operations and delegates undo/redo to them.
 *
 * Usage:
 * 1. Create instance with UndoContext and SyncQueue
 * 2. Call push() after each user action to record it
 * 3. Call undo()/redo() from menu handlers
 * 4. Check canUndo/canRedo for UI state
 */
export class UndoManager {
  private undoStack: UndoableOperation[] = []
  private redoStack: UndoableOperation[] = []
  private ctx: UndoContext
  private syncQueue: SyncQueue

  /** Re-entrancy guard - true during undo/redo execution */
  private _isApplying = false

  /** Listeners notified when undo/redo availability changes */
  private listeners: Set<UndoChangeListener> = new Set()

  constructor(ctx: UndoContext, syncQueue: SyncQueue) {
    this.ctx = ctx
    this.syncQueue = syncQueue
  }

  /**
   * Whether an undo/redo operation is currently being applied.
   * Triggers should check this to avoid recording during undo/redo.
   */
  get isApplying(): boolean {
    return this._isApplying
  }

  /**
   * Whether undo is available.
   */
  get canUndo(): boolean {
    return this.undoStack.length > 0
  }

  /**
   * Whether redo is available.
   */
  get canRedo(): boolean {
    return this.redoStack.length > 0
  }

  /**
   * Current undo stack depth.
   */
  get undoDepth(): number {
    return this.undoStack.length
  }

  /**
   * Current redo stack depth.
   */
  get redoDepth(): number {
    return this.redoStack.length
  }

  /**
   * Push a new operation onto the undo stack.
   *
   * - Ignored during undo/redo (re-entrancy guard)
   * - Clears the redo stack (standard undo behavior)
   * - Evicts oldest entry if stack exceeds MAX_STACK_SIZE
   */
  push(operation: UndoableOperation): void {
    if (this._isApplying) {
      // Ignore operations triggered by undo/redo
      return
    }

    this.undoStack.push(operation)

    // Enforce stack size limit
    if (this.undoStack.length > MAX_STACK_SIZE) {
      this.undoStack.shift()
    }

    // Clear redo stack on new action (standard undo behavior)
    this.redoStack = []

    this.notifyListeners()
  }

  /**
   * Undo the most recent operation.
   *
   * @returns true if an operation was undone, false if stack was empty
   */
  undo(): boolean {
    const op = this.undoStack.pop()
    if (!op) {
      return false
    }

    this._isApplying = true
    try {
      op.undo(this.ctx)
      op.syncUndo(this.syncQueue)
      this.redoStack.push(op)
    } finally {
      this._isApplying = false
    }

    this.notifyListeners()
    return true
  }

  /**
   * Redo the most recently undone operation.
   *
   * @returns true if an operation was redone, false if stack was empty
   */
  redo(): boolean {
    const op = this.redoStack.pop()
    if (!op) {
      return false
    }

    this._isApplying = true
    try {
      op.redo(this.ctx)
      op.syncRedo(this.syncQueue)
      this.undoStack.push(op)
    } finally {
      this._isApplying = false
    }

    this.notifyListeners()
    return true
  }

  /**
   * Clear all undo and redo history.
   * Called when project closes or clears.
   */
  clear(): void {
    this.undoStack = []
    this.redoStack = []
    this.notifyListeners()
  }

  /**
   * Update the context (e.g., when vector source changes).
   */
  setContext(ctx: UndoContext): void {
    this.ctx = ctx
  }

  /**
   * Subscribe to changes in undo/redo availability.
   * @returns Unsubscribe function
   */
  subscribe(listener: UndoChangeListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /**
   * Get the sync queue (for triggers to use).
   */
  getSyncQueue(): SyncQueue {
    return this.syncQueue
  }

  /**
   * Get the current context (vectorSource and store).
   * Used by registry-based triggers that need access to these.
   */
  getContext(): UndoContext {
    return this.ctx
  }

  private notifyListeners(): void {
    for (const listener of this.listeners) listener()
  }
}
