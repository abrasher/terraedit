/**
 * LinkedNumberInputs - Two number inputs that can be linked together.
 *
 * When linked: single input that updates both values
 * When unlinked: two separate inputs
 */

import { useCallback, useRef } from 'react'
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
}: LinkedNumberInputsProps) {
  const lastCommittedLeft = useRef(leftValue)
  const lastCommittedRight = useRef(rightValue)

  const handleLinkedChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const newValue = Number.parseFloat(e.target.value)
      if (!Number.isNaN(newValue)) {
        const constrained = Math.max(min ?? -Infinity, Math.min(max ?? Infinity, newValue))
        onLeftChange(constrained)
        onRightChange(constrained)
      }
    },
    [onLeftChange, onRightChange, min, max]
  )

  const handleLeftChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const newValue = Number.parseFloat(e.target.value)
      if (!Number.isNaN(newValue)) {
        const constrained = Math.max(min ?? -Infinity, Math.min(max ?? Infinity, newValue))
        onLeftChange(constrained)
      }
    },
    [onLeftChange, min, max]
  )

  const handleRightChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const newValue = Number.parseFloat(e.target.value)
      if (!Number.isNaN(newValue)) {
        const constrained = Math.max(min ?? -Infinity, Math.min(max ?? Infinity, newValue))
        onRightChange(constrained)
      }
    },
    [onRightChange, min, max]
  )

  const handleCommit = useCallback(() => {
    // Only commit if values actually changed
    if (leftValue !== lastCommittedLeft.current || rightValue !== lastCommittedRight.current) {
      lastCommittedLeft.current = leftValue
      lastCommittedRight.current = rightValue
      onCommit?.()
    }
  }, [leftValue, rightValue, onCommit])

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        handleCommit()
        ;(e.target as HTMLInputElement).blur()
      }
    },
    [handleCommit]
  )

  if (linked) {
    // Single input mode - use leftValue as the displayed value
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
            value={leftValue}
            onChange={handleLinkedChange}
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
              value={leftValue}
              onChange={handleLeftChange}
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
        <div className="space-y-1">
          <Label className="text-muted-foreground text-[10px]">{rightLabel}</Label>
          <div className="flex items-center gap-1.5">
            <Input
              type="number"
              value={rightValue}
              onChange={handleRightChange}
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
      </div>
    </div>
  )
}
