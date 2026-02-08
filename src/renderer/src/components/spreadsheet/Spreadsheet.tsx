'use no memo'

import { useRef, useEffect, useMemo } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useSpreadsheet } from './useSpreadsheet'
import { SpreadsheetCell } from './SpreadsheetCell'
import { SpreadsheetHeader } from './SpreadsheetHeader'
import { RowInsertButton } from './RowInsertButton'
import { DeleteRowButton } from './DeleteRowButton'
import type { SpreadsheetProps } from './types'

const DEFAULT_COLUMN_WIDTH = 100
const ROW_HEIGHT = 24
const ROW_HEADER_WIDTH = 32
const DELETE_COLUMN_WIDTH = 24

export function Spreadsheet({
  columnDefs,
  data,
  onChange,
  onCommit,
  onRowInserted,
  onRowDeleted,
  isRowLocked,
  allowRowDeletion = false,
  minRows = 0,
  maxHeight,
}: SpreadsheetProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const {
    selection,
    focusedCell,
    editingCell,
    isCellReadOnly,
    isCellSelected,
    isRowLocked: checkRowLocked,
    canDeleteRow,
    handleKeyDown,
    handleCellClick,
    handleCellDoubleClick,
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
  } = useSpreadsheet({
    columnDefs,
    data,
    onChange,
    onCommit,
    onRowInserted,
    onRowDeleted,
    isRowLocked,
    minRows,
  })

  // Calculate column widths
  const columnWidths = useMemo(() => {
    return columnDefs.slice(0, maxCols).map((col) => col.width ?? DEFAULT_COLUMN_WIDTH)
  }, [columnDefs, maxCols])

  const columnNames = useMemo(() => {
    return columnDefs.slice(0, maxCols).map((col) => col.headerName)
  }, [columnDefs, maxCols])

  // Set up virtualization for rows
  // TanStack Virtual returns functions that capture mutable state and can't be safely memoized.
  // The 'use no memo' directive at the top of this file opts out of React Compiler for this component.
  // See: https://github.com/facebook/react/blob/main/compiler/packages/babel-plugin-react-compiler/src/HIR/DefaultModuleTypeProvider.ts
  // eslint-disable-next-line react-hooks/incompatible-library
  const rowVirtualizer = useVirtualizer({
    count: maxRows,
    getScrollElement: () => containerRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
  })

  const virtualRows = rowVirtualizer.getVirtualItems()
  const totalHeight = maxRows * ROW_HEIGHT

  // Determine selected column/row for header highlighting
  const selectedColumn = useMemo(() => {
    if (selection && selection.start.colIndex === selection.end.colIndex) {
      return selection.start.colIndex
    }
    return null
  }, [selection])

  const selectedRow = useMemo(() => {
    if (selection && selection.start.rowIndex === selection.end.rowIndex) {
      return selection.start.rowIndex
    }
    return null
  }, [selection])

  // Global keyboard handler
  const handleGlobalKeyDown = (e: React.KeyboardEvent) => {
    handleKeyDown(e)
  }

  // Focus management
  useEffect(() => {
    if (focusedCell) {
      const cell = containerRef.current?.querySelector(
        `[data-row-index="${focusedCell.rowIndex}"][data-col-index="${focusedCell.colIndex}"]`
      ) as HTMLElement
      cell?.focus()
    }
  }, [focusedCell])

  // Calculate container style
  const containerStyle: React.CSSProperties = {}
  if (maxHeight) {
    containerStyle.maxHeight = typeof maxHeight === 'number' ? `${maxHeight}px` : maxHeight
  }

  return (
    <div
      ref={containerRef}
      className="border-border/80 bg-background overflow-auto rounded-lg border"
      style={containerStyle}
      tabIndex={0}
      onKeyDown={handleGlobalKeyDown}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
    >
      {/* Header */}
      <SpreadsheetHeader
        columnWidths={columnWidths}
        columnNames={columnNames}
        onColumnClick={handleColumnHeaderClick}
        selectedColumn={selectedColumn}
        showDeleteColumn={allowRowDeletion}
        deleteColumnWidth={DELETE_COLUMN_WIDTH}
      />

      {/* Body */}
      <div
        className="select-none"
        style={{
          height: `${totalHeight}px`,
          position: 'relative',
        }}
      >
        {/* Row insert buttons - rendered for visible rows */}
        {virtualRows.map((virtualRow) => {
          const rowIndex = virtualRow.index
          return (
            <RowInsertButton
              key={`insert-${rowIndex}`}
              rowIndex={rowIndex}
              rowHeight={virtualRow.size}
              rowHeaderWidth={ROW_HEADER_WIDTH}
              onInsert={handleInsertRow}
            />
          )
        })}
        {/* Insert button at the end */}
        {maxRows < 1000 && (
          <RowInsertButton
            key={`insert-${maxRows}`}
            rowIndex={maxRows}
            rowHeight={ROW_HEIGHT}
            rowHeaderWidth={ROW_HEADER_WIDTH}
            onInsert={handleInsertRow}
          />
        )}

        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            transform: `translateY(${virtualRows[0]?.start ?? 0}px)`,
          }}
        >
          {virtualRows.map((virtualRow) => {
            const rowIndex = virtualRow.index
            const rowData = data[rowIndex] ?? []
            const isLocked = checkRowLocked(rowIndex)

            return (
              <div
                key={rowIndex}
                data-index={virtualRow.index}
                ref={rowVirtualizer.measureElement}
                className="flex"
                style={{
                  height: `${virtualRow.size}px`,
                }}
              >
                {/* Row header */}
                <div
                  onClick={(e) => handleRowHeaderClick(rowIndex, e.shiftKey)}
                  className={`border-border/70 text-muted-foreground sticky left-0 z-20 flex shrink-0 cursor-pointer items-center justify-center border-r border-b text-center text-xs font-medium select-none ${selectedRow === rowIndex ? 'bg-primary/20 text-foreground' : 'bg-muted/40'} hover:bg-muted transition-colors`}
                  style={{ width: ROW_HEADER_WIDTH, minWidth: ROW_HEADER_WIDTH }}
                >
                  {rowIndex + 1}
                </div>

                {/* Data cells */}
                {Array.from({ length: maxCols }).map((_, colIndex) => {
                  const isSelected = isCellSelected(rowIndex, colIndex)
                  const isFocused =
                    focusedCell?.rowIndex === rowIndex && focusedCell?.colIndex === colIndex
                  const isEditing =
                    editingCell?.rowIndex === rowIndex && editingCell?.colIndex === colIndex
                  const readOnly = isCellReadOnly(rowIndex, colIndex)
                  const colDef = columnDefs[colIndex]

                  return (
                    <div
                      key={colIndex}
                      style={{
                        width: columnWidths[colIndex],
                        minWidth: columnWidths[colIndex],
                        flexShrink: 0,
                      }}
                    >
                      <SpreadsheetCell
                        value={data[rowIndex]?.[colIndex] ?? ''}
                        rowIndex={rowIndex}
                        colIndex={colIndex}
                        readOnly={readOnly}
                        isLocked={isLocked}
                        isSelected={isSelected}
                        isFocused={isFocused}
                        isEditing={isEditing}
                        initialEditValue={
                          isEditing ? consumeInitialEditValue(rowIndex, colIndex) : undefined
                        }
                        kind={colDef?.kind}
                        min={colDef?.min}
                        max={colDef?.max}
                        step={colDef?.step}
                        selectOnFocus={colDef?.selectOnFocus}
                        onEdit={(value) => handleCellValueChange(rowIndex, colIndex, value)}
                        onSelect={handleCellClick}
                        onDoubleClick={handleCellDoubleClick}
                        onMouseDown={handleCellMouseDown}
                        onMouseEnter={handleCellMouseEnter}
                        onEndEdit={endEditingCell}
                        onCommitAndMove={(rowDelta: number, colDelta: number) => {
                          endEditingCell()
                          moveFocus(rowDelta, colDelta)
                        }}
                        cellRenderer={colDef?.cellRenderer}
                        rowData={rowData}
                      />
                    </div>
                  )
                })}

                {/* Delete column */}
                {allowRowDeletion && (
                  <div
                    style={{
                      width: DELETE_COLUMN_WIDTH,
                      minWidth: DELETE_COLUMN_WIDTH,
                      flexShrink: 0,
                    }}
                  >
                    <DeleteRowButton
                      rowIndex={rowIndex}
                      disabled={!canDeleteRow(rowIndex)}
                      onDelete={handleDeleteRow}
                    />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
