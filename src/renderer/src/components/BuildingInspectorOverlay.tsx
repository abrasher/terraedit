import { useEffect, useMemo, useState } from 'react'

import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { Switch } from '@renderer/components/ui/switch'
import type { MapContentResult } from '@renderer/components/MapContent'

interface BuildingInspectorOverlayProps {
  inspector: MapContentResult['buildingInspector']
  isPending: boolean
  onClose: () => void
  onToggleEnabled: () => void
  onSetHeight: (heightM: number) => void
  onClearHeightOverride: () => void
  onRemove: () => void
}

function formatGroupLabel(sourceImportId: string | null): string {
  if (!sourceImportId) return 'Manual'
  return sourceImportId.length <= 22
    ? sourceImportId
    : `${sourceImportId.slice(0, 16)}...${sourceImportId.slice(-4)}`
}

export function BuildingInspectorOverlay({
  inspector,
  isPending,
  onClose,
  onToggleEnabled,
  onSetHeight,
  onClearHeightOverride,
  onRemove,
}: BuildingInspectorOverlayProps) {
  const [heightDraft, setHeightDraft] = useState('')

  useEffect(() => {
    if (!inspector) return
    setHeightDraft(inspector.heightM.toFixed(2))
  }, [inspector])

  const positionStyle = useMemo(() => {
    if (!inspector) return undefined
    return {
      left: `${Math.round(inspector.pixel.x + 12)}px`,
      top: `${Math.round(inspector.pixel.y - 12)}px`,
      transform: 'translate(0, -100%)',
    }
  }, [inspector])

  if (!inspector) return null

  return (
    <div
      className="border-border/80 bg-card/95 pointer-events-auto absolute z-30 w-72 rounded-md border p-3 shadow-xl backdrop-blur"
      style={positionStyle}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-xs font-semibold" title={inspector.buildingId}>
            {inspector.buildingId}
          </div>
          <div className="text-muted-foreground text-[11px]">
            Group: {formatGroupLabel(inspector.sourceImportId)}
          </div>
        </div>
        <Button variant="ghost" size="sm" className="h-6 px-2 text-[11px]" onClick={onClose}>
          Close
        </Button>
      </div>

      <div className="mb-2 flex items-center justify-between rounded-md border px-2 py-1.5">
        <div className="text-[11px]">Enabled</div>
        <Switch
          size="sm"
          checked={inspector.enabled}
          disabled={isPending}
          onCheckedChange={onToggleEnabled}
        />
      </div>

      <div className="space-y-1">
        <div className="text-[11px]">Building Height Override (m)</div>
        <div className="grid grid-cols-[1fr_auto_auto] gap-2">
          <Input
            type="number"
            step="0.1"
            min="0.1"
            className="h-7 text-xs"
            value={heightDraft}
            onChange={(event) => setHeightDraft(event.target.value)}
            disabled={isPending}
          />
          <Button
            variant="secondary"
            size="sm"
            className="h-7 px-2 text-[11px]"
            onClick={() => {
              const parsed = Number(heightDraft)
              if (!Number.isFinite(parsed) || parsed <= 0) return
              onSetHeight(parsed)
            }}
            disabled={isPending}
          >
            Apply
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-7 px-2 text-[11px]"
            onClick={onClearHeightOverride}
            disabled={isPending || !inspector.heightOverridden}
          >
            Clear
          </Button>
        </div>
      </div>

      <div className="text-muted-foreground mt-2 space-y-0.5 text-[11px]">
        <div>Effective Height: {inspector.heightM.toFixed(2)} m</div>
        <div>
          Source Height:{' '}
          {inspector.sourceHeightM != null ? `${inspector.sourceHeightM.toFixed(2)} m` : 'none'}
        </div>
        <div>Roof: {inspector.roofElevationM.toFixed(2)} m</div>
      </div>

      <Button
        variant="ghost"
        size="sm"
        className="text-destructive hover:text-destructive mt-3 h-7 px-2 text-[11px]"
        onClick={onRemove}
        disabled={isPending}
      >
        Remove Building
      </Button>
    </div>
  )
}
