import { Moon, Sun } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import type { Theme } from '@renderer/hooks/useTheme'

interface ThemeToggleProps {
  theme: Theme
  onToggle: () => void
  className?: string
  compact?: boolean
  'data-testid'?: string
}

export function ThemeToggle({
  theme,
  onToggle,
  className,
  compact = false,
  'data-testid': testId,
}: ThemeToggleProps) {
  const nextMode = theme === 'dark' ? 'light' : 'dark'

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={`Switch to ${nextMode} mode`}
      title={`Switch to ${nextMode} mode`}
      data-testid={testId}
      className={cn(
        'border-border/80 bg-card/80 text-foreground hover:bg-accent/70 hover:text-accent-foreground inline-flex cursor-pointer items-center gap-2 rounded-md border shadow-sm backdrop-blur transition-colors',
        compact ? 'h-8 w-8 justify-center p-0' : 'h-8 px-2.5 text-xs font-medium',
        className
      )}
    >
      {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
      {!compact && <span>{theme === 'dark' ? 'Dark' : 'Light'} mode</span>}
    </button>
  )
}
