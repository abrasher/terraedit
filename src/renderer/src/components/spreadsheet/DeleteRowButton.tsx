import { useState, type MouseEvent } from 'react'

interface DeleteRowButtonProps {
  rowIndex: number
  disabled?: boolean | undefined
  onDelete: (rowIndex: number) => void
}

export function DeleteRowButton({ rowIndex, disabled = false, onDelete }: DeleteRowButtonProps) {
  const [isHovered, setIsHovered] = useState(false)

  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.preventDefault()
    e.stopPropagation()
    if (!disabled) {
      onDelete(rowIndex)
    }
  }

  if (disabled) {
    return (
      <div className="flex h-full items-center justify-center border-r border-b border-gray-200 bg-gray-50">
        {/* Empty placeholder when disabled */}
      </div>
    )
  }

  return (
    <div className="flex h-full items-center justify-center border-r border-b border-gray-200 bg-white">
      <button
        type="button"
        aria-label="Delete row"
        onClick={handleClick}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        className={`flex h-4 w-4 items-center justify-center rounded transition-colors duration-150 ${isHovered ? 'bg-red-50 text-red-600' : 'text-gray-300 hover:text-gray-500'} `}
      >
        <svg
          width="10"
          height="10"
          viewBox="0 0 12 12"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path d="M2 6H10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
    </div>
  )
}
