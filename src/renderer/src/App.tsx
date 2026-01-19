import { useState, useEffect, useCallback } from 'react'
import { SplashScreen } from './components/SplashScreen'
import { StartScreen } from './components/StartScreen'
import { MapView } from './components/MapView'
import type { Project } from './lib/projects/types'
import { useProjectStore } from './stores/project'
import { performUndo, performRedo } from './lib/undo'

// Window types are defined in src/preload/index.d.ts and imported via env.d.ts

function App(): React.JSX.Element {
  const [currentProject, setCurrentProject] = useState<Project | null>(null)
  const [isBackendReady, setIsBackendReady] = useState(false)
  const [showSplash, setShowSplash] = useState(true)
  const setHillshadeEnabled = useProjectStore((state) => state.setHillshadeEnabled)
  const hillshadeEnabled = useProjectStore((state) => state.hillshadeEnabled)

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

    checkBackend()
    const interval = setInterval(checkBackend, 500)
    return () => clearInterval(interval)
  }, [])

  useEffect(() => {
    if (isBackendReady) {
      const timer = setTimeout(() => {
        setShowSplash(false)
      }, 1000)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [isBackendReady])

  useEffect(() => {
    const handleMenuAction = (_event: unknown, ...args: unknown[]): void => {
      const action = args[0] as string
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
        case 'toggle-hillshade':
          setHillshadeEnabled(!hillshadeEnabled)
          break
      }
    }

    // NOTE: With contextIsolation, function identity across the bridge isn't stable.
    // Using removeAllListeners avoids accumulating duplicate handlers (which can cause
    // a single Cmd+Z to undo multiple operations).
    window.electron.ipcRenderer.removeAllListeners('menu-action')
    window.electron.ipcRenderer.on('menu-action', handleMenuAction)

    return () => {
      window.electron.ipcRenderer.removeAllListeners('menu-action')
    }
  }, [hillshadeEnabled, setHillshadeEnabled])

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
      <MapView project={currentProject} onBackToStart={handleBackToStart} />
    </div>
  )
}

export default App
