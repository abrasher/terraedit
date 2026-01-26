# Plan: Dockview Workspace Phase 2 (Real Panels + Map Resizing)

**Date**: 2026-01-26
**Spec**: docs/specs/dockview-workspace.md
**Depends on**: docs/plans/2026-01-26-dockview-workspace-phase-1.md

## Scope

- Move existing sidebar tab contents into real Dockview panels.
- Remove `SettingsSidebar` usage.
- Add robust OpenLayers resize handling via Dockview panel API events.

## Steps

### 1. Extract Terrain Panel Content

Extract from `src/renderer/src/components/SettingsSidebar.tsx` lines 115-156.

Update `src/renderer/src/components/panels/TerrainPanel.tsx`:

```typescript
import { IDockviewPanelProps } from 'dockview'
import { Label } from '@renderer/components/ui/label'
import { Slider } from '@renderer/components/ui/slider'
import { useProjectStore, type HillshadeParams } from '@renderer/stores/project'

interface SliderRowProps {
  id: string
  label: string
  value: number
  displayValue: string
  min: number
  max: number
  step: number
  onChange: (value: number) => void
}

function SliderRow({ id, label, value, displayValue, min, max, step, onChange }: SliderRowProps) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <Label htmlFor={id} className="text-xs">
          {label}
        </Label>
        <span className="text-muted-foreground text-xs tabular-nums">{displayValue}</span>
      </div>
      <Slider
        id={id}
        min={min}
        max={max}
        step={step}
        value={[value]}
        onValueChange={([v]) => {
          if (v !== undefined) onChange(v)
        }}
      />
    </div>
  )
}

export function TerrainPanel(_props: IDockviewPanelProps) {
  const hillshadeParams = useProjectStore((state) => state.hillshadeParams)
  const setHillshadeParams = useProjectStore((state) => state.setHillshadeParams)

  const updateParam = <K extends keyof HillshadeParams>(key: K, value: HillshadeParams[K]) => {
    setHillshadeParams({ ...hillshadeParams, [key]: value })
  }

  return (
    <div className="space-y-3 p-3">
      <SliderRow
        id="sun-elevation"
        label="Sun Elevation"
        value={hillshadeParams.sunEl}
        displayValue={`${hillshadeParams.sunEl}°`}
        min={0}
        max={90}
        step={1}
        onChange={(v) => updateParam('sunEl', v)}
      />
      <SliderRow
        id="sun-azimuth"
        label="Sun Azimuth"
        value={hillshadeParams.sunAz}
        displayValue={`${hillshadeParams.sunAz}°`}
        min={0}
        max={360}
        step={1}
        onChange={(v) => updateParam('sunAz', v)}
      />
      <SliderRow
        id="vertical-exaggeration"
        label="Vertical Exaggeration"
        value={hillshadeParams.vert}
        displayValue={`${hillshadeParams.vert.toFixed(1)}×`}
        min={1}
        max={5}
        step={0.1}
        onChange={(v) => updateParam('vert', v)}
      />
      <SliderRow
        id="ambient"
        label="Ambient"
        value={hillshadeParams.ambient}
        displayValue={hillshadeParams.ambient.toFixed(2)}
        min={0}
        max={0.6}
        step={0.01}
        onChange={(v) => updateParam('ambient', v)}
      />
    </div>
  )
}
```

### 2. Extract Debug Panel Content

Extract from `src/renderer/src/components/SettingsSidebar.tsx` lines 158-175.

Update `src/renderer/src/components/panels/DebugPanel.tsx`:

```typescript
import { IDockviewPanelProps } from 'dockview'
import { useProjectStore } from '@renderer/stores/project'

export function DebugPanel(_props: IDockviewPanelProps) {
  const viewportStats = useProjectStore((state) => state.viewportStats)

  return (
    <div className="p-3">
      <div className="space-y-3">
        <div className="bg-muted/30 rounded-md border p-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted-foreground">Min Elevation</span>
            <span className="font-mono tabular-nums">
              {viewportStats ? `${viewportStats.min.toFixed(2)} m` : '—'}
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs">
            <span className="text-muted-foreground">Max Elevation</span>
            <span className="font-mono tabular-nums">
              {viewportStats ? `${viewportStats.max.toFixed(2)} m` : '—'}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
```

