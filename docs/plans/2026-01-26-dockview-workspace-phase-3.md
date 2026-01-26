# Plan: Dockview Workspace Phase 3 (Panel Commands + Menu)

**Date**: 2026-01-26
**Spec**: docs/specs/dockview-workspace.md
**Depends on**: docs/plans/2026-01-26-dockview-workspace-phase-2.md

## Scope

- Add View menu items to show/reopen panels and reset layout.
- Wire menu actions through existing Electron IPC pattern.
- Track panel state to enable reopening closed panels.

## Steps

### 1. Define Menu Actions

Add new menu actions to the existing IPC pattern.

In `src/main/index.ts`, update `createMenu()` function (around line 323, in the View submenu):

```typescript
{
  label: 'View',
  submenu: [
    {
      label: 'Toggle Hillshade',
      accelerator: 'CmdOrCtrl+H',
      click: () => {
        const focusedWindow = BrowserWindow.getFocusedWindow()
        if (focusedWindow) {
          focusedWindow.webContents.send('menu-action', 'toggle-hillshade')
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Panels',
      submenu: [
        {
          label: 'Layers',
          accelerator: 'CmdOrCtrl+1',
          click: () => {
            const focusedWindow = BrowserWindow.getFocusedWindow()
            if (focusedWindow) {
              focusedWindow.webContents.send('menu-action', 'show-layers-panel')
            }
          },
        },
        {
          label: 'Terrain',
          accelerator: 'CmdOrCtrl+2',
          click: () => {
            const focusedWindow = BrowserWindow.getFocusedWindow()
            if (focusedWindow) {
              focusedWindow.webContents.send('menu-action', 'show-terrain-panel')
            }
          },
        },
        {
          label: 'Debug',
          accelerator: 'CmdOrCtrl+3',
          click: () => {
            const focusedWindow = BrowserWindow.getFocusedWindow()
            if (focusedWindow) {
              focusedWindow.webContents.send('menu-action', 'show-debug-panel')
            }
          },
        },
      ],
    },
    { type: 'separator' },
    {
      label: 'Reset Layout',
      click: () => {
        const focusedWindow = BrowserWindow.getFocusedWindow()
        if (focusedWindow) {
          focusedWindow.webContents.send('menu-action', 'reset-layout')
        }
      },
    },
    { type: 'separator' },
    { role: 'reload' },
    // ... rest of existing View menu items
  ],
},
```

### 2. Expose Workspace API

Update `src/renderer/src/components/Workspace.tsx` to expose methods for showing panels and resetting layout.

Use a ref or context to allow App.tsx to call workspace methods:

```typescript
import { forwardRef, useImperativeHandle } from 'react'

export interface WorkspaceHandle {
  showPanel: (panelId: string) => void
  resetLayout: () => void
}

export const Workspace = forwardRef<WorkspaceHandle, WorkspaceProps>(function Workspace(
  { project, onBackToStart },
  ref
) {
  // ... existing state and callbacks

  const showPanel = useCallback((panelId: string) => {
    if (!apiRef.current) return

    const existing = apiRef.current.getPanel(panelId)
    if (existing) {
      // Panel exists, just activate it
      existing.api.setActive()
      return
    }

    // Panel was closed, re-add it
    const config = PANEL_CONFIGS[panelId]
    if (!config) {
      console.warn(`Unknown panel: ${panelId}`)
      return
    }

    apiRef.current.addPanel({
      id: panelId,
      component: config.component,
      title: config.title,
      // Add to the right side group if it exists, otherwise create new
      position: { direction: 'right' },
    })
  }, [])

  useImperativeHandle(
    ref,
    () => ({
      showPanel,
      resetLayout,
    }),
    [showPanel, resetLayout]
  )

  // ... rest of component
})

// Panel configuration
const PANEL_CONFIGS: Record<string, { component: string; title: string }> = {
  [PANEL_IDS.layers]: { component: 'layers', title: 'Layers' },
  [PANEL_IDS.terrain]: { component: 'terrain', title: 'Terrain' },
  [PANEL_IDS.debug]: { component: 'debug', title: 'Debug' },
}
```

### 3. Handle Menu Actions in App.tsx

Update `src/renderer/src/App.tsx` to handle the new menu actions:

```typescript
import { useRef } from 'react'
import { Workspace, WorkspaceHandle, PANEL_IDS } from './components/Workspace'

function App() {
  const workspaceRef = useRef<WorkspaceHandle>(null)
  // ... existing state

  const handleMenuAction = useCallback((action: string) => {
    switch (action) {
      case 'new-project':
      case 'open-project':
        setCurrentProject(null)
        break
      case 'undo':
        // ... existing undo handling
        break
      case 'redo':
        // ... existing redo handling
        break
      case 'toggle-hillshade':
        // ... existing hillshade handling
        break
      // New panel actions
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
  }, [/* dependencies */])

  // ... existing useEffect for menu action listener

  return (
    // ...
    <Workspace
      ref={workspaceRef}
      project={currentProject}
      onBackToStart={handleBackToStart}
    />
  )
}
```

### 4. Update TypeScript Types (if needed)

If `menu-action` has a type definition, add the new action types:

```typescript
type MenuAction =
  | 'new-project'
  | 'open-project'
  | 'undo'
  | 'redo'
  | 'toggle-hillshade'
  | 'show-layers-panel'
  | 'show-terrain-panel'
  | 'show-debug-panel'
  | 'reset-layout'
```

## Tests

### Unit Tests for Workspace Panel Methods

Add to `src/renderer/src/components/Workspace.test.tsx`:

```typescript
import { createRef } from 'react'
import { WorkspaceHandle } from './Workspace'

describe('Workspace panel methods', () => {
  it('showPanel activates existing panel', async () => {
    const ref = createRef<WorkspaceHandle>()
    render(
      <Workspace
        ref={ref}
        project={mockProject}
        onBackToStart={mockOnBackToStart}
      />
    )

    await waitFor(() => {
      expect(screen.getByTestId('layer-panel')).toBeInTheDocument()
    })

    // Panel should already exist, showPanel should just activate it
    ref.current?.showPanel('panel-layers')
    // Verify panel is still present (not duplicated)
    expect(screen.getAllByTestId('layer-panel')).toHaveLength(1)
  })

  it('resetLayout clears and rebuilds default layout', async () => {
    const ref = createRef<WorkspaceHandle>()
    render(
      <Workspace
        ref={ref}
        project={mockProject}
        onBackToStart={mockOnBackToStart}
      />
    )

    await waitFor(() => {
      expect(screen.getByTestId('map-view')).toBeInTheDocument()
    })

    ref.current?.resetLayout()

    await waitFor(() => {
      expect(localStorageMock.removeItem).toHaveBeenCalledWith('dockview.layout.v1')
      expect(screen.getByTestId('map-view')).toBeInTheDocument()
    })
  })
})
```

### Integration Test for Menu Actions

If there are integration tests for menu actions, add cases for the new actions.

## Exit Criteria

- View > Panels submenu shows Layers, Terrain, Debug options.
- Keyboard shortcuts Cmd/Ctrl+1/2/3 open respective panels.
- View > Reset Layout resets to default layout.
- Reopening a closed panel works without duplicating.
- Reopening an already-open panel activates/focuses it.
- All existing functionality continues to work.
- Unit tests pass.
