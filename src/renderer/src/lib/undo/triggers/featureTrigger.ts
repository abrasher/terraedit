/**
 * Feature lifecycle triggers - Create and delete features with undo support.
 *
 * Per edit-undo-redo spec:
 * - React-level functions called by UI actions (not OL interactions)
 * - createFeature(): adds to OL + Zustand, pushes featureCreateOperation
 * - deleteFeature(): removes from OL + Zustand, pushes featureDeleteOperation
 *
 * Per edit-persistence spec (realigned):
 * - OL feature is the source of truth for geometry/properties
 * - Capture EditFeature snapshot from OL feature (not from Zustand)
 */

import type { Feature } from 'ol'
import type { Geometry } from 'ol/geom'
import type VectorSource from 'ol/source/Vector'
import type { EditFeature, EditType } from '@renderer/lib/edits/types'
import {
  isBermProperties,
  isChannelProperties,
  isRegionProperties,
} from '@renderer/lib/edits/types'

import type { UndoManager } from '../UndoManager'
import type { UndoStore } from '../types'
import { olFeatureToEditFeature, editFeatureFromOlFeature } from '@renderer/lib/edits/convert'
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
  /** The Zustand store (UI layer state only) */
  store: UndoStore & { layers: { id: string }[] }
}

/**
 * Create a new feature with undo support.
 *
 * 1. Converts OL feature to EditFeature (generates ID and defaults)
 * 2. Populates OL feature with all required properties
 * 3. Adds to Zustand store (UI layer state only)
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
    options.layerName ||
    `${type === 'berm' ? 'Berm' : type === 'region' ? 'Region' : 'Channel'} ${
      store.layers.length + 1
    }`

  // Set the OL feature ID for lookup
  olFeature.setId(featureId)

  // Copy ALL properties to OL feature (OL is now source of truth)
  olFeature.set('id', featureId)
  olFeature.set('type', editFeature.properties.type)
  olFeature.set('enabled', editFeature.properties.enabled)
  olFeature.set('createdAt', editFeature.properties.createdAt)

  // Copy type-specific properties
  if (isBermProperties(editFeature.properties)) {
    // Apply current defaults from store (for berms)
    const defaults = useProjectStore.getState().bermDefaults
    olFeature.set('elevations', editFeature.properties.elevations)
    olFeature.set('topWidth', defaults.topWidth)
    olFeature.set('leftSlope', defaults.leftSlope)
    olFeature.set('rightSlope', defaults.rightSlope)
  } else if (isChannelProperties(editFeature.properties)) {
    const defaults = useProjectStore.getState().channelDefaults
    if (!olFeature.get('mode')) {
      olFeature.set('mode', defaults.mode)
    }
    if (!olFeature.get('startCrossSection')) {
      olFeature.set('startCrossSection', editFeature.properties.startCrossSection)
    }
    if (!olFeature.get('endCrossSection')) {
      olFeature.set('endCrossSection', editFeature.properties.endCrossSection)
    }
  } else if (isRegionProperties(editFeature.properties)) {
    olFeature.set('mode', editFeature.properties.mode)
    olFeature.set('elevation', editFeature.properties.elevation)
    olFeature.set('blendDistance', editFeature.properties.blendDistance)
    olFeature.set('controlPoints', editFeature.properties.controlPoints ?? [])
  }

  // The feature is already in the vector source from the draw interaction
  // If not, add it
  if (!vectorSource.getFeatureById(featureId)) {
    vectorSource.addFeature(olFeature)
  }

  // Add to Zustand store (UI layer state only - OL owns geometry/properties)
  store.addLayer({
    id: featureId,
    type: editFeature.properties.type as EditType,
    name: layerName,
    enabled: editFeature.properties.enabled,
  })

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
  /** The Zustand store (UI layer state only) */
  store: UndoStore & { layers: { id: string; name: string }[] }
}

/**
 * Delete a feature with undo support.
 *
 * 1. Captures EditFeature snapshot from OL feature (source of truth)
 * 2. Captures layer name/position from store (UI state)
 * 3. Removes from OpenLayers
 * 4. Removes from Zustand store
 * 5. Records featureDeleteOperation for undo
 * 6. Syncs to backend
 */
export function deleteFeature(options: DeleteFeatureOptions): void {
  const { featureId, undoManager, vectorSource, store } = options

  // Get the OL feature
  const olFeature = vectorSource.getFeatureById(featureId)
  if (!olFeature) {
    console.warn('[FeatureTrigger] Feature not found for deletion:', featureId)
    return
  }

  // Capture EditFeature snapshot from OL feature (source of truth per spec)
  let editFeature: EditFeature
  try {
    editFeature = editFeatureFromOlFeature(olFeature)
  } catch (error) {
    console.warn('[FeatureTrigger] Failed to serialize OL feature for deletion:', featureId, error)
    return
  }

  // Capture layer info before deletion (from store - UI state)
  const layerName = store.getLayerName(featureId)
  const layerIndex = store.getLayerIndex(featureId)

  if (!layerName || layerIndex === -1) {
    console.warn('[FeatureTrigger] Layer info not found for deletion:', featureId)
    return
  }

  // Remove from OpenLayers
  vectorSource.removeFeature(olFeature)

  // Remove from Zustand store (UI layer state only)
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
  store: UndoStore & { layers: { id: string; name: string }[] }
) {
  return {
    createFeature: (olFeature: Feature<Geometry>, type: EditType, layerName?: string) =>
      createFeature({
        olFeature,
        type,
        ...(layerName ? { layerName } : {}),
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
    store,
  })
  return true
}
