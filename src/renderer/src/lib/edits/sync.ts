/**
 * Backend sync utilities for edit operations.
 *
 * This module provides the getEditsSnapshot function for loading edit state
 * on project open. All other backend sync operations are handled by the
 * SyncQueue (lib/undo/SyncQueue.ts) which uses the Orval fetch functions.
 */

import { snapshot } from '@renderer/lib/api/generated'
import type { EditsSnapshot } from '@renderer/lib/api/generated/schemas'

/**
 * Get current edit snapshot from backend.
 * This is a read-only endpoint used on project open.
 */
export async function getEditsSnapshot(): Promise<EditsSnapshot> {
  const response = await snapshot()
  if (response.status !== 200) {
    throw new Error(`Failed to load edits snapshot (status ${response.status})`)
  }
  return response.data
}
