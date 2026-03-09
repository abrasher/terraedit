import { useCallback, useEffect, useMemo, useState } from 'react'
import { Building2, Loader2, Upload } from 'lucide-react'

import { importShapefile } from '@renderer/lib/api/generated'
import type { DrawMode } from '@renderer/components/FloatingToolbar'
import { useBuildingsStore } from '@renderer/stores/buildings'
import { listBuildingGroups } from '@renderer/lib/buildings/api'
import {
  mutateSetBuildingGroupHeightOverride,
  mutateSetBuildingsLayerLock,
} from '@renderer/lib/buildings/mutations'
import { pushBuildingUndo } from '@renderer/lib/buildings/undo'
import { getUndoManager } from '@renderer/lib/undo'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { Label } from '@renderer/components/ui/label'
import { Switch } from '@renderer/components/ui/switch'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { cn } from '@renderer/lib/utils'

interface BuildingsPanelProps {
  drawMode: DrawMode
  onDrawModeChange: (mode: DrawMode) => void
  onError: (title: string, message: string) => void
}

const MANUAL_GROUP_ID = '__manual__'

function getApiErrorMessage(response: unknown, fallback: string): string {
  const body = (response as { data?: { error?: { message?: string } } })?.data?.error?.message
  return typeof body === 'string' && body.trim().length > 0 ? body : fallback
}

function formatTimestamp(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—'
  return new Date(ms).toLocaleString()
}

function formatGroupLabel(sourceImportId: string | null | undefined): string {
  if (!sourceImportId) return 'Manual'
  if (sourceImportId.length <= 22) return sourceImportId
  return `${sourceImportId.slice(0, 16)}...${sourceImportId.slice(-4)}`
}

