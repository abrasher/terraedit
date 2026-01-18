/**
 * SyncQueue - Backend sync with coalescing for the undo/redo system.
 *
 * Per edit-undo-redo spec:
 * - Decouples UI responsiveness from backend persistence
 * - All backend mutations flow through a single queue
 * - Ensures ordering and coalesces redundant operations
 * - Operations execute serially (one at a time) for ordering guarantees
 * - Backend payloads are derived at execution time, not enqueue time
 */

import type { Feature } from 'ol'
import type { Geometry } from 'ol/geom'
import type VectorSource from 'ol/source/Vector'
import type { SyncQueue as SyncQueueInterface, UndoStore } from './types'

// Note: vectorSource is kept in constructor for API compatibility but not used
// EditFeature payloads are now derived from the Zustand store at execution time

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

  /** Pending operations keyed by a unique identifier for coalescing */
  private pendingByKey: Map<string, QueuedOp> = new Map()

  /** Listener for edit version changes */
  private versionListener: EditVersionListener | null = null

  constructor(store: UndoStore, _vectorSource: VectorSource<Feature<Geometry>>) {
    this.store = store
    // vectorSource kept for API compatibility but no longer used
    // EditFeature payloads are derived from store at execution time
  }

  /**
   * Update the vector source reference (e.g., when map reinitializes).
   * @deprecated No longer used - payloads derived from store
   */
  setVectorSource(_vectorSource: VectorSource<Feature<Geometry>>): void {
    // No-op: kept for API compatibility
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
    queueMicrotask(() => this.processQueue())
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
    // Get stored edit from Zustand store (source of truth)
    const storedEdit = this.store.getEditById(featureId)
    if (!storedEdit) {
      console.warn('[SyncQueue] Edit not found in store for sync:', featureId)
      return
    }

    // The storedEdit already contains the full EditFeature with geometry
    // Per spec: "Backend payloads are derived at execution time"
    // The store is updated synchronously when edits happen, so this is the latest state

    // Get layer name for new features
    const layerName = this.store.getLayerName(featureId)

    // Call backend
    const snapshot = await window.api.upsertEdit(storedEdit, layerName)
    this.updateEditVersion(snapshot.edit_version)
    console.log('[SyncQueue] Feature synced:', featureId, 'version:', snapshot.edit_version)
  }

  private async executeRemove(featureId: string): Promise<void> {
    try {
      const snapshot = await window.api.removeEdit(featureId)
      this.updateEditVersion(snapshot.edit_version)
      console.log('[SyncQueue] Feature removed:', featureId, 'version:', snapshot.edit_version)
    } catch (error) {
      // Per spec: Treat 404 on remove as success (feature doesn't exist, which is desired)
      if (error instanceof Error && error.message.includes('404')) {
        console.log('[SyncQueue] Feature already removed (404):', featureId)
        return
      }
      throw error
    }
  }

  private async executeLayerOrder(): Promise<void> {
    // Read current layer order from store at execution time
    // This ensures we send the latest order even after feature adds/removes
    const layers = (this.store as unknown as { layers: { id: string }[] }).layers
    const layerIds = layers.map((l) => l.id)

    const snapshot = await window.api.setLayerOrder(layerIds)
    this.updateEditVersion(snapshot.edit_version)
    console.log('[SyncQueue] Layer order updated, version:', snapshot.edit_version)
  }

  private async executeRename(featureId: string, name: string): Promise<void> {
    const snapshot = await window.api.renameLayer(featureId, name)
    this.updateEditVersion(snapshot.edit_version)
    console.log(
      '[SyncQueue] Layer renamed:',
      featureId,
      'to',
      name,
      'version:',
      snapshot.edit_version
    )
  }

  private updateEditVersion(version: number): void {
    this.store.setEditVersion(version)
    this.versionListener?.(version)
  }
}
