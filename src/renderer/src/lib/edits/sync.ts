/**
 * Backend sync utilities for edit operations.
 *
 * Per the edit-persistence spec:
 * - Backend sync happens on mouse up after geometry changes
 * - Sync is debounced for rapid undo/redo sequences
 * - Uses new API endpoints that operate on active project
 * - All mutation endpoints return EditsSnapshot with edit_version for tile cache busting
 */

import type { EditFeature } from './types'
import { useProjectStore } from '@renderer/stores/project'

/** Snapshot returned by all edit mutation endpoints */
export interface EditsSnapshot {
  edit_version: number
  layer_order: string[]
  layer_names: Record<string, string>
  features: EditFeature[]
}

// Debounce timers per feature
const syncTimers: Map<string, ReturnType<typeof setTimeout>> = new Map()

/** Debounce duration for sync after undo/redo (ms) */
const SYNC_DEBOUNCE_MS = 150

/**
 * Schedule a backend sync for a single feature.
 * Debounced to handle rapid undo/redo sequences.
 *
 * Per spec: "Debounce rapid undo/redo sequences (150-300ms) to avoid excessive backend calls."
 */
export function scheduleFeatureSync(
  feature: EditFeature,
  options: { debounceMs?: number; onSuccess?: (snapshot: EditsSnapshot) => void } = {}
): void {
  const id = feature.properties.id
  if (!id) {
    console.error('scheduleFeatureSync: feature missing id')
    return
  }

  const debounceMs = options.debounceMs ?? SYNC_DEBOUNCE_MS

  // Cancel any pending sync for this feature
  const existingTimer = syncTimers.get(id)
  if (existingTimer) {
    clearTimeout(existingTimer)
  }

  // Schedule new sync
  const timer = setTimeout(async () => {
    syncTimers.delete(id)
    try {
      const snapshot = await upsertFeatureToBackend(feature)
      // Update edit version in store for tile cache busting
      useProjectStore.getState().setEditVersion(snapshot.edit_version)
      options.onSuccess?.(snapshot)
      console.log('[Sync] Debounced sync completed for', id, 'version:', snapshot.edit_version)
    } catch (e) {
      console.error('[Sync] Failed to sync feature', id, e)
    }
  }, debounceMs)

  syncTimers.set(id, timer)
}

/**
 * Immediately sync a feature to backend (no debounce).
 * Use for operations where we want immediate persistence.
 *
 * @returns EditsSnapshot with edit_version for tile cache busting
 */
export async function syncFeatureImmediately(feature: EditFeature): Promise<EditsSnapshot> {
  const id = feature.properties.id
  if (!id) {
    throw new Error('syncFeatureImmediately: feature missing id')
  }

  // Cancel any pending debounced sync
  const existingTimer = syncTimers.get(id)
  if (existingTimer) {
    clearTimeout(existingTimer)
    syncTimers.delete(id)
  }

  const snapshot = await upsertFeatureToBackend(feature)
  // Update edit version in store for tile cache busting
  useProjectStore.getState().setEditVersion(snapshot.edit_version)
  console.log('[Sync] Immediate sync completed for', id, 'version:', snapshot.edit_version)
  return snapshot
}

/**
 * Cancel any pending syncs for a feature.
 */
export function cancelFeatureSync(featureId: string): void {
  const timer = syncTimers.get(featureId)
  if (timer) {
    clearTimeout(timer)
    syncTimers.delete(featureId)
  }
}

/**
 * Cancel all pending syncs.
 */
export function cancelAllPendingSyncs(): void {
  syncTimers.forEach((timer) => {
    clearTimeout(timer)
  })
  syncTimers.clear()
}

/**
 * Check if there are any pending syncs.
 */
export function hasPendingSyncs(): boolean {
  return syncTimers.size > 0
}

/**
 * Upsert a feature to the backend using the new active-project API.
 * Per spec: all mutations return EditsSnapshot.
 */
async function upsertFeatureToBackend(
  feature: EditFeature,
  layerName?: string
): Promise<EditsSnapshot> {
  const snapshot = await window.api.upsertEdit(feature, layerName)
  return snapshot
}

/**
 * Remove a feature from the backend.
 * @returns EditsSnapshot with updated state
 */
export async function removeFeatureFromBackend(editId: string): Promise<EditsSnapshot> {
  const snapshot = await window.api.removeEdit(editId)
  useProjectStore.getState().setEditVersion(snapshot.edit_version)
  console.log('[Sync] Remove completed for', editId, 'version:', snapshot.edit_version)
  return snapshot
}

/**
 * Set layer order on the backend.
 * @returns EditsSnapshot with updated state
 */
export async function setLayerOrderOnBackend(layerIds: string[]): Promise<EditsSnapshot> {
  const snapshot = await window.api.setLayerOrder(layerIds)
  useProjectStore.getState().setEditVersion(snapshot.edit_version)
  console.log('[Sync] Layer order updated, version:', snapshot.edit_version)
  return snapshot
}

/**
 * Rename a layer on the backend.
 * @returns EditsSnapshot with updated state
 */
export async function renameLayerOnBackend(editId: string, name: string): Promise<EditsSnapshot> {
  const snapshot = await window.api.renameLayer(editId, name)
  useProjectStore.getState().setEditVersion(snapshot.edit_version)
  console.log('[Sync] Layer renamed', editId, 'to', name, 'version:', snapshot.edit_version)
  return snapshot
}

/**
 * Clear all edits on the backend.
 * @returns EditsSnapshot with updated state (empty)
 */
export async function clearEditsOnBackend(): Promise<EditsSnapshot> {
  const snapshot = await window.api.clearEdits()
  useProjectStore.getState().setEditVersion(snapshot.edit_version)
  console.log('[Sync] All edits cleared, version:', snapshot.edit_version)
  return snapshot
}

/**
 * Get current edit snapshot from backend.
 * This is a read-only endpoint used on project open.
 */
export async function getEditsSnapshot(): Promise<EditsSnapshot> {
  return window.api.getEditsSnapshot()
}

// ============================================================================
// Legacy sync function - deprecated
// ============================================================================

/**
 * @deprecated Use individual sync functions instead.
 * This function remains for backward compatibility but should be replaced.
 */
export async function syncEditsToBackend(): Promise<void> {
  console.warn('syncEditsToBackend is deprecated. Use scheduleFeatureSync instead.')
  // This is a no-op now - individual features are synced on modification
}
