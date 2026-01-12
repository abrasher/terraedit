/**
 * Project store with undo/redo support via zundo.
 *
 * State is split into:
 * - Non-undoable: project metadata, UI state
 * - Undoable: edits and layer order (tracked by zundo)
 */

import { create, useStore } from 'zustand'
import { temporal } from 'zundo'
import type { EditFeature, ProjectLayer } from '@renderer/lib/edits/types'

// ===== State Types =====

// Hillshade parameters
export interface HillshadeParams {
  sunEl: number // Sun elevation (0-90°)
  sunAz: number // Sun azimuth (0-360°)
  vert: number // Vertical exaggeration (1-5×)
  ambient: number // Ambient light (0-0.6)
  [key: string]: number // Index signature for WebGL style variables
}

// Viewport elevation stats
export interface ViewportStats {
  min: number
  max: number
}

// Non-undoable state (project metadata, UI state)
interface NonUndoableState {
  // Active project metadata
  projectId: string | null
  projectName: string | null
  cogPath: string | null
  epsg: string | null

  // UI state
  hillshadeEnabled: boolean
  hillshadeParams: HillshadeParams
  viewportStats: ViewportStats | null
  lastExtent: [number, number, number, number] | null // [minX, minY, maxX, maxY]

  // Color ramp state
  colorRampLocked: boolean
  lockedElevationRange: [number, number] | null
  viewportElevationRange: [number, number] | null

  // Backend edit version for tile versioning
  editVersion: number | null
}

// Undoable state (edit data and layer order)
interface UndoableState {
  layers: ProjectLayer[] // Ordered list of layers
  editsById: Record<string, EditFeature> // Edit features keyed by id
}

// Combined store state
interface ProjectStoreState extends NonUndoableState, UndoableState {
  // Actions for non-undoable state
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
  setEditVersion: (editVersion: number) => void
  saveColorRampState: () => Promise<void>

  // Actions for undoable state
  upsertEdit: (feature: EditFeature, layerName?: string) => void
  removeEdit: (id: string) => void
  toggleEditEnabled: (id: string) => void
  setLayerOrder: (layerIds: string[]) => void
  clearAllEdits: () => void
}

// ===== Initial State =====

const initialNonUndoableState: NonUndoableState = {
  projectId: null,
  projectName: null,
  cogPath: null,
  epsg: null,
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
  editVersion: null,
}

const initialUndoableState: UndoableState = {
  layers: [],
  editsById: {},
}

// ===== Store Implementation =====

export const useProjectStore = create<ProjectStoreState>()(
  temporal(
    (set) => ({
      // Initial state
      ...initialNonUndoableState,
      ...initialUndoableState,

      // Non-undoable actions
      setProject: (projectId, name, cogPath, epsg, colorRampLocked = false, lockedElevationRange = null) =>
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
          ...initialNonUndoableState,
          ...initialUndoableState,
        }),

      setHillshadeEnabled: (enabled) => set({ hillshadeEnabled: enabled }),

      setHillshadeParams: (params) => set({ hillshadeParams: params }),

      setViewportStats: (stats) => set({ viewportStats: stats }),

      setLastExtent: (extent) => set({ lastExtent: extent }),

      setColorRampLocked: (locked) => {
        set({ colorRampLocked: locked })
        // Save to backend after state update
        setTimeout(() => {
          const state = useProjectStore.getState()
          state.saveColorRampState()
        }, 0)
      },

      setLockedElevationRange: (range) => {
        set({ lockedElevationRange: range })
        // Save to backend after state update
        setTimeout(() => {
          const state = useProjectStore.getState()
          state.saveColorRampState()
        }, 0)
      },

      setViewportElevationRange: (range) => set({ viewportElevationRange: range }),

      setEditVersion: (editVersion) => set({ editVersion }),

      saveColorRampState: async () => {
        const state = useProjectStore.getState()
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

      // Undoable actions
      upsertEdit: (feature, layerName) =>
        set((state) => {
          const editId = feature.properties.id
          if (!editId) {
            console.error('upsertEdit: feature missing id', feature)
            return state
          }

          const newEditsById = { ...state.editsById, [editId]: feature }

          // If this is a new edit, add a layer entry
          let newLayers = state.layers
          if (!state.editsById[editId]) {
            const defaultName =
              layerName ||
              `${feature.properties.type.charAt(0).toUpperCase() + feature.properties.type.slice(1)} ${state.layers.length + 1}`
            newLayers = [
              ...state.layers,
              { id: editId, type: feature.properties.type, name: defaultName },
            ]
          }

          return { editsById: newEditsById, layers: newLayers }
        }),

      removeEdit: (id) =>
        set((state) => {
          const newEditsById = { ...state.editsById }
          delete newEditsById[id]
          const newLayers = state.layers.filter((layer) => layer.id !== id)
          return { editsById: newEditsById, layers: newLayers }
        }),

      toggleEditEnabled: (id) =>
        set((state) => {
          const edit = state.editsById[id]
          if (!edit) return state

          const updatedEdit: EditFeature = {
            ...edit,
            properties: {
              ...edit.properties,
              enabled: !edit.properties.enabled,
            },
          }

          return {
            editsById: { ...state.editsById, [id]: updatedEdit },
          }
        }),

      setLayerOrder: (layerIds) =>
        set((state) => {
          // Validate that all IDs exist
          const validIds = layerIds.filter((id) => state.editsById[id])
          if (validIds.length !== layerIds.length) {
            console.error('setLayerOrder: some IDs not found', layerIds)
          }

          // Reconstruct layers array in new order
          const newLayers = validIds
            .map((id) => {
              const existing = state.layers.find((l) => l.id === id)
              if (existing) {
                return existing
              }

              // Fallback: create layer from edit (shouldn't happen)
              const edit = state.editsById[id]
              if (!edit) return null

              return {
                id,
                type: edit.properties.type,
                name: `${edit.properties.type} ${id.slice(0, 8)}`,
              }
            })
            .filter((layer): layer is ProjectLayer => layer !== null)

          return { layers: newLayers }
        }),

      clearAllEdits: () =>
        set({
          layers: [],
          editsById: {},
        }),
    }),
    {
      // Zundo configuration
      partialize: (state) => ({
        // Only track undoable fields
        layers: state.layers,
        editsById: state.editsById,
      }),
      limit: 100, // Keep last 100 states
    }
  )
)

// ===== Temporal Store Access =====

// Access to undo/redo actions (non-reactive)
export function useUndo() {
  return useProjectStore.temporal.getState().undo
}

export function useRedo() {
  return useProjectStore.temporal.getState().redo
}

// Reactive hooks to check if undo/redo is available
export function useCanUndo() {
  return useStore(useProjectStore.temporal, (state) => state.pastStates.length > 0)
}

export function useCanRedo() {
  return useStore(useProjectStore.temporal, (state) => state.futureStates.length > 0)
}

// Hook for undo with backend sync (for undo/redo operations)
export function useUndoWithSync() {
  const undo = useUndo()
  const canUndo = useCanUndo()

  return async () => {
    if (!canUndo) return
    undo()

    // Sync backend state after undo
    const { syncEditsToBackend } = await import('@renderer/lib/edits/sync')
    await syncEditsToBackend()
  }
}

// Hook for redo with backend sync (for undo/redo operations)
export function useRedoWithSync() {
  const redo = useRedo()
  const canRedo = useCanRedo()

  return async () => {
    if (!canRedo) return
    redo()

    // Sync backend state after redo
    const { syncEditsToBackend } = await import('@renderer/lib/edits/sync')
    await syncEditsToBackend()
  }
}
