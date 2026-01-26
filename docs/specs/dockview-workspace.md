# Dockview Workspace Specification

## Overview

Replace the fixed `SettingsSidebar` layout with a Dockview-based workspace (dockable panels) while keeping current editing/map functionality intact. Layout is persisted globally (per-user) using localStorage.

## Goals

- Dockable/splittable panels (QGIS-ish direction) with a safe default layout.
- Global layout persistence (restore on app start; reset to default).
- Map panel is stable during docking/resizing (OpenLayers reflow handled).
- Minimal E2E churn by preserving key `data-testid` selectors.

## Non-Goals (Initial)

- Per-project layout persistence.
- Popout windows / floating groups as first deliverable.
- Full "Panels" menu system (can be follow-up).

## UI Model

Workspace contains panels:

- Map (OpenLayers + overlays)
- Layers (existing `EditLayersPanel`)
- Terrain (existing hillshade sliders)
- Debug (existing viewport stats block)

Default layout:

- Map in main area
- Right-side tabbed group: Layers / Terrain / Debug (320px initial width)

Theme:

- Dockview light theme via `theme={themeLight}` prop (imported from `dockview`).

## Technical Requirements

### Dockview Integration

- Use `DockviewReact` with registered components via `components` prop.
- Import CSS: `import 'dockview/dist/styles/dockview.css'` in main.tsx.
- Theme: `import { themeLight } from 'dockview'` and pass `theme={themeLight}`.
- Panels are created on `onReady`:
  - If a saved layout exists, attempt `api.fromJSON()`, else create default layout.

### Panel IDs

Define as constants for consistency:

```typescript
const PANEL_IDS = {
  map: 'panel-map',
  layers: 'panel-layers',
  terrain: 'panel-terrain',
  debug: 'panel-debug',
}
```

### Layout Persistence (Global)

- Storage key: `dockview.layout.v1`
- Save: subscribe to `api.onDidLayoutChange`, store `api.toJSON()` to localStorage.
- Load: `api.fromJSON()`; if parse/validation fails, clear corrupted storage and fall back to default layout.
- Provide a "Reset Layout" action (programmatic) that clears storage and rebuilds default.
- **Important**: All Dockview event subscriptions return disposables that must be cleaned up via `.dispose()` to prevent memory leaks.

### Default Layout Construction

When building the default layout programmatically:

```typescript
// Map panel (main area)
api.addPanel({
  id: 'panel-map',
  component: 'map',
  title: 'Map',
  renderer: 'always',
})

// Layers panel (right side, new group)
api.addPanel({
  id: 'panel-layers',
  component: 'layers',
  title: 'Layers',
  position: { referencePanel: 'panel-map', direction: 'right' },
  initialWidth: 320,
})

// Terrain panel (same group as Layers, tabbed)
api.addPanel({
  id: 'panel-terrain',
  component: 'terrain',
  title: 'Terrain',
  position: { referencePanel: 'panel-layers', direction: 'within' },
})

// Debug panel (same group as Layers, tabbed)
api.addPanel({
  id: 'panel-debug',
  component: 'debug',
  title: 'Debug',
  position: { referencePanel: 'panel-layers', direction: 'within' },
})
```

### Map Panel Rendering

- Map panel must use `renderer: 'always'` to keep DOM alive (preserves OpenLayers state).
- Map must call `map.updateSize()` when:
  - panel dimensions change (`api.onDidDimensionsChange`)
  - panel becomes visible (`api.onDidVisibilityChange`)
- Throttle `updateSize()` calls to 150ms to avoid excessive reflows.

### Panel Close/Reopen Behavior

- Closed panels can be reopened via View > Panels menu (Phase 3).
- To reopen: check if panel exists with `api.getPanel(id)`, if so call `setActive()`, otherwise re-add with `addPanel()`.
- Panel visibility state is not persisted separately from layout.

### Test IDs / Compatibility

Preserve these selectors:

- `data-testid="map-view"`
- `data-testid="map-container"`
- `data-testid="layer-panel"`
- `data-testid="project-name-display"`

## Acceptance Criteria

- Opening a project shows Dockview workspace with the default panel arrangement.
- Closing/reopening the app restores the last Dockview layout from localStorage.
- "Reset layout" restores default layout.
- Dragging/splitting panels does not break map rendering; map stays responsive.
- Unit tests updated/added for workspace + persistence logic.
- Existing E2E selectors remain valid (or updates are minimal and justified).

## Risks / Mitigations

- OpenLayers + DOM changes: mitigate with `renderer: 'always'` and dimension listeners.
- Dockview JSON schema changes: version storage key (`.v1`) and fallback safely.

## File Structure

New files to create:

```
src/renderer/src/
├── components/
│   ├── panels/
│   │   ├── MapPanel.tsx        # Map container + overlays
│   │   ├── LayersPanel.tsx     # Wraps EditLayersPanel
│   │   ├── TerrainPanel.tsx    # Hillshade sliders (extracted from SettingsSidebar)
│   │   └── DebugPanel.tsx      # Viewport stats (extracted from SettingsSidebar)
│   └── Workspace.tsx           # DockviewReact container
└── lib/
    └── layoutStorage.ts        # load/save/clear helpers
```

Files to modify:

- `src/renderer/src/main.tsx` - add dockview CSS import
- `src/renderer/src/App.tsx` - render Workspace instead of MapView

Files to delete (Phase 2):

- `src/renderer/src/components/SettingsSidebar.tsx`
