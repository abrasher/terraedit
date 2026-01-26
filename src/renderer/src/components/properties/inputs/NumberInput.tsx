/**
 * NumberInput - A labeled number input with suffix and commit callback.
 *
 * Features:
 * - Controlled input with local editing state for live preview
 * - onChange fires on every change (for live preview)
 * - onCommit fires on blur or Enter key (for undo recording)
 */

import { useCallback, useRef } from 'react'
import { Input } from '@renderer/components/ui/input'
import { Label } from '@renderer/components/ui/label'

export interface NumberInputProps {
  /** Label text displayed above the input */
  label: string
  /** Current value */
  value: number
  /** Called on every change for live preview */
  onChange: (value: number) => void
  /** Called on blur or Enter for undo recording */
  onCommit?: () => void
  /** Suffix text (e.g., "m" for meters, ":1" for ratios) */
  suffix?: string
  /** Minimum allowed value */
  min?: number
  /** Maximum allowed value */
  max?: number
  /** Step increment for the input */
  step?: number
  /** Input id for label association */
  id?: string
}

export function NumberInput({
  label,
  value,
  onChange,
  onCommit,
  suffix,
  min,
  max,
  step = 0.1,
  id,
}: NumberInputProps) {
  const inputId = id || `number-input-${label.toLowerCase().replaceAll(/\s+/g, '-')}`
  const lastCommittedValue = useRef(value)

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const newValue = Number.parseFloat(e.target.value)
      if (!Number.isNaN(newValue)) {
        // Apply min/max constraints
        const constrained = Math.max(min ?? -Infinity, Math.min(max ?? Infinity, newValue))
        onChange(constrained)
      }
    },
    [onChange, min, max]
  )

  const handleCommit = useCallback(() => {
    // Only commit if value actually changed
    if (value !== lastCommittedValue.current) {
      lastCommittedValue.current = value
      onCommit?.()
    }
  }, [value, onCommit])

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        handleCommit()
        ;(e.target as HTMLInputElement).blur()
      }
    },
    [handleCommit]
  )

  return (
    <div className="space-y-1.5">
      <Label htmlFor={inputId} className="text-xs">
        {label}
      </Label>
      <div className="flex items-center gap-1.5">
        <Input
          id={inputId}
          type="number"
          value={value}
          onChange={handleChange}
          onBlur={handleCommit}
          onKeyDown={handleKeyDown}
          min={min}
          max={max}
          step={step}
          className="w-full tabular-nums"
        />
        {suffix && (
          <span className="text-muted-foreground text-xs whitespace-nowrap">{suffix}</span>
        )}
      </div>
    </div>
  )
}
