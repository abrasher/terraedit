import { useCallback, useSyncExternalStore } from 'react'
import { useProjectStore } from '@renderer/stores/project'
import { getUndoManager, subscribeToChanges } from '@renderer/lib/undo'
import type { ChannelMode, CrossSection } from '@renderer/lib/edits/types'
import { DEFAULT_CHANNEL_PROPERTIES } from '@renderer/lib/edits/types'

export interface ChannelPropertiesValues {
  mode: ChannelMode
  startCrossSection: CrossSection
  endCrossSection: CrossSection
  startTerrainCrossSection: CrossSection | null
  endTerrainCrossSection: CrossSection | null
}

export function useChannelProperties(featureId: string | null): ChannelPropertiesValues {
  const defaults = useProjectStore((s) => s.channelDefaults)

  const getSnapshot = useCallback(() => {
    const baseStart = DEFAULT_CHANNEL_PROPERTIES.startCrossSection
    const baseEnd = DEFAULT_CHANNEL_PROPERTIES.endCrossSection

    if (!featureId) {
      return {
        mode: defaults.mode,
        startCrossSection: baseStart,
        endCrossSection: baseEnd,
        startTerrainCrossSection: null,
        endTerrainCrossSection: null,
      }
    }

    const undoManager = getUndoManager()
    const vectorSource = undoManager?.getContext().vectorSource
    const feature = vectorSource?.getFeatureById(featureId)

    if (!feature) {
      return {
        mode: defaults.mode,
        startCrossSection: baseStart,
        endCrossSection: baseEnd,
        startTerrainCrossSection: null,
        endTerrainCrossSection: null,
      }
    }

    return {
      mode: (feature.get('mode') as ChannelMode) ?? defaults.mode,
      startCrossSection: (feature.get('startCrossSection') as CrossSection) ?? baseStart,
      endCrossSection: (feature.get('endCrossSection') as CrossSection) ?? baseEnd,
      startTerrainCrossSection: (feature.get('startTerrainCrossSection') as CrossSection) ?? null,
      endTerrainCrossSection: (feature.get('endTerrainCrossSection') as CrossSection) ?? null,
    }
  }, [defaults.mode, featureId])

  const subscribe = useCallback((callback: () => void) => {
    return subscribeToChanges(callback)
  }, [])

  const snapshotKey = useSyncExternalStore(
    subscribe,
    () => JSON.stringify(getSnapshot()),
    () => JSON.stringify(getSnapshot())
  )

  return JSON.parse(snapshotKey) as ChannelPropertiesValues
}
