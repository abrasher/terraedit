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
        className="w-full max-w-md rounded-xl border border-slate-700 bg-slate-900 p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 data-testid="dialog-title" className="mb-4 text-xl font-bold text-slate-100">
          {title}
        </h2>

        <form onSubmit={handleSubmit}>
          <input
            data-testid="dialog-input"
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder={placeholder}
            className="mb-4 w-full rounded-lg border border-slate-700 bg-slate-950 px-4 py-3 text-slate-100 placeholder-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none"
            autoFocus
          />

          <div className="flex justify-end gap-3">
            <button
              data-testid="dialog-cancel"
              type="button"
              onClick={handleCancel}
              className="rounded-lg border border-slate-700 px-4 py-2 text-slate-300 transition-colors hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              data-testid="dialog-confirm"
              type="submit"
              disabled={!inputValue.trim()}
              className="rounded-lg bg-blue-600 px-4 py-2 font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Create
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
