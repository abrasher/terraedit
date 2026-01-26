import { useState, useEffect, useCallback, useRef } from 'react'
import { SplashScreen } from './components/SplashScreen'
import { StartScreen } from './components/StartScreen'
import { Workspace, WorkspaceHandle, PANEL_IDS } from './components/Workspace'
import type { ProjectOpenResponse } from './lib/api/generated/schemas'
import { useProjectStore } from './stores/project'
import { performUndo, performRedo } from './lib/undo'

// Window types are defined in src/preload/index.d.ts and imported via env.d.ts

function App(): React.JSX.Element {
  const [currentProject, setCurrentProject] = useState<ProjectOpenResponse | null>(null)
  const [isBackendReady, setIsBackendReady] = useState(false)
  const [showSplash, setShowSplash] = useState(true)
  const setHillshadeEnabled = useProjectStore((state) => state.setHillshadeEnabled)
  const workspaceRef = useRef<WorkspaceHandle>(null)

  const handleBackToStart = useCallback(() => {
    setCurrentProject(null)
    useProjectStore.getState().clearProject()
  }, [])

  useEffect(() => {
    const checkBackend = async () => {
      try {
        if (!window.api) return
        const url = await window.api.getBackendUrl()
        if (url) {
          setIsBackendReady(true)
        }
      } catch (error) {
        console.error('Backend not ready yet:', error)
      }
    }

    void checkBackend()
    const interval = setInterval(() => {
      void checkBackend()
    }, 500)
    return () => clearInterval(interval)
  }, [])

  useEffect(() => {
    if (isBackendReady) {
      const timer = setTimeout(() => {
        setShowSplash(false)
      }, 1000)
      return () => clearTimeout(timer)
    }
    return
  }, [isBackendReady])

  useEffect(() => {
    if (!window.api) return
    const handleMenuAction: Parameters<typeof window.api.onMenuAction>[0] = (action) => {
      switch (action) {
        case 'new-project':
        case 'open-project':
          setCurrentProject(null)
          break
        case 'undo':
          // Per spec: "Undo/redo is implemented entirely in the frontend at the OpenLayers level"
          performUndo()
          break
        case 'redo':
          performRedo()
          break
        case 'toggle-hillshade': {
          const current = useProjectStore.getState().hillshadeEnabled
          setHillshadeEnabled(!current)
          break
        }
        // Panel actions
        case 'show-layers-panel':
          workspaceRef.current?.showPanel(PANEL_IDS.layers)
          break
        case 'show-terrain-panel':
          workspaceRef.current?.showPanel(PANEL_IDS.terrain)
          break
        case 'show-debug-panel':
          workspaceRef.current?.showPanel(PANEL_IDS.debug)
          break
        case 'reset-layout':
          workspaceRef.current?.resetLayout()
          break
      }
    }

    const removeMenuActionListener = window.api.onMenuAction(handleMenuAction)
    return () => {
      removeMenuActionListener()
    }
  }, [setHillshadeEnabled])

  if (!isBackendReady || showSplash) {
    return (
      <div className="h-full w-full">
        <SplashScreen
          subtitle={isBackendReady ? 'Starting terrain editor...' : 'Waiting on tile server...'}
        />
      </div>
    )
  }

  if (!currentProject) {
    return (
      <div className="h-full w-full">
        <StartScreen onCreateProject={setCurrentProject} onOpenProject={setCurrentProject} />
      </div>
    )
  }

  return (
    <div className="h-full w-full">
      <Workspace ref={workspaceRef} project={currentProject} onBackToStart={handleBackToStart} />
    </div>
  )
}

export default App