### 3. Update Layers Panel

Update `src/renderer/src/components/panels/LayersPanel.tsx`:

```typescript
import { IDockviewPanelProps } from 'dockview'
import { EditLayersPanel } from '@renderer/components/EditLayersPanel'

export function LayersPanel(_props: IDockviewPanelProps) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b px-3 py-2">
        <h3 className="text-sm font-medium">Layers</h3>
      </div>
      <EditLayersPanel />
    </div>
  )
}
```

### 4. Create Map Panel with Resize Handling

This is the most complex panel. It needs to:

- Host the existing map UI from MapView.tsx
- Handle resize events to call `map.updateSize()`
- Preserve test IDs

Update `src/renderer/src/components/panels/MapPanel.tsx`:

```typescript
import { useEffect, useRef, useCallback } from 'react'
import { IDockviewPanelProps } from 'dockview'
import type { Map } from 'ol'

interface MapPanelProps extends IDockviewPanelProps {
  params: {
    mapRef: React.MutableRefObject<Map | null>
    children: React.ReactNode
  }
}

export function MapPanel(props: MapPanelProps) {
  const { api, params } = props
  const { mapRef, children } = params
  const resizeTimeoutRef = useRef<number>()

  const handleResize = useCallback(() => {
    // Throttle resize calls to 150ms
    if (resizeTimeoutRef.current) {
      clearTimeout(resizeTimeoutRef.current)
    }
    resizeTimeoutRef.current = window.setTimeout(() => {
      mapRef.current?.updateSize()
    }, 150)
  }, [mapRef])

  useEffect(() => {
    // Subscribe to dimension changes
    const dimDisposable = api.onDidDimensionsChange(() => {
      handleResize()
    })

    // Subscribe to visibility changes
    const visDisposable = api.onDidVisibilityChange(({ isVisible }) => {
      if (isVisible) {
        // Immediate resize when becoming visible
        mapRef.current?.updateSize()
      }
    })

    return () => {
      dimDisposable.dispose()
      visDisposable.dispose()
      if (resizeTimeoutRef.current) {
        clearTimeout(resizeTimeoutRef.current)
      }
    }
  }, [api, handleResize, mapRef])

  return (
    <div data-testid="map-view" className="relative h-full w-full">
      {children}
    </div>
  )
}
```

### 5. Refactor MapView to Work with Workspace

The existing `MapView.tsx` (999 lines) contains both map logic and the layout shell. We need to:

1. Keep the map initialization, layers, drawing, and state logic in MapView
2. Remove the `SettingsSidebar` import and usage
3. Pass the map container content to Workspace via params

Create a new hook `src/renderer/src/hooks/useMapPanel.tsx` to encapsulate the map-specific logic that MapPanel needs, or refactor MapView to export its internals.

**Option A: Minimal refactor** - Keep MapView largely intact but render inside the Workspace:

In `Workspace.tsx`, pass project props to map panel:

```typescript
const components = {
  map: (props: IDockviewPanelProps) => (
    <MapPanelContent project={project} onBackToStart={onBackToStart} panelApi={props.api} />
  ),
  // ... other panels
}
```

Where `MapPanelContent` is the map portion of MapView without SettingsSidebar.

**Option B: Full extraction** - Extract map container JSX from MapView into MapPanel and let Workspace orchestrate.

Recommend **Option A** for Phase 2 to minimize risk. Full refactor can come later.

### 6. Update Workspace to Pass Props

Update `src/renderer/src/components/Workspace.tsx` to pass project props:

```typescript
// Update components to use factory functions that capture props
const getComponents = (project: Project, onBackToStart: () => void) => ({
  map: (props: IDockviewPanelProps) => (
    <MapPanelContent
      project={project}
      onBackToStart={onBackToStart}
      panelApi={props.api}
    />
  ),
  layers: LayersPanel,
  terrain: TerrainPanel,
  debug: DebugPanel,
})

// In Workspace component:
const components = useMemo(
  () => getComponents(project, onBackToStart),
  [project, onBackToStart]
)
```

