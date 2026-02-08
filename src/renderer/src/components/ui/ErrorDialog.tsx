/**
 * Error dialog component for displaying error messages to users.
 * Non-blocking alternative to alert().
 */

interface ErrorDialogProps {
  isOpen: boolean
  title: string
  message: string
  onClose: () => void
}

export function ErrorDialog({ isOpen, title, message, onClose }: ErrorDialogProps) {
  if (!isOpen) {
    return null
  }

  return (
    <div
      data-testid="error-dialog-overlay"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        data-testid="error-dialog"
        className="bg-card border-destructive/30 w-full max-w-md rounded-xl border p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Error icon */}
        <div className="mb-4 flex items-center gap-3">
          <div className="bg-destructive/15 flex h-10 w-10 items-center justify-center rounded-full">
            <svg
              className="text-destructive h-6 w-6"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
              />
            </svg>
          </div>
          <h2 data-testid="error-dialog-title" className="text-foreground text-xl font-bold">
            {title}
          </h2>
        </div>

        <p
          data-testid="error-dialog-message"
          className="text-muted-foreground mb-6 leading-relaxed whitespace-pre-wrap"
        >
          {message}
        </p>

        <div className="flex justify-end">
          <button
            data-testid="error-dialog-close"
            type="button"
            onClick={onClose}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/85 rounded-lg px-6 py-2 font-medium transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  )
}
