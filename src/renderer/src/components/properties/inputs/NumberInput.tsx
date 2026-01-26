/**
 * NumberInput - A labeled number input with suffix and commit callback.
 *
 * Features:
 * - Local string state for display, allowing empty/invalid values during editing
 * - onChange fires on every valid change (for live preview)
 * - onCommit fires on blur (if valid) or Enter key (for undo recording)
 * - Shows invalid state styling when value is empty or invalid
 * - Resets to last valid value on blur if invalid
 * - Escape key resets and blurs
 */

import { useCallback, useEffect, useRef, useState } from 'react'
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
  /** Select all text when input receives focus (default: false) */
  selectOnFocus?: boolean
}

/** Parse and validate a display value, returning the constrained number or null if invalid */
function parseValue(displayValue: string, min?: number, max?: number): number | null {
  const trimmed = displayValue.trim()
  if (trimmed === '') return null
  const parsed = Number.parseFloat(trimmed)
  if (Number.isNaN(parsed)) return null
  return Math.max(min ?? -Infinity, Math.min(max ?? Infinity, parsed))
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
  selectOnFocus = false,
}: NumberInputProps) {
  const inputId = id || `number-input-${label.toLowerCase().replaceAll(/\s+/g, '-')}`
  const inputRef = useRef<HTMLInputElement>(null)

  // Local string state for display - allows empty/invalid during editing
  const [displayValue, setDisplayValue] = useState(String(value))

  // Track the value at focus time to detect if a commit is actually needed
  const valueAtFocus = useRef(value)

  // Sync displayValue when external value changes (e.g., undo, selection change)
  useEffect(() => {
    setDisplayValue(String(value))
  }, [value])

  // Derived state: is current display value valid?
  const isValid = parseValue(displayValue, min, max) !== null

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const rawValue = e.target.value
      setDisplayValue(rawValue) // Always allow typing

      // Only propagate valid numbers for live preview
      const parsed = parseValue(rawValue, min, max)
      if (parsed !== null) {
        onChange(parsed)
      }
    },
    [onChange, min, max]
  )

  const handleFocus = useCallback(
    (e: React.FocusEvent<HTMLInputElement>) => {
      // Capture the value when user starts editing
      valueAtFocus.current = value
      if (selectOnFocus) {
        e.target.select()
      }
    },
    [selectOnFocus, value]
  )

  const handleCommit = useCallback(() => {
    const parsed = parseValue(displayValue, min, max)
    // Only commit if value actually changed from when editing started
    if (parsed !== null && parsed !== valueAtFocus.current) {
      valueAtFocus.current = parsed // Prevent duplicate commits (Enter + blur)
      onCommit?.()
    }
  }, [displayValue, min, max, onCommit])

  const handleBlur = useCallback(() => {
    const parsed = parseValue(displayValue, min, max)
    if (parsed === null) {
      // Reset to last valid value
      setDisplayValue(String(value))
    } else {
      // Commit the valid value
      handleCommit()
    }
  }, [displayValue, min, max, value, handleCommit])

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        const parsed = parseValue(displayValue, min, max)
        if (parsed !== null) {
          handleCommit()
          e.currentTarget.blur()
        }
        // If invalid, do nothing - let user keep editing
      } else if (e.key === 'Escape') {
        // Reset to last valid value and blur
        setDisplayValue(String(value))
        e.currentTarget.blur()
      }
    },
    [displayValue, min, max, value, handleCommit]
  )

  return (
    <div className="space-y-1.5">
      <Label htmlFor={inputId} className="text-xs">
        {label}
      </Label>
      <div className="flex items-center gap-1.5">
        <Input
          ref={inputRef}
          id={inputId}
          type="number"
          value={displayValue}
          onChange={handleChange}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          onFocus={handleFocus}
          min={min}
          max={max}
          step={step}
          aria-invalid={!isValid}
          className="w-full tabular-nums"
        />
        {suffix && (
          <span className="text-muted-foreground text-xs whitespace-nowrap">{suffix}</span>
        )}
      </div>
    </div>
  )
}
