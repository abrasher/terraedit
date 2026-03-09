import type { UndoManager } from '@renderer/lib/undo'
import type { UndoableOperation } from '@renderer/lib/undo/types'

interface BuildingUndoConfig {
  label: string
  undo: () => Promise<void>
  redo: () => Promise<void>
}

export function pushBuildingUndo(undoManager: UndoManager | null, config: BuildingUndoConfig): void {
  if (!undoManager) return

  const operation: UndoableOperation<{ label: string }> = {
    // Reuse an existing operation discriminator to avoid widening the core operation union.
    type: 'property_change',
    state: { label: config.label },
    undo: () => {},
    redo: () => {},
    syncUndo: () => {
      void config.undo().catch((error) => {
        console.error('[BuildingsUndo] Undo failed:', config.label, error)
      })
    },
    syncRedo: () => {
      void config.redo().catch((error) => {
        console.error('[BuildingsUndo] Redo failed:', config.label, error)
      })
    },
  }

  undoManager.push(operation)
}

