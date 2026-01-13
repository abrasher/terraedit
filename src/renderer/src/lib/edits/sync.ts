/**
 * Backend sync utilities for undo/redo.
 *
 * This module implements a conservative sync strategy:
 * 1. Clear all edits from backend
 * 2. Upsert all current edits from store
 * 3. Set layer order
 *
 * This ensures backend runtime state matches frontend zundo state after undo/redo.
 */

import { useProjectStore } from '@renderer/stores/project'

/**
 * Sync current store state to backend (conservative approach).
 *
 * This should be called on undo/redo to keep backend in sync.
 *
 * @throws Error if sync fails
 */
export async function syncEditsToBackend(): Promise<void> {
  const state = useProjectStore.getState()
  const { projectId, layers, editsById } = state

  if (!projectId) {
    console.warn('syncEditsToBackend: no active project')
    return
  }

  const api = window as unknown as { api: { [key: string]: any } }

  try {
    // Step 1: Clear all edits from backend
    await api.api['edits/clear']({ project_id: projectId })

    // Step 2: Upsert all enabled edits
    const enabledEdits = layers
      .map((layer) => editsById[layer.id])
      .filter((edit): edit is NonNullable<typeof edit> => {
        return edit !== undefined && edit.properties.enabled
      })

    for (const edit of enabledEdits) {
      await api.api['edits/upsert']({
        project_id: projectId,
        feature: edit,
      })
    }

    // Step 3: Set layer order
    await api.api['edits/set_layer_order']({
      project_id: projectId,
      layer_ids: layers.map((l) => l.id),
    })

    console.log('syncEditsToBackend: synced', enabledEdits.length, 'edits')
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.error('syncEditsToBackend failed:', msg)
    throw new Error(`Failed to sync edits to backend: ${msg}`)
  }
}
