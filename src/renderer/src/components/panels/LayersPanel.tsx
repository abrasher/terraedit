import { IDockviewPanelProps } from 'dockview'
import { EditLayersPanel } from '@renderer/components/EditLayersPanel'
import { PropertiesPanel } from '@renderer/components/PropertiesPanel'
import { Separator } from '@renderer/components/ui/separator'

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function LayersPanel(_props: IDockviewPanelProps) {
  return (
    <div className="flex h-full flex-col overflow-hidden" data-testid="layer-panel">
      <div className="max-h-48 overflow-auto">
        <EditLayersPanel />
      </div>

      <Separator />

      <div className="flex items-center justify-between border-b px-3 py-2">
        <h3 className="text-sm font-medium">Properties</h3>
      </div>
      <div className="flex-1 overflow-auto">
        <PropertiesPanel />
      </div>
    </div>
  )
}
