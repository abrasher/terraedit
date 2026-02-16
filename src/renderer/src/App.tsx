import { useState, useEffect } from 'react'
import { SplashScreen } from './components/SplashScreen'
import { StartScreen } from './components/StartScreen'
import { MapView } from './components/MapView'
import type { ProjectOpenResponse } from './lib/api/generated/schemas'
import { useProjectStore } from './stores/project'
import { performUndo, performRedo } from './lib/undo'
import { useTheme } from './hooks/useTheme'

// Window types are defined in src/preload/index.d.ts and imported via env.d.ts

function isTextEditingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  return target.closest('input, textarea, [contenteditable="true"]') !== null
}

function dispatchShortcutKey(key: string): void {
  const target = (document.activeElement as HTMLElement | null) ?? document
  const isMac = navigator.userAgent.toLowerCase().includes('mac')
  target.dispatchEvent(
    new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
      ctrlKey: !isMac,
      metaKey: isMac,
    })
  )
}

function dispatchDeleteKey(): void {
  const target = (document.activeElement as HTMLElement | null) ?? document
  target.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'Delete',
      bubbles: true,
      cancelable: true,
    })
  )
}

function App(): React.JSX.Element {
  const { theme, toggleTheme } = useTheme()
  const [currentProject, setCurrentProject] = useState<ProjectOpenResponse | null>(null)
  const [isBackendReady, setIsBackendReady] = useState(false)
  const [showSplash, setShowSplash] = useState(true)
  const setHillshadeEnabled = useProjectStore((state) => state.setHillshadeEnabled)

  const handleBackToStart = () => {
    setCurrentProject(null)
    useProjectStore.getState().clearProject()
  }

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
        case 'cut': {
          if (!isTextEditingTarget(document.activeElement)) {
            dispatchShortcutKey('x')
          }
          break
        }
        case 'copy': {
          if (!isTextEditingTarget(document.activeElement)) {
            dispatchShortcutKey('c')
          }
          break
        }
        case 'paste':
        case 'paste-and-match-style': {
          if (!isTextEditingTarget(document.activeElement)) {
            dispatchShortcutKey('v')
          }
          break
        }
        case 'delete': {
          if (!isTextEditingTarget(document.activeElement)) {
            dispatchDeleteKey()
          }
          break
        }
        case 'select-all': {
          if (!isTextEditingTarget(document.activeElement)) {
            dispatchShortcutKey('a')
          }
          break
        }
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
          theme={theme}
          subtitle={isBackendReady ? 'Starting terrain editor...' : 'Waiting on tile server...'}
        />
      </div>
    )
  }

  if (!currentProject) {
    return (
      <div className="h-full w-full">
        <StartScreen
          theme={theme}
          onToggleTheme={toggleTheme}
          onCreateProject={setCurrentProject}
          onOpenProject={setCurrentProject}
        />
      </div>
    )
  }

  return (
    <div className="h-full w-full">
      <MapView
        project={currentProject}
        theme={theme}
        onToggleTheme={toggleTheme}
        onBackToStart={handleBackToStart}
      />
    </div>
  )
}

export default App
