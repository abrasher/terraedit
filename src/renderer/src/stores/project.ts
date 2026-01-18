/**
 * Project store per the edit-persistence spec.
 *
 * State is split into:
 * - Non-undoable: project metadata, UI state, edit_version
 * - UI layer state: layer order, layer names, enabled (managed separately from OpenLayers)
 *
 * Per spec (realigned):
 * - OpenLayers Feature + geometry is the source of truth during editing
 * - Zustand stores UI-only layer state (order, name, enabled), NOT full EditFeature geometry/properties
 * - SyncQueue derives backend payload from OpenLayers at execution time (not from Zustand)
 * - Undo/redo is at OpenLayers level (not Zustand)
 */

import { create } from 'zustand'
import type { EditType } from '@renderer/lib/edits/types'

// ===== State Types =====

// Hillshade parameters
export interface HillshadeParams {
  sunEl: number // Sun elevation (0-90)
  sunAz: number // Sun azimuth (0-360)
  vert: number // Vertical exaggeration (1-5)
  ambient: number // Ambient light (0-0.6)
  [key: string]: number // Index signature for WebGL style variables
}

// Viewport elevation stats
export interface ViewportStats {
  min: number
  max: number
}

// Layer representation for UI (does NOT include geometry/properties)
export interface UILayer {
  id: string // Matches EditFeature.properties.id
  type: EditType // 'berm' | 'region'
  name: string // Display name
  enabled: boolean // Whether the edit is applied during tile rendering
}

// Project store state
interface ProjectStoreState {
  // Active project metadata
  projectId: string | null
  projectName: string | null
  cogPath: string | null
  epsg: string | null

  // Edit version for tile cache busting
  editVersion: number

  // UI layer state (order matters)
  // Per spec: Zustand stores UI-only layer state (order, name, enabled)
  // NOT full EditFeature geometry/properties - those are in OpenLayers
  layers: UILayer[]

  // UI state
  hillshadeEnabled: boolean
  hillshadeParams: HillshadeParams
  viewportStats: ViewportStats | null
  lastExtent: [number, number, number, number] | null

  // Color ramp state
  colorRampLocked: boolean
  lockedElevationRange: [number, number] | null
  viewportElevationRange: [number, number] | null

  // Actions
  setProject: (
    projectId: string,
    name: string,
    cogPath: string,
    epsg: string,
    colorRampLocked?: boolean,
    lockedElevationRange?: [number, number] | null
  ) => void
  clearProject: () => void
  setHillshadeEnabled: (enabled: boolean) => void
  setHillshadeParams: (params: HillshadeParams) => void
  setViewportStats: (stats: ViewportStats | null) => void
  setLastExtent: (extent: [number, number, number, number]) => void
  setColorRampLocked: (locked: boolean) => void
  setLockedElevationRange: (range: [number, number] | null) => void
  setViewportElevationRange: (range: [number, number] | null) => void
  saveColorRampState: () => Promise<void>

  // Edit version management
  setEditVersion: (version: number) => void

  // Layer management (UI state only - geometry is in OpenLayers)
  setLayersFromSnapshot: (layers: UILayer[], editVersion: number) => void
  addLayer: (layer: UILayer) => void
  removeLayer: (id: string) => void
  insertLayer: (id: string, name: string, type: EditType, enabled: boolean, index: number) => void
  updateLayerEnabled: (id: string, enabled: boolean) => void
  updateLayerName: (id: string, name: string) => void
  renameLayer: (id: string, name: string) => void
  setLayerOrder: (layerIds: string[]) => void
  clearAllLayers: () => void
  getLayerName: (id: string) => string | undefined
  getLayerIndex: (id: string) => number
  getLayerType: (id: string) => EditType | undefined
  getLayerOrder: () => string[]

  // Snapshot management (for project open)
  applyEditsSnapshot: (
    layerOrder: string[],
    layerNames: Record<string, string>,
    layerTypes: Record<string, EditType>,
    layerEnabled: Record<string, boolean>,
    editVersion: number
  ) => void
}

// ===== Initial State =====

