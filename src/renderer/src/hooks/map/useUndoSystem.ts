import { useEffect, useMemo, useState } from 'react'

import {
  UndoManager,
  SyncQueue,
  registerUndoManager,
  unregisterUndoManager,
} from '@renderer/lib/undo'
import { useProjectStore } from '@renderer/stores/project'
import { useMap } from '@renderer/contexts/MapContext'

export interface UseUndoSystemResult {
  undoManager: UndoManager
  syncQueue: SyncQueue
  canUndo: boolean
  canRedo: boolean
}

export function useUndoSystem(): UseUndoSystemResult {
  const { vectorSource } = useMap()

  // Pure construction - no side effects
  const { syncQueue, undoManager } = useMemo(() => {
    // NOTE: Zustand's `getState()` returns an object with stable action/getter methods.
    // This is not a "stale snapshot" problem; these methods read live state internally.
    const store = useProjectStore.getState()
    const queue = new SyncQueue(store, vectorSource)
    const manager = new UndoManager({ vectorSource, store }, queue)
    return { syncQueue: queue, undoManager: manager }
  }, [vectorSource])

  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)

  // Side effects: registration, subscription, cleanup
  useEffect(() => {
    registerUndoManager(undoManager)

    const unsubscribe = undoManager.subscribe(() => {
      setCanUndo(undoManager.canUndo)
      setCanRedo(undoManager.canRedo)
    })

    return () => {
      unsubscribe()
      syncQueue.clear()
      unregisterUndoManager()
    }
  }, [undoManager, syncQueue])

  return { undoManager, syncQueue, canUndo, canRedo }
}
