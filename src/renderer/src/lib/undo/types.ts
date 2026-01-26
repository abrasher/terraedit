/**
 * Core types for the undo/redo system.
 *
 * Per edit-undo-redo spec:
 * - Unified undo stack covering geometry modifications, feature lifecycle, and layer operations
 * - Frontend-orchestrated with backend sync via SyncQueue
 * - Each UndoableOperation encapsulates state snapshots and undo/redo/sync logic
 */

import type { Feature } from 'ol'
import type { Geometry } from 'ol/geom'
import type VectorSource from 'ol/source/Vector'
import type { EditFeature, EditType } from '@renderer/lib/edits/types'

/**
 * Subset of ProjectStore methods needed by the undo system.
 * Avoids circular dependency by not importing the full store type.
 *
 * Per edit-persistence spec (realigned):
 * - OpenLayers Feature is the source of truth for geometry/properties
 * - Zustand only stores UI-only state: layer order, names, enabled state
 * - SyncQueue reads from OpenLayers at execution time, not from Zustand
 */
export interface UndoStore {
  // Layer management (UI state only)
  addLayer(layer: { id: string; type: EditType; name: string; enabled: boolean }): void
  removeLayer(id: string): void
  insertLayer(id: string, name: string, type: EditType, enabled: boolean, index: number): void
  setLayerOrder(layerIds: string[]): void
  renameLayer(id: string, name: string): void
  updateLayerEnabled(id: string, enabled: boolean): void
  getLayerName(id: string): string | undefined
  getLayerIndex(id: string): number
  getLayerType(id: string): EditType | undefined
  /** Current layer order as IDs (for backend sync) */
  getLayerOrder(): string[]

  // Edit version
  setEditVersion(version: number): void
}

/**
 * Context provided to undo/redo operations for state mutations.
 */
export interface UndoContext {
  /** OpenLayers feature source for map mutations */
  vectorSource: VectorSource<Feature<Geometry>>
  /** Zustand store for layer state mutations */
  store: UndoStore
}

/**
 * Interface for the sync queue that handles backend persistence.
 */
export interface SyncQueue {
  /** Enqueue an upsert for a feature (called after undo/redo and edit operations) */
  enqueueFeatureSync(featureId: string): void
  /** Enqueue a remove operation for a feature */
  enqueueRemove(featureId: string): void
  /** Enqueue a layer order update (reads from Zustand at execution time) */
  enqueueLayerOrder(): void
  /** Enqueue a rename operation */
  enqueueRename(featureId: string, name: string): void

  /** Process all pending operations (for testing) */
  flush(): Promise<void>
  /** Cancel all pending operations (called on project close) */
  clear(): void
}

/**
 * Base interface for all undoable operations.
 *
 * Each operation type implements this interface with its own state shape.
 * Operations are responsible for:
 * - Storing before/after state snapshots
 * - Applying undo (restore previous state)
 * - Applying redo (restore forward state)
 * - Enqueuing appropriate backend sync
 */
export interface UndoableOperation<TState = unknown> {
  /** Discriminator for type narrowing */
  readonly type: OperationType

  /** State snapshot captured when the operation was performed */
  readonly state: TState

  /** Apply undo: restore to before state. Called synchronously. */
  undo(ctx: UndoContext): void

  /** Apply redo: restore to after state. Called synchronously. */
  redo(ctx: UndoContext): void

  /** Enqueue backend sync after undo. Called after undo(). */
  syncUndo(queue: SyncQueue): void

  /** Enqueue backend sync after redo. Called after redo(). */
  syncRedo(queue: SyncQueue): void
}

/**
 * Discriminated union of operation types.
 */
export type OperationType =
  | 'geometry'
  | 'feature_create'
  | 'feature_delete'
  | 'reorder'
  | 'rename'
  | 'toggle_enabled'
  | 'property_change'

// ===== Operation State Types =====

/**
 * State for geometry modification operations.
 */
export interface GeometryState {
  featureId: string
  /** Cloned geometry before modification */
  before: Geometry
  /** Cloned geometry after modification */
  after: Geometry
}

/**
 * State for feature creation operations.
 */
export interface FeatureCreateState {
  /** Full EditFeature snapshot for restoration */
  feature: EditFeature
  /** Layer name assigned at creation */
  layerName: string
  /** Position in layer_order */
  insertIndex: number
}

/**
 * State for feature deletion operations.
 */
export interface FeatureDeleteState {
  /** Full EditFeature snapshot for restoration */
  feature: EditFeature
  /** Layer name before deletion */
  layerName: string
  /** Position before deletion */
  previousIndex: number
}

/**
 * State for layer reorder operations.
 */
export interface ReorderState {
  /** Layer order before reorder */
  before: string[]
  /** Layer order after reorder */
  after: string[]
}

/**
 * State for layer rename operations.
 */
export interface RenameState {
  featureId: string
  /** Name before rename */
  before: string
  /** Name after rename */
  after: string
}

/**
 * State for enable/disable toggle operations.
 */
export interface ToggleEnabledState {
  featureId: string
  /** Enabled state before toggle */
  before: boolean
  /** Enabled state after toggle */
  after: boolean
}

/**
 * State for property change operations (e.g., topWidth, slopes).
 * Stores the property key and before/after values.
 */
export interface PropertyChangeState {
  featureId: string
  /** Property key (e.g., 'topWidth', 'leftSlope') */
  property: string
  /** Value before change */
  before: unknown
  /** Value after change */
  after: unknown
}

/**
 * State for batch property change operations.
 * Stores multiple property keys and their before/after values.
 */
export interface BatchPropertyChangeState {
  featureId: string
  /** Map of property keys to their before/after values */
  changes: Record<string, { before: unknown; after: unknown }>
}

// ===== Events emitted by ModifyFeature interaction =====

/**
 * Event emitted when a modify operation starts.
 */
export interface ModifyStartEvent {
  feature: Feature<Geometry>
  /** Cloned geometry at the start of modification */
  geometry: Geometry
}

/**
 * Event emitted when a modify operation ends.
 */
export interface ModifyEndEvent {
  feature: Feature<Geometry>
  /** Cloned geometry captured at modifystart */
  beforeGeometry: Geometry
  /** Cloned geometry at the end of modification */
  afterGeometry: Geometry
}

// ===== Helper types =====

/**
 * EditFeature with guaranteed id property.
 */
export interface EditFeatureWithId extends EditFeature {
  properties: EditFeature['properties'] & { id: string }
}

/**
 * Layer info captured before deletion for undo.
 */
export interface LayerSnapshot {
  id: string
  type: EditType
  name: string
  enabled: boolean
  index: number
}
