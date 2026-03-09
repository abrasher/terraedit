import { useCallback, useEffect, useMemo, useState } from 'react'
import { Building2, Loader2, Trash2, Upload } from 'lucide-react'

import {
  importShapefile,
  listBuildings,
} from '@renderer/lib/api/generated'
import type { BuildingSummary } from '@renderer/lib/api/generated/schemas'
import type { DrawMode } from '@renderer/components/FloatingToolbar'
import { useBuildingsStore } from '@renderer/stores/buildings'
import {
  mutateCreateBuilding,
  mutateRemoveBuilding,
  mutateSetBuildingEnabled,
  mutateSetBuildingHeight,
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

function getApiErrorMessage(response: unknown, fallback: string): string {
  const body = (response as { data?: { error?: { message?: string } } })?.data?.error?.message
  return typeof body === 'string' && body.trim().length > 0 ? body : fallback
}

function formatTimestamp(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—'
  return new Date(ms).toLocaleString()
}

function createHeightDraftMap(items: BuildingSummary[]): Record<string, string> {
  return Object.fromEntries(items.map((item) => [item.buildingId, String(item.heightM)]))
}

export function BuildingsPanel({ drawMode, onDrawModeChange, onError }: BuildingsPanelProps) {
  const buildingsVersion = useBuildingsStore((state) => state.buildingsVersion)
  const defaultHeightM = useBuildingsStore((state) => state.defaultHeightM)
  const layerLocked = useBuildingsStore((state) => state.layerLocked)
  const totalCount = useBuildingsStore((state) => state.totalCount)
  const selectedBuildingId = useBuildingsStore((state) => state.selectedBuildingId)
  const listItems = useBuildingsStore((state) => state.listItems)
  const queriedFeatures = useBuildingsStore((state) => state.queriedFeatures)
  const applySnapshot = useBuildingsStore((state) => state.applySnapshot)
  const setLayerLockedState = useBuildingsStore((state) => state.setLayerLocked)
  const setSelectedBuildingId = useBuildingsStore((state) => state.setSelectedBuildingId)
  const setListItems = useBuildingsStore((state) => state.setListItems)

  const [isLoadingList, setIsLoadingList] = useState(false)
  const [isImporting, setIsImporting] = useState(false)
  const [heightDraftById, setHeightDraftById] = useState<Record<string, string>>({})
  const [pendingId, setPendingId] = useState<string | null>(null)

  const isDrawActive = drawMode === 'building'

  const refreshList = useCallback(async () => {
    setIsLoadingList(true)
    try {
      const response = await listBuildings({ offset: 0, limit: 500 })
      if (response.status !== 200) {
        throw new Error(getApiErrorMessage(response, 'Failed to list buildings'))
      }
      applySnapshot(response.data.snapshot)
      setListItems(response.data.items)
      setHeightDraftById(createHeightDraftMap(response.data.items))
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      onError('Buildings Error', message)
    } finally {
      setIsLoadingList(false)
    }
  }, [applySnapshot, onError, setListItems])

  useEffect(() => {
    void refreshList()
  }, [refreshList])

  const sortedItems = useMemo(
    () => listItems.toSorted((a, b) => b.updatedAtMs - a.updatedAtMs),
    [listItems]
  )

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
      await refreshList()
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      onError('Import Failed', message)
    } finally {
      setIsImporting(false)
    }
  }, [applySnapshot, onError, refreshList])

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

  const handleToggleEnabled = useCallback(
    async (item: BuildingSummary) => {
      setPendingId(item.buildingId)
      try {
        const undoManager = getUndoManager()
        const beforeEnabled = item.enabled
        await mutateSetBuildingEnabled({
          buildingId: item.buildingId,
          enabled: !item.enabled,
        })
        pushBuildingUndo(undoManager, {
          label: `set-building-enabled:${item.buildingId}`,
          undo: async () => {
            await mutateSetBuildingEnabled({
              buildingId: item.buildingId,
              enabled: beforeEnabled,
            })
          },
          redo: async () => {
            await mutateSetBuildingEnabled({
              buildingId: item.buildingId,
              enabled: !beforeEnabled,
            })
          },
        })
        await refreshList()
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        onError('Update Failed', message)
      } finally {
        setPendingId(null)
      }
    },
    [onError, refreshList]
  )

  const handleRemove = useCallback(
    async (item: BuildingSummary) => {
      setPendingId(item.buildingId)
      try {
        const undoManager = getUndoManager()
        const backupFeature = queriedFeatures.find(
          (feature) => feature.properties.buildingId === item.buildingId
        )

        let currentBuildingId = item.buildingId
        await mutateRemoveBuilding(currentBuildingId)

        if (backupFeature) {
          const restoreGeometry = backupFeature.geometry
          const restoreHeightM = backupFeature.properties.heightM
          const restoreEnabled = backupFeature.properties.enabled

          pushBuildingUndo(undoManager, {
            label: `remove-building:${item.buildingId}`,
            undo: async () => {
              const recreated = await mutateCreateBuilding({
                geometry: restoreGeometry,
                heightM: restoreHeightM,
                enabled: restoreEnabled,
              })
              currentBuildingId = recreated.properties.buildingId
            },
            redo: async () => {
              await mutateRemoveBuilding(currentBuildingId)
            },
          })
        }

        if (selectedBuildingId === item.buildingId) {
          setSelectedBuildingId(null)
        }
        await refreshList()
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        onError('Remove Failed', message)
      } finally {
        setPendingId(null)
      }
    },
    [onError, queriedFeatures, refreshList, selectedBuildingId, setSelectedBuildingId]
  )

  const handleSetHeight = useCallback(
    async (item: BuildingSummary) => {
      const rawValue = heightDraftById[item.buildingId]
      const parsed = Number(rawValue)
      if (!Number.isFinite(parsed) || parsed <= 0) {
        onError('Invalid Height', 'Height must be a positive number (meters).')
        return
      }

      setPendingId(item.buildingId)
      try {
        const undoManager = getUndoManager()
        const beforeHeight = item.heightM
        await mutateSetBuildingHeight({
          buildingId: item.buildingId,
          heightM: parsed,
        })
        pushBuildingUndo(undoManager, {
          label: `set-building-height:${item.buildingId}`,
          undo: async () => {
            await mutateSetBuildingHeight({
              buildingId: item.buildingId,
              heightM: beforeHeight,
            })
          },
          redo: async () => {
            await mutateSetBuildingHeight({
              buildingId: item.buildingId,
              heightM: parsed,
            })
          },
        })
        await refreshList()
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        onError('Height Update Failed', message)
      } finally {
        setPendingId(null)
      }
    },
    [heightDraftById, onError, refreshList]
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
          <span>Default Height</span>
          <span className="text-right tabular-nums">{defaultHeightM.toFixed(2)} m</span>
          <span>Buildings Version</span>
          <span className="text-right tabular-nums">{buildingsVersion}</span>
        </div>
      </div>

      <div className="border-border/70 flex items-center justify-between border-t px-3 py-2">
        <h3 className="text-xs font-medium">Footprints</h3>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs"
          onClick={() => void refreshList()}
          disabled={isLoadingList}
        >
          {isLoadingList ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Refresh'}
        </Button>
      </div>

      <ScrollArea className="flex-1">
        <div className="space-y-1.5 p-2">
          {sortedItems.length === 0 ? (
            <p className="text-muted-foreground px-1 py-4 text-xs">No building footprints yet.</p>
          ) : (
            sortedItems.map((item) => {
              const isSelected = item.buildingId === selectedBuildingId
              const isPending = pendingId === item.buildingId
              return (
                <div
                  key={item.buildingId}
                  className={cn(
                    'border-border bg-background rounded-md border p-2',
                    isSelected && 'ring-primary ring-1'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      className="min-w-0 flex-1 text-left"
                      onClick={() => setSelectedBuildingId(isSelected ? null : item.buildingId)}
                    >
                      <div className="truncate text-xs font-medium">{item.buildingId}</div>
                      <div className="text-muted-foreground text-[11px]">
                        Updated {formatTimestamp(item.updatedAtMs)}
                      </div>
                    </button>
                    <Switch
                      size="sm"
                      checked={item.enabled}
                      disabled={isPending}
                      onCheckedChange={() => void handleToggleEnabled(item)}
                    />
                  </div>

                  <div className="mt-2 grid grid-cols-[1fr_auto] items-center gap-2">
                    <Input
                      type="number"
                      step="0.1"
                      min="0.1"
                      className="h-7 text-xs"
                      value={heightDraftById[item.buildingId] ?? ''}
                      onChange={(event) =>
                        setHeightDraftById((state) => ({
                          ...state,
                          [item.buildingId]: event.target.value,
                        }))
                      }
                      disabled={isPending}
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      className="h-7 px-2 text-[11px]"
                      onClick={() => void handleSetHeight(item)}
                      disabled={isPending}
                    >
                      Set Height
                    </Button>
                  </div>

                  <div className="text-muted-foreground mt-1 text-[11px]">
                    Roof: {item.roofElevationM.toFixed(2)} m
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-2">
                    <Button
                      variant={isSelected ? 'default' : 'outline'}
                      size="sm"
                      className="h-7 px-2 text-[11px]"
                      onClick={() => setSelectedBuildingId(isSelected ? null : item.buildingId)}
                      disabled={isPending || layerLocked}
                    >
                      {isSelected ? 'Moving Selected' : 'Select for Move'}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive h-7 px-2 text-[11px]"
                      onClick={() => void handleRemove(item)}
                      disabled={isPending}
                    >
                      <Trash2 className="mr-1 h-3.5 w-3.5" />
                      Remove
                    </Button>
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
