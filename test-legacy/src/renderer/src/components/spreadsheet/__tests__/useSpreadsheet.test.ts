import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useSpreadsheet } from '../useSpreadsheet'
import type { ColumnDef } from '../types'

// Mock navigator.clipboard
const mockClipboard = {
  writeText: vi.fn().mockResolvedValue(undefined),
  readText: vi.fn().mockResolvedValue(''),
}

beforeAll(() => {
  vi.stubGlobal('navigator', {
    ...globalThis.navigator,
    clipboard: mockClipboard,
  })
})

afterAll(() => {
  vi.unstubAllGlobals()
})

describe('useSpreadsheet', () => {
  const columnDefs: ColumnDef[] = [
    { id: 'name', headerName: 'Name', editable: true },
    { id: 'age', headerName: 'Age', editable: true },
    { id: 'email', headerName: 'Email', editable: false },
  ]

  const initialData = [
    ['Alice', '30', 'alice@example.com'],
    ['Bob', '25', 'bob@example.com'],
    ['Charlie', '35', 'charlie@example.com'],
  ]

  beforeEach(() => {
    mockClipboard.writeText.mockClear()
    mockClipboard.readText.mockClear()
  })

  describe('initialization', () => {
    it('calculates maxRows and maxCols correctly', () => {
      const { result } = renderHook(() => useSpreadsheet({ columnDefs, data: initialData }))

      expect(result.current.maxRows).toBe(3)
      expect(result.current.maxCols).toBe(3)
    })

    it('respects maximum of 8 columns', () => {
      const manyColumns: ColumnDef[] = Array.from({ length: 10 }, (_, i) => ({
        id: `col${i}`,
        headerName: `Column ${i}`,
      }))

      const { result } = renderHook(() =>
        useSpreadsheet({ columnDefs: manyColumns, data: initialData })
      )

      expect(result.current.maxCols).toBe(8)
    })
  })

  describe('cell selection', () => {
    it('selects a single cell on click', () => {
      const { result } = renderHook(() => useSpreadsheet({ columnDefs, data: initialData }))

      act(() => {
        result.current.handleCellClick(1, 1, false)
      })

      expect(result.current.focusedCell).toEqual({ rowIndex: 1, colIndex: 1 })
      expect(result.current.selection).toEqual({
        start: { rowIndex: 1, colIndex: 1 },
        end: { rowIndex: 1, colIndex: 1 },
      })
      expect(result.current.isCellSelected(1, 1)).toBe(true)
      expect(result.current.isCellSelected(0, 0)).toBe(false)
    })

    it('extends selection with shift key', () => {
      const { result } = renderHook(() => useSpreadsheet({ columnDefs, data: initialData }))

      act(() => {
        result.current.handleCellClick(0, 0, false)
      })

      act(() => {
        result.current.handleCellClick(2, 1, true)
      })

      expect(result.current.selection).toEqual({
        start: { rowIndex: 0, colIndex: 0 },
        end: { rowIndex: 2, colIndex: 1 },
      })

      expect(result.current.isCellSelected(0, 0)).toBe(true)
      expect(result.current.isCellSelected(1, 0)).toBe(true)
      expect(result.current.isCellSelected(2, 0)).toBe(true)
      expect(result.current.isCellSelected(0, 1)).toBe(true)
      expect(result.current.isCellSelected(1, 1)).toBe(true)
      expect(result.current.isCellSelected(2, 1)).toBe(true)
      expect(result.current.isCellSelected(0, 2)).toBe(false)
    })
  })

  describe('keyboard navigation', () => {
    it('moves focus with arrow keys', () => {
      const { result } = renderHook(() => useSpreadsheet({ columnDefs, data: initialData }))

      act(() => {
        result.current.handleCellClick(1, 1, false)
      })

      const fakeEvent = {
        key: 'ArrowDown',
        preventDefault: vi.fn(),
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
      } as unknown as React.KeyboardEvent

      act(() => {
        result.current.handleKeyDown(fakeEvent)
      })

      expect(result.current.focusedCell).toEqual({ rowIndex: 2, colIndex: 1 })
    })

    it('respects bounds when navigating', () => {
      const { result } = renderHook(() => useSpreadsheet({ columnDefs, data: initialData }))

      act(() => {
        result.current.handleCellClick(2, 2, false)
      })

      const fakeEvent = {
        key: 'ArrowDown',
        preventDefault: vi.fn(),
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
      } as unknown as React.KeyboardEvent

      act(() => {
        result.current.handleKeyDown(fakeEvent)
      })

      expect(result.current.focusedCell).toEqual({ rowIndex: 2, colIndex: 2 })
    })

    it('supports Ctrl+A to select all', () => {
      const { result } = renderHook(() => useSpreadsheet({ columnDefs, data: initialData }))

      act(() => {
        result.current.handleCellClick(0, 0, false)
      })

      const fakeEvent = {
        key: 'a',
        preventDefault: vi.fn(),
        metaKey: false,
        ctrlKey: true,
        shiftKey: false,
        altKey: false,
      } as unknown as React.KeyboardEvent

      act(() => {
        result.current.handleKeyDown(fakeEvent)
      })

      expect(result.current.selection).toEqual({
        start: { rowIndex: 0, colIndex: 0 },
        end: { rowIndex: 2, colIndex: 2 },
      })
    })
  })

  describe('cell editing', () => {
    it('enters edit mode on double-click for editable cells', () => {
      const { result } = renderHook(() => useSpreadsheet({ columnDefs, data: initialData }))

      act(() => {
        result.current.handleCellDoubleClick(0, 0)
      })

      expect(result.current.editingCell).toEqual({ rowIndex: 0, colIndex: 0 })
    })

    it('does not enter edit mode for read-only cells', () => {
      const { result } = renderHook(() => useSpreadsheet({ columnDefs, data: initialData }))

      act(() => {
        result.current.handleCellDoubleClick(0, 2) // email column is read-only
      })

      expect(result.current.editingCell).toBeNull()
    })

    it('calls onChange when cell value changes', () => {
      const onChange = vi.fn()
      const onCommit = vi.fn()
      const { result } = renderHook(() =>
        useSpreadsheet({ columnDefs, data: initialData, onChange, onCommit })
      )

      act(() => {
        result.current.handleCellValueChange(0, 0, 'Alice Updated')
      })

      expect(onChange).toHaveBeenCalled()
      const newData = onChange.mock.calls[0]?.[0] as string[][]
      expect(newData?.[0]?.[0]).toBe('Alice Updated')
      expect(onCommit).toHaveBeenCalledWith(newData)
    })

    it('enters edit mode with F2', () => {
      const { result } = renderHook(() => useSpreadsheet({ columnDefs, data: initialData }))

      act(() => {
        result.current.handleCellClick(0, 0, false)
      })

      const fakeEvent = {
        key: 'F2',
        preventDefault: vi.fn(),
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
      } as unknown as React.KeyboardEvent

      act(() => {
        result.current.handleKeyDown(fakeEvent)
      })

      expect(result.current.editingCell).toEqual({ rowIndex: 0, colIndex: 0 })
    })
  })

  describe('clipboard operations', () => {
    it('copies selection when Ctrl+C is pressed', () => {
      const { result } = renderHook(() => useSpreadsheet({ columnDefs, data: initialData }))

      act(() => {
        result.current.handleCellClick(0, 0, false)
      })
      act(() => {
        result.current.handleCellClick(1, 1, true)
      })

      const fakeEvent = {
        key: 'c',
        preventDefault: vi.fn(),
        metaKey: false,
        ctrlKey: true,
        shiftKey: false,
        altKey: false,
      } as unknown as React.KeyboardEvent

      act(() => {
        result.current.handleKeyDown(fakeEvent)
      })

      expect(mockClipboard.writeText).toHaveBeenCalledWith('Alice\t30\nBob\t25')
    })
  })

  describe('read-only column detection', () => {
    it('identifies read-only columns', () => {
      const { result } = renderHook(() => useSpreadsheet({ columnDefs, data: initialData }))

      expect(result.current.isCellReadOnly(0, 0)).toBe(false) // name
      expect(result.current.isCellReadOnly(0, 1)).toBe(false) // age
      expect(result.current.isCellReadOnly(0, 2)).toBe(true) // email
    })
  })

  describe('row locking', () => {
    it('locks rows based on isRowLocked callback', () => {
      const isRowLocked = (rowIndex: number) => rowIndex === 1
      const { result } = renderHook(() =>
        useSpreadsheet({ columnDefs, data: initialData, isRowLocked })
      )

      expect(result.current.isRowLocked(0)).toBe(false)
      expect(result.current.isRowLocked(1)).toBe(true)
      expect(result.current.isRowLocked(2)).toBe(false)
    })

    it('treats locked row cells as read-only', () => {
      const isRowLocked = (rowIndex: number) => rowIndex === 1
      const { result } = renderHook(() =>
        useSpreadsheet({ columnDefs, data: initialData, isRowLocked })
      )

      expect(result.current.isCellReadOnly(0, 0)).toBe(false)
      expect(result.current.isCellReadOnly(1, 0)).toBe(true) // locked row
      expect(result.current.isCellReadOnly(1, 1)).toBe(true) // locked row
      expect(result.current.isCellReadOnly(2, 0)).toBe(false)
    })

    it('does not enter edit mode on locked rows', () => {
      const isRowLocked = (rowIndex: number) => rowIndex === 1
      const { result } = renderHook(() =>
        useSpreadsheet({ columnDefs, data: initialData, isRowLocked })
      )

      act(() => {
        result.current.handleCellDoubleClick(1, 0)
      })

      expect(result.current.editingCell).toBeNull()
    })
  })

  describe('row deletion', () => {
    it('deletes a row when allowed', () => {
      const onChange = vi.fn()
      const onRowDeleted = vi.fn()
      const onCommit = vi.fn()
      const { result } = renderHook(() =>
        useSpreadsheet({
          columnDefs,
          data: initialData,
          onChange,
          onRowDeleted,
          onCommit,
          minRows: 2,
        })
      )

      act(() => {
        result.current.handleDeleteRow(1)
      })

      expect(onChange).toHaveBeenCalled()
      const newData = onChange.mock.calls[0]?.[0] as string[][]
      expect(newData?.length).toBe(2)
      expect(newData?.[1]?.[0]).toBe('Charlie') // Bob was deleted
      expect(onRowDeleted).toHaveBeenCalledWith(1)
      expect(onCommit).toHaveBeenCalledWith(newData)
    })

    it('does not delete when at minRows', () => {
      const onChange = vi.fn()
      const { result } = renderHook(() =>
        useSpreadsheet({
          columnDefs,
          data: [
            ['Alice', '30', 'alice@example.com'],
            ['Bob', '25', 'bob@example.com'],
          ],
          onChange,
          minRows: 2,
        })
      )

      act(() => {
        result.current.handleDeleteRow(0)
      })

      expect(onChange).not.toHaveBeenCalled()
    })

    it('does not delete locked rows', () => {
      const onChange = vi.fn()
      const isRowLocked = (rowIndex: number) => rowIndex === 1
      const { result } = renderHook(() =>
        useSpreadsheet({
          columnDefs,
          data: initialData,
          onChange,
          isRowLocked,
        })
      )

      act(() => {
        result.current.handleDeleteRow(1)
      })

      expect(onChange).not.toHaveBeenCalled()
    })

    it('canDeleteRow returns correct values', () => {
      const isRowLocked = (rowIndex: number) => rowIndex === 1
      const { result } = renderHook(() =>
        useSpreadsheet({
          columnDefs,
          data: initialData,
          isRowLocked,
          minRows: 2,
        })
      )

      expect(result.current.canDeleteRow(0)).toBe(true)
      expect(result.current.canDeleteRow(1)).toBe(false) // locked
      expect(result.current.canDeleteRow(2)).toBe(true)
    })
  })

  describe('row insertion', () => {
    it('inserts a new row at the specified index', () => {
      const onChange = vi.fn()
      const onRowInserted = vi.fn()
      const onCommit = vi.fn()
      const { result } = renderHook(() =>
        useSpreadsheet({
          columnDefs,
          data: initialData,
          onChange,
          onRowInserted,
          onCommit,
        })
      )

      act(() => {
        result.current.handleInsertRow(1)
      })

      expect(onChange).toHaveBeenCalled()
      const newData = onChange.mock.calls[0]?.[0] as string[][]
      expect(newData?.length).toBe(4)
      expect(newData?.[1]).toEqual(['', '', '']) // empty row inserted
      expect(newData?.[2]?.[0]).toBe('Bob') // original row 1 shifted down
      expect(onRowInserted).toHaveBeenCalledWith(1)
      expect(onCommit).toHaveBeenCalledWith(newData)
    })
  })

  describe('drag selection', () => {
    it('starts selection on mouse down', () => {
      const { result } = renderHook(() => useSpreadsheet({ columnDefs, data: initialData }))

      act(() => {
        result.current.handleCellMouseDown(0, 0)
      })

      expect(result.current.focusedCell).toEqual({ rowIndex: 0, colIndex: 0 })
      expect(result.current.selection).toEqual({
        start: { rowIndex: 0, colIndex: 0 },
        end: { rowIndex: 0, colIndex: 0 },
      })
    })

    it('extends selection when dragging to another cell', () => {
      const { result } = renderHook(() => useSpreadsheet({ columnDefs, data: initialData }))

      act(() => {
        result.current.handleCellMouseDown(0, 0)
      })

      act(() => {
        result.current.handleCellMouseEnter(2, 1)
      })

      expect(result.current.selection).toEqual({
        start: { rowIndex: 0, colIndex: 0 },
        end: { rowIndex: 2, colIndex: 1 },
      })
    })

    it('ends drag on mouse up', () => {
      const { result } = renderHook(() => useSpreadsheet({ columnDefs, data: initialData }))

      act(() => {
        result.current.handleCellMouseDown(0, 0)
      })

      act(() => {
        result.current.handleCellMouseEnter(1, 1)
      })

      act(() => {
        result.current.handleMouseUp()
      })

      // Moving to another cell should not extend selection after mouse up
      act(() => {
        result.current.handleCellMouseEnter(2, 2)
      })

      expect(result.current.selection).toEqual({
        start: { rowIndex: 0, colIndex: 0 },
        end: { rowIndex: 1, colIndex: 1 },
      })
    })
  })

  // Edit-mode commit/blur behavior is handled by SpreadsheetCell to match NumberInput UX.
})