### 7. Remove SettingsSidebar

1. In `src/renderer/src/components/MapView.tsx`:
   - Remove `import { SettingsSidebar } from './SettingsSidebar'`
   - Remove `<SettingsSidebar />` from the JSX (line 974)

2. Delete `src/renderer/src/components/SettingsSidebar.tsx`

3. Delete `src/renderer/src/components/SettingsSidebar.test.tsx` (if exists)

### 8. Clean Up Imports

Check for any dead imports after removing SettingsSidebar:

- `Tabs`, `TabsContent`, `TabsList`, `TabsTrigger` from ui/tabs (if only used there)
- `ChevronLeft`, `ChevronRight` from lucide-react (if only used there)

## Tests

### Update Existing Tests

- Ensure `MapView.test.tsx` still passes (if it exists)
- Update any tests that relied on SettingsSidebar structure

### Add Panel Tests

`src/renderer/src/components/panels/TerrainPanel.test.tsx`:

```typescript
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { TerrainPanel } from './TerrainPanel'

// Mock the store
vi.mock('@renderer/stores/project', () => ({
  useProjectStore: vi.fn((selector) =>
    selector({
      hillshadeParams: { sunEl: 45, sunAz: 315, vert: 1.5, ambient: 0.2 },
      setHillshadeParams: vi.fn(),
    })
  ),
}))

// Mock panel API
const mockPanelApi = {
  onDidDimensionsChange: vi.fn(() => ({ dispose: vi.fn() })),
  onDidVisibilityChange: vi.fn(() => ({ dispose: vi.fn() })),
} as any

describe('TerrainPanel', () => {
  it('renders hillshade sliders', () => {
    render(<TerrainPanel api={mockPanelApi} containerApi={{} as any} group={{} as any} params={{}} />)

    expect(screen.getByLabelText('Sun Elevation')).toBeInTheDocument()
    expect(screen.getByLabelText('Sun Azimuth')).toBeInTheDocument()
    expect(screen.getByLabelText('Vertical Exaggeration')).toBeInTheDocument()
    expect(screen.getByLabelText('Ambient')).toBeInTheDocument()
  })
})
```

`src/renderer/src/components/panels/DebugPanel.test.tsx`:

```typescript
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { DebugPanel } from './DebugPanel'

vi.mock('@renderer/stores/project', () => ({
  useProjectStore: vi.fn((selector) =>
    selector({
      viewportStats: { min: 100.5, max: 500.25 },
    })
  ),
}))

const mockPanelApi = {
  onDidDimensionsChange: vi.fn(() => ({ dispose: vi.fn() })),
  onDidVisibilityChange: vi.fn(() => ({ dispose: vi.fn() })),
} as any

describe('DebugPanel', () => {
  it('renders viewport stats', () => {
    render(<DebugPanel api={mockPanelApi} containerApi={{} as any} group={{} as any} params={{}} />)

    expect(screen.getByText('Min Elevation')).toBeInTheDocument()
    expect(screen.getByText('100.50 m')).toBeInTheDocument()
    expect(screen.getByText('Max Elevation')).toBeInTheDocument()
    expect(screen.getByText('500.25 m')).toBeInTheDocument()
  })

  it('renders placeholder when no stats', () => {
    vi.mocked(useProjectStore).mockImplementation((selector) =>
      selector({ viewportStats: null })
    )

    render(<DebugPanel api={mockPanelApi} containerApi={{} as any} group={{} as any} params={{}} />)

    expect(screen.getAllByText('—')).toHaveLength(2)
  })
})
```

### Verify E2E Selectors

Ensure Playwright tests can still find:

- `data-testid="map-view"`
- `data-testid="map-container"`
- `data-testid="layer-panel"`
- `data-testid="project-name-display"`

## Exit Criteria

- All current UI functionality remains (hillshade sliders work, layer panel works, debug stats display).
- SettingsSidebar is deleted.
- Docking/splitting panels does not break map rendering.
- Map correctly resizes when panels are resized or visibility changes.
- Unit tests pass.
- E2E test selectors remain valid.
