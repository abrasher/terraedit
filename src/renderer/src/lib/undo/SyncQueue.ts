/**
 * SyncQueue - Backend sync with coalescing for the undo/redo system.
 *
 * Per edit-undo-redo spec:
 * - Decouples UI responsiveness from backend persistence
 * - All backend mutations flow through a single queue
 * - Ensures ordering and coalesces redundant operations
 * - Operations execute serially (one at a time) for ordering guarantees
 * - Backend payloads are derived at execution time, not enqueue time
 *
 * Per edit-persistence spec (realigned):
 * - OpenLayers Feature + geometry is the source of truth during editing
 * - SyncQueue derives backend payload from OpenLayers at execution time (not from Zustand)
 */

import type { Feature } from 'ol'
import type { Geometry } from 'ol/geom'
import type VectorSource from 'ol/source/Vector'
import type { SyncQueue as SyncQueueInterface, UndoStore } from './types'
import { editFeatureFromOlFeature } from '@renderer/lib/edits/convert'
import type { EditFeature } from '@renderer/lib/edits/types'
import { HttpError } from '@renderer/lib/api/fetcher'
import { removeEdit, renameLayer, setLayerOrder, upsertEdit } from '@renderer/lib/api/generated'

/**
 * Types of operations that can be queued.
 */
type QueuedOpType = 'feature_sync' | 'remove' | 'layer_order' | 'rename'

/**
 * Queued operation with its data.
 */
interface QueuedOp {
  type: QueuedOpType
  featureId?: string
  name?: string // For rename operations
}

/**
 * Listener called when edit version changes after backend sync.
 */
export type EditVersionListener = (version: number) => void

/**
 * SyncQueue implementation with coalescing and serial execution.
 *
 * Coalescing rules:
 * - Per-feature state: Only the latest desired state matters
 * - Layer order: Multiple calls coalesce to one (read from store at execution time)
 * - Renames: Only the latest name per feature is sent
 *
 * Feature payloads are derived from current OpenLayers state at execution time,
 * ensuring the backend always receives the latest state even after coalescing.
 */
export class SyncQueue implements SyncQueueInterface {
  private queue: QueuedOp[] = []
  private isProcessing = false
  private store: UndoStore

  /** VectorSource for reading OL feature state at execution time */
  private vectorSource: VectorSource<Feature<Geometry>>

  /** Pending operations keyed by a unique identifier for coalescing */
  private pendingByKey: Map<string, QueuedOp> = new Map()

  /** Listener for edit version changes */
  private versionListener: EditVersionListener | null = null

  constructor(store: UndoStore, vectorSource: VectorSource<Feature<Geometry>>) {
    this.store = store
    this.vectorSource = vectorSource
  }

  /**
   * Update the vector source reference (e.g., when map reinitializes).
   */
  setVectorSource(vectorSource: VectorSource<Feature<Geometry>>): void {
    this.vectorSource = vectorSource
  }

  /**
   * Set listener for edit version changes.
   */
  setVersionListener(listener: EditVersionListener | null): void {
    this.versionListener = listener
  }

  /**
   * Enqueue an upsert for a feature.
   * If a sync for this feature is already pending, it will be coalesced.
   */
  enqueueFeatureSync(featureId: string): void {
    const key = `feature:${featureId}`
    const existing = this.pendingByKey.get(key)

    // Check if there's a pending remove - if so, replace with sync
    const removeKey = `remove:${featureId}`
    if (this.pendingByKey.has(removeKey)) {
      this.pendingByKey.delete(removeKey)
      this.queue = this.queue.filter((op) => !(op.type === 'remove' && op.featureId === featureId))
    }

    if (existing) {
      // Already pending - no need to add again (will use latest state at execution)
      return
    }

    const op: QueuedOp = { type: 'feature_sync', featureId }
    this.pendingByKey.set(key, op)
    this.queue.push(op)
    this.scheduleProcessing()
  }

  /**
   * Enqueue a remove operation for a feature.
   * If a sync for this feature is pending, replace it with remove.
   */
  enqueueRemove(featureId: string): void {
    const syncKey = `feature:${featureId}`
    const removeKey = `remove:${featureId}`

    // Remove any pending sync for this feature
    if (this.pendingByKey.has(syncKey)) {
      this.pendingByKey.delete(syncKey)
      this.queue = this.queue.filter(
        (op) => !(op.type === 'feature_sync' && op.featureId === featureId)
      )
    }

    // Check if remove is already pending
    if (this.pendingByKey.has(removeKey)) {
      return
    }

    const op: QueuedOp = { type: 'remove', featureId }
    this.pendingByKey.set(removeKey, op)
    this.queue.push(op)
    this.scheduleProcessing()
  }

  /**
   * Enqueue a layer order update.
   * Multiple calls coalesce to one - order is read from store at execution.
   */
  enqueueLayerOrder(): void {
    const key = 'layer_order'
    if (this.pendingByKey.has(key)) {
      // Already pending - will use latest order at execution
      return
    }

    const op: QueuedOp = { type: 'layer_order' }
    this.pendingByKey.set(key, op)
    this.queue.push(op)
    this.scheduleProcessing()
  }

  /**
   * Enqueue a rename operation.
   * Multiple renames for the same feature coalesce to the latest name.
   */
  enqueueRename(featureId: string, name: string): void {
    const key = `rename:${featureId}`
    const existing = this.pendingByKey.get(key)

    if (existing) {
      // Update to latest name
      existing.name = name
      return
    }

    const op: QueuedOp = { type: 'rename', featureId, name }
    this.pendingByKey.set(key, op)
    this.queue.push(op)
    this.scheduleProcessing()
  }