export function BuildingsPanel({ drawMode, onDrawModeChange, onError }: BuildingsPanelProps) {
  const buildingsVersion = useBuildingsStore((state) => state.buildingsVersion)
  const defaultHeightM = useBuildingsStore((state) => state.defaultHeightM)
  const layerLocked = useBuildingsStore((state) => state.layerLocked)
  const totalCount = useBuildingsStore((state) => state.totalCount)
  const groupItems = useBuildingsStore((state) => state.groupItems)
  const applySnapshot = useBuildingsStore((state) => state.applySnapshot)
  const setLayerLockedState = useBuildingsStore((state) => state.setLayerLocked)
  const setGroupItems = useBuildingsStore((state) => state.setGroupItems)

  const [isLoadingGroups, setIsLoadingGroups] = useState(false)
  const [isImporting, setIsImporting] = useState(false)
  const [pendingGroupId, setPendingGroupId] = useState<string | null>(null)
  const [groupHeightDraftById, setGroupHeightDraftById] = useState<Record<string, string>>({})

  const isDrawActive = drawMode === 'building'

  const sortedGroups = useMemo(
    () => groupItems.toSorted((a, b) => b.updatedAtMs - a.updatedAtMs),
    [groupItems]
  )

  const refreshGroups = useCallback(async () => {
    setIsLoadingGroups(true)
    try {
      const response = await listBuildingGroups()
      if (response.status !== 200) {
        throw new Error(getApiErrorMessage(response, 'Failed to list building import groups'))
      }

      applySnapshot(response.data.snapshot)
      setGroupItems(response.data.groups)
      setGroupHeightDraftById(
        Object.fromEntries(
          response.data.groups.map((group) => [
            group.groupId,
            group.groupHeightOverrideM != null ? String(group.groupHeightOverrideM) : '',
          ])
        )
      )
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      onError('Buildings Error', message)
    } finally {
      setIsLoadingGroups(false)
    }
  }, [applySnapshot, onError, setGroupItems])

  useEffect(() => {
    void refreshGroups()
  }, [refreshGroups])

  const handleImport = useCallback(async () => {
    try {
      const shapefilePath = await window.api.showOpenDialog({
        title: 'Import Building Footprints',
        filters: [
          { name: 'Shapefile', extensions: ['shp'] },
          { name: 'All Files', extensions: ['*'] },
        ],
        properties: ['openFile'],
      })
      if (!shapefilePath) return

      setIsImporting(true)
      const response = await importShapefile({
        shapefilePath,
      })

      if (response.status !== 200) {
        throw new Error(getApiErrorMessage(response, 'Building import failed'))
      }

      applySnapshot(response.data.snapshot)
      await refreshGroups()
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      onError('Import Failed', message)
    } finally {
      setIsImporting(false)
    }
  }, [applySnapshot, onError, refreshGroups])

  const handleLayerLockChange = useCallback(
    async (nextLocked: boolean) => {
      const undoManager = getUndoManager()
      const beforeLocked = layerLocked
      try {
        setLayerLockedState(nextLocked)
        await mutateSetBuildingsLayerLock(nextLocked)
        pushBuildingUndo(undoManager, {
          label: 'set-buildings-layer-lock',
          undo: async () => {
            await mutateSetBuildingsLayerLock(beforeLocked)
          },
          redo: async () => {
            await mutateSetBuildingsLayerLock(nextLocked)
          },
        })
      } catch (error) {
        setLayerLockedState(beforeLocked)
        const message = error instanceof Error ? error.message : String(error)
        onError('Buildings Lock Failed', message)
      }
    },
    [layerLocked, onError, setLayerLockedState]
  )

  const handleSetGroupHeight = useCallback(
    async (groupId: string) => {
      const rawValue = groupHeightDraftById[groupId]?.trim() ?? ''
      const nextOverride = rawValue.length === 0 ? null : Number(rawValue)
      if (nextOverride != null && (!Number.isFinite(nextOverride) || nextOverride <= 0)) {
        onError('Invalid Height', 'Height must be a positive number (meters).')
        return
      }

      const beforeOverride =
        groupItems.find((group) => group.groupId === groupId)?.groupHeightOverrideM ?? null
      if (
        (beforeOverride == null && nextOverride == null) ||
        (beforeOverride != null &&
          nextOverride != null &&
          Math.abs(beforeOverride - nextOverride) < 1e-9)
      ) {
        return
      }

      setPendingGroupId(groupId)
      try {
        const undoManager = getUndoManager()
        await mutateSetBuildingGroupHeightOverride({
          groupId,
          heightM: nextOverride,
        })

        pushBuildingUndo(undoManager, {
          label: `set-group-height-override:${groupId}`,
          undo: async () => {
            await mutateSetBuildingGroupHeightOverride({
              groupId,
              heightM: beforeOverride,
            })
          },
          redo: async () => {
            await mutateSetBuildingGroupHeightOverride({
              groupId,
              heightM: nextOverride,
            })
          },
        })

        await refreshGroups()
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        onError('Group Height Update Failed', message)
      } finally {
        setPendingGroupId(null)
      }
    },
    [groupHeightDraftById, groupItems, onError, refreshGroups]
  )

  const handleClearGroupHeight = useCallback(
    async (groupId: string) => {
      const beforeOverride =
        groupItems.find((group) => group.groupId === groupId)?.groupHeightOverrideM ?? null
      if (beforeOverride == null) return

      setPendingGroupId(groupId)
      try {
        const undoManager = getUndoManager()
        await mutateSetBuildingGroupHeightOverride({
          groupId,
          heightM: null,
        })

        pushBuildingUndo(undoManager, {
          label: `clear-group-height-override:${groupId}`,
          undo: async () => {
            await mutateSetBuildingGroupHeightOverride({
              groupId,
              heightM: beforeOverride,
            })
          },
          redo: async () => {
            await mutateSetBuildingGroupHeightOverride({
              groupId,
              heightM: null,
            })
          },
        })

        setGroupHeightDraftById((state) => ({
          ...state,
          [groupId]: '',
        }))
        await refreshGroups()
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        onError('Group Height Update Failed', message)
      } finally {
        setPendingGroupId(null)
      }
    },
    [groupItems, onError, refreshGroups]
  )

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="space-y-3 p-3">
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="outline"
            className="h-8 text-xs"
            onClick={() => onDrawModeChange(isDrawActive ? 'none' : 'building')}
            disabled={layerLocked}
          >
            <Building2 className="mr-1 h-3.5 w-3.5" />
            {isDrawActive ? 'Stop Draw' : 'Draw Building'}
          </Button>
          <Button
            variant="outline"
            className="h-8 text-xs"
            onClick={() => void handleImport()}
            disabled={isImporting}
          >
            {isImporting ? (
              <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="mr-1 h-3.5 w-3.5" />
            )}
            Import Shapefile
          </Button>
        </div>

        <div className="bg-muted/30 rounded-md border px-2 py-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="buildings-layer-lock" className="text-xs">
              Layer Lock
            </Label>
            <Switch
              id="buildings-layer-lock"
              size="sm"
              checked={layerLocked}
              onCheckedChange={(value) => void handleLayerLockChange(value)}
            />
          </div>
          <div className="text-muted-foreground mt-1 text-[11px]">
            {layerLocked
              ? 'Building polygons hidden. Terrain burn remains active.'
              : 'Building polygons visible and editable.'}
          </div>
        </div>

        <div className="text-muted-foreground grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
          <span>Total</span>
          <span className="text-right tabular-nums">{totalCount}</span>
          <span>Import Sets</span>
          <span className="text-right tabular-nums">{groupItems.length}</span>
          <span>Default Height</span>
          <span className="text-right tabular-nums">{defaultHeightM.toFixed(2)} m</span>
          <span>Buildings Version</span>
          <span className="text-right tabular-nums">{buildingsVersion}</span>
        </div>
      </div>

      <div className="border-border/70 flex items-center justify-between border-t px-3 py-2">
        <h3 className="text-xs font-medium">Import Sets</h3>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs"
          onClick={() => void refreshGroups()}
          disabled={isLoadingGroups}
        >
          {isLoadingGroups ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Refresh'}
        </Button>
      </div>

      <ScrollArea className="flex-1">
        <div className="space-y-1.5 p-2">
          {sortedGroups.length === 0 ? (
            <p className="text-muted-foreground px-1 py-4 text-xs">
              No building import groups yet.
            </p>
          ) : (
            sortedGroups.map((group) => {
              const isPending = pendingGroupId === group.groupId
              const isManual = group.groupId === MANUAL_GROUP_ID || !group.sourceImportId
              return (
                <div
                  key={group.groupId}
                  className={cn(
                    'border-border bg-background rounded-md border p-2',
                    isPending && 'opacity-70'
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium" title={group.groupId}>
                        {formatGroupLabel(group.sourceImportId)}
                        {isManual ? ' (Manual)' : ''}
                      </div>
                      <div className="text-muted-foreground text-[11px]">
                        Updated {formatTimestamp(group.updatedAtMs)}
                      </div>
                    </div>
                    <div className="text-muted-foreground text-right text-[11px]">
                      <div>{group.totalCount} total</div>
                      <div>{group.enabledCount} enabled</div>
                      <div>{group.buildingOverrideCount} building overrides</div>
                    </div>
                  </div>

                  <div className="mt-2 grid grid-cols-[1fr_auto_auto] items-center gap-2">
                    <Input
                      type="number"
                      step="0.1"
                      min="0.1"
                      className="h-7 text-xs"
                      value={groupHeightDraftById[group.groupId] ?? ''}
                      onChange={(event) =>
                        setGroupHeightDraftById((state) => ({
                          ...state,
                          [group.groupId]: event.target.value,
                        }))
                      }
                      placeholder="Group override (m)"
                      disabled={isPending}
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      className="h-7 px-2 text-[11px]"
                      onClick={() => void handleSetGroupHeight(group.groupId)}
                      disabled={isPending}
                    >
                      Apply
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-[11px]"
                      onClick={() => void handleClearGroupHeight(group.groupId)}
                      disabled={isPending || group.groupHeightOverrideM == null}
                    >
                      Clear
                    </Button>
                  </div>

                  <div className="text-muted-foreground mt-1 text-[11px]">
                    Group override:{' '}
                    {group.groupHeightOverrideM != null
                      ? `${group.groupHeightOverrideM.toFixed(2)} m`
                      : 'none'}
                  </div>
                  <div className="text-muted-foreground mt-1 text-[11px]">
                    Per-building edits are done from map click popup.
                  </div>
                </div>
              )
            })
          )}
        </div>
      </ScrollArea>
    </div>
  )
}
