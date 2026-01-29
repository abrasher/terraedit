import { useEffect, useState } from 'react'
import type VectorSource from 'ol/source/Vector'

import {
  UndoManager,
  SyncQueue,
  registerUndoManager,
  unregisterUndoManager,
} from '@renderer/lib/undo'
import { useProjectStore } from '@renderer/stores/project'

export interface UseUndoSystemProps {
  vectorSource: VectorSource
}

export interface UseUndoSystemResult {
  undoManager: UndoManager | null
  syncQueue: SyncQueue | null
  canUndo: boolean
  canRedo: boolean
}

export function useUndoSystem({ vectorSource }: UseUndoSystemProps): UseUndoSystemResult {
  const [undoManager, setUndoManager] = useState<UndoManager | null>(null)
  const [syncQueue, setSyncQueue] = useState<SyncQueue | null>(null)
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)

  useEffect(() => {
    // NOTE: Zustand's `getState()` returns an object with stable action/getter methods.
    // This is not a "stale snapshot" problem; these methods read live state internally.
    const store = useProjectStore.getState()
    const queue = new SyncQueue(store, vectorSource)
    const manager = new UndoManager({ vectorSource, store }, queue)

    setSyncQueue(queue)
    setUndoManager(manager)
    registerUndoManager(manager)

    manager.subscribe(() => {
      setCanUndo(manager.canUndo)
      setCanRedo(manager.canRedo)
    })

    return () => {
      queue.clear()
      unregisterUndoManager()
      setUndoManager(null)
      setSyncQueue(null)
    }
  }, [vectorSource])

  return { undoManager, syncQueue, canUndo, canRedo }
}
