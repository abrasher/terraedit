/**
 * Edit layers panel - list, toggle, reorder
 */

import { Eye, EyeOff, ChevronUp, ChevronDown, Trash2 } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { useProjectStore } from '@renderer/stores/project'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { Separator } from '@renderer/components/ui/separator'

export function EditLayersPanel() {
  const layers = useProjectStore((state) => state.layers)
  const editsById = useProjectStore((state) => state.editsById)
  const toggleEditEnabled = useProjectStore((state) => state.toggleEditEnabled)
  const setLayerOrder = useProjectStore((state) => state.setLayerOrder)
  const removeEdit = useProjectStore((state) => state.removeEdit)

  const moveLayerUp = (index: number) => {
    if (index === 0) return
    const newOrder = [...layers]
    const temp = newOrder[index - 1]
    newOrder[index - 1] = newOrder[index]!
    newOrder[index] = temp
    setLayerOrder(newOrder.map((l) => l.id))
  }

  const moveLayerDown = (index: number) => {
    if (index === layers.length - 1) return
    const newOrder = [...layers]
    const temp = newOrder[index]
    newOrder[index] = newOrder[index + 1]!
    newOrder[index + 1] = temp
    setLayerOrder(newOrder.map((l) => l.id))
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
            const edit = editsById[layer.id]
            if (!edit) return null

            const isEnabled = edit.properties.enabled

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
                      onClick={() => toggleEditEnabled(layer.id)}
                      aria-label={isEnabled ? 'Hide layer' : 'Show layer'}
                    >
                      {isEnabled ? (
                        <Eye className="h-3.5 w-3.5" />
                      ) : (
                        <EyeOff className="text-muted-foreground h-3.5 w-3.5" />
                      )}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>{isEnabled ? 'Hide' : 'Show'}</p>
                  </TooltipContent>
                </Tooltip>

                {/* Layer info */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`truncate text-xs font-medium ${!isEnabled ? 'text-muted-foreground' : ''}`}
                    >
                      {layer.name}
                    </span>
                    <span className="text-muted-foreground text-xs">({layer.type})</span>
                  </div>
                </div>

                {/* Reorder controls */}
                <div className="flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 w-6 p-0"
                        onClick={() => moveLayerUp(index)}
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

                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 w-6 p-0"
                        onClick={() => moveLayerDown(index)}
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

                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        data-testid={`edit-delete-${layer.id}`}
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive h-6 w-6 p-0"
                        onClick={() => removeEdit(layer.id)}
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
              </div>
            )
          })}
        </div>
      </ScrollArea>
    </div>
  )
}
