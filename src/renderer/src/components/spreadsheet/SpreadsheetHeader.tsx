interface SpreadsheetHeaderProps {
  columnWidths: number[]
  columnNames: string[]
  onColumnClick: (colIndex: number, isShiftKey: boolean) => void
  selectedColumn: number | null
  showDeleteColumn?: boolean | undefined
  deleteColumnWidth?: number | undefined
}

const ROW_HEADER_WIDTH = 32

export function SpreadsheetHeader({
  columnWidths,
  columnNames,
  onColumnClick,
  selectedColumn,
  showDeleteColumn = false,
  deleteColumnWidth = 32,
}: SpreadsheetHeaderProps) {
  return (
    <div className="sticky top-0 z-30 flex select-none">
      {/* Row header corner cell */}
      <div
        className="sticky left-0 z-40 flex h-6 shrink-0 items-center justify-center border-r border-b border-gray-300 bg-gray-100 text-[10px] font-medium text-gray-500 select-none"
        style={{ width: ROW_HEADER_WIDTH, minWidth: ROW_HEADER_WIDTH }}
      >
        #
      </div>
      {/* Column headers */}
      {columnNames.map((name, index) => (
        <button
          key={index}
          type="button"
          onClick={(e) => onColumnClick(index, e.shiftKey)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onColumnClick(index, e.shiftKey)
            }
          }}
          className={`flex h-6 shrink-0 cursor-pointer items-center border-r border-b border-gray-300 px-1.5 text-left text-xs font-medium transition-colors select-none hover:bg-gray-100 ${selectedColumn === index ? 'bg-blue-200' : 'bg-gray-50'}`}
          style={{
            width: columnWidths[index],
            minWidth: columnWidths[index],
          }}
        >
          {name}
        </button>
      ))}
      {/* Delete column header */}
      {showDeleteColumn && (
        <div
          className="flex h-6 shrink-0 items-center border-r border-b border-gray-300 bg-gray-50"
          style={{ width: deleteColumnWidth, minWidth: deleteColumnWidth }}
        />
      )}
    </div>
  )
}
