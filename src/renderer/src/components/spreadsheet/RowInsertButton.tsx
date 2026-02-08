import { useState, type MouseEvent } from 'react'

interface RowInsertButtonProps {
  rowIndex: number
  rowHeight: number
  rowHeaderWidth?: number | undefined
  onInsert: (atRowIndex: number) => void
}

export function RowInsertButton({
  rowIndex,
  rowHeight,
  rowHeaderWidth = 32,
  onInsert,
}: RowInsertButtonProps) {
  const [isHovered, setIsHovered] = useState(false)

  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.preventDefault()
    e.stopPropagation()
    onInsert(rowIndex)
  }

  return (
    <div
      data-insert-row-index={rowIndex}
      className="pointer-events-none absolute right-0 left-0 z-30"
      style={{
        top: rowIndex * rowHeight,
        height: 16,
        transform: 'translateY(-50%)',
      }}
    >
      {/* Clickable hit area - constrained to row header */}
      <button
        type="button"
        aria-label="Add row"
        className="pointer-events-auto absolute top-0 bottom-0 left-0 cursor-pointer focus:outline-none"
        style={{ width: rowHeaderWidth }}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        onFocus={() => setIsHovered(true)}
        onBlur={() => setIsHovered(false)}
        onClick={handleClick}
      />

      {/* Insertion line - spans full width when hovered */}
      <div
        aria-hidden="true"
        className={`absolute top-1/2 h-0.5 -translate-y-1/2 transition-all duration-150 ease-out ${
          isHovered ? 'bg-primary right-0 left-0' : 'right-0 left-0 bg-transparent'
        }`}
      />

      {/* Plus button - centered in the row header */}
      <div
        aria-hidden="true"
        className={`absolute top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full transition-all duration-150 ease-out ${
          isHovered
            ? 'bg-primary text-primary-foreground h-4 w-4 shadow-sm'
            : 'bg-primary text-primary-foreground h-0 w-0'
        }`}
        style={{ left: rowHeaderWidth / 2 }}
      >
        <svg
          width="10"
          height="10"
          viewBox="0 0 12 12"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={`transition-opacity duration-100 ${isHovered ? 'opacity-100' : 'opacity-0'}`}
        >
          <path d="M6 2V10M2 6H10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </div>
    </div>
  )
}
