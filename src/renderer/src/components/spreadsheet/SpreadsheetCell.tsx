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

  const [displayValue, setDisplayValue] = useState(value)
  // Track if we've initialized editing for this session to prevent re-selecting on parent updates
  const hasInitializedRef = useRef(false)

  // Sync display when not actively editing
  useEffect(() => {
    if (!isEditing) {
      setDisplayValue(value)
    }
  }, [value, isEditing])

  useEffect(() => {
    if (!isEditing) {
      // Reset initialization flag when editing ends
      hasInitializedRef.current = false
      return
    }

    // Only run initialization once per edit session
    if (hasInitializedRef.current) return
    hasInitializedRef.current = true

    if (inputRef.current) {
      setDisplayValue(value)
      inputRef.current.focus()
      if (selectOnFocus) {
        inputRef.current.select()
      }

      if (initialEditValue !== undefined && initialEditValue !== null) {
        setDisplayValue(initialEditValue)
        // Note: onEdit is NOT called here anymore - we only propagate on blur/Enter/Tab
      }
    }
  }, [isEditing, selectOnFocus, value, initialEditValue])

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
    if (kind === 'number') {
      const parsed = parseNumberValue(displayValue, min, max)
      if (parsed === null) {
        // Reset to last valid value
        setDisplayValue(value)
        onEndEdit()
        return
      }
      // Ensure underlying value is normalized
      onEdit(String(parsed))
      onEndEdit()
      return
    }

    // For text cells, also call onEdit before commit
    onEdit(displayValue)
    onEndEdit()
  }

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      if (kind === 'number') {
        const parsed = parseNumberValue(displayValue, min, max)
        if (parsed === null) return
        onEdit(String(parsed))
      } else {
        onEdit(displayValue)
      }

      e.preventDefault()
      e.stopPropagation()
      onCommitAndMove(1, 0)
    } else if (e.key === 'Tab') {
      if (kind === 'number') {
        const parsed = parseNumberValue(displayValue, min, max)
        if (parsed === null) return
        onEdit(String(parsed))
      } else {
        onEdit(displayValue)
      }

      e.preventDefault()
      e.stopPropagation()
      onCommitAndMove(0, e.shiftKey ? -1 : 1)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      setDisplayValue(value)
      onEndEdit()
    }
  }

  // Determine background color
  const getBgClass = () => {
    if (isSelected) return 'bg-blue-100/50'
    if (readOnly || isLocked) return 'bg-gray-100/80'
    return 'bg-white'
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
        className={`flex min-h-[24px] items-center border-r border-b border-gray-200 px-1.5 py-0.5 text-xs outline-none select-none ${getBgClass()} ${readOnly || isLocked ? 'cursor-not-allowed opacity-85' : ''} ${isFocused ? 'z-10 ring-2 ring-blue-600 ring-inset' : ''} `}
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
          ref={inputRef}
          type={kind === 'number' ? 'number' : 'text'}
          value={displayValue}
          onChange={(e) => {
            // Only update local display value during typing
            // onEdit is NOT called here - we only propagate on blur/Enter/Tab
            setDisplayValue(e.target.value)
          }}
          onBlur={handleInputBlur}
          onKeyDown={handleInputKeyDown}
          className="absolute inset-0 z-20 h-full w-full bg-transparent px-1.5 py-0.5 text-xs outline-none"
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
      className={`flex min-h-[24px] items-center overflow-hidden border-r border-b border-gray-200 px-1.5 py-0.5 text-xs outline-none select-none ${getBgClass()} ${readOnly || isLocked ? 'cursor-not-allowed opacity-85' : ''} ${isFocused ? 'z-10 ring-2 ring-blue-600 ring-inset' : ''} `}
      data-row-index={rowIndex}
      data-col-index={colIndex}
    >
      <span className="w-full truncate">{value}</span>
    </div>
  )
}
