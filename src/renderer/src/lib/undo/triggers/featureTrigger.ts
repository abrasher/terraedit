/**
 * Feature lifecycle triggers - Create and delete features with undo support.
 *
 * Per edit-undo-redo spec:
 * - React-level functions called by UI actions (not OL interactions)
 * - createFeature(): adds to OL + Zustand, pushes featureCreateOperation
 * - deleteFeature(): removes from OL + Zustand, pushes featureDeleteOperation
 */

import type { Feature } from 'ol'
import type { Geometry } from 'ol/geom'
import type VectorSource from 'ol/source/Vector'
import type { EditFeature, EditType } from '@renderer/lib/edits/types'
import type { UndoManager } from '../UndoManager'
import type { UndoStore } from '../types'
import { olFeatureToEditFeature } from '@renderer/lib/edits/convert'
import { featureCreateOperation } from '../operations/featureCreate'
import { featureDeleteOperation } from '../operations/featureDelete'

/**
 * Options for createFeature.
 */
export interface CreateFeatureOptions {
  /** The OpenLayers feature (from draw interaction) */
  olFeature: Feature<Geometry>
  /** The edit type */
  type: EditType
  /** Optional custom layer name (defaults to "Berm N" or "Region N") */
  layerName?: string
  /** The UndoManager instance */
  undoManager: UndoManager
  /** The vector source */
  vectorSource: VectorSource<Feature<Geometry>>
  /** The Zustand store */
  store: UndoStore & { layers: { id: string }[] }
}

/**
 * Create a new feature with undo support.
 *
 * 1. Converts OL feature to EditFeature
 * 2. Adds to OpenLayers vector source
 * 3. Adds to Zustand store
 * 4. Records featureCreateOperation for undo
 * 5. Syncs to backend
 *
 * @returns The created EditFeature
 */
export function createFeature(options: CreateFeatureOptions): EditFeature {
  const { olFeature, type, undoManager, vectorSource, store } = options

  // Convert OL feature to EditFeature with generated ID and defaults
  const editFeature = olFeatureToEditFeature(olFeature, type)
  const featureId = editFeature.properties.id!

  // Generate default layer name
  const layerName =
    options.layerName || `${type === 'berm' ? 'Berm' : 'Region'} ${store.layers.length + 1}`

  // Set the ID on the OL feature for future reference
  olFeature.setId(featureId)

  // Copy all properties to OL feature
  olFeature.set('id', featureId)
  olFeature.set('type', editFeature.properties.type)
  olFeature.set('enabled', editFeature.properties.enabled)
  olFeature.set('created_at', editFeature.properties.created_at)

  // The feature is already in the vector source from the draw interaction
  // If not, add it
  if (!vectorSource.getFeatureById(featureId)) {
    vectorSource.addFeature(olFeature)
  }

  // Add to Zustand store
  store.upsertEdit(editFeature, layerName)

  // Get the insert index (the feature was just added at the end)
  const insertIndex = store.layers.length - 1

  // Record operation for undo
  const op = featureCreateOperation({
    feature: editFeature,
    layerName,
    insertIndex,
  })
  undoManager.push(op)

  // Sync to backend
  const syncQueue = undoManager.getSyncQueue()
  syncQueue.enqueueFeatureSync(featureId)
  syncQueue.enqueueLayerOrder()

  return editFeature
}

/**
 * Options for deleteFeature.
 */
export interface DeleteFeatureOptions {
  /** The feature ID to delete */
  featureId: string
  /** The UndoManager instance */
  undoManager: UndoManager
  /** The vector source */
  vectorSource: VectorSource<Feature<Geometry>>
  /** The Zustand store */
  store: UndoStore & {
    layers: { id: string; name: string }[]
    editsById: Record<string, EditFeature>
  }
}

/**
 * Delete a feature with undo support.
 *
 * 1. Captures state for undo (EditFeature snapshot, layer name, position)
 * 2. Removes from OpenLayers
 * 3. Removes from Zustand store
 * 4. Records featureDeleteOperation for undo
 * 5. Syncs to backend
 */
export function deleteFeature(options: DeleteFeatureOptions): void {
  const { featureId, undoManager, vectorSource, store } = options

  // Get the OL feature
  const olFeature = vectorSource.getFeatureById(featureId) as Feature<Geometry> | null
  if (!olFeature) {
    console.warn('[FeatureTrigger] Feature not found for deletion:', featureId)
    return
  }

  // Get the EditFeature snapshot from store
  const editFeature = store.getEditById(featureId)
  if (!editFeature) {
    console.warn('[FeatureTrigger] Edit not found in store for deletion:', featureId)
    return
  }

  // Capture layer info before deletion
  const layerName = store.getLayerName(featureId)
  const layerIndex = store.getLayerIndex(featureId)

  if (!layerName || layerIndex === -1) {
    console.warn('[FeatureTrigger] Layer info not found for deletion:', featureId)
    return
  }

  // Remove from OpenLayers
  vectorSource.removeFeature(olFeature)

  // Remove from Zustand store
  store.removeLayer(featureId)

  // Record operation for undo
  const op = featureDeleteOperation({
    feature: editFeature,
    layerName,
    previousIndex: layerIndex,
  })
  undoManager.push(op)

  // Sync to backend
  undoManager.getSyncQueue().enqueueRemove(featureId)
}

/**
 * Create a feature trigger facade for use with the undo system.
 *
 * Provides a cleaner API by binding the common dependencies.
 */
export function createFeatureTrigger(
  undoManager: UndoManager,
  vectorSource: VectorSource<Feature<Geometry>>,
  store: UndoStore & {
    layers: { id: string; name: string }[]
    editsById: Record<string, EditFeature>
  }
) {
  return {
    createFeature: (olFeature: Feature<Geometry>, type: EditType, layerName?: string) =>
      createFeature({
        olFeature,
        type,
        layerName,
        undoManager,
        vectorSource,
        store,
      }),

    deleteFeature: (featureId: string) =>
      deleteFeature({
        featureId,
        undoManager,
        vectorSource,
        store,
      }),
  }
}

// ============================================================================
// Registry-based convenience functions
// ============================================================================

import { getUndoManager } from '../undoManagerRegistry'
import { useProjectStore } from '@renderer/stores/project'

/**
 * Delete a feature using the global UndoManager from registry.
 * For use in components without direct UndoManager access.
 */
export function deleteFeatureFromRegistry(featureId: string): boolean {
  const undoManager = getUndoManager()
  if (!undoManager) {
    console.warn('[FeatureTrigger] No UndoManager registered')
    return false
  }

  const store = useProjectStore.getState()
  const ctx = undoManager.getContext()
  if (!ctx?.vectorSource) {
    console.warn('[FeatureTrigger] No vectorSource in UndoManager context')
    return false
  }

  deleteFeature({
    featureId,
    undoManager,
    vectorSource: ctx.vectorSource,
    store: store as DeleteFeatureOptions['store'],
  })
  return true
}
