/**
 * OpenLayers UndoRedo Interaction for TerraEdit.
 *
 * Adapted from ol-ext (BSD-3-Clause license):
 * https://github.com/Viglino/ol-ext/blob/master/src/interaction/UndoRedo.js
 *
 * This interaction captures geometry changes at stable points (mouseup after drag,
 * vertex insert, vertex delete) and maintains undo/redo stacks at the OpenLayers level.
 *
 * Key features:
 * - Instant undo/redo with no backend round-trip
 * - Geometry snapshots stored per-feature
 * - Events emitted for sync to backend
 */

import { Interaction } from 'ol/interaction'
import type { Geometry } from 'ol/geom'
import type Feature from 'ol/Feature'
import BaseEvent from 'ol/events/Event'

/** Options for the UndoRedo interaction */
export interface UndoRedoOptions {
  /** Maximum number of undo entries. Default: 100 */
  maxLength?: number
}

/** Entry in the undo/redo stack */
export interface UndoEntry {
  featureId: string
  feature: Feature<Geometry>
  beforeGeometry: Geometry
  afterGeometry: Geometry
}

/** Event fired on undo/redo */
export class UndoRedoEvent extends BaseEvent {
  public entry: UndoEntry

  constructor(type: 'undo' | 'redo', entry: UndoEntry) {
    super(type)
    this.entry = entry
  }
}

// Options already defined above

/**
 * UndoRedo interaction for geometry changes.
 *
 * Usage:
 * ```typescript
 * const undoRedo = new UndoRedo({ maxLength: 100 })
 * map.addInteraction(undoRedo)
 *
 * // Push changes from modify interaction
 * modifyInteraction.on('modifyend', (e) => {
 *   undoRedo.pushChange(featureId, feature, beforeGeom, afterGeom)
 * })
 *
 * // Perform undo/redo
 * undoRedo.undo()
 * undoRedo.redo()
 *
 * // Listen for events (to sync to backend)
 * undoRedo.on('undo', (e) => scheduleBackendSync(e.entry.featureId))
 * undoRedo.on('redo', (e) => scheduleBackendSync(e.entry.featureId))
 * ```
 */
export class UndoRedo extends Interaction {
  private undoStack: UndoEntry[] = []
  private redoStack: UndoEntry[] = []
  private maxLength: number

  constructor(options: UndoRedoOptions = {}) {
    super({
      handleEvent: () => true, // Pass all events through
    })
    this.maxLength = options.maxLength ?? 100
  }

  /**
   * Push a geometry change to the undo stack.
   * This clears the redo stack.
   */
  pushChange(
    featureId: string,
    feature: Feature<Geometry>,
    beforeGeometry: Geometry,
    afterGeometry: Geometry
  ): void {
    // Clear redo stack on new action
    this.redoStack = []

    const entry: UndoEntry = {
      featureId,
      feature,
      beforeGeometry: beforeGeometry.clone(),
      afterGeometry: afterGeometry.clone(),
    }

    this.undoStack.push(entry)

    // Trim to max length
    while (this.undoStack.length > this.maxLength) {
      this.undoStack.shift()
    }
  }

  /**
   * Undo the last geometry change.
   * Restores the geometry and emits 'undo' event.
   */
  undo(): boolean {
    const entry = this.undoStack.pop()
    if (!entry) return false

    // Restore previous geometry
    entry.feature.setGeometry(entry.beforeGeometry.clone())

    // Move to redo stack
    this.redoStack.push(entry)

    // Notify listeners
    this.notifyUndo(entry)

    return true
  }

  /**
   * Redo the last undone geometry change.
   * Restores the geometry and emits 'redo' event.
   */
  redo(): boolean {
    const entry = this.redoStack.pop()
    if (!entry) return false

    // Restore forward geometry
    entry.feature.setGeometry(entry.afterGeometry.clone())

    // Move back to undo stack
    this.undoStack.push(entry)

    // Notify listeners
    this.notifyRedo(entry)

    return true
  }

  /** Check if undo is available */
  hasUndo(): boolean {
    return this.undoStack.length > 0
  }

  /** Check if redo is available */
  hasRedo(): boolean {
    return this.redoStack.length > 0
  }

  /** Get undo stack length */
  undoLength(): number {
    return this.undoStack.length
  }

  /** Get redo stack length */
  redoLength(): number {
    return this.redoStack.length
  }

  /** Clear all undo/redo history */
  clear(): void {
    this.undoStack = []
    this.redoStack = []
  }

  /** Remove all entries for a specific feature */
  clearFeature(featureId: string): void {
    this.undoStack = this.undoStack.filter((e) => e.featureId !== featureId)
    this.redoStack = this.redoStack.filter((e) => e.featureId !== featureId)
  }

  /** Registered listeners for cleanup */
  private undoListeners: Array<(event: UndoRedoEvent) => void> = []
  private redoListeners: Array<(event: UndoRedoEvent) => void> = []

  /**
   * Subscribe to undo events.
   * Use this instead of on('undo', ...) for proper typing.
   */
  onUndo(callback: (event: UndoRedoEvent) => void): () => void {
    this.undoListeners.push(callback)
    return () => {
      const idx = this.undoListeners.indexOf(callback)
      if (idx >= 0) this.undoListeners.splice(idx, 1)
    }
  }

  /**
   * Subscribe to redo events.
   * Use this instead of on('redo', ...) for proper typing.
   */
  onRedo(callback: (event: UndoRedoEvent) => void): () => void {
    this.redoListeners.push(callback)
    return () => {
      const idx = this.redoListeners.indexOf(callback)
      if (idx >= 0) this.redoListeners.splice(idx, 1)
    }
  }

  /**
   * Notify all undo listeners.
   */
  private notifyUndo(entry: UndoEntry): void {
    const event = new UndoRedoEvent('undo', entry)
    this.undoListeners.forEach((cb) => cb(event))
    this.dispatchEvent(event)
  }

  /**
   * Notify all redo listeners.
   */
  private notifyRedo(entry: UndoEntry): void {
    const event = new UndoRedoEvent('redo', entry)
    this.redoListeners.forEach((cb) => cb(event))
    this.dispatchEvent(event)
  }
}

export default UndoRedo
