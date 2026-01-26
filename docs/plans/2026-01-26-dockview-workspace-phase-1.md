# Plan: Dockview Workspace Phase 1 (Skeleton + Persistence)

**Date**: 2026-01-26
**Spec**: docs/specs/dockview-workspace.md
**Branch**: dockview-workspace

## Scope

- Add Dockview dependency + CSS import.
- Create `Workspace` component using `DockviewReact` with light theme.
- Implement global layout persistence (localStorage) + reset action.
- Create placeholder panels (Map/Layers/Terrain/Debug) without moving complex UI yet.

## Steps

### 1. Install Dockview

```bash
npm install dockview
```

### 2. Add CSS Import

In `src/renderer/src/main.tsx`, add after existing imports:

```typescript
import 'dockview/dist/styles/dockview.css'
```

### 3. Create Layout Storage Utility

Create `src/renderer/src/lib/layoutStorage.ts`:

```typescript
const STORAGE_KEY = 'dockview.layout.v1'

export function loadLayout(): object | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    return stored ? JSON.parse(stored) : null
  } catch {
    console.warn('Failed to parse stored layout, clearing corrupted data')
    clearLayout()
    return null
  }
}

export function saveLayout(layout: object): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(layout))
}

export function clearLayout(): void {
  localStorage.removeItem(STORAGE_KEY)
}
```

### 4. Create Placeholder Panel Components

Create `src/renderer/src/components/panels/` directory with:

**MapPanel.tsx** (placeholder):

```typescript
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
```

**LayersPanel.tsx** (placeholder):

```typescript
import { IDockviewPanelProps } from 'dockview'

export function LayersPanel(_props: IDockviewPanelProps) {
  return (
    <div data-testid="layer-panel" className="h-full p-2">
      Layers placeholder
    </div>
  )
}
```

**TerrainPanel.tsx** (placeholder):

```typescript
import { IDockviewPanelProps } from 'dockview'

export function TerrainPanel(_props: IDockviewPanelProps) {
  return <div className="h-full p-2">Terrain placeholder</div>
}
```

**DebugPanel.tsx** (placeholder):

```typescript
import { IDockviewPanelProps } from 'dockview'

export function DebugPanel(_props: IDockviewPanelProps) {
  return <div className="h-full p-2">Debug placeholder</div>
}
```

### 5. Create Workspace Component

Create `src/renderer/src/components/Workspace.tsx`:

```typescript
import { useRef, useEffect, useState, useCallback } from 'react'
import { DockviewReact, DockviewApi, DockviewReadyEvent, themeLight } from 'dockview'
import { loadLayout, saveLayout, clearLayout } from '@renderer/lib/layoutStorage'
import { MapPanel } from './panels/MapPanel'
import { LayersPanel } from './panels/LayersPanel'
import { TerrainPanel } from './panels/TerrainPanel'
import { DebugPanel } from './panels/DebugPanel'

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
  project: { id: string; name: string }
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

  const onReady = useCallback((event: DockviewReadyEvent) => {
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
  }, [buildDefaultLayout])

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
```

### 6. Update App.tsx to Render Workspace

In `src/renderer/src/App.tsx`, replace the MapView rendering:

```typescript
// Change import
import { Workspace } from './components/Workspace'

// In the return statement, replace:
// <MapView project={currentProject} onBackToStart={handleBackToStart} />
// With:
<Workspace project={currentProject} onBackToStart={handleBackToStart} />
```

## Tests

Create `src/renderer/src/components/Workspace.test.tsx`:

