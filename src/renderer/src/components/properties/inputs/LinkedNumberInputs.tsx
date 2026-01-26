/**
 * LinkedNumberInputs - Two number inputs that can be linked together.
 *
 * When linked: single input that updates both values
 * When unlinked: two separate inputs
 *
 * Features:
 * - Local string state for display, allowing empty/invalid values during editing
 * - Shows invalid state styling when value is empty or invalid
 * - Resets to last valid value on blur if invalid
 * - Escape key resets and blurs
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Unlink } from 'lucide-react'
import { Input } from '@renderer/components/ui/input'
import { Label } from '@renderer/components/ui/label'
import { Button } from '@renderer/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'

export interface LinkedNumberInputsProps {
  /** Main label for the combined input group */
  label: string
  /** Label for the left/first value (shown when unlinked) */
  leftLabel: string
  /** Label for the right/second value (shown when unlinked) */
  rightLabel: string
  /** Current left value */
  leftValue: number
  /** Current right value */
  rightValue: number
  /** Called when left value changes */
  onLeftChange: (value: number) => void
  /** Called when right value changes */
  onRightChange: (value: number) => void
  /** Called on blur or Enter for undo recording */
  onCommit?: () => void
  /** Suffix text (e.g., ":1" for ratios) */
  suffix?: string
  /** Whether the two values are linked */
  linked: boolean
  /** Called when link toggle is clicked */
  onLinkToggle: () => void
  /** Minimum allowed value */
  min?: number
  /** Maximum allowed value */
  max?: number
  /** Step increment */
  step?: number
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

