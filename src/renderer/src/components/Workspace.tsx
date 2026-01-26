import { useRef, useCallback, forwardRef, useImperativeHandle } from 'react'
import {
  DockviewReact,
  DockviewApi,
  DockviewReadyEvent,
  DockviewDefaultTab,
  IDockviewPanelHeaderProps,
  themeLight,
} from 'dockview'
import { clearLayout } from '@renderer/lib/layoutStorage'
import { MapPanel } from './panels/MapPanel'
import { LayersPanel } from './panels/LayersPanel'
import { TerrainPanel } from './panels/TerrainPanel'
import { DebugPanel } from './panels/DebugPanel'
import type { ProjectOpenResponse } from '@renderer/lib/api/generated/schemas'

const PANEL_IDS = {
  map: 'panel-map',
  layers: 'panel-layers',
  terrain: 'panel-terrain',
  debug: 'panel-debug',
} as const

const components = {
  map: MapPanel,
  layers: LayersPanel,
  terrain: TerrainPanel,
  debug: DebugPanel,
}

// Custom tab component that hides the close button
function NonClosableTab(props: IDockviewPanelHeaderProps) {
  return <DockviewDefaultTab hideClose={true} {...props} />
}

interface WorkspaceProps {
  project: ProjectOpenResponse
  onBackToStart: () => void
}

export interface WorkspaceHandle {
  showPanel: (panelId: string) => void
  resetLayout: () => void
}

export const Workspace = forwardRef<WorkspaceHandle, WorkspaceProps>(function Workspace(
  { project, onBackToStart },
  ref
) {
  const apiRef = useRef<DockviewApi | null>(null)

  const buildDefaultLayout = useCallback(
    (dockApi: DockviewApi) => {
      // Add map panel - this is the main content area
      const mapPanel = dockApi.addPanel({
        id: PANEL_IDS.map,
        component: 'map',
        title: 'Map',
        renderer: 'always',
        params: {
          project,
          onBackToStart,
        },
      })

      // Hide the map panel's tab header - it's always visible, no need for tabs
      mapPanel.group.header.hidden = true

      dockApi.addPanel({
        id: PANEL_IDS.layers,
        component: 'layers',
        title: 'Layers',
        position: { referencePanel: PANEL_IDS.map, direction: 'right' },
        initialWidth: 320,
      })

      dockApi.addPanel({
        id: PANEL_IDS.terrain,
        component: 'terrain',
        title: 'Terrain',
        position: { referencePanel: PANEL_IDS.layers, direction: 'within' },
      })

      dockApi.addPanel({
        id: PANEL_IDS.debug,
        component: 'debug',
        title: 'Debug',
        position: { referencePanel: PANEL_IDS.layers, direction: 'within' },
      })
    },
    [onBackToStart, project]
  )

  const onReady = useCallback(
    (event: DockviewReadyEvent) => {
      apiRef.current = event.api
      buildDefaultLayout(event.api)
    },
    [buildDefaultLayout]
  )

  const resetLayout = useCallback(() => {
    if (!apiRef.current) return
    clearLayout()
    apiRef.current.clear()
    buildDefaultLayout(apiRef.current)
  }, [buildDefaultLayout])

  const showPanel = useCallback((panelId: string) => {
    if (!apiRef.current) return

    const panel = apiRef.current.getPanel(panelId)
    if (panel) {
      panel.api.setActive()
    }
  }, [])

  useImperativeHandle(
    ref,
    () => ({
      showPanel,
      resetLayout,
    }),
    [showPanel, resetLayout]
  )

  return (
    <div className="h-full w-full">
      <DockviewReact
        className="h-full w-full"
        theme={themeLight}
        components={components}
        defaultTabComponent={NonClosableTab}
        onReady={onReady}
        disableDnd={true}
      />
    </div>
  )
})

// Export for testing and menu actions
export { PANEL_IDS }
