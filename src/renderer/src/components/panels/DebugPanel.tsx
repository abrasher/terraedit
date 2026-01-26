import { IDockviewPanelProps } from 'dockview'
import { useProjectStore } from '@renderer/stores/project'

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function DebugPanel(_props: IDockviewPanelProps) {
  const viewportStats = useProjectStore((state) => state.viewportStats)

  return (
    <div className="p-3">
      <div className="space-y-3">
        <div className="bg-muted/30 rounded-md border p-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted-foreground">Min Elevation</span>
            <span className="font-mono tabular-nums">
              {viewportStats ? `${viewportStats.min.toFixed(2)} m` : '—'}
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs">
            <span className="text-muted-foreground">Max Elevation</span>
            <span className="font-mono tabular-nums">
              {viewportStats ? `${viewportStats.max.toFixed(2)} m` : '—'}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
