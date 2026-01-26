import { useRef, useEffect, useState, useCallback } from 'react'
import { DockviewReact, DockviewApi, DockviewReadyEvent, themeLight } from 'dockview'
import { loadLayout, saveLayout, clearLayout } from '@renderer/lib/layoutStorage'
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
}

const components = {
  map: MapPanel,
  layers: LayersPanel,
  terrain: TerrainPanel,
  debug: DebugPanel,
}

interface WorkspaceProps {
  project: ProjectOpenResponse
  onBackToStart: () => void
}

export function Workspace({ project, onBackToStart }: WorkspaceProps) {
  const [api, setApi] = useState<DockviewApi | null>(null)
  const apiRef = useRef<DockviewApi | null>(null)

  const buildDefaultLayout = useCallback((dockApi: DockviewApi) => {
    dockApi.addPanel({
      id: PANEL_IDS.map,
      component: 'map',
      title: 'Map',
      renderer: 'always',
    })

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
  }, [])

  const onReady = useCallback(
    (event: DockviewReadyEvent) => {
      apiRef.current = event.api
      setApi(event.api)

      const saved = loadLayout()
      if (saved) {
        try {
          event.api.fromJSON(saved as Parameters<typeof event.api.fromJSON>[0])
          return
        } catch (err) {
          console.warn('Failed to load saved layout:', err)
          clearLayout()
        }
      }

      buildDefaultLayout(event.api)
    },
    [buildDefaultLayout]
  )

  // Save layout on changes
  useEffect(() => {
    if (!api) return

    const disposable = api.onDidLayoutChange(() => {
      saveLayout(api.toJSON())
    })

    return () => disposable.dispose()
  }, [api])

  const resetLayout = useCallback(() => {
    if (!apiRef.current) return
    clearLayout()
    apiRef.current.clear()
    buildDefaultLayout(apiRef.current)
  }, [buildDefaultLayout])

  // Expose resetLayout for testing/menu actions
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  void resetLayout
  void project
  void onBackToStart

  return (
    <div className="h-full w-full">
      <DockviewReact
        className="h-full w-full"
        theme={themeLight}
        components={components}
        onReady={onReady}
      />
    </div>
  )
}

// Export for testing and menu actions
export { PANEL_IDS }
