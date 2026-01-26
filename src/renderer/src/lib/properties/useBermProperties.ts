/**
 * useBermProperties - Read berm properties from OL feature or defaults.
 *
 * Per edit-persistence spec:
 * - OL feature is the source of truth for geometry/properties during editing
 * - Zustand stores UI-only state (bermDefaults for new features)
 *
 * This hook reads synchronously from OL. For reactivity when properties
 * change externally (e.g., undo), components can subscribe to undo changes
 * or use a refresh key.
 */

import { useCallback, useSyncExternalStore } from 'react'
import { useProjectStore, type BermDefaults } from '@renderer/stores/project'
import { getUndoManager, subscribeToChanges } from '@renderer/lib/undo'

export interface BermPropertiesValues {
  topWidth: number
  leftSlope: number
  rightSlope: number
  elevations: number[] | null
}

/**
 * Read berm properties from OL feature (if featureId provided) or defaults.
 *
 * @param featureId - Feature ID to read from, or null for defaults
 * @returns Current berm property values
 */
export function useBermProperties(featureId: string | null): BermPropertiesValues {
  const defaults = useProjectStore((s) => s.bermDefaults)

  // Subscribe to undo manager changes to trigger re-render on undo/redo
  const getSnapshot = useCallback(() => {
    if (!featureId) {
      return { ...defaults, elevations: null }
    }

    const undoManager = getUndoManager()
    const vectorSource = undoManager?.getContext().vectorSource
    const feature = vectorSource?.getFeatureById(featureId)

    if (!feature) {
      return { ...defaults, elevations: null }
    }

    return {
      topWidth: (feature.get('topWidth') as number) ?? defaults.topWidth,
      leftSlope: (feature.get('leftSlope') as number) ?? defaults.leftSlope,
      rightSlope: (feature.get('rightSlope') as number) ?? defaults.rightSlope,
      elevations: (feature.get('elevations') as number[]) ?? null,
    }
  }, [featureId, defaults])

  // Use subscribeToChanges to get notified when undo/redo happens
  const subscribe = useCallback((callback: () => void) => {
    return subscribeToChanges(callback)
  }, [])

  // Create a stable snapshot key that changes when properties change
  const snapshotKey = useSyncExternalStore(
    subscribe,
    () => {
      const values = getSnapshot()
      // Create a key that changes when any value changes
      return JSON.stringify(values)
    },
    () => JSON.stringify(getSnapshot())
  )

  // Parse the snapshot key back into values
  return JSON.parse(snapshotKey) as BermPropertiesValues
}

/**
 * Format elevation values for display.
 */
export function formatElevations(elevations: number[] | null): string {
  if (!elevations || elevations.length === 0) {
    return 'Not sampled'
  }

  if (elevations.length === 1) {
    return `${elevations[0]?.toFixed(1) ?? '?'}m`
  }

  const start = elevations[0]
  const end = elevations.at(-1)

  if (start === undefined || end === undefined) {
    return 'Not sampled'
  }

  return `Start: ${start.toFixed(1)}m  End: ${end.toFixed(1)}m`
}

/**
 * Get the current defaults values for use outside of React components.
 */
export function getBermDefaults(): BermDefaults {
  return useProjectStore.getState().bermDefaults
}