export function LinkedNumberInputs({
  label,
  leftLabel,
  rightLabel,
  leftValue,
  rightValue,
  onLeftChange,
  onRightChange,
  onCommit,
  suffix,
  linked,
  onLinkToggle,
  min,
  max,
  step = 0.1,
  selectOnFocus = false,
}: LinkedNumberInputsProps) {
  // Track the values at focus time to detect if a commit is actually needed
  const leftAtFocus = useRef(leftValue)
  const rightAtFocus = useRef(rightValue)

  // Track whether user is actively editing (focused and made changes)
  const isEditing = useRef(false)

  // Local string state for display - allows empty/invalid during editing
  const [leftDisplay, setLeftDisplay] = useState(String(leftValue))
  const [rightDisplay, setRightDisplay] = useState(String(rightValue))

  // Sync display values when external values change (e.g., undo, selection change)
  useEffect(() => {
    setLeftDisplay(String(leftValue))
    // If not currently editing, also reset the baseline
    if (!isEditing.current) {
      leftAtFocus.current = leftValue
    }
  }, [leftValue])

  useEffect(() => {
    setRightDisplay(String(rightValue))
    if (!isEditing.current) {
      rightAtFocus.current = rightValue
    }
  }, [rightValue])

  // Derived state: are current display values valid?
  const isLeftValid = parseValue(leftDisplay, min, max) !== null
  const isRightValid = parseValue(rightDisplay, min, max) !== null

  const handleLinkedChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const rawValue = e.target.value
      setLeftDisplay(rawValue)
      setRightDisplay(rawValue)

      const parsed = parseValue(rawValue, min, max)
      if (parsed !== null) {
        onLeftChange(parsed)
        onRightChange(parsed)
      }
    },
    [onLeftChange, onRightChange, min, max]
  )

  const handleLeftChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const rawValue = e.target.value
      setLeftDisplay(rawValue)

      const parsed = parseValue(rawValue, min, max)
      if (parsed !== null) {
        onLeftChange(parsed)
      }
    },
    [onLeftChange, min, max]
  )

  const handleRightChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const rawValue = e.target.value
      setRightDisplay(rawValue)

      const parsed = parseValue(rawValue, min, max)
      if (parsed !== null) {
        onRightChange(parsed)
      }
    },
    [onRightChange, min, max]
  )

  const handleCommit = useCallback(() => {
    const parsedLeft = parseValue(leftDisplay, min, max)
    const parsedRight = parseValue(rightDisplay, min, max)

    // Only commit if both are valid and at least one changed from when editing started
    if (
      parsedLeft !== null &&
      parsedRight !== null &&
      (parsedLeft !== leftAtFocus.current || parsedRight !== rightAtFocus.current)
    ) {
      // Update refs to prevent duplicate commits (Enter + blur)
      leftAtFocus.current = parsedLeft
      rightAtFocus.current = parsedRight
      onCommit?.()
    }
  }, [leftDisplay, rightDisplay, min, max, onCommit])

  const handleLinkedBlur = useCallback(() => {
    const parsed = parseValue(leftDisplay, min, max)
    if (parsed === null) {
      // Reset to last valid value
      setLeftDisplay(String(leftValue))
      setRightDisplay(String(rightValue))
    } else {
      handleCommit()
    }
    isEditing.current = false
  }, [leftDisplay, min, max, leftValue, rightValue, handleCommit])

  const handleLeftBlur = useCallback(() => {
    const parsed = parseValue(leftDisplay, min, max)
    if (parsed === null) {
      setLeftDisplay(String(leftValue))
    } else {
      handleCommit()
    }
    isEditing.current = false
  }, [leftDisplay, min, max, leftValue, handleCommit])

  const handleRightBlur = useCallback(() => {
    const parsed = parseValue(rightDisplay, min, max)
    if (parsed === null) {
      setRightDisplay(String(rightValue))
    } else {
      handleCommit()
    }
    isEditing.current = false
  }, [rightDisplay, min, max, rightValue, handleCommit])

  const handleLinkedKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        const parsed = parseValue(leftDisplay, min, max)
        if (parsed !== null) {
          handleCommit()
          e.currentTarget.blur()
        }
      } else if (e.key === 'Escape') {
        setLeftDisplay(String(leftValue))
        setRightDisplay(String(rightValue))
        e.currentTarget.blur()
      }
    },
    [leftDisplay, min, max, leftValue, rightValue, handleCommit]
  )

  const handleLeftKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        const parsed = parseValue(leftDisplay, min, max)
        if (parsed !== null) {
          handleCommit()
          e.currentTarget.blur()
        }
      } else if (e.key === 'Escape') {
        setLeftDisplay(String(leftValue))
        e.currentTarget.blur()
      }
    },
    [leftDisplay, min, max, leftValue, handleCommit]
  )

  const handleRightKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        const parsed = parseValue(rightDisplay, min, max)
        if (parsed !== null) {
          handleCommit()
          e.currentTarget.blur()
        }
      } else if (e.key === 'Escape') {
        setRightDisplay(String(rightValue))
        e.currentTarget.blur()
      }
    },
    [rightDisplay, min, max, rightValue, handleCommit]
  )

  const handleLinkedFocus = useCallback(
    (e: React.FocusEvent<HTMLInputElement>) => {
      // Capture the values when user starts editing
      leftAtFocus.current = leftValue
      rightAtFocus.current = rightValue
      isEditing.current = true
      if (selectOnFocus) {
        e.target.select()
      }
    },
    [selectOnFocus, leftValue, rightValue]
  )

  const handleLeftFocus = useCallback(
    (e: React.FocusEvent<HTMLInputElement>) => {
      leftAtFocus.current = leftValue
      rightAtFocus.current = rightValue
      isEditing.current = true
      if (selectOnFocus) {
        e.target.select()
      }
    },
    [selectOnFocus, leftValue, rightValue]
  )

  const handleRightFocus = useCallback(
    (e: React.FocusEvent<HTMLInputElement>) => {
      leftAtFocus.current = leftValue
      rightAtFocus.current = rightValue
      isEditing.current = true
      if (selectOnFocus) {
        e.target.select()
      }
    },
    [selectOnFocus, leftValue, rightValue]
  )

  if (linked) {
    // Single input mode - use leftDisplay as the displayed value
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label className="text-xs">{label}</Label>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-5 w-5 p-0"
                onClick={onLinkToggle}
                aria-label="Unlink slopes"
              >
                <Link className="h-3 w-3" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              <p>Unlink left and right</p>
            </TooltipContent>
          </Tooltip>
        </div>
        <div className="flex items-center gap-1.5">
          <Input
            type="number"
            value={leftDisplay}
            onChange={handleLinkedChange}
            onBlur={handleLinkedBlur}
            onKeyDown={handleLinkedKeyDown}
            onFocus={handleLinkedFocus}
            min={min}
            max={max}
            step={step}
            aria-invalid={!isLeftValid}
            className="w-full tabular-nums"
          />
          {suffix && (
            <span className="text-muted-foreground text-xs whitespace-nowrap">{suffix}</span>
          )}
        </div>
      </div>
    )
  }

  // Unlinked mode - two separate inputs
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <Label className="text-xs">{label}</Label>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-5 w-5 p-0"
              onClick={onLinkToggle}
              aria-label="Link slopes"
            >
              <Unlink className="text-muted-foreground h-3 w-3" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            <p>Link left and right</p>
          </TooltipContent>
        </Tooltip>
      </div>
      <div className="space-y-2">
        <div className="space-y-1">
          <Label className="text-muted-foreground text-[10px]">{leftLabel}</Label>
          <div className="flex items-center gap-1.5">
            <Input
              type="number"
              value={leftDisplay}
              onChange={handleLeftChange}
              onBlur={handleLeftBlur}
              onKeyDown={handleLeftKeyDown}
              onFocus={handleLeftFocus}
              min={min}
              max={max}
              step={step}
              aria-invalid={!isLeftValid}
              className="w-full tabular-nums"
            />
            {suffix && (
              <span className="text-muted-foreground text-xs whitespace-nowrap">{suffix}</span>
            )}
          </div>
        </div>
        <div className="space-y-1">
          <Label className="text-muted-foreground text-[10px]">{rightLabel}</Label>
          <div className="flex items-center gap-1.5">
            <Input
              type="number"
              value={rightDisplay}
              onChange={handleRightChange}
              onBlur={handleRightBlur}
              onKeyDown={handleRightKeyDown}
              onFocus={handleRightFocus}
              min={min}
              max={max}
              step={step}
              aria-invalid={!isRightValid}
              className="w-full tabular-nums"
            />
            {suffix && (
              <span className="text-muted-foreground text-xs whitespace-nowrap">{suffix}</span>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