const initialState: Omit<
  ProjectStoreState,
  | 'setProject'
  | 'clearProject'
  | 'setHillshadeEnabled'
  | 'setHillshadeParams'
  | 'setViewportStats'
  | 'setLastExtent'
  | 'setColorRampLocked'
  | 'setLockedElevationRange'
  | 'setViewportElevationRange'
  | 'saveColorRampState'
  | 'setEditVersion'
  | 'setLayersFromSnapshot'
  | 'addLayer'
  | 'removeLayer'
  | 'insertLayer'
  | 'updateLayerEnabled'
  | 'updateLayerName'
  | 'renameLayer'
  | 'setLayerOrder'
  | 'clearAllLayers'
  | 'getLayerName'
  | 'getLayerIndex'
  | 'getLayerType'
  | 'getLayerOrder'
  | 'applyEditsSnapshot'
> = {
  projectId: null,
  projectName: null,
  cogPath: null,
  epsg: null,
  editVersion: 0,
  layers: [],
  hillshadeEnabled: false,
  hillshadeParams: {
    sunEl: 45,
    sunAz: 315,
    vert: 1,
    ambient: 0.25,
  },
  viewportStats: null,
  lastExtent: null,
  colorRampLocked: false,
  lockedElevationRange: null,
  viewportElevationRange: null,
}

// ===== Store Implementation =====

export const useProjectStore = create<ProjectStoreState>()((set, get) => ({
  // Initial state
  ...initialState,

  // Project management
  setProject: (
    projectId,
    name,
    cogPath,
    epsg,
    colorRampLocked = false,
    lockedElevationRange = null
  ) =>
    set({
      projectId,
      projectName: name,
      cogPath,
      epsg,
      colorRampLocked,
      lockedElevationRange,
    }),

  clearProject: () =>
    set({
      ...initialState,
    }),

  // UI state
  setHillshadeEnabled: (enabled) => set({ hillshadeEnabled: enabled }),
  setHillshadeParams: (params) => set({ hillshadeParams: params }),
  setViewportStats: (stats) => set({ viewportStats: stats }),
  setLastExtent: (extent) => set({ lastExtent: extent }),

  setColorRampLocked: (locked) => {
    set({ colorRampLocked: locked })
    // Save to backend after state update
    setTimeout(() => {
      get().saveColorRampState()
    }, 0)
  },

  setLockedElevationRange: (range) => {
    set({ lockedElevationRange: range })
    // Save to backend after state update
    setTimeout(() => {
      get().saveColorRampState()
    }, 0)
  },

  setViewportElevationRange: (range) => set({ viewportElevationRange: range }),

  saveColorRampState: async () => {
    const state = get()
    if (!state.projectId) return

    try {
      const { updateProject } = await import('@renderer/lib/projects/api')
      await updateProject({
        projectId: state.projectId,
        colorRampLocked: state.colorRampLocked,
        lockedElevationRange: state.lockedElevationRange,
      })
    } catch (error) {
      console.error('Failed to save color ramp state:', error)
    }
  },

  // Edit version for tile cache busting
  setEditVersion: (version) => set({ editVersion: version }),

  // Layer management
  setLayersFromSnapshot: (layers, editVersion) =>
    set({
      layers,
      editVersion,
    }),

  addLayer: (layer) =>
    set((state) => ({
      layers: [...state.layers, layer],
    })),

  removeLayer: (id) =>
    set((state) => ({
      layers: state.layers.filter((l) => l.id !== id),
    })),

  insertLayer: (id, name, type, enabled, index) =>
    set((state) => {
      const newLayer: UILayer = {
        id,
        type,
        name,
        enabled,
      }

      // Insert at specified index (clamped to valid range)
      const clampedIndex = Math.max(0, Math.min(index, state.layers.length))
      const newLayers = [...state.layers]
      newLayers.splice(clampedIndex, 0, newLayer)

      return { layers: newLayers }
    }),

  updateLayerEnabled: (id, enabled) =>
    set((state) => ({
      layers: state.layers.map((l) => (l.id === id ? { ...l, enabled } : l)),
    })),

  updateLayerName: (id, name) =>
    set((state) => ({
      layers: state.layers.map((l) => (l.id === id ? { ...l, name } : l)),
    })),

  // Alias for updateLayerName (used by undo system)
  renameLayer: (id, name) =>
    set((state) => ({
      layers: state.layers.map((l) => (l.id === id ? { ...l, name } : l)),
    })),

  setLayerOrder: (layerIds) =>
    set((state) => {
      const layerMap = new Map(state.layers.map((l) => [l.id, l]))

      // Check for missing IDs - this indicates a state mismatch
      const missingIds = layerIds.filter((id) => !layerMap.has(id))
      if (missingIds.length > 0) {
        console.error(
          '[setLayerOrder] Layer IDs not found in current state:',
          missingIds,
          'Current layers:',
          state.layers.map((l) => l.id)
        )
      }

      // Check for IDs in current state but not in new order
      const currentIds = new Set(state.layers.map((l) => l.id))
      const orderIds = new Set(layerIds)
      const droppedIds = [...currentIds].filter((id) => !orderIds.has(id))
      if (droppedIds.length > 0) {
        console.warn(
          '[setLayerOrder] Layer IDs will be dropped from order:',
          droppedIds,
          'This may indicate a state mismatch.'
        )
      }

      const newLayers = layerIds
        .map((id) => layerMap.get(id))
        .filter((l): l is UILayer => l !== undefined)
      return { layers: newLayers }
    }),

  clearAllLayers: () => set({ layers: [], editVersion: 0 }),

  getLayerName: (id) => {
    const layer = get().layers.find((l) => l.id === id)
    return layer?.name
  },

  getLayerIndex: (id) => {
    const index = get().layers.findIndex((l) => l.id === id)
    return index
  },

  getLayerType: (id) => {
    const layer = get().layers.find((l) => l.id === id)
    return layer?.type
  },

  getLayerOrder: () => {
    return get().layers.map((l) => l.id)
  },

  // Snapshot management - for project open, populates UI layer state
  applyEditsSnapshot: (layerOrder, layerNames, layerTypes, layerEnabled, editVersion) =>
    set(() => {
      // Build layers from layerOrder and provided metadata
      const layers: UILayer[] = layerOrder.map((id) => ({
        id,
        type: layerTypes[id] ?? 'berm', // Default to berm if unknown
        name: layerNames[id] || `Edit ${id.slice(0, 8)}`,
        enabled: layerEnabled[id] ?? true,
      }))

      return { layers, editVersion }
    }),
}))

