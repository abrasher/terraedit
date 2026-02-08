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
      <div className="border-border/70 bg-muted/40 flex h-full items-center justify-center border-r border-b">
        {/* Empty placeholder when disabled */}
      </div>
    )
  }

  return (
    <div className="border-border/70 bg-background flex h-full items-center justify-center border-r border-b">
      <button
        type="button"
        aria-label="Delete row"
        onClick={handleClick}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        className={`flex h-4 w-4 items-center justify-center rounded transition-colors duration-150 ${isHovered ? 'bg-destructive/10 text-destructive' : 'text-muted-foreground/50 hover:text-muted-foreground'} `}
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
