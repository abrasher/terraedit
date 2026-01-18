/**
 * Layer triggers - Reorder, rename, and toggle layer operations with undo support.
 *
 * Per edit-undo-redo spec:
 * - React-level functions for layer operations
 * - reorderLayers(), renameLayer(), toggleEnabled()
 */

import type { Feature } from 'ol'
import type { Geometry } from 'ol/geom'
import type VectorSource from 'ol/source/Vector'
import type { UndoManager } from '../UndoManager'
import type { UndoStore } from '../types'
import { reorderOperation } from '../operations/reorder'
import { renameOperation } from '../operations/rename'
import { toggleEnabledOperation } from '../operations/toggleEnabled'

/**
 * Reorder layers with undo support.
 *
 * @param beforeOrder - Layer IDs before reorder
 * @param afterOrder - Layer IDs after reorder
 * @param undoManager - The UndoManager instance
 * @param store - The Zustand store
 */
export function reorderLayers(
  beforeOrder: string[],
  afterOrder: string[],
  undoManager: UndoManager,
  store: UndoStore
): void {
  // Apply the reorder
  store.setLayerOrder(afterOrder)

  // Record operation for undo
  const op = reorderOperation({
    before: beforeOrder,
    after: afterOrder,
  })
  undoManager.push(op)

  // Sync to backend
  undoManager.getSyncQueue().enqueueLayerOrder()
}

/**
 * Rename a layer with undo support.
 *
 * @param featureId - The feature/layer ID
 * @param newName - The new layer name
 * @param undoManager - The UndoManager instance
 * @param store - The Zustand store
 */
export function renameLayer(
  featureId: string,
  newName: string,
  undoManager: UndoManager,
  store: UndoStore
): void {
  // Get old name for undo
  const oldName = store.getLayerName(featureId)
  if (oldName === undefined) {
    console.warn('[LayerTrigger] Layer not found for rename:', featureId)
    return
  }

  // Skip if name hasn't changed
  if (oldName === newName) {
    return
  }

  // Apply the rename
  store.renameLayer(featureId, newName)

  // Record operation for undo
  const op = renameOperation({
    featureId,
    before: oldName,
    after: newName,
  })
  undoManager.push(op)

  // Sync to backend
  undoManager.getSyncQueue().enqueueRename(featureId, newName)
}

/**
 * Toggle layer enabled state with undo support.
 *
 * @param featureId - The feature/layer ID
 * @param enabled - The new enabled state
 * @param undoManager - The UndoManager instance
 * @param store - The Zustand store
 * @param vectorSource - The vector source (to update OL feature property)
 */
export function toggleLayerEnabled(
  featureId: string,
  enabled: boolean,
  undoManager: UndoManager,
  store: UndoStore,
  vectorSource: VectorSource<Feature<Geometry>>
): void {
  // Get old state from OL feature (source of truth per spec)
  const olFeature = vectorSource.getFeatureById(featureId) as Feature<Geometry> | null
  if (!olFeature) {
    console.warn('[LayerTrigger] OL feature not found for toggle:', featureId)
    return
  }

  const wasEnabled = olFeature.get('enabled') as boolean | undefined
  if (wasEnabled === undefined) {
    console.warn('[LayerTrigger] OL feature missing enabled property:', featureId)
    return
  }

  // Skip if state hasn't changed
  if (wasEnabled === enabled) {
    return
  }

  // Update OpenLayers feature (source of truth)
  olFeature.set('enabled', enabled)

  // Update Zustand store (UI layer state)
  store.updateLayerEnabled(featureId, enabled)

  // Record operation for undo
  const op = toggleEnabledOperation({
    featureId,
    before: wasEnabled,
    after: enabled,
  })
  undoManager.push(op)

  // Sync to backend
  undoManager.getSyncQueue().enqueueFeatureSync(featureId)
}

/**
 * Create a layer trigger facade for use with the undo system.
 *
 * Provides a cleaner API by binding the common dependencies.
 */
export function createLayerTrigger(
  undoManager: UndoManager,
  store: UndoStore,
  vectorSource: VectorSource<Feature<Geometry>>
) {
  return {
    reorderLayers: (beforeOrder: string[], afterOrder: string[]) =>
      reorderLayers(beforeOrder, afterOrder, undoManager, store),

    renameLayer: (featureId: string, newName: string) =>
      renameLayer(featureId, newName, undoManager, store),

    toggleLayerEnabled: (featureId: string, enabled: boolean) =>
      toggleLayerEnabled(featureId, enabled, undoManager, store, vectorSource),
  }
}

// ============================================================================
// Registry-based convenience functions
// These use getUndoManager() from the registry for components that don't have
// direct access to the UndoManager instance.
// ============================================================================

import { getUndoManager } from '../undoManagerRegistry'
import { useProjectStore } from '@renderer/stores/project'

/**
 * Reorder layers using the global UndoManager from registry.
 * For use in components without direct UndoManager access.
 */
export function reorderLayersFromRegistry(beforeOrder: string[], afterOrder: string[]): boolean {
  const undoManager = getUndoManager()
  if (!undoManager) {
    console.warn('[LayerTrigger] No UndoManager registered')
    return false
  }

  const store = useProjectStore.getState()
  reorderLayers(beforeOrder, afterOrder, undoManager, store)
  return true
}

/**
 * Rename a layer using the global UndoManager from registry.
 * For use in components without direct UndoManager access.
 */
export function renameLayerFromRegistry(featureId: string, newName: string): boolean {
  const undoManager = getUndoManager()
  if (!undoManager) {
    console.warn('[LayerTrigger] No UndoManager registered')
    return false
  }

  const store = useProjectStore.getState()
  renameLayer(featureId, newName, undoManager, store)
  return true
}

/**
 * Toggle layer enabled using the global UndoManager from registry.
 * For use in components without direct UndoManager access.
 *
 * Note: This function gets the vectorSource from the UndoManager's context,
 * which is set when the UndoManager is created in MapView.
 */
export function toggleLayerEnabledFromRegistry(featureId: string, enabled: boolean): boolean {
  const undoManager = getUndoManager()
  if (!undoManager) {
    console.warn('[LayerTrigger] No UndoManager registered')
    return false
  }

  const store = useProjectStore.getState()
  const ctx = undoManager.getContext()
  if (!ctx?.vectorSource) {
    console.warn('[LayerTrigger] No vectorSource in UndoManager context')
    return false
  }

  toggleLayerEnabled(featureId, enabled, undoManager, store, ctx.vectorSource)
  return true
}