// ===== Selectors =====

/** Get layer IDs in order */
export function useLayerOrder() {
  return useProjectStore((state) => state.layers.map((l) => l.id))
}

/** Get enabled layer IDs */
export function useEnabledLayerIds() {
  return useProjectStore((state) => state.layers.filter((l) => l.enabled).map((l) => l.id))
}

/** Get layer by ID */
export function useLayer(id: string) {
  return useProjectStore((state) => state.layers.find((l) => l.id === id))
}

// ===== Legacy Exports for Backward Compatibility =====

// These are deprecated - use the new layer management functions instead
export type { UILayer as ProjectLayer }

/**
 * @deprecated Undo/redo is now at OpenLayers level, not Zustand.
 * Use the UndoRedo interaction instead.
 */
export function useUndo() {
  console.warn('useUndo is deprecated. Use UndoRedo interaction instead.')
  return () => {}
}

/**
 * @deprecated Undo/redo is now at OpenLayers level, not Zustand.
 * Use the UndoRedo interaction instead.
 */
export function useRedo() {
  console.warn('useRedo is deprecated. Use UndoRedo interaction instead.')
  return () => {}
}

/**
 * @deprecated Undo/redo is now at OpenLayers level, not Zustand.
 * Use the UndoRedo interaction instead.
 */
export function useCanUndo() {
  console.warn('useCanUndo is deprecated. Use UndoRedo interaction instead.')
  return false
}

/**
 * @deprecated Undo/redo is now at OpenLayers level, not Zustand.
 * Use the UndoRedo interaction instead.
 */
export function useCanRedo() {
  console.warn('useCanRedo is deprecated. Use UndoRedo interaction instead.')
  return false
}

/**
 * @deprecated Undo/redo is now at OpenLayers level, not Zustand.
 * Use the UndoRedo interaction instead.
 */
export function useUndoWithSync() {
  console.warn('useUndoWithSync is deprecated. Use UndoRedo interaction instead.')
  return async () => {}
}

/**
 * @deprecated Undo/redo is now at OpenLayers level, not Zustand.
 * Use the UndoRedo interaction instead.
 */
export function useRedoWithSync() {
  console.warn('useRedoWithSync is deprecated. Use UndoRedo interaction instead.')
  return async () => {}
}
