import { useEffect, useRef, useState, type ReactNode } from 'react'

interface SpreadsheetCellProps {
  value: string
  rowIndex: number
  colIndex: number
  initialEditValue?: string | null | undefined
  kind?: 'text' | 'number' | undefined
  min?: number | undefined
  max?: number | undefined
  step?: number | undefined
  selectOnFocus?: boolean | undefined
  readOnly?: boolean | undefined
  isLocked?: boolean | undefined
  isSelected?: boolean | undefined
  isFocused?: boolean | undefined
  isEditing?: boolean | undefined
  onEdit: (value: string) => void
  onEndEdit: () => void
  onCommitAndMove: (rowDelta: number, colDelta: number) => void
  onSelect: (rowIndex: number, colIndex: number, isShiftKey: boolean) => void
  onDoubleClick: (rowIndex: number, colIndex: number) => void
  onMouseDown?: ((rowIndex: number, colIndex: number) => void) | undefined
  onMouseEnter?: ((rowIndex: number, colIndex: number) => void) | undefined
  cellRenderer?: ((value: string, rowData: string[]) => ReactNode) | undefined
  rowData?: string[] | undefined
}

function parseNumberValue(displayValue: string, min?: number, max?: number): number | null {
  const trimmed = displayValue.trim()
  if (trimmed === '') return null
  const parsed = Number.parseFloat(trimmed)
  if (Number.isNaN(parsed)) return null
  return Math.max(min ?? -Infinity, Math.min(max ?? Infinity, parsed))
}

export function SpreadsheetCell({
  value,
  rowIndex,
  colIndex,
  initialEditValue,
  kind = 'text',
  min,
  max,
  step,
  selectOnFocus = false,
  readOnly = false,
  isLocked = false,
  isSelected = false,
  isFocused = false,
  isEditing = false,
  onEdit,
  onEndEdit,
  onCommitAndMove,
  onSelect,
  onDoubleClick,
  onMouseDown,
  onMouseEnter,
  cellRenderer,
  rowData,
}: SpreadsheetCellProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  // Counter to force input remount on new edit session (must be state since it's used in render)
  const [editSession, setEditSession] = useState(0)
  // Track previous isEditing state to detect transitions
  const [wasEditing, setWasEditing] = useState(false)

  // Detect edit mode transitions and update session counter
  if (isEditing && !wasEditing) {
    setWasEditing(true)
    setEditSession((s) => s + 1)
  } else if (!isEditing && wasEditing) {
    setWasEditing(false)
  }

  // Focus and select input when editing starts (syncs to DOM, which is allowed)
  // This runs after input mounts/remounts due to editSession key change
  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus()
      if (selectOnFocus) {
        inputRef.current.select()
      }
    }
  }, [isEditing, selectOnFocus, editSession])

  // Helper to read current input value
  const getInputValue = () => inputRef.current?.value ?? value

  const handleClick = (e: React.MouseEvent) => {
    onSelect(rowIndex, colIndex, e.shiftKey)
  }

  const handleDoubleClick = () => {
    if (!readOnly && !isLocked) {
      onDoubleClick(rowIndex, colIndex)
    }
  }

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button === 0 && onMouseDown) {
      onMouseDown(rowIndex, colIndex)
    }
  }

  const handleMouseEnter = () => {
    onMouseEnter?.(rowIndex, colIndex)
  }

  const handleInputBlur = () => {
    const currentValue = getInputValue()
    if (kind === 'number') {
      const parsed = parseNumberValue(currentValue, min, max)
      if (parsed === null) {
        // Invalid number - just close without updating
        onEndEdit()
        return
      }
      // Ensure underlying value is normalized
      onEdit(String(parsed))
      onEndEdit()
      return
    }

    // For text cells, also call onEdit before commit
    onEdit(currentValue)
    onEndEdit()
  }

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const currentValue = getInputValue()
    switch (e.key) {
      case 'Enter': {
        if (kind === 'number') {
          const parsed = parseNumberValue(currentValue, min, max)
          if (parsed === null) return
          onEdit(String(parsed))
        } else {
          onEdit(currentValue)
        }

        e.preventDefault()
        e.stopPropagation()
        onCommitAndMove(1, 0)

        break
      }
      case 'Tab': {
        if (kind === 'number') {
          const parsed = parseNumberValue(currentValue, min, max)
          if (parsed === null) return
          onEdit(String(parsed))
        } else {
          onEdit(currentValue)
        }

        e.preventDefault()
        e.stopPropagation()
        onCommitAndMove(0, e.shiftKey ? -1 : 1)

        break
      }
      case 'Escape': {
        e.preventDefault()
        e.stopPropagation()
        // Just close - input will remount with fresh defaultValue next time
        onEndEdit()

        break
      }
      // No default
    }
  }

  // Determine background color
  const getBgClass = () => {
    if (isSelected) return 'bg-primary/15'
    if (readOnly || isLocked) return 'bg-muted/40'
    return 'bg-background'
  }

  // Use custom renderer if provided and not editing
  if (cellRenderer && !isEditing && rowData) {
    return (
      <div
        tabIndex={-1}
        onClick={handleClick}
        onDoubleClick={handleDoubleClick}
        onMouseDown={handleMouseDown}
        onMouseEnter={handleMouseEnter}
        className={`border-border/70 text-foreground flex min-h-[24px] items-center border-r border-b px-1.5 py-0.5 text-xs outline-none select-none ${getBgClass()} ${readOnly || isLocked ? 'cursor-not-allowed opacity-85' : ''} ${isFocused ? 'ring-primary z-10 ring-2 ring-inset' : ''} `}
        data-row-index={rowIndex}
        data-col-index={colIndex}
      >
        {cellRenderer(value, rowData)}
      </div>
    )
  }

  if (isEditing && !readOnly && !isLocked) {
    return (
      <div className="relative min-h-[24px]">
        <input
          key={editSession}
          ref={inputRef}
          type={kind === 'number' ? 'number' : 'text'}
          defaultValue={initialEditValue ?? value}
          onBlur={handleInputBlur}
          onKeyDown={handleInputKeyDown}
          className="text-foreground absolute inset-0 z-20 h-full w-full bg-transparent px-1.5 py-0.5 text-xs outline-none"
          min={kind === 'number' ? min : undefined}
          max={kind === 'number' ? max : undefined}
          step={kind === 'number' ? step : undefined}
        />
      </div>
    )
  }

  return (
    <div
      tabIndex={-1}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      onMouseDown={handleMouseDown}
      onMouseEnter={handleMouseEnter}
      className={`border-border/70 text-foreground flex min-h-[24px] items-center overflow-hidden border-r border-b px-1.5 py-0.5 text-xs outline-none select-none ${getBgClass()} ${readOnly || isLocked ? 'cursor-not-allowed opacity-85' : ''} ${isFocused ? 'ring-primary z-10 ring-2 ring-inset' : ''} `}
      data-row-index={rowIndex}
      data-col-index={colIndex}
    >
      <span className="w-full truncate">{value}</span>
    </div>
  )
}
