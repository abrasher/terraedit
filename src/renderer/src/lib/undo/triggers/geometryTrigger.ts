/**
 * Geometry trigger - Listens to ModifyFeature interaction events.
 *
 * Per edit-undo-redo spec:
 * - Listens to modifyend events from ModifyFeature interaction
 * - Pushes geometryOperation to UndoManager
 * - Enqueues backend sync
 * - Suppresses recording during undo/redo (checks isApplying)
 */

import type { UndoManager } from '../UndoManager'
import type { ModifyEndEvent } from '../types'
import { geometryOperation } from '../operations/geometry'

/**
 * Set up geometry trigger to record geometry modifications.
 *
 * @param undoManager - The UndoManager instance
 * @param onModifyEnd - Event emitter callback to listen to
 * @returns Cleanup function to remove the listener
 */
export function setupGeometryTrigger(
  undoManager: UndoManager,
  onModifyEnd: (callback: (event: ModifyEndEvent) => void) => () => void
): () => void {
  const handleModifyEnd = (event: ModifyEndEvent) => {
    // Suppress during undo/redo
    if (undoManager.isApplying) {
      return
    }

    const featureId = event.feature.getId() as string | undefined
    if (!featureId) {
      console.warn('[GeometryTrigger] Feature missing id, skipping undo recording')
      return
    }

    // Create and push operation
    const op = geometryOperation({
      featureId,
      before: event.beforeGeometry,
      after: event.afterGeometry,
    })
    undoManager.push(op)

    // Also sync to backend
    undoManager.getSyncQueue().enqueueFeatureSync(featureId)
  }

  return onModifyEnd(handleModifyEnd)
}

/**
 * Create a geometry trigger handler for use with ModifyFeature interaction.
 *
 * Returns a callback function that can be called on modifyend.
 * Useful when the interaction doesn't support addEventListener pattern.
 */
export function createGeometryTriggerHandler(
  undoManager: UndoManager
): (event: ModifyEndEvent) => void {
  return (event: ModifyEndEvent) => {
    // Suppress during undo/redo
    if (undoManager.isApplying) {
      return
    }

    const featureId = event.feature.getId() as string | undefined
    if (!featureId) {
      console.warn('[GeometryTrigger] Feature missing id, skipping undo recording')
      return
    }

    // Create and push operation
    const op = geometryOperation({
      featureId,
      before: event.beforeGeometry,
      after: event.afterGeometry,
    })
    undoManager.push(op)

    // Also sync to backend
    undoManager.getSyncQueue().enqueueFeatureSync(featureId)
  }
}
