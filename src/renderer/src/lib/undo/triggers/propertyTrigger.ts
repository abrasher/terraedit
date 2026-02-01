/**
 * Property change triggers - Set properties with undo support.
 *
 * Per edit-undo-redo spec:
 * - React-level functions called by UI actions (property editor)
 * - setPropertyWithUndo(): updates OL feature, pushes propertyChangeOperation
 * - setPropertiesWithUndo(): batch update for linked properties (single undo entry)
 *
 * Per edit-persistence spec:
 * - OL feature is the source of truth for geometry/properties
 * - Backend sync via SyncQueue.enqueueFeatureSync()
 */

import type { UndoManager } from '../UndoManager'
import { propertyChangeOperation, batchPropertyChangeOperation } from '../operations/propertyChange'
import { getUndoManager } from '../undoManagerRegistry'
import type { ChannelMode, CrossSection } from '@renderer/lib/edits/types'

/**
 * Options for setPropertyWithUndo.
 */
export interface SetPropertyOptions {
  featureId: string
  property: string
  value: unknown
  undoManager: UndoManager
}

/**
 * Set a single property on a feature with undo support.
 *
 * 1. Reads current value from OL feature
 * 2. If unchanged, returns early (no-op)
 * 3. Sets new value on OL feature
 * 4. Records propertyChangeOperation for undo
 * 5. Syncs to backend
 */
export function setPropertyWithUndo(options: SetPropertyOptions): void {
  const { featureId, property, value, undoManager } = options
  const ctx = undoManager.getContext()

  const feature = ctx.vectorSource.getFeatureById(featureId)
  if (!feature) {
    console.warn('[PropertyTrigger] Feature not found:', featureId)
    return
  }

  const before: unknown = feature.get(property)
  if (before === value) return // No change

  // Apply change to OL feature
  feature.set(property, value)

  // Record operation
  const op = propertyChangeOperation({ featureId, property, before, after: value })
  undoManager.push(op)

  // Sync to backend
  undoManager.getSyncQueue().enqueueFeatureSync(featureId)
}

/**
 * Options for setPropertiesWithUndo.
 */
export interface SetPropertiesOptions {
  featureId: string
  properties: Record<string, unknown>
  undoManager: UndoManager
}

/**
 * Set multiple properties on a feature with undo support.
 * Creates a single undo entry for all changes (batch operation).
 *
 * Useful for linked slopes where leftSlope and rightSlope change together.
 */
export function setPropertiesWithUndo(options: SetPropertiesOptions): void {
  const { featureId, properties, undoManager } = options
  const ctx = undoManager.getContext()

  const feature = ctx.vectorSource.getFeatureById(featureId)
  if (!feature) {
    console.warn('[PropertyTrigger] Feature not found:', featureId)
    return
  }

  // Build changes map, filtering out unchanged properties
  const changes: Record<string, { before: unknown; after: unknown }> = {}
  for (const [property, value] of Object.entries(properties)) {
    const before: unknown = feature.get(property)
    if (before !== value) {
      changes[property] = { before, after: value }
    }
  }

  // If nothing changed, return early
  if (Object.keys(changes).length === 0) return

  // Apply all changes to OL feature
  for (const [property, { after }] of Object.entries(changes)) {
    feature.set(property, after)
  }

  // Record batch operation
  const op = batchPropertyChangeOperation({ featureId, changes })
  undoManager.push(op)

  // Sync to backend
  undoManager.getSyncQueue().enqueueFeatureSync(featureId)
}

// ============================================================================
// Registry-based convenience functions
// ============================================================================

/**
 * Set a property using the global UndoManager from registry.
 * For use in components without direct UndoManager access.
 */
export function setPropertyFromRegistry(
  featureId: string,
  property: string,
  value: unknown
): boolean {
  const undoManager = getUndoManager()
  if (!undoManager) {
    console.warn('[PropertyTrigger] No UndoManager registered')
    return false
  }

  setPropertyWithUndo({ featureId, property, value, undoManager })
  return true
}

/**
 * Set multiple properties using the global UndoManager from registry.
 * Creates a single undo entry for all changes.
 */
export function setPropertiesFromRegistry(
  featureId: string,
  properties: Record<string, unknown>
): boolean {
  const undoManager = getUndoManager()
  if (!undoManager) {
    console.warn('[PropertyTrigger] No UndoManager registered')
    return false
  }

  setPropertiesWithUndo({ featureId, properties, undoManager })
  return true
}

// Channel-specific helpers
export function setChannelCrossSection(
  featureId: string,
  which: 'start' | 'end',
  crossSection: CrossSection
): boolean {
  const property = which === 'start' ? 'startCrossSection' : 'endCrossSection'
  return setPropertyFromRegistry(featureId, property, crossSection)
}

export function setChannelMode(featureId: string, mode: ChannelMode): boolean {
  return setPropertyFromRegistry(featureId, 'mode', mode)
}