  /**
   * Process all pending operations immediately.
   * Used in tests to ensure sync completes before assertions.
   */
  async flush(): Promise<void> {
    while (this.queue.length > 0) {
      await this.processNext()
    }
  }

  /**
   * Cancel all pending operations.
   * Called on project close.
   */
  clear(): void {
    this.queue = []
    this.pendingByKey.clear()
    this.isProcessing = false
  }

  /**
   * Check if there are pending operations.
   */
  get hasPending(): boolean {
    return this.queue.length > 0
  }

  /**
   * Number of pending operations.
   */
  get pendingCount(): number {
    return this.queue.length
  }

  private scheduleProcessing(): void {
    if (this.isProcessing) {
      return
    }
    // Use microtask to batch rapid enqueues
    queueMicrotask(() => {
      void this.processQueue()
    })
  }

  private async processQueue(): Promise<void> {
    if (this.isProcessing) {
      return
    }

    this.isProcessing = true
    try {
      while (this.queue.length > 0) {
        await this.processNext()
      }
    } finally {
      this.isProcessing = false
    }
  }

  private async processNext(): Promise<void> {
    const op = this.queue.shift()
    if (!op) {
      return
    }

    // Remove from pending map
    const key = this.getKey(op)
    if (key) {
      this.pendingByKey.delete(key)
    }

    try {
      await this.executeOp(op)
    } catch (error) {
      // Per spec: log error, show non-blocking notification, continue
      console.error('[SyncQueue] Failed to execute operation:', op, error)
      // TODO: Add user notification system integration
    }
  }

  private getKey(op: QueuedOp): string | null {
    switch (op.type) {
      case 'feature_sync':
        return `feature:${op.featureId}`
      case 'remove':
        return `remove:${op.featureId}`
      case 'layer_order':
        return 'layer_order'
      case 'rename':
        return `rename:${op.featureId}`
      default:
        return null
    }
  }

  private async executeOp(op: QueuedOp): Promise<void> {
    switch (op.type) {
      case 'feature_sync':
        await this.executeFeatureSync(op.featureId!)
        break
      case 'remove':
        await this.executeRemove(op.featureId!)
        break
      case 'layer_order':
        await this.executeLayerOrder()
        break
      case 'rename':
        await this.executeRename(op.featureId!, op.name!)
        break
    }
  }

  private async executeFeatureSync(featureId: string): Promise<void> {
    // Get OL feature from vector source (source of truth per edit-persistence spec)
    const olFeature = this.vectorSource.getFeatureById(featureId)
    if (!olFeature) {
      console.warn('[SyncQueue] OL feature not found for sync:', featureId)
      return
    }

    // Derive EditFeature from OL feature at execution time
    // Per spec: "SyncQueue derives backend payload from OpenLayers at execution time"
    let editFeature: EditFeature
    try {
      editFeature = editFeatureFromOlFeature(olFeature)
    } catch (error) {
      console.error('[SyncQueue] Failed to serialize OL feature:', featureId, error)
      return
    }

    // Get layer name from store (UI-only state)
    const layerName = this.store.getLayerName(featureId)

    // Call backend
    const response = await upsertEdit(
      layerName ? { feature: editFeature, layerName } : { feature: editFeature }
    )
    if (response.status !== 200) {
      throw new Error(`Failed to sync feature (status ${response.status})`)
    }
    const snapshot = response.data
    this.updateEditVersion(snapshot.editVersion)
    console.log('[SyncQueue] Feature synced:', featureId, 'version:', snapshot.editVersion)
  }

  private async executeRemove(featureId: string): Promise<void> {
    try {
      const response = await removeEdit({ editId: featureId })
      if (response.status !== 200) {
        throw new Error(`Failed to remove feature (status ${response.status})`)
      }
      const snapshot = response.data
      this.updateEditVersion(snapshot.editVersion)
      console.log('[SyncQueue] Feature removed:', featureId, 'version:', snapshot.editVersion)
    } catch (error) {
      // Per spec: Treat 404 on remove as success (feature doesn't exist, which is desired)
      if (error instanceof HttpError && error.status === 404) {
        console.log('[SyncQueue] Feature already removed (404):', featureId)
        return
      }
      throw error
    }
  }

  private async executeLayerOrder(): Promise<void> {
    // Read current layer order from store at execution time
    // IMPORTANT: The UndoStore instance is a snapshot; only methods read live state.
    const layerIds = this.store.getLayerOrder()

    // Guard: Check if layer IDs are empty but vectorSource has features
    // This would cause the backend error "layer_ids cannot be empty when edits exist"
    const olFeatureCount = this.vectorSource.getFeatures().length
    if (layerIds.length === 0 && olFeatureCount > 0) {
      console.error(
        '[SyncQueue] Layer order sync skipped: store has no layers but vectorSource has',
        olFeatureCount,
        'features. This indicates a state mismatch.'
      )
      return
    }

    const response = await setLayerOrder({ layerIds })
    if (response.status !== 200) {
      throw new Error(`Failed to update layer order (status ${response.status})`)
    }
    const snapshot = response.data
    this.updateEditVersion(snapshot.editVersion)
    console.log('[SyncQueue] Layer order updated, version:', snapshot.editVersion)
  }

  private async executeRename(featureId: string, name: string): Promise<void> {
    const response = await renameLayer({ editId: featureId, name })
    if (response.status !== 200) {
      throw new Error(`Failed to rename layer (status ${response.status})`)
    }
    const snapshot = response.data
    this.updateEditVersion(snapshot.editVersion)
    console.log(
      '[SyncQueue] Layer renamed:',
      featureId,
      'to',
      name,
      'version:',
      snapshot.editVersion
    )
  }

  private updateEditVersion(version: number): void {
    this.store.setEditVersion(version)
    this.versionListener?.(version)
  }
}
