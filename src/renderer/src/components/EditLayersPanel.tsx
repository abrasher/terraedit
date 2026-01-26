/**
 * Edit layers panel - list, toggle, reorder, rename, delete
 *
 * Per edit-undo-redo spec:
 * - All layer operations go through undo triggers for undo support
 * - UI state updates via triggers, which handle both local state and backend sync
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
import { cn } from '@renderer/lib/utils'
import {
  reorderLayersFromRegistry,
  renameLayerFromRegistry,
  toggleLayerEnabledFromRegistry,
  deleteFeatureFromRegistry,
} from '@renderer/lib/undo'

export function EditLayersPanel() {
  const layers = useProjectStore((state) => state.layers)
  const selectedLayerId = useProjectStore((state) => state.selectedLayerId)
  const setSelectedLayerId = useProjectStore((state) => state.setSelectedLayerId)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingName, setEditingName] = useState('')

  // All handlers use the undo system triggers which handle:
  // - State updates
  // - Undo operation recording
  // - Backend sync

  const handleToggleEnabled = (id: string, currentEnabled: boolean) => {
    // Toggle to the opposite state
    toggleLayerEnabledFromRegistry(id, !currentEnabled)
  }

  const handleMoveUp = (index: number) => {
    if (index === 0) return
    const beforeOrder = layers.map((l) => l.id)
    const afterOrder = [...beforeOrder]
    // Swap with previous
    const previousId = afterOrder.at(index - 1)
    const currentId = afterOrder.at(index)
    if (!previousId || !currentId) return
    afterOrder[index - 1] = currentId
    afterOrder[index] = previousId
    reorderLayersFromRegistry(beforeOrder, afterOrder)
  }

  const handleMoveDown = (index: number) => {
    if (index === layers.length - 1) return
    const beforeOrder = layers.map((l) => l.id)
    const afterOrder = [...beforeOrder]
    // Swap with next
    const currentId = afterOrder.at(index)
    const nextId = afterOrder.at(index + 1)
    if (!currentId || !nextId) return
    afterOrder[index] = nextId
    afterOrder[index + 1] = currentId
    reorderLayersFromRegistry(beforeOrder, afterOrder)
  }

  const handleDelete = (id: string) => {
    // Clear selection if deleting selected layer
    if (selectedLayerId === id) {
      setSelectedLayerId(null)
    }
    deleteFeatureFromRegistry(id)
  }

  const handleSelectLayer = (id: string) => {
    // Toggle selection if clicking the same layer
    setSelectedLayerId(selectedLayerId === id ? null : id)
  }

  const handleStartRename = (id: string, currentName: string) => {
    setEditingId(id)
    setEditingName(currentName)
  }

  const handleCancelRename = () => {
    setEditingId(null)
    setEditingName('')
  }

  const handleConfirmRename = () => {
    if (!editingId || !editingName.trim()) {
      handleCancelRename()
      return
    }

    const trimmedName = editingName.trim()
    renameLayerFromRegistry(editingId, trimmedName)
    setEditingId(null)
    setEditingName('')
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
                className={cn(
                  'group border-border bg-background hover:bg-accent flex cursor-pointer items-center gap-2 rounded-md border px-2 py-1.5',
                  selectedLayerId === layer.id && 'bg-accent ring-primary ring-1'
                )}
                onClick={() => handleSelectLayer(layer.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    handleSelectLayer(layer.id)
                  }
                }}
                role="button"
                tabIndex={0}
                aria-selected={selectedLayerId === layer.id}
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
                        className={`truncate text-xs font-medium ${layer.enabled ? '' : 'text-muted-foreground'}`}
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
