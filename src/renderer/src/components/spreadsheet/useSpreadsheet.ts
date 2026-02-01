import { useCallback, useRef, useState } from 'react'
import type { ColumnDef } from './types'

export interface CellPosition {
  rowIndex: number
  colIndex: number
}

export interface SelectionRange {
  start: CellPosition
  end: CellPosition
}

export interface UseSpreadsheetProps {
  columnDefs: ColumnDef[]
  data: string[][]
  onChange?: ((data: string[][]) => void) | undefined
  onCommit?: ((data: string[][]) => void) | undefined
  onRowInserted?: ((atRowIndex: number) => void) | undefined
  onRowDeleted?: ((atRowIndex: number) => void) | undefined
  isRowLocked?: ((rowIndex: number, rowData: string[]) => boolean) | undefined
  minRows?: number | undefined
}

interface UseSpreadsheetState {
  selection: SelectionRange | null
  focusedCell: CellPosition | null
  editingCell: CellPosition | null
}

export function useSpreadsheet({
  columnDefs,
  data,
  onChange,
  onCommit,
  onRowInserted,
  onRowDeleted,
  isRowLocked,
  minRows = 0,
}: UseSpreadsheetProps) {
  const maxCols = Math.min(columnDefs.length, 8)
  const maxRows = data.length

  // Use refs for mutable state to avoid re-renders during drag operations
  const stateRef = useRef<UseSpreadsheetState>({
    selection: null,
    focusedCell: null,
    editingCell: null,
  })

  // Force re-render function
  const [, setForceUpdate] = useState(0)
  const forceUpdate = useCallback(() => {
    setForceUpdate((n) => n + 1)
  }, [])

  // Getter functions that read from ref
  const getSelection = () => stateRef.current.selection
  const getFocusedCell = () => stateRef.current.focusedCell
  const getEditingCell = () => stateRef.current.editingCell

  // Setter functions
  const setSelection = useCallback(
    (selection: SelectionRange | null) => {
      stateRef.current.selection = selection
      forceUpdate()
    },
    [forceUpdate]
  )

  const setFocusedCell = useCallback(
    (cell: CellPosition | null) => {
      stateRef.current.focusedCell = cell
      forceUpdate()
    },
    [forceUpdate]
  )

  const setEditingCell = useCallback(
    (cell: CellPosition | null) => {
      stateRef.current.editingCell = cell
      forceUpdate()
    },
    [forceUpdate]
  )

  const cutCellsRef = useRef<Set<string>>(new Set())

  // When starting edit by typing, stash the first character
  const pendingEditStartRef = useRef<{ cell: CellPosition; value: string } | null>(null)

  // Drag selection state
  const dragStartCellRef = useRef<CellPosition | null>(null)
  const isDraggingRef = useRef(false)

  // Check if a row is locked
  const checkRowLocked = useCallback(
    (rowIndex: number): boolean => {
      if (!isRowLocked) return false
      const rowData = data[rowIndex]
      if (!rowData) return false
      return isRowLocked(rowIndex, rowData)
    },
    [isRowLocked, data]
  )

  // Check if a cell is read-only (column or row locked)
  const isCellReadOnly = useCallback(
    (rowIndex: number, colIndex: number): boolean => {
      if (checkRowLocked(rowIndex)) return true
      return columnDefs[colIndex]?.editable === false
    },
    [columnDefs, checkRowLocked]
  )

  // Check if cell is selected
  const isCellSelected = useCallback((rowIndex: number, colIndex: number): boolean => {
    const selection = getSelection()
    if (!selection) return false
    const { start, end } = selection
    const minRow = Math.min(start.rowIndex, end.rowIndex)
    const maxRow = Math.max(start.rowIndex, end.rowIndex)
    const minCol = Math.min(start.colIndex, end.colIndex)
    const maxCol = Math.max(start.colIndex, end.colIndex)
    return rowIndex >= minRow && rowIndex <= maxRow && colIndex >= minCol && colIndex <= maxCol
  }, [])

  // Get all cells in selection range
  const getSelectionRange = useCallback((): CellPosition[] => {
    const selection = getSelection()
    if (!selection) return []
    const { start, end } = selection
    const minRow = Math.min(start.rowIndex, end.rowIndex)
    const maxRow = Math.max(start.rowIndex, end.rowIndex)
    const minCol = Math.min(start.colIndex, end.colIndex)
    const maxCol = Math.max(start.colIndex, end.colIndex)

    const cells: CellPosition[] = []
    for (let r = minRow; r <= maxRow; r++) {
      for (let c = minCol; c <= maxCol; c++) {
        cells.push({ rowIndex: r, colIndex: c })
      }
    }
    return cells
  }, [])

  // Move focus with bounds checking
  const moveFocus = useCallback(
    (rowDelta: number, colDelta: number) => {
      const focusedCell = getFocusedCell()
      if (!focusedCell) return
      const newRowIndex = Math.max(0, Math.min(maxRows - 1, focusedCell.rowIndex + rowDelta))
      const newColIndex = Math.max(0, Math.min(maxCols - 1, focusedCell.colIndex + colDelta))
      const newFocus = { rowIndex: newRowIndex, colIndex: newColIndex }
      setFocusedCell(newFocus)
      setSelection({ start: newFocus, end: newFocus })
    },
    [maxRows, maxCols, setFocusedCell, setSelection]
  )

  // Update cell data
  const updateCellData = useCallback(
    (rowIndex: number, colIndex: number, value: string) => {
      const currentValue = data[rowIndex]?.[colIndex] ?? ''
      if (currentValue === value) return
      const newData = data.map((row) => [...row])
      if (!newData[rowIndex]) return
      newData[rowIndex][colIndex] = value
      onChange?.(newData)
      onCommit?.(newData)
    },
    [data, onChange, onCommit]
  )

  // Copy selection to clipboard (TSV format)
  const handleCopy = useCallback(() => {
    const selectedCells = getSelectionRange()
    if (selectedCells.length === 0) return

    const rows = new Set(selectedCells.map((c) => c.rowIndex))
    const cols = new Set(selectedCells.map((c) => c.colIndex))

    const minRow = Math.min(...rows)
    const maxRow = Math.max(...rows)
    const minCol = Math.min(...cols)
    const maxCol = Math.max(...cols)

    const tsvRows: string[] = []
    for (let r = minRow; r <= maxRow; r++) {
      const rowValues: string[] = []
      for (let c = minCol; c <= maxCol; c++) {
        rowValues.push(data[r]?.[c] ?? '')
      }
      tsvRows.push(rowValues.join('\t'))
    }

    const tsv = tsvRows.join('\n')
    void navigator.clipboard.writeText(tsv)
    cutCellsRef.current.clear()
  }, [data, getSelectionRange])

  // Cut (copy + mark for delete)
  const handleCut = useCallback(() => {
    const selectedCells = getSelectionRange()
    if (selectedCells.length === 0) return

    handleCopy()

    const writableCells = selectedCells.filter((c) => !isCellReadOnly(c.rowIndex, c.colIndex))
    cutCellsRef.current = new Set(writableCells.map((c) => `${c.rowIndex}-${c.colIndex}`))
  }, [getSelectionRange, handleCopy, isCellReadOnly])

  // Paste from clipboard
  const handlePaste = useCallback(async () => {
    const focusedCell = getFocusedCell()
    const selection = getSelection()
    if (!focusedCell) return

    try {
      const text = await navigator.clipboard.readText()
      const rows = text.split('\n').map((r) => r.split('\t'))

      const anchorCell = selection?.start || focusedCell

      const newData = data.map((row) => [...row])

      rows.forEach((row, rowOffset) => {
        row.forEach((value, colOffset) => {
          const targetRow = anchorCell.rowIndex + rowOffset
          const targetCol = anchorCell.colIndex + colOffset

          if (targetRow < maxRows && targetCol < maxCols && !isCellReadOnly(targetRow, targetCol)) {
            if (!newData[targetRow]) return
            newData[targetRow][targetCol] = value
          }
        })
      })

      // Clear cut cells
      if (cutCellsRef.current.size > 0) {
        cutCellsRef.current.forEach((key) => {
          const parts = key.split('-').map(Number)
          const r = parts[0]
          const c = parts[1]
          if (r !== undefined && c !== undefined && newData[r]) {
            newData[r][c] = ''
          }
        })
        cutCellsRef.current.clear()
      }

      onChange?.(newData)
      onCommit?.(newData)
    } catch (err) {
      console.error('Paste failed:', err)
    }
  }, [data, maxRows, maxCols, isCellReadOnly, onChange, onCommit])

  // Delete selected writable cells
  const handleDeleteCells = useCallback(() => {
    const selectedCells = getSelectionRange()
    const writableCells = selectedCells.filter((c) => !isCellReadOnly(c.rowIndex, c.colIndex))

    if (writableCells.length === 0) return

    const newData = data.map((row) => [...row])
    writableCells.forEach(({ rowIndex, colIndex }) => {
      if (newData[rowIndex]) {
        newData[rowIndex][colIndex] = ''
      }
    })

    onChange?.(newData)
    onCommit?.(newData)
  }, [getSelectionRange, isCellReadOnly, data, onChange, onCommit])

  // Delete a row
  const handleDeleteRow = useCallback(
    (rowIndex: number) => {
      if (data.length <= minRows) return
      if (checkRowLocked(rowIndex)) return

      const newData = data.filter((_, idx) => idx !== rowIndex)
      onChange?.(newData)
      onRowDeleted?.(rowIndex)
      onCommit?.(newData)

      // Adjust selection if needed
      const focusedCell = getFocusedCell()
      if (focusedCell && focusedCell.rowIndex >= newData.length) {
        const newFocus = {
          rowIndex: Math.max(0, newData.length - 1),
          colIndex: focusedCell.colIndex,
        }
        setFocusedCell(newFocus)
        setSelection({ start: newFocus, end: newFocus })
      }
    },
    [data, minRows, checkRowLocked, onChange, onRowDeleted, onCommit, setFocusedCell, setSelection]
  )

  // Delete selected rows (via keyboard)
  const handleDeleteSelectedRows = useCallback(() => {
    const selection = getSelection()
    if (!selection) return

    const minRow = Math.min(selection.start.rowIndex, selection.end.rowIndex)
    const maxRow = Math.max(selection.start.rowIndex, selection.end.rowIndex)

    // Check if this is a full-row selection (all columns selected)
    const minCol = Math.min(selection.start.colIndex, selection.end.colIndex)
    const maxCol = Math.max(selection.start.colIndex, selection.end.colIndex)
    const isFullRowSelection = minCol === 0 && maxCol === maxCols - 1

    if (!isFullRowSelection) {
      // If not full rows selected, delete cell contents instead
      handleDeleteCells()
      return
    }

    // Check if we can delete these rows
    const rowsToDelete: number[] = []
    for (let r = maxRow; r >= minRow; r--) {
      if (!checkRowLocked(r)) {
        rowsToDelete.push(r)
      }
    }

    if (rowsToDelete.length === 0) return
    if (data.length - rowsToDelete.length < minRows) {
      // Can't delete all, just delete what we can
      const canDelete = data.length - minRows
      rowsToDelete.splice(canDelete)
    }

    if (rowsToDelete.length === 0) return

    let newData = [...data]
    // Delete from highest index first to preserve indices
    for (const rowIndex of rowsToDelete) {
      newData = newData.filter((_, idx) => idx !== rowIndex)
      onRowDeleted?.(rowIndex)
    }

    onChange?.(newData)
    onCommit?.(newData)

    // Adjust focus
    const newFocusRow = Math.min(minRow, newData.length - 1)
    const newFocus = { rowIndex: Math.max(0, newFocusRow), colIndex: 0 }
    setFocusedCell(newFocus)
    setSelection({ start: newFocus, end: newFocus })
  }, [
    data,
    maxCols,
    minRows,
    checkRowLocked,
    handleDeleteCells,
    onChange,
    onRowDeleted,
    onCommit,
    setFocusedCell,
    setSelection,
  ])

  // Handle keyboard navigation
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const editingCell = getEditingCell()
      const focusedCell = getFocusedCell()
      const isEditableFocused =
        focusedCell && !isCellReadOnly(focusedCell.rowIndex, focusedCell.colIndex)

      // When editing, let the input manage keys (NumberInput-like UX)
      if (editingCell) return

      // Select all
      if ((e.metaKey || e.ctrlKey) && e.key === 'a') {
        e.preventDefault()
        setSelection({
          start: { rowIndex: 0, colIndex: 0 },
          end: { rowIndex: maxRows - 1, colIndex: maxCols - 1 },
        })
        return
      }

      // Copy
      if ((e.metaKey || e.ctrlKey) && e.key === 'c') {
        e.preventDefault()
        handleCopy()
        return
      }

      // Cut
      if ((e.metaKey || e.ctrlKey) && e.key === 'x') {
        e.preventDefault()
        handleCut()
        return
      }

      // Paste
      if ((e.metaKey || e.ctrlKey) && e.key === 'v') {
        e.preventDefault()
        void handlePaste()
        return
      }

      // Delete/Backspace - delete rows or clear cells
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        handleDeleteSelectedRows()
        return
      }

      // Navigation when not editing
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        moveFocus(-1, 0)
        return
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        moveFocus(1, 0)
        return
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        moveFocus(0, -1)
        return
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault()
        moveFocus(0, 1)
        return
      }
      if (e.key === 'Tab') {
        e.preventDefault()
        moveFocus(0, e.shiftKey ? -1 : 1)
        return
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        moveFocus(1, 0)
        return
      }
      if (e.key === 'Home') {
        e.preventDefault()
        if (focusedCell) {
          const newFocus = { rowIndex: focusedCell.rowIndex, colIndex: 0 }
          setFocusedCell(newFocus)
          setSelection({ start: newFocus, end: newFocus })
        }
        return
      }
      if (e.key === 'End') {
        e.preventDefault()
        if (focusedCell) {
          const newFocus = {
            rowIndex: focusedCell.rowIndex,
            colIndex: maxCols - 1,
          }
          setFocusedCell(newFocus)
          setSelection({ start: newFocus, end: newFocus })
        }
        return
      }
      if (e.key === 'PageUp') {
        e.preventDefault()
        moveFocus(-10, 0)
        return
      }
      if (e.key === 'PageDown') {
        e.preventDefault()
        moveFocus(10, 0)
        return
      }

      // F2 to enter edit mode
      if (e.key === 'F2' && isEditableFocused && focusedCell) {
        e.preventDefault()
        setEditingCell(focusedCell)
        return
      }

      // Start typing to enter edit mode (only printable characters, no modifiers)
      if (
        isEditableFocused &&
        focusedCell &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        e.key.length === 1 &&
        /[a-zA-Z0-9\s!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(e.key)
      ) {
        e.preventDefault()
        pendingEditStartRef.current = { cell: focusedCell, value: e.key }
        setEditingCell(focusedCell)
        return
      }
    },
    [
      maxRows,
      maxCols,
      isCellReadOnly,
      moveFocus,
      handleCopy,
      handleCut,
      handlePaste,
      handleDeleteSelectedRows,
      setSelection,
      setFocusedCell,
      setEditingCell,
    ]
  )

  // Handle cell click
  const handleCellClick = useCallback(
    (rowIndex: number, colIndex: number, isShiftKey: boolean) => {
      const clickedCell = { rowIndex, colIndex }
      const focusedCell = getFocusedCell()

      if (isShiftKey && focusedCell) {
        setSelection({ start: focusedCell, end: clickedCell })
      } else {
        setFocusedCell(clickedCell)
        setSelection({ start: clickedCell, end: clickedCell })
      }
      setEditingCell(null)
    },
    [setSelection, setFocusedCell, setEditingCell]
  )

  // Handle mouse down - start drag selection
  const handleCellMouseDown = useCallback(
    (rowIndex: number, colIndex: number) => {
      dragStartCellRef.current = { rowIndex, colIndex }
      isDraggingRef.current = true
      setFocusedCell({ rowIndex, colIndex })
      setSelection({ start: { rowIndex, colIndex }, end: { rowIndex, colIndex } })
      setEditingCell(null)
    },
    [setFocusedCell, setSelection, setEditingCell]
  )

  // Handle mouse enter - update selection while dragging
  const handleCellMouseEnter = useCallback(
    (rowIndex: number, colIndex: number) => {
      if (isDraggingRef.current && dragStartCellRef.current) {
        setSelection({
          start: dragStartCellRef.current,
          end: { rowIndex, colIndex },
        })
      }
    },
    [setSelection]
  )

  // Handle mouse up - end drag selection
  const handleMouseUp = useCallback(() => {
    isDraggingRef.current = false
    dragStartCellRef.current = null
  }, [])

  // Handle cell double click - enter edit mode
  const handleCellDoubleClick = useCallback(
    (rowIndex: number, colIndex: number) => {
      if (!isCellReadOnly(rowIndex, colIndex)) {
        pendingEditStartRef.current = null
        setFocusedCell({ rowIndex, colIndex })
        setEditingCell({ rowIndex, colIndex })
      }
    },
    [isCellReadOnly, setFocusedCell, setEditingCell]
  )

  const handleStartEdit = useCallback(
    (cell: CellPosition) => {
      pendingEditStartRef.current = null
      setEditingCell(cell)
    },
    [setEditingCell]
  )

  // Handle cell value change
  const handleCellValueChange = useCallback(
    (rowIndex: number, colIndex: number, newValue: string) => {
      updateCellData(rowIndex, colIndex, newValue)
    },
    [updateCellData]
  )

  // Handle cell blur (commit on blur)
  const endEditingCell = useCallback(() => {
    if (getEditingCell()) {
      setEditingCell(null)
    }
    pendingEditStartRef.current = null
  }, [setEditingCell])

  const consumeInitialEditValue = useCallback(
    (rowIndex: number, colIndex: number): string | null => {
      const pending = pendingEditStartRef.current
      if (!pending) return null
      if (pending.cell.rowIndex !== rowIndex || pending.cell.colIndex !== colIndex) return null
      pendingEditStartRef.current = null
      return pending.value
    },
    []
  )

  // Handle column header click (select entire column)
  const handleColumnHeaderClick = useCallback(
    (colIndex: number, isShiftKey: boolean) => {
      const focusedCell = getFocusedCell()

      if (isShiftKey && focusedCell) {
        // Extend from focused column to clicked column, all rows
        setSelection({
          start: { rowIndex: 0, colIndex: focusedCell.colIndex },
          end: { rowIndex: maxRows - 1, colIndex },
        })
      } else {
        // Select entire column
        setSelection({
          start: { rowIndex: 0, colIndex },
          end: { rowIndex: maxRows - 1, colIndex },
        })
        setFocusedCell({ rowIndex: focusedCell?.rowIndex ?? 0, colIndex })
      }
    },
    [maxRows, setSelection, setFocusedCell]
  )

  // Handle row header click (select entire row)
  const handleRowHeaderClick = useCallback(
    (rowIndex: number, isShiftKey: boolean) => {
      const focusedCell = getFocusedCell()

      if (isShiftKey && focusedCell) {
        // Extend from focused row to clicked row, all columns
        setSelection({
          start: { rowIndex: focusedCell.rowIndex, colIndex: 0 },
          end: { rowIndex, colIndex: maxCols - 1 },
        })
      } else {
        // Select entire row
        setSelection({
          start: { rowIndex, colIndex: 0 },
          end: { rowIndex, colIndex: maxCols - 1 },
        })
        setFocusedCell({ rowIndex, colIndex: focusedCell?.colIndex ?? 0 })
      }
    },
    [maxCols, setSelection, setFocusedCell]
  )

  // Insert a new row at the specified index
  const handleInsertRow = useCallback(
    (atRowIndex: number) => {
      if (maxRows >= 1000) return

      const newRow = columnDefs.slice(0, maxCols).map(() => '')
      const newData = [...data]
      newData.splice(atRowIndex, 0, newRow)

      onChange?.(newData)
      onRowInserted?.(atRowIndex)
      onCommit?.(newData)
    },
    [maxCols, maxRows, columnDefs, data, onChange, onRowInserted, onCommit]
  )

  // Can delete row check
  const canDeleteRow = useCallback(
    (rowIndex: number): boolean => {
      if (data.length <= minRows) return false
      if (checkRowLocked(rowIndex)) return false
      return true
    },
    [data.length, minRows, checkRowLocked]
  )

  return {
    // State getters (read from ref for current values)
    get selection() {
      return stateRef.current.selection
    },
    get focusedCell() {
      return stateRef.current.focusedCell
    },
    get editingCell() {
      return stateRef.current.editingCell
    },
    // Helpers
    isCellReadOnly,
    isCellSelected,
    isRowLocked: checkRowLocked,
    canDeleteRow,
    getSelectionRange,
    // Handlers
    handleKeyDown,
    handleCellClick,
    handleCellDoubleClick,
    handleStartEdit,
    handleCellValueChange,
    endEditingCell,
    consumeInitialEditValue,
    handleColumnHeaderClick,
    handleRowHeaderClick,
    handleCellMouseDown,
    handleCellMouseEnter,
    handleMouseUp,
    handleInsertRow,
    handleDeleteRow,
    moveFocus,
    maxRows,
    maxCols,
  }
}
