import { useState, useEffect, useCallback } from 'react'
import { SplashScreen } from './components/SplashScreen'
import { StartScreen } from './components/StartScreen'
import { MapView } from './components/MapView'
import type { Project } from './lib/projects/types'
import { useUndoWithSync, useRedoWithSync, useProjectStore } from './stores/project'

declare global {
  interface Window {
    electron: {
      ipcRenderer: {
        on: (channel: string, listener: (_event: unknown, ...args: unknown[]) => void) => void
        removeListener: (
          channel: string,
          listener: (_event: unknown, ...args: unknown[]) => void
        ) => void
      }
    }
    api: {
      getBackendUrl: () => Promise<string | null>
      convertDTMToCOG: (input: { inputPath: string; projectName: string }) => Promise<any>
      getDTMMetadata: (input: { path: string }) => Promise<any>
      listProjects: () => Promise<any[]>
      createProject: (input: { name: string; dtmPath: string }) => Promise<any>
      openProject: (input: { projectId: string }) => Promise<any>
      updateProject: (input: {
        projectId: string
        colorRampLocked?: boolean
        lockedElevationRange?: [number, number] | null
      }) => Promise<any>
      listEdits: (projectId: string) => Promise<any[]>
      upsertEdit: (projectId: string, edit: any) => Promise<any>
      deleteEdit: (projectId: string, editId: string) => Promise<{ success: boolean }>
    }
  }
}

function App(): React.JSX.Element {
  const [currentProject, setCurrentProject] = useState<Project | null>(null)
  const [isBackendReady, setIsBackendReady] = useState(false)
  const [showSplash, setShowSplash] = useState(true)
  const undo = useUndoWithSync()
  const redo = useRedoWithSync()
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
          void undo()
          break
        case 'redo':
          void redo()
          break
        case 'toggle-hillshade':
          setHillshadeEnabled(!hillshadeEnabled)
          break
      }
    }

    window.electron.ipcRenderer.on('menu-action', handleMenuAction)

    return () => {
      window.electron.ipcRenderer.removeListener('menu-action', handleMenuAction)
    }
  }, [undo, redo, hillshadeEnabled, setHillshadeEnabled])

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
