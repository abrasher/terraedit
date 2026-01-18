/**
 * Edit layers panel - list, toggle, reorder, rename, delete
 *
 * Per edit-persistence spec:
 * - Layer operations sync to backend immediately
 * - UI state updates optimistically, then syncs
 * - Toggling enabled MUST be expressed as updating the `enabled` field and persisted
 */

import { useState } from 'react'
import { Eye, EyeOff, ChevronUp, ChevronDown, Trash2, Pencil, Check, X } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { useProjectStore } from '@renderer/stores/project'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { Separator } from '@renderer/components/ui/separator'
import {
  syncFeatureImmediately,
  removeFeatureFromBackend,
  setLayerOrderOnBackend,
  renameLayerOnBackend,
} from '@renderer/lib/edits/sync'

export function EditLayersPanel() {
  const layers = useProjectStore((state) => state.layers)
  const editsById = useProjectStore((state) => state.editsById)
  const updateLayerEnabled = useProjectStore((state) => state.updateLayerEnabled)
  const updateLayerName = useProjectStore((state) => state.updateLayerName)
  const setLayerOrder = useProjectStore((state) => state.setLayerOrder)
  const removeLayer = useProjectStore((state) => state.removeLayer)
  const upsertEdit = useProjectStore((state) => state.upsertEdit)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingName, setEditingName] = useState('')

  const handleToggleEnabled = async (id: string, currentEnabled: boolean) => {
    // Per spec: "Toggling enabled MUST be expressed as updating the enabled field on the
    // feature properties and persisted."
    const edit = editsById[id]
    if (!edit) {
      console.error('handleToggleEnabled: edit not found', id)
      return
    }

    // Build updated feature with toggled enabled state
    const updatedFeature = {
      ...edit,
      properties: {
        ...edit.properties,
        enabled: !currentEnabled,
      },
    }

    // Optimistic UI update
    updateLayerEnabled(id, !currentEnabled)

    try {
      // Sync to backend - this updates edit_version for tile cache busting
      await syncFeatureImmediately(updatedFeature)
      // Update local store with the feature
      upsertEdit(updatedFeature, undefined)
    } catch (e) {
      console.error('Failed to toggle enabled state:', e)
      // Revert on error
      updateLayerEnabled(id, currentEnabled)
    }
  }

  const handleMoveUp = async (index: number) => {
    if (index === 0) return
    const newOrder = [...layers]
    const temp = newOrder[index - 1]
    newOrder[index - 1] = newOrder[index]!
    newOrder[index] = temp
    const layerIds = newOrder.map((l) => l.id)

    // Optimistic update
    setLayerOrder(layerIds)

    try {
      await setLayerOrderOnBackend(layerIds)
    } catch (e) {
      console.error('Failed to sync layer order:', e)
      // Revert on error
      setLayerOrder(layers.map((l) => l.id))
    }
  }

  const handleMoveDown = async (index: number) => {
    if (index === layers.length - 1) return
    const newOrder = [...layers]
    const temp = newOrder[index]
    newOrder[index] = newOrder[index + 1]!
    newOrder[index + 1] = temp
    const layerIds = newOrder.map((l) => l.id)

    // Optimistic update
    setLayerOrder(layerIds)

    try {
      await setLayerOrderOnBackend(layerIds)
    } catch (e) {
      console.error('Failed to sync layer order:', e)
      // Revert on error
      setLayerOrder(layers.map((l) => l.id))
    }
  }

  const handleDelete = async (id: string) => {
    // Store the edit before deleting for potential restore
    const editToDelete = editsById[id]

    // Optimistic update
    removeLayer(id)

    try {
      await removeFeatureFromBackend(id)
    } catch (e) {
      console.error('Failed to delete edit:', e)
      // Restore layer on error if we have the data
      if (editToDelete) {
        upsertEdit(editToDelete, layers.find((l) => l.id === id)?.name)
      }
    }
  }

  const handleStartRename = (id: string, currentName: string) => {
    setEditingId(id)
    setEditingName(currentName)
  }

  const handleCancelRename = () => {
    setEditingId(null)
    setEditingName('')
  }

  const handleConfirmRename = async () => {
    if (!editingId || !editingName.trim()) {
      handleCancelRename()
      return
    }

    const trimmedName = editingName.trim()
    const oldName = layers.find((l) => l.id === editingId)?.name || ''

    // Optimistic update
    updateLayerName(editingId, trimmedName)
    const editIdToRename = editingId
    setEditingId(null)
    setEditingName('')

    try {
      await renameLayerOnBackend(editIdToRename, trimmedName)
    } catch (e) {
      console.error('Failed to rename layer:', e)
      // Revert on error
      updateLayerName(editIdToRename, oldName)
    }
  }

  if (layers.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-4">
        <p className="text-muted-foreground text-sm">No edits yet. Draw on the map to add edits.</p>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col" data-testid="layer-panel">
      <div className="px-4 py-3">
        <h3 className="text-sm font-medium">Edit Layers</h3>
        <p className="text-muted-foreground text-xs">
          {layers.length} {layers.length === 1 ? 'layer' : 'layers'}
        </p>
      </div>

      <Separator />

      <ScrollArea className="flex-1">
        <div className="space-y-1 p-2">
          {layers.map((layer, index) => {
            const isEditing = editingId === layer.id

            return (
              <div
                key={layer.id}
                data-testid={`edit-item-${layer.id}`}
                className="group border-border bg-background hover:bg-accent flex items-center gap-2 rounded-md border px-2 py-1.5"
              >
                {/* Visibility toggle */}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      data-testid={`edit-visibility-toggle-${layer.id}`}
                      variant="ghost"
                      size="sm"
                      className="h-6 w-6 p-0"
                      onClick={() => handleToggleEnabled(layer.id, layer.enabled)}
                      aria-label={layer.enabled ? 'Hide layer' : 'Show layer'}
                    >
                      {layer.enabled ? (
                        <Eye className="h-3.5 w-3.5" />
                      ) : (
                        <EyeOff className="text-muted-foreground h-3.5 w-3.5" />
                      )}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>{layer.enabled ? 'Hide' : 'Show'}</p>
                  </TooltipContent>
                </Tooltip>

                {/* Layer info / name editing */}
                <div className="min-w-0 flex-1">
                  {isEditing ? (
                    <div className="flex items-center gap-1">
                      <Input
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleConfirmRename()
                          if (e.key === 'Escape') handleCancelRename()
                        }}
                        className="h-6 text-xs"
                        autoFocus
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 w-6 p-0"
                        onClick={handleConfirmRename}
                      >
                        <Check className="h-3 w-3" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 w-6 p-0"
                        onClick={handleCancelRename}
                      >
                        <X className="h-3 w-3" />
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <span
                        className={`truncate text-xs font-medium ${!layer.enabled ? 'text-muted-foreground' : ''}`}
                      >
                        {layer.name}
                      </span>
                      <span className="text-muted-foreground text-xs">({layer.type})</span>
                    </div>
                  )}
                </div>

                {/* Controls (hidden during editing) */}
                {!isEditing && (
                  <div className="flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                    {/* Rename */}
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 w-6 p-0"
                          onClick={() => handleStartRename(layer.id, layer.name)}
                          aria-label="Rename layer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>
                        <p>Rename</p>
                      </TooltipContent>
                    </Tooltip>

                    {/* Move up */}
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 w-6 p-0"
                          onClick={() => handleMoveUp(index)}
                          disabled={index === 0}
                          aria-label="Move layer up"
                        >
                          <ChevronUp className="h-3.5 w-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>
                        <p>Move up</p>
                      </TooltipContent>
                    </Tooltip>

                    {/* Move down */}
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 w-6 p-0"
                          onClick={() => handleMoveDown(index)}
                          disabled={index === layers.length - 1}
                          aria-label="Move layer down"
                        >
                          <ChevronDown className="h-3.5 w-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>
                        <p>Move down</p>
                      </TooltipContent>
                    </Tooltip>

                    {/* Delete */}
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          data-testid={`edit-delete-${layer.id}`}
                          variant="ghost"
                          size="sm"
                          className="text-destructive hover:text-destructive h-6 w-6 p-0"
                          onClick={() => handleDelete(layer.id)}
                          aria-label="Delete layer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>
                        <p>Delete</p>
                      </TooltipContent>
                    </Tooltip>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </ScrollArea>
    </div>
  )
}
