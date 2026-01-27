/**
 * Undo/Redo System - Public exports
 *
 * Per edit-undo-redo spec:
 * - Unified undo stack covering geometry modifications, feature lifecycle, and layer operations
 * - Frontend-orchestrated with backend sync via SyncQueue
 * - Each UndoableOperation encapsulates state snapshots and undo/redo/sync logic
 *
 * Usage:
 * ```typescript
 * import { UndoManager, SyncQueue, createGeometryTriggerHandler } from '@renderer/lib/undo'
 *
 * // Initialize the undo system
 * const syncQueue = new SyncQueue(store, vectorSource)
 * const undoManager = new UndoManager({ vectorSource, store }, syncQueue)
 *
 * // Set up geometry trigger
 * const modifyFeature = new ModifyFeature({ source: vectorSource })
 * modifyFeature.onModifyEnd(createGeometryTriggerHandler(undoManager))
 *
 * // Undo/redo from menu
 * undoManager.undo()
 * undoManager.redo()
 * ```
 */

// Core classes
export { UndoManager, MAX_STACK_SIZE, type UndoChangeListener } from './UndoManager'
export { SyncQueue, type EditVersionListener } from './SyncQueue'

// Types
export type {
  UndoableOperation,
  UndoContext,
  UndoStore,
  SyncQueue as SyncQueueInterface,
  OperationType,
  GeometryState,
  FeatureCreateState,
  FeatureDeleteState,
  ReorderState,
  RenameState,
  ToggleEnabledState,
  PropertyChangeState,
  BatchPropertyChangeState,
  ModifyStartEvent,
  ModifyEndEvent,
  EditFeatureWithId,
  LayerSnapshot,
} from './types'

// Operations
export {
  geometryOperation,
  featureCreateOperation,
  featureDeleteOperation,
  reorderOperation,
  renameOperation,
  toggleEnabledOperation,
  propertyChangeOperation,
  batchPropertyChangeOperation,
} from './operations'

// Triggers
export {
  setupGeometryTrigger,
  createGeometryTriggerHandler,
  createFeature,
  deleteFeature,
  createFeatureTrigger,
  deleteFeatureFromRegistry,
  reorderLayers,
  renameLayer,
  toggleLayerEnabled,
  createLayerTrigger,
  reorderLayersFromRegistry,
  renameLayerFromRegistry,
  toggleLayerEnabledFromRegistry,
  setPropertyWithUndo,
  setPropertiesWithUndo,
  setPropertyFromRegistry,
  setPropertiesFromRegistry,
  setChannelCrossSection,
  setChannelMode,
  type CreateFeatureOptions,
  type DeleteFeatureOptions,
  type SetPropertyOptions,
  type SetPropertiesOptions,
} from './triggers'

// Registry (for global access from menu handlers)
export {
  registerUndoManager,
  unregisterUndoManager,
  performUndo,
  performRedo,
  canUndo,
  canRedo,
  subscribeToChanges,
  getUndoManager,
  clearUndoHistory,
} from './undoManagerRegistry'