```typescript
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { Workspace } from './Workspace'

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {}
  return {
    getItem: vi.fn((key: string) => store[key] || null),
    setItem: vi.fn((key: string, value: string) => {
      store[key] = value
    }),
    removeItem: vi.fn((key: string) => {
      delete store[key]
    }),
    clear: vi.fn(() => {
      store = {}
    }),
    _getStore: () => store,
  }
})()
Object.defineProperty(globalThis, 'localStorage', { value: localStorageMock })

// Mock ResizeObserver (required by Dockview)
globalThis.ResizeObserver = vi.fn().mockImplementation(() => ({
  observe: vi.fn(),
  unobserve: vi.fn(),
  disconnect: vi.fn(),
}))

const mockProject = { id: 'test-project', name: 'Test Project' }
const mockOnBackToStart = vi.fn()

describe('Workspace', () => {
  beforeEach(() => {
    localStorageMock.clear()
    vi.clearAllMocks()
  })

  it('renders without crash', async () => {
    render(<Workspace project={mockProject} onBackToStart={mockOnBackToStart} />)
    // Dockview should initialize
    await waitFor(() => {
      expect(screen.getByTestId('map-view')).toBeInTheDocument()
    })
  })

  it('loads default layout when storage is empty', async () => {
    render(<Workspace project={mockProject} onBackToStart={mockOnBackToStart} />)

    await waitFor(() => {
      expect(screen.getByTestId('map-view')).toBeInTheDocument()
      expect(screen.getByTestId('layer-panel')).toBeInTheDocument()
    })
  })

  it('saves layout to localStorage on change', async () => {
    render(<Workspace project={mockProject} onBackToStart={mockOnBackToStart} />)

    await waitFor(() => {
      expect(localStorageMock.setItem).toHaveBeenCalledWith(
        'dockview.layout.v1',
        expect.any(String)
      )
    })
  })

  it('clears corrupted storage and loads default layout', async () => {
    localStorageMock.getItem.mockReturnValueOnce('invalid json{')

    render(<Workspace project={mockProject} onBackToStart={mockOnBackToStart} />)

    await waitFor(() => {
      expect(localStorageMock.removeItem).toHaveBeenCalledWith('dockview.layout.v1')
      expect(screen.getByTestId('map-view')).toBeInTheDocument()
    })
  })
})
```

Create `src/renderer/src/lib/layoutStorage.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { loadLayout, saveLayout, clearLayout } from './layoutStorage'

const localStorageMock = (() => {
  let store: Record<string, string> = {}
  return {
    getItem: vi.fn((key: string) => store[key] || null),
    setItem: vi.fn((key: string, value: string) => {
      store[key] = value
    }),
    removeItem: vi.fn((key: string) => {
      delete store[key]
    }),
    clear: vi.fn(() => {
      store = {}
    }),
  }
})()
Object.defineProperty(globalThis, 'localStorage', { value: localStorageMock })

describe('layoutStorage', () => {
  beforeEach(() => {
    localStorageMock.clear()
    vi.clearAllMocks()
  })

  describe('loadLayout', () => {
    it('returns null when storage is empty', () => {
      expect(loadLayout()).toBeNull()
    })

    it('returns parsed layout when valid JSON exists', () => {
      const layout = { panels: [], groups: [] }
      localStorageMock.getItem.mockReturnValueOnce(JSON.stringify(layout))
      expect(loadLayout()).toEqual(layout)
    })

    it('returns null and clears storage when JSON is invalid', () => {
      localStorageMock.getItem.mockReturnValueOnce('invalid{json')
      expect(loadLayout()).toBeNull()
      expect(localStorageMock.removeItem).toHaveBeenCalledWith('dockview.layout.v1')
    })
  })

  describe('saveLayout', () => {
    it('saves layout as JSON string', () => {
      const layout = { panels: [], groups: [] }
      saveLayout(layout)
      expect(localStorageMock.setItem).toHaveBeenCalledWith(
        'dockview.layout.v1',
        JSON.stringify(layout)
      )
    })
  })

  describe('clearLayout', () => {
    it('removes the storage key', () => {
      clearLayout()
      expect(localStorageMock.removeItem).toHaveBeenCalledWith('dockview.layout.v1')
    })
  })
})
```

## Exit Criteria

- App builds without errors.
- Unit tests pass.
- Workspace renders with Dockview light theme.
- Four placeholder panels visible (Map, Layers, Terrain, Debug).
- Layout persists globally across app restarts.
- `resetLayout()` function clears storage and rebuilds default.
- Test IDs `map-view`, `map-container`, `layer-panel` are present.
