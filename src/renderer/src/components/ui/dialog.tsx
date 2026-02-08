import { useState } from 'react'

interface DialogProps {
  isOpen: boolean
  title: string
  defaultValue?: string
  placeholder?: string
  onConfirm: (value: string) => void
  onCancel: () => void
}

export function Dialog({
  isOpen,
  title,
  defaultValue = '',
  placeholder = '',
  onConfirm,
  onCancel,
}: DialogProps) {
  const [inputValue, setInputValue] = useState(defaultValue)

  if (!isOpen) {
    return null
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (inputValue.trim()) {
      onConfirm(inputValue.trim())
    }
  }

  function handleCancel() {
    setInputValue(defaultValue)
    onCancel()
  }

  return (
    <div
      data-testid="dialog-overlay"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm"
      onClick={handleCancel}
    >
      <div
        data-testid="dialog"
        className="bg-card border-border/80 w-full max-w-md rounded-xl border p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 data-testid="dialog-title" className="text-foreground mb-4 text-xl font-bold">
          {title}
        </h2>

        <form onSubmit={handleSubmit}>
          <input
            data-testid="dialog-input"
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder={placeholder}
            className="bg-background border-border focus:border-primary/80 focus:ring-primary/20 text-foreground placeholder:text-muted-foreground mb-4 w-full rounded-lg border px-4 py-3 focus:ring-2 focus:outline-none"
            autoFocus
          />

          <div className="flex justify-end gap-3">
            <button
              data-testid="dialog-cancel"
              type="button"
              onClick={handleCancel}
              className="border-border text-muted-foreground hover:bg-accent hover:text-accent-foreground rounded-lg border px-4 py-2 transition-colors"
            >
              Cancel
            </button>
            <button
              data-testid="dialog-confirm"
              type="submit"
              disabled={!inputValue.trim()}
              className="bg-primary text-primary-foreground hover:bg-primary/85 rounded-lg px-4 py-2 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
            >
              Create
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
