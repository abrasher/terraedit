/**
 * ReadOnlyField - A simple display field for read-only values.
 *
 * Used for displaying elevation values which are sampled from terrain
 * and cannot be edited directly.
 */

import { Label } from '@renderer/components/ui/label'

export interface ReadOnlyFieldProps {
  /** Label text displayed above the value */
  label: string
  /** Value to display */
  value: string
}

export function ReadOnlyField({ label, value }: ReadOnlyFieldProps) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      <div className="bg-muted/30 rounded-md border px-2 py-1.5">
        <span className="text-muted-foreground text-xs tabular-nums">{value}</span>
      </div>
    </div>
  )
}
