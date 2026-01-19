/**
 * Backend sync utilities for edit operations.
 *
 * This module provides the getEditsSnapshot function for loading edit state
 * on project open. All other backend sync operations are handled by the
 * SyncQueue (lib/undo/SyncQueue.ts) which calls window.api directly.
 */

import type { EditFeature } from './types'

/** Snapshot returned by all edit mutation endpoints */
export interface EditsSnapshot {
  edit_version: number
  layer_order: string[]
  layer_names: Record<string, string>
  features: EditFeature[]
}

/**
 * Get current edit snapshot from backend.
 * This is a read-only endpoint used on project open.
 */
export async function getEditsSnapshot(): Promise<EditsSnapshot> {
  return window.api.getEditsSnapshot()
}
