/**
 * Tests for UndoManager
 *
 * Per edit-undo-redo spec, tests cover:
 * - Each operation's undo() correctly restores previous state
 * - Each operation's redo() correctly restores forward state
 * - canUndo/canRedo reflect stack state accurately
 * - Stack size limit enforced
 * - Redo stack cleared on new action
 * - Re-entrancy guard prevents recording during undo/redo
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { UndoManager, MAX_STACK_SIZE } from './UndoManager'
import type { UndoableOperation, UndoContext, SyncQueue } from './types'

// Mock SyncQueue
function createMockSyncQueue(): SyncQueue {
  return {
    enqueueFeatureSync: vi.fn(),
    enqueueRemove: vi.fn(),
    enqueueLayerOrder: vi.fn(),
    enqueueRename: vi.fn(),
    flush: vi.fn().mockResolvedValue(undefined),
    clear: vi.fn(),
  }
}

// Mock UndoContext
function createMockContext(): UndoContext {
  return {
    vectorSource: {} as UndoContext['vectorSource'],
    store: {} as UndoContext['store'],
  }
}

// Create a simple test operation
function createTestOperation(id: string): UndoableOperation<{ id: string }> {
  return {
    type: 'geometry',
    state: { id },
    undo: vi.fn(),
    redo: vi.fn(),
    syncUndo: vi.fn(),
    syncRedo: vi.fn(),
  }
}

describe('UndoManager', () => {
  let undoManager: UndoManager
  let syncQueue: SyncQueue
  let ctx: UndoContext

  beforeEach(() => {
    syncQueue = createMockSyncQueue()
    ctx = createMockContext()
    undoManager = new UndoManager(ctx, syncQueue)
  })

  describe('initial state', () => {
    it('should start with empty stacks', () => {
      expect(undoManager.canUndo).toBe(false)
      expect(undoManager.canRedo).toBe(false)
      expect(undoManager.undoDepth).toBe(0)
      expect(undoManager.redoDepth).toBe(0)
    })

    it('should not be applying initially', () => {
      expect(undoManager.isApplying).toBe(false)
    })
  })

  describe('push', () => {
    it('should add operation to undo stack', () => {
      const op = createTestOperation('1')
      undoManager.push(op)

      expect(undoManager.canUndo).toBe(true)
      expect(undoManager.undoDepth).toBe(1)
    })

    it('should clear redo stack on new action', () => {
      const op1 = createTestOperation('1')
      const op2 = createTestOperation('2')
      const op3 = createTestOperation('3')

      undoManager.push(op1)
      undoManager.push(op2)
      undoManager.undo() // Now op2 is in redo stack

      expect(undoManager.canRedo).toBe(true)

      undoManager.push(op3) // New action should clear redo

      expect(undoManager.canRedo).toBe(false)
      expect(undoManager.redoDepth).toBe(0)
    })

    it('should enforce MAX_STACK_SIZE', () => {
      // Push more than MAX_STACK_SIZE operations
      for (let i = 0; i < MAX_STACK_SIZE + 10; i++) {
        undoManager.push(createTestOperation(i.toString()))
      }

      expect(undoManager.undoDepth).toBe(MAX_STACK_SIZE)
    })

    it('should ignore push during isApplying', () => {
      const op = createTestOperation('1')

      // Create an operation that tries to push during undo
      const triggerOp = createTestOperation('trigger')
      triggerOp.undo = vi.fn(() => {
        undoManager.push(op) // Should be ignored
      })

      undoManager.push(triggerOp)
      undoManager.undo()

      // Only the trigger operation should be in redo, not the pushed one
      expect(undoManager.redoDepth).toBe(1)
      expect(undoManager.undoDepth).toBe(0)
    })
  })

  describe('undo', () => {
    it('should return false when stack is empty', () => {
      expect(undoManager.undo()).toBe(false)
    })

    it('should call operation undo method', () => {
      const op = createTestOperation('1')
      undoManager.push(op)

      undoManager.undo()

      expect(op.undo).toHaveBeenCalledWith(ctx)
    })

    it('should call operation syncUndo method', () => {
      const op = createTestOperation('1')
      undoManager.push(op)

      undoManager.undo()

      expect(op.syncUndo).toHaveBeenCalledWith(syncQueue)
    })

    it('should move operation to redo stack', () => {
      const op = createTestOperation('1')
      undoManager.push(op)

      undoManager.undo()

      expect(undoManager.canUndo).toBe(false)
      expect(undoManager.canRedo).toBe(true)
      expect(undoManager.redoDepth).toBe(1)
    })

    it('should set isApplying during execution', () => {
      const op = createTestOperation('1')
      let wasApplying = false

      op.undo = vi.fn(() => {
        wasApplying = undoManager.isApplying
      })

      undoManager.push(op)
      undoManager.undo()

      expect(wasApplying).toBe(true)
      expect(undoManager.isApplying).toBe(false) // Should be reset after
    })

    it('should reset isApplying even if undo throws', () => {
      const op = createTestOperation('1')
      op.undo = vi.fn(() => {
        throw new Error('Test error')
      })

      undoManager.push(op)

      expect(() => undoManager.undo()).toThrow('Test error')
      expect(undoManager.isApplying).toBe(false)
    })

    it('should return true on successful undo', () => {
      const op = createTestOperation('1')
      undoManager.push(op)

      expect(undoManager.undo()).toBe(true)
    })
  })

  describe('redo', () => {
    it('should return false when stack is empty', () => {
      expect(undoManager.redo()).toBe(false)
    })

    it('should call operation redo method', () => {
      const op = createTestOperation('1')
      undoManager.push(op)
      undoManager.undo()

      undoManager.redo()

      expect(op.redo).toHaveBeenCalledWith(ctx)
    })

    it('should call operation syncRedo method', () => {
      const op = createTestOperation('1')
      undoManager.push(op)
      undoManager.undo()

      undoManager.redo()

      expect(op.syncRedo).toHaveBeenCalledWith(syncQueue)
    })

    it('should move operation back to undo stack', () => {
      const op = createTestOperation('1')
      undoManager.push(op)
      undoManager.undo()

      undoManager.redo()

      expect(undoManager.canUndo).toBe(true)
      expect(undoManager.canRedo).toBe(false)
      expect(undoManager.undoDepth).toBe(1)
    })

    it('should set isApplying during execution', () => {
      const op = createTestOperation('1')
      let wasApplying = false

      op.redo = vi.fn(() => {
        wasApplying = undoManager.isApplying
      })

      undoManager.push(op)
      undoManager.undo()
      undoManager.redo()

      expect(wasApplying).toBe(true)
      expect(undoManager.isApplying).toBe(false)
    })

    it('should return true on successful redo', () => {
      const op = createTestOperation('1')
      undoManager.push(op)
      undoManager.undo()

      expect(undoManager.redo()).toBe(true)
    })
  })

  describe('clear', () => {
    it('should clear both stacks', () => {
      const op1 = createTestOperation('1')
      const op2 = createTestOperation('2')

      undoManager.push(op1)
      undoManager.push(op2)
      undoManager.undo()

      expect(undoManager.canUndo).toBe(true)
      expect(undoManager.canRedo).toBe(true)

      undoManager.clear()

      expect(undoManager.canUndo).toBe(false)
      expect(undoManager.canRedo).toBe(false)
      expect(undoManager.undoDepth).toBe(0)
      expect(undoManager.redoDepth).toBe(0)
    })
  })

  describe('subscribe', () => {
    it('should notify listeners on push', () => {
      const listener = vi.fn()
      undoManager.subscribe(listener)

      undoManager.push(createTestOperation('1'))

      expect(listener).toHaveBeenCalledTimes(1)
    })

    it('should notify listeners on undo', () => {
      const listener = vi.fn()
      undoManager.push(createTestOperation('1'))
      undoManager.subscribe(listener)

      undoManager.undo()

      expect(listener).toHaveBeenCalledTimes(1)
    })

    it('should notify listeners on redo', () => {
      const listener = vi.fn()
      undoManager.push(createTestOperation('1'))
      undoManager.undo()
      undoManager.subscribe(listener)

      undoManager.redo()

      expect(listener).toHaveBeenCalledTimes(1)
    })

    it('should notify listeners on clear', () => {
      const listener = vi.fn()
      undoManager.push(createTestOperation('1'))
      undoManager.subscribe(listener)

      undoManager.clear()

      expect(listener).toHaveBeenCalledTimes(1)
    })

    it('should return unsubscribe function', () => {
      const listener = vi.fn()
      const unsubscribe = undoManager.subscribe(listener)

      undoManager.push(createTestOperation('1'))
      expect(listener).toHaveBeenCalledTimes(1)

      unsubscribe()

      undoManager.push(createTestOperation('2'))
      expect(listener).toHaveBeenCalledTimes(1) // No additional calls
    })
  })

  describe('setContext', () => {
    it('should update the context', () => {
      const newCtx = createMockContext()
      const op = createTestOperation('1')

      undoManager.setContext(newCtx)
      undoManager.push(op)
      undoManager.undo()

      expect(op.undo).toHaveBeenCalledWith(newCtx)
    })
  })

  describe('getSyncQueue', () => {
    it('should return the sync queue', () => {
      expect(undoManager.getSyncQueue()).toBe(syncQueue)
    })
  })

  describe('undo/redo sequence', () => {
    it('should handle multiple undo/redo correctly', () => {
      const ops = [createTestOperation('1'), createTestOperation('2'), createTestOperation('3')]

      ops.forEach((op) => undoManager.push(op))

      expect(undoManager.undoDepth).toBe(3)

      // Undo all
      undoManager.undo()
      undoManager.undo()
      undoManager.undo()

      expect(undoManager.undoDepth).toBe(0)
      expect(undoManager.redoDepth).toBe(3)

      // Redo one
      undoManager.redo()

      expect(undoManager.undoDepth).toBe(1)
      expect(undoManager.redoDepth).toBe(2)

      // Push new - should clear redo
      undoManager.push(createTestOperation('4'))

      expect(undoManager.undoDepth).toBe(2)
      expect(undoManager.redoDepth).toBe(0)
    })
  })
})
