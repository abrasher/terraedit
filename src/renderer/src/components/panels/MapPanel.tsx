import { IDockviewPanelProps } from 'dockview'

export function MapPanel(_props: IDockviewPanelProps) {
  return (
    <div data-testid="map-view" className="h-full w-full bg-slate-100">
      <div data-testid="map-container" className="h-full w-full">
        Map placeholder
      </div>
    </div>
  )
}
