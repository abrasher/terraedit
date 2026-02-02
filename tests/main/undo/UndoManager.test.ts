import { describe, expect, it, vi } from 'vitest'

import { MAX_STACK_SIZE, UndoManager } from '../../../src/renderer/src/lib/undo/UndoManager'

function createOp(label: string, overrides?: Partial<Record<string, unknown>>) {
  return {
    type: 'geometry',
    state: { label },
    undo: vi.fn(),
    redo: vi.fn(),
    syncUndo: vi.fn(),
    syncRedo: vi.fn(),
    ...(overrides ?? {}),
  } as any
}

function createCtx() {
  return {
    vectorSource: {},
    store: {},
  } as any
}

function createSyncQueue() {
  return {
    enqueueFeatureSync: vi.fn(),
    enqueueRemove: vi.fn(),
    enqueueLayerOrder: vi.fn(),
    enqueueRename: vi.fn(),
    flush: vi.fn(async () => {}),
    clear: vi.fn(),
  } as any
}

describe('UndoManager', () => {
  it('push() adds op, clears redo, and notifies subscribers', () => {
    const ctx = createCtx()
    const syncQueue = createSyncQueue()
    const manager = new UndoManager(ctx, syncQueue)

    const onChange = vi.fn()
    manager.subscribe(onChange)

    const op1 = createOp('op1')
    const op2 = createOp('op2')

    manager.push(op1)
    expect(manager.undoDepth).toBe(1)
    expect(manager.redoDepth).toBe(0)
    expect(manager.canUndo).toBe(true)
    expect(manager.canRedo).toBe(false)
    expect(onChange).toHaveBeenCalledTimes(1)

    manager.undo()
    expect(manager.undoDepth).toBe(0)
    expect(manager.redoDepth).toBe(1)

    onChange.mockClear()
    manager.push(op2)
    expect(manager.undoDepth).toBe(1)
    expect(manager.redoDepth).toBe(0)
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('undo()/redo() call op handlers + sync and update canUndo/canRedo', () => {
    const ctx = createCtx()
    const syncQueue = createSyncQueue()
    const manager = new UndoManager(ctx, syncQueue)

    const op = createOp('op')
    manager.push(op)
    expect(manager.canUndo).toBe(true)
    expect(manager.canRedo).toBe(false)

    expect(manager.undo()).toBe(true)
    expect(op.undo).toHaveBeenCalledTimes(1)
    expect(op.undo).toHaveBeenCalledWith(ctx)
    expect(op.syncUndo).toHaveBeenCalledTimes(1)
    expect(op.syncUndo).toHaveBeenCalledWith(syncQueue)
    expect(manager.canUndo).toBe(false)
    expect(manager.canRedo).toBe(true)

    expect(manager.redo()).toBe(true)
    expect(op.redo).toHaveBeenCalledTimes(1)
    expect(op.redo).toHaveBeenCalledWith(ctx)
    expect(op.syncRedo).toHaveBeenCalledTimes(1)
    expect(op.syncRedo).toHaveBeenCalledWith(syncQueue)
    expect(manager.canUndo).toBe(true)
    expect(manager.canRedo).toBe(false)
  })

  it('ignores nested push() while undo/redo is applying (re-entrancy guard)', () => {
    const ctx = createCtx()
    const syncQueue = createSyncQueue()
    const manager = new UndoManager(ctx, syncQueue)

    const nestedOp = createOp('nested')
    const op = createOp('op', {
      undo: vi.fn(() => {
        manager.push(nestedOp)
      }),
      redo: vi.fn(() => {
        manager.push(nestedOp)
      }),
    })

    manager.push(op)

    expect(manager.undo()).toBe(true)
    expect(manager.undoDepth).toBe(0)
    expect(manager.redoDepth).toBe(1)
    expect(manager.canUndo).toBe(false)
    expect(manager.canRedo).toBe(true)

    expect(manager.redo()).toBe(true)
    expect(manager.undoDepth).toBe(1)
    expect(manager.redoDepth).toBe(0)
  })

  it('evicts oldest ops when exceeding MAX_STACK_SIZE', () => {
    const ctx = createCtx()
    const syncQueue = createSyncQueue()
    const manager = new UndoManager(ctx, syncQueue)

    const ops = Array.from({ length: MAX_STACK_SIZE + 1 }, (_, i) => createOp(`op${i}`))
    for (const op of ops) manager.push(op)

    expect(manager.undoDepth).toBe(MAX_STACK_SIZE)
    expect(manager.redoDepth).toBe(0)

    for (let i = 0; i < MAX_STACK_SIZE; i++) {
      expect(manager.undo()).toBe(true)
    }
    expect(manager.undo()).toBe(false)

    // The oldest entry (op0) was evicted and is never undone.
    expect(ops[0].undo).not.toHaveBeenCalled()
    for (let i = 1; i < ops.length; i++) {
      expect(ops[i].undo).toHaveBeenCalledTimes(1)
    }
  })
})
