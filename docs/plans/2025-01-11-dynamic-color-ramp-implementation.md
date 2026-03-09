# Dynamic Color Ramp Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add dynamic elevation color ramp that updates on pan/zoom with lock capability for consistent visualization.

**Architecture:** Client-side pixel sampling from OpenLayers WebGLTileLayer using `layer.getData()` to calculate viewport-specific min/max elevations. State managed in Zustand store with persistence to project metadata. UI components display current range and provide lock/unlock toggle.

**Tech Stack:** OpenLayers WebGLTileLayer, React 19, TypeScript, Zustand, Vitest, React Testing Library

---

## Task 1: Add Color Ramp State to Project Store

**Files:**

- Modify: `src/renderer/src/stores/project.ts`
- Test: `src/renderer/src/stores/project.test.ts`

**Step 1: Write failing tests for store actions**

```typescript
// src/renderer/src/stores/project.test.ts
import { useProjectStore } from './project'

describe('Color Ramp State', () => {
  beforeEach(() => {
    // Reset store before each test
    useProjectStore.setState({})
  })

  it('should initialize with unlocked color ramp', () => {
    const state = useProjectStore.getState()
    expect(state.colorRampLocked).toBe(false)
    expect(state.lockedElevationRange).toBeNull()
    expect(state.viewportElevationRange).toBeNull()
  })

  it('should update color ramp locked state', () => {
    const { setColorRampLocked } = useProjectStore.getState()

    setColorRampLocked(true)
    expect(useProjectStore.getState().colorRampLocked).toBe(true)

    setColorRampLocked(false)
    expect(useProjectStore.getState().colorRampLocked).toBe(false)
  })

  it('should update locked elevation range', () => {
    const { setLockedElevationRange } = useProjectStore.getState()
    const range: [number, number] = [100, 500]

    setLockedElevationRange(range)
    expect(useProjectStore.getState().lockedElevationRange).toEqual(range)

    setLockedElevationRange(null)
    expect(useProjectStore.getState().lockedElevationRange).toBeNull()
  })

  it('should update viewport elevation range', () => {
    const { setViewportElevationRange } = useProjectStore.getState()
    const range: [number, number] = [120, 450]

    setViewportElevationRange(range)
    expect(useProjectStore.getState().viewportElevationRange).toEqual(range)

    setViewportElevationRange(null)
    expect(useProjectStore.getState().viewportElevationRange).toBeNull()
  })

  it('should not include color ramp state in undo history', () => {
    // Verify these are non-undoable state properties
    // The temporal store should not track color ramp changes
    const { setColorRampLocked } = useProjectStore.getState()

    const initialUndoCount = useProjectStore.getState().undoableActions?.length ?? 0

    setColorRampLocked(true)

    const afterUndoCount = useProjectStore.getState().undoableActions?.length ?? 0
    expect(afterUndoCount).toBe(initialUndoCount)
  })
})
```

**Step 2: Run tests to verify they fail**

```bash
npm test src/renderer/src/stores/project.test.ts
```

Expected: FAIL - state properties and actions don't exist yet

**Step 3: Implement store state and actions**

Add to `src/renderer/src/stores/project.ts`:

```typescript
// Find the interface definition and add these properties
interface ProjectStore {
  // Color ramp state (non-undoable)
  colorRampLocked: boolean
  lockedElevationRange: [number, number] | null
  viewportElevationRange: [number, number] | null

  // Actions
  setColorRampLocked: (locked: boolean) => void
  setLockedElevationRange: (range: [number, number] | null) => void
  setViewportElevationRange: (range: [number, number] | null) => void
}

// Find the store creation and add initial state
export const useProjectStore = create<ProjectStore>()(
  devtools(
    temporal(
      (set, get) => ({
        // ... existing state ...

        // Color ramp state
        colorRampLocked: false,
        lockedElevationRange: null,
        viewportElevationRange: null,

        // ... existing actions ...

        // Color ramp actions
        setColorRampLocked: (locked) =>
          set({ colorRampLocked: locked }, false, 'setColorRampLocked'),
        setLockedElevationRange: (range) =>
          set({ lockedElevationRange: range }, false, 'setLockedElevationRange'),
        setViewportElevationRange: (range) =>
          set({ viewportElevationRange: range }, false, 'setViewportElevationRange'),
      })
      // ... existing temporal options ...
    ),
    { name: 'ProjectStore' }
  )
)
```

**Step 4: Run tests to verify they pass**

```bash
npm test src/renderer/src/stores/project.test.ts
```

Expected: PASS

**Step 5: Commit**

```bash
git add src/renderer/src/stores/project.ts src/renderer/src/stores/project.test.ts
git commit -m "feat: add color ramp state to project store"
```

---

## Task 2: Implement Viewport Elevation Sampling Function

**Files:**

- Modify: `src/renderer/src/lib/map-utils.ts`
- Test: `src/renderer/src/lib/map-utils.test.ts`

**Step 1: Write failing test for getViewportElevationStats**

```typescript
// src/renderer/src/lib/map-utils.test.ts
import { getViewportElevationStats } from './map-utils'
import OlMap from 'ol/Map'
import WebGLTileLayer from 'ol/layer/WebGLTile'
import View from 'ol/View'

describe('getViewportElevationStats', () => {
  it('should calculate min and max from sampled pixels', () => {
    // Create mock map
    const map = new OlMap({
      target: document.createElement('div'),
      view: new View({
        center: [0, 0],
        zoom: 10,
      }),
    })

    // Mock layer with getData returning varied elevations
    const mockLayer = {
      getData: jest
        .fn()
        .mockReturnValueOnce([100]) // min
        .mockReturnValueOnce([500]) // max
        .mockReturnValue([250]), // middle values
    } as unknown as WebGLTileLayer

    const result = getViewportElevationStats(map, mockLayer)

    expect(result).toEqual({ min: 100, max: 500 })
  })

  it('should return null when all samples are nodata', () => {
    const map = new OlMap({
      target: document.createElement('div'),
      view: new View({ center: [0, 0], zoom: 10 }),
    })

    const mockLayer = {
      getData: jest.fn().mockReturnValue([-9999]),
    } as unknown as WebGLTileLayer

    const result = getViewportElevationStats(map, mockLayer)

    expect(result).toBeNull()
  })

  it('should return null when layer returns undefined', () => {
    const map = new OlMap({
      target: document.createElement('div'),
      view: new View({ center: [0, 0], zoom: 10 }),
    })

    const mockLayer = {
      getData: jest.fn().mockReturnValue(undefined),
    } as unknown as WebGLTileLayer

    const result = getViewportElevationStats(map, mockLayer)

    expect(result).toBeNull()
  })

  it('should skip NaN and infinite values', () => {
    const map = new OlMap({
      target: document.createElement('div'),
      view: new View({ center: [0, 0], zoom: 10 }),
    })

    const mockLayer = {
      getData: jest
        .fn()
        .mockReturnValueOnce([NaN])
        .mockReturnValueOnce([Infinity])
        .mockReturnValueOnce([-10000])
        .mockReturnValue([200]),
    } as unknown as WebGLTileLayer

    const result = getViewportElevationStats(map, mockLayer)

    expect(result).toEqual({ min: 200, max: 200 })
  })

  it('should return null when no valid samples found', () => {
    const map = new OlMap({
      target: document.createElement('div'),
      view: new View({ center: [0, 0], zoom: 10 }),
    })

    const mockLayer = {
      getData: jest.fn().mockReturnValue(undefined),
    } as unknown as WebGLTileLayer

    const result = getViewportElevationStats(map, mockLayer)

    expect(result).toBeNull()
  })
})
```

**Step 2: Run tests to verify they fail**

```bash
npm test src/renderer/src/lib/map-utils.test.ts
```

Expected: FAIL - function doesn't exist yet

**Step 3: Implement getViewportElevationStats function**

Add to `src/renderer/src/lib/map-utils.ts`:

```typescript
import OlMap from 'ol/Map'
import WebGLTileLayer from 'ol/layer/WebGLTile'

/**
 * Sample viewport to get elevation min/max statistics
 * Uses a grid-based sampling strategy for performance
 *
 * @param map - OpenLayers map instance
 * @param elevationLayer - WebGL tile layer containing elevation data
 * @returns Min/max elevation or null if no valid data found
 */
export function getViewportElevationStats(
  map: OlMap,
  elevationLayer: WebGLTileLayer
): { min: number; max: number } | null {
  const extent = map.getView().calculateExtent(map.getSize())
  const width = extent[2] - extent[0]
  const height = extent[3] - extent[1]

  // Sample 10x10 grid across viewport (100 points)
  const gridSize = 10
  let min = Infinity
  let max = -Infinity
  let validSamples = 0

  for (let i = 0; i < gridSize; i++) {
    for (let j = 0; j < gridSize; j++) {
      const coord = [extent[0] + (width * i) / gridSize, extent[1] + (height * j) / gridSize]
      const pixel = map.getPixelFromCoordinate(coord)
      const data = elevationLayer.getData(pixel)

      if (data && data.length > 0) {
        const elevation = data[0] // First band is elevation
        // Skip nodata values (often -9999 or NaN)
        if (isFinite(elevation) && elevation > -9000) {
          min = Math.min(min, elevation)
          max = Math.max(max, elevation)
          validSamples++
        }
      }
    }
  }

  return validSamples > 0 ? { min, max } : null
}
```

**Step 4: Run tests to verify they pass**

```bash
npm test src/renderer/src/lib/map-utils.test.ts
```

Expected: PASS

**Step 5: Commit**

```bash
git add src/renderer/src/lib/map-utils.ts src/renderer/src/lib/map-utils.test.ts
git commit -m "feat: add viewport elevation sampling function"
```

---

## Task 3: Create MapToolbar Component

**Files:**

- Create: `src/renderer/src/components/MapToolbar.tsx`
- Create: `src/renderer/src/components/MapToolbar.test.tsx`

**Step 1: Write failing test for MapToolbar component**

```typescript
// src/renderer/src/components/MapToolbar.test.tsx
import { render, screen } from '@testing-library/react'
import MapToolbar from './MapToolbar'

describe('MapToolbar', () => {
  it('should render toolbar container', () => {
    render(<MapToolbar>elevationRampStatus={<div>Elevation Status</div>}</MapToolbar>)

    expect(screen.getByText('Elevation Status')).toBeInTheDocument()
  })

  it('should render children components', () => {
    render(
      <MapToolbar>
        <div data-testid="child-component">Child Component</div>
      </MapToolbar>
    )

    expect(screen.getByTestId('child-component')).toBeInTheDocument()
  })

  it('should apply correct CSS classes for positioning', () => {
    const { container } = render(
      <MapToolbar>
        <div>Content</div>
      </MapToolbar>
    )

    const toolbar = container.firstChild as HTMLElement
    expect(toolbar.className).toContain('absolute')
    expect(toolbar.className).toContain('top-4')
    expect(toolbar.className).toContain('left-4')
    expect(toolbar.className).toContain('right-4')
  })
})
```

**Step 2: Run tests to verify they fail**

```bash
npm test src/renderer/src/components/MapToolbar.test.tsx
```

Expected: FAIL - component doesn't exist yet

**Step 3: Implement MapToolbar component**

Create `src/renderer/src/components/MapToolbar.tsx`:

```typescript
import React from 'react'

interface MapToolbarProps {
  children: React.ReactNode
}

/**
 * MapToolbar - Fixed toolbar at top of map view
 * Contains map-level controls like elevation status
 */
export default function MapToolbar({ children }: MapToolbarProps) {
  return (
    <div className="absolute top-4 left-4 right-4 z-10 flex items-center justify-between pointer-events-none">
      <div className="pointer-events-auto">
        {children}
      </div>
    </div>
  )
}
```

**Step 4: Run tests to verify they pass**

```bash
npm test src/renderer/src/components/MapToolbar.test.tsx
```

Expected: PASS

**Step 5: Commit**

```bash
git add src/renderer/src/components/MapToolbar.tsx src/renderer/src/components/MapToolbar.test.tsx
git commit -m "feat: add MapToolbar component"
```

---

## Task 4: Create ElevationRampStatus Component

**Files:**

- Create: `src/renderer/src/components/ElevationRampStatus.tsx`
- Create: `src/renderer/src/components/ElevationRampStatus.test.tsx`

**Step 1: Write failing tests**

```typescript
// src/renderer/src/components/ElevationRampStatus.test.tsx
import { render, screen, fireEvent } from '@testing-library/react'
import { useProjectStore } from '@/stores/project'
import ElevationRampStatus from './ElevationRampStatus'

// Mock the store
jest.mock('@/stores/project')

describe('ElevationRampStatus', () => {
  const mockSetColorRampLocked = jest.fn()
  const mockSetLockedElevationRange = jest.fn()
  const mockSetViewportElevationRange = jest.fn()

  beforeEach(() => {
    jest.clearAllMocks()
    ;(useProjectStore as jest.Mock).mockReturnValue({
      colorRampLocked: false,
      viewportElevationRange: [100, 500],
      lockedElevationRange: null,
      setColorRampLocked: mockSetColorRampLocked,
      setLockedElevationRange: mockSetLockedElevationRange,
      setViewportElevationRange: mockSetViewportElevationRange,
    })
  })

  it('should display "Auto" when unlocked', () => {
    render(<ElevationRampStatus />)

    expect(screen.getByText('Auto')).toBeInTheDocument()
  })

  it('should display elevation range when locked', () => {
    ;(useProjectStore as jest.Mock).mockReturnValue({
      colorRampLocked: true,
      viewportElevationRange: [100, 500],
      lockedElevationRange: [120, 450],
      setColorRampLocked: mockSetColorRampLocked,
      setLockedElevationRange: mockSetLockedElevationRange,
      setViewportElevationRange: mockSetViewportElevationRange,
    })

    render(<ElevationRampStatus />)

    expect(screen.getByText('120-450m')).toBeInTheDocument()
  })

  it('should lock color ramp when toggle button clicked while unlocked', () => {
    render(<ElevationRampStatus />)

    const button = screen.getByRole('button', { name: /lock color ramp/i })
    fireEvent.click(button)

    expect(mockSetLockedElevationRange).toHaveBeenCalledWith([100, 500])
    expect(mockSetColorRampLocked).toHaveBeenCalledWith(true)
  })

  it('should unlock color ramp when toggle button clicked while locked', () => {
    ;(useProjectStore as jest.Mock).mockReturnValue({
      colorRampLocked: true,
      viewportElevationRange: [100, 500],
      lockedElevationRange: [120, 450],
      setColorRampLocked: mockSetColorRampLocked,
      setLockedElevationRange: mockSetLockedElevationRange,
      setViewportElevationRange: mockSetViewportElevationRange,
    })

    render(<ElevationRampStatus />)

    const button = screen.getByRole('button', { name: /unlock color ramp/i })
    fireEvent.click(button)

    expect(mockSetLockedElevationRange).toHaveBeenCalledWith(null)
    expect(mockSetColorRampLocked).toHaveBeenCalledWith(false)
  })

  it('should show locked icon when locked', () => {
    ;(useProjectStore as jest.Mock).mockReturnValue({
      colorRampLocked: true,
      viewportElevationRange: [100, 500],
      lockedElevationRange: [120, 450],
      setColorRampLocked: mockSetColorRampLocked,
      setLockedElevationRange: mockSetLockedElevationRange,
      setViewportElevationRange: mockSetViewportElevationRange,
    })

    render(<ElevationRampStatus />)

    expect(screen.getByText('🔒')).toBeInTheDocument()
  })

  it('should show unlocked icon when unlocked', () => {
    render(<ElevationRampStatus />)

    expect(screen.getByText('🔓')).toBeInTheDocument()
  })
})
```

**Step 2: Run tests to verify they fail**

```bash
npm test src/renderer/src/components/ElevationRampStatus.test.tsx
```

Expected: FAIL - component doesn't exist yet

**Step 3: Implement ElevationRampStatus component**

Create `src/renderer/src/components/ElevationRampStatus.tsx`:

```typescript
import React from 'react'
import { useProjectStore } from '@/stores/project'

/**
 * ElevationRampStatus - Display and control color ramp state
 * Shows current elevation range and provides lock/unlock toggle
 */
export default function ElevationRampStatus() {
  const {
    colorRampLocked,
    viewportElevationRange,
    lockedElevationRange,
    setColorRampLocked,
    setLockedElevationRange,
    setViewportElevationRange,
  } = useProjectStore()

  const handleToggle = () => {
    if (colorRampLocked) {
      // Unlock
      setColorRampLocked(false)
      setLockedElevationRange(null)
    } else {
      // Lock - capture current viewport range
      if (viewportElevationRange) {
        setLockedElevationRange(viewportElevationRange)
        setColorRampLocked(true)
      }
    }
  }

  const displayRange = colorRampLocked && lockedElevationRange
    ? `${Math.round(lockedElevationRange[0])}-${Math.round(lockedElevationRange[1])}m`
    : 'Auto'

  const icon = colorRampLocked ? '🔒' : '🔓'
  const tooltip = colorRampLocked ? 'Unlock color ramp' : 'Lock color ramp'

  return (
    <div className="bg-white/90 dark:bg-gray-800/90 backdrop-blur-sm rounded-lg shadow-lg px-4 py-2 flex items-center gap-3">
      <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
        Elevation: {displayRange}
      </span>
      <button
        onClick={handleToggle}
        title={tooltip}
        className="text-lg hover:scale-110 transition-transform focus:outline-none focus:ring-2 focus:ring-blue-500 rounded"
        aria-label={tooltip}
      >
        {icon}
      </button>
    </div>
  )
}
```

**Step 4: Run tests to verify they pass**

```bash
npm test src/renderer/src/components/ElevationRampStatus.test.tsx
```

Expected: PASS

**Step 5: Commit**

```bash
git add src/renderer/src/components/ElevationRampStatus.tsx src/renderer/src/components/ElevationRampStatus.test.tsx
git commit -m "feat: add ElevationRampStatus component with lock/unlock"
```

---

## Task 5: Integrate Color Ramp Updates into MapView

**Files:**

- Modify: `src/renderer/src/components/MapView.tsx`

**Step 1: Read MapView to understand current structure**

```bash
# Read the MapView file to understand:
# - Where elevation layers are created
# - How map initialization works
# - Where to add event listeners
cat src/renderer/src/components/MapView.tsx
```

**Step 2: Add ref for elevation layer and updateColorRamp function**

Add to `MapView.tsx` imports and component:

```typescript
// Add to imports
import { getViewportElevationStats, hasSignificantExtentChange } from '@/lib/map-utils'

// Inside MapView component, add refs
const colorElevationLayerRef = useRef<WebGLTileLayer | null>(null)
const hillshadedElevationLayerRef = useRef<WebGLTileLayer | null>(null)
const lastExtentRef = useRef<number[] | null>(null)
const updateInProgressRef = useRef(false)

// Add updateColorRamp function
const updateColorRamp = useCallback(async () => {
  const colorLayer = colorElevationLayerRef.current
  const hillshadeLayer = hillshadedElevationLayerRef.current
  const map = mapRef.current

  if (!colorLayer || !hillshadeLayer || !map) return

  // Check if locked
  if (colorRampLocked) return

  // Check if another update is in progress
  if (updateInProgressRef.current) return

  // Check for significant extent change
  const extent = map.getView().calculateExtent(map.getSize())
  if (!hasSignificantExtentChange(lastExtentRef.current, extent as number[])) {
    return
  }

  lastExtentRef.current = extent as number[]
  updateInProgressRef.current = true

  try {
    // Sample viewport for elevation stats
    const stats = getViewportElevationStats(map, colorLayer)

    if (!stats) {
      console.warn('No valid elevation data found in viewport')
      return
    }

    const { min, max } = stats

    // Fall back to global range if elevation variance is too small
    const globalRange = metadata?.elevation_range
    if (max - min < 1.0 && globalRange) {
      console.log('Elevation variance too small, using global range')
      return
    }

    // Update store
    setViewportElevationRange([min, max])

    // Calculate quartiles
    const q1 = min + (max - min) * 0.25
    const q2 = min + (max - min) * 0.5
    const q3 = min + (max - min) * 0.75

    // Update both layers
    colorLayer.updateStyleVariables({
      minElev: min,
      q1,
      q2,
      q3,
      maxElev: max,
    })

    hillshadeLayer.updateStyleVariables({
      minElev: min,
      q1,
      q2,
      q3,
      maxElev: max,
    })

    console.log('Color ramp updated:', { min, max })
  } finally {
    updateInProgressRef.current = false
  }
}, [colorRampLocked, metadata?.elevation_range, setViewportElevationRange])
```

**Step 3: Add debounced moveend event listener**

Add in map initialization effect (after map is created):

```typescript
useEffect(() => {
  const map = mapRef.current
  if (!map) return

  let debounceTimer: number | undefined

  const handleMoveEnd = () => {
    clearTimeout(debounceTimer)
    debounceTimer = window.setTimeout(() => {
      void updateColorRamp()
    }, 250)
  }

  map.on('moveend', handleMoveEnd)

  // Trigger initial update after first render
  const handlePostRender = () => {
    map.un('postrender', handlePostRender)
    void updateColorRamp()
  }

  map.once('postrender', handlePostRender)

  return () => {
    clearTimeout(debounceTimer)
    map.un('moveend', handleMoveEnd)
  }
}, [updateColorRamp])
```

**Step 4: Assign refs to elevation layers**

Find where color and hillshaded elevation layers are created and assign refs:

```typescript
// When creating the color elevation layer
colorElevationLayerRef.current = colorElevationLayer

// When creating the hillshaded elevation layer
hillshadedElevationLayerRef.current = hillshadedElevationLayer
```

**Step 5: Add MapToolbar with ElevationRampStatus to JSX**

Add in the return statement, likely inside the map container:

```typescript
return (
  <div className="relative w-full h-full">
    <div ref={mapContainerRef} className="w-full h-full" />
    <MapToolbar>
      <ElevationRampStatus />
    </MapToolbar>
    {/* ... existing UI elements ... */}
  </div>
)
```

**Step 6: Test manually in dev environment**

```bash
npm run dev
```

Manual test steps:

1. Load a project with elevation data
2. Pan around the map
3. Verify elevation range text updates in toolbar
4. Click lock button
5. Pan to different elevation
6. Verify range stays locked and colors don't change
7. Click unlock button
8. Verify range updates to current viewport

**Step 7: Commit**

```bash
git add src/renderer/src/components/MapView.tsx
git commit -m "feat: integrate dynamic color ramp updates in MapView"
```

---

## Task 6: Add Persistence for Color Ramp Lock State

**Files:**

- Modify: `src/main/index.ts` (IPC handlers)
- Modify: `src/renderer/src/lib/projects/api.ts` (API client)
- Modify: `src/renderer/src/stores/project.ts` (save/load logic)

**Step 1: Update project metadata type**

Find where project metadata is defined (likely in types or API file):

```typescript
// Add to ProjectMetadata interface
interface ProjectMetadata {
  // ... existing fields ...
  colorRampLocked?: boolean
  lockedElevationRange?: [number, number] | null
}
```

**Step 2: Add save logic to project store**

Add to project store save action:

```typescript
// In the saveProject action, include color ramp lock state
const projectData = {
  // ... existing fields ...
  colorRampLocked,
  lockedElevationRange,
}
```

**Step 3: Add load logic to project store**

Add to project load action:

```typescript
// When loading project, restore color ramp lock state
setColorRampLocked(metadata.colorRampLocked ?? false)
setLockedElevationRange(metadata.lockedElevationRange ?? null)
```

**Step 4: Test persistence manually**

1. Load project in dev mode
2. Lock color ramp to specific range
3. Save project
4. Close and reopen project
5. Verify lock state and range are restored

**Step 5: Commit**

```bash
git add src/main/index.ts src/renderer/src/lib/projects/api.ts src/renderer/src/stores/project.ts
git commit -m "feat: persist color ramp lock state to project metadata"
```

---

## Task 7: Handle Edge Cases and Improve Robustness

**Files:**

- Modify: `src/renderer/src/components/MapView.tsx`
- Modify: `src/renderer/src/lib/map-utils.ts`

**Step 1: Add tile loading check**

Update `updateColorRamp` to check if tiles are still loading:

```typescript
const updateColorRamp = useCallback(async () => {
  const colorLayer = colorElevationLayerRef.current
  const hillshadeLayer = hillshadedElevationLayerRef.current
  const map = mapRef.current

  if (!colorLayer || !hillshadeLayer || !map) return

  if (colorRampLocked) return
  if (updateInProgressRef.current) return

  // Check if layer source is still loading
  const source = colorLayer.getSource()
  if (source && source.getState() === 'loading') {
    console.log('Tiles still loading, skipping color ramp update')
    return
  }

  // ... rest of function ...
}, [colorRampLocked, metadata?.elevation_range, setViewportElevationRange])
```

**Step 2: Add fallback to global range**

Update sampling logic to handle small elevation ranges:

```typescript
// In updateColorRamp, after getting stats
if (!stats) {
  console.warn('No valid elevation data, using global range')
  // Optionally fall back to global range here
  return
}

const { min, max } = stats
const globalRange = metadata?.elevation_range

// Fall back to global range if elevation variance is too small
if (max - min < 1.0 && globalRange) {
  console.log('Elevation variance too small, using global range')
  setViewportElevationRange(globalRange as [number, number])

  const [gMin, gMax] = globalRange
  const q1 = gMin + (gMax - gMin) * 0.25
  const q2 = gMin + (gMax - gMin) * 0.5
  const q3 = gMin + (gMax - gMin) * 0.75

  colorLayer.updateStyleVariables({
    minElev: gMin,
    q1,
    q2,
    q3,
    maxElev: gMax,
  })

  hillshadeLayer.updateStyleVariables({
    minElev: gMin,
    q1,
    q2,
    q3,
    maxElev: gMax,
  })

  return
}
```

**Step 3: Increase sample density for zoomed out views**

Update `getViewportElevationStats` to adjust grid size:

```typescript
export function getViewportElevationStats(
  map: OlMap,
  elevationLayer: WebGLTileLayer
): { min: number; max: number } | null {
  const extent = map.getView().calculateExtent(map.getSize())
  const width = extent[2] - extent[0]
  const height = extent[3] - extent[1]

  // Adjust sample density based on zoom level
  const zoom = map.getView().getZoom() ?? 10
  const gridSize = zoom < 10 ? 20 : 10 // 400 samples when zoomed out, 100 when zoomed in

  // ... rest of function ...
}
```

**Step 4: Reset state on project switch**

Add to project load/open actions:

```typescript
// When opening a new project, reset color ramp state
setColorRampLocked(false)
setLockedElevationRange(null)
setViewportElevationRange(null)
```

**Step 5: Test edge cases manually**

Test scenarios:

- Zoom in very close to flat terrain
- Zoom out to view entire project
- Rapidly pan around
- Switch between projects
- Toggle hillshade on/off

**Step 6: Commit**

```bash
git add src/renderer/src/components/MapView.tsx src/renderer/src/lib/map-utils.ts
git commit -m "feat: add edge case handling for color ramp updates"
```

---

## Task 8: Update hasSignificantExtentChange Tests

**Files:**

- Modify: `src/renderer/src/lib/map-utils.test.ts`

**Step 1: Add comprehensive tests for significance threshold**

```typescript
describe('hasSignificantExtentChange', () => {
  it('should return true for first extent (null old extent)', () => {
    const newExtent = [0, 0, 100, 100]
    expect(hasSignificantExtentChange(null, newExtent)).toBe(true)
  })

  it('should return false for identical extents', () => {
    const extent = [0, 0, 100, 100]
    expect(hasSignificantExtentChange(extent, extent)).toBe(false)
  })

  it('should return false for small area change (<10%)', () => {
    const oldExtent = [0, 0, 100, 100] // area = 10000
    const newExtent = [0, 0, 105, 105] // area = 11025 (10.25% increase)
    expect(hasSignificantExtentChange(oldExtent, newExtent)).toBe(false)
  })

  it('should return true for large area change (>10%)', () => {
    const oldExtent = [0, 0, 100, 100] // area = 10000
    const newExtent = [0, 0, 115, 115] // area = 13225 (32.25% increase)
    expect(hasSignificantExtentChange(oldExtent, newExtent)).toBe(true)
  })

  it('should return false for small center shift (<10%)', () => {
    const oldExtent = [0, 0, 100, 100] // center at (50, 50)
    const newExtent = [5, 5, 105, 105] // center at (55, 55) - 5% shift
    expect(hasSignificantExtentChange(oldExtent, newExtent)).toBe(false)
  })

  it('should return true for large center shift (>10%)', () => {
    const oldExtent = [0, 0, 100, 100] // center at (50, 50)
    const newExtent = [15, 15, 115, 115] // center at (65, 65) - 15% shift
    expect(hasSignificantExtentChange(oldExtent, newExtent)).toBe(true)
  })

  it('should handle negative coordinates', () => {
    const oldExtent = [-100, -100, 0, 0]
    const newExtent = [-90, -90, 10, 10]
    expect(hasSignificantExtentChange(oldExtent, newExtent)).toBe(true)
  })
})
```

**Step 2: Run tests**

```bash
npm test src/renderer/src/lib/map-utils.test.ts -t "hasSignificantExtentChange"
```

Expected: All tests PASS (function already exists in map-utils.ts)

**Step 3: Commit**

```bash
git add src/renderer/src/lib/map-utils.test.ts
git commit -m "test: add comprehensive tests for hasSignificantExtentChange"
```

---

## Task 9: End-to-End Testing

**Files:**

- Create: `tests/e2e/dynamic-color-ramp.spec.ts`

**Step 1: Write E2E test**

```typescript
// tests/e2e/dynamic-color-ramp.spec.ts
import { test, expect } from '@playwright/test'

test.describe('Dynamic Color Ramp', () => {
  test.beforeEach(async ({ page }) => {
    // Load test project
    await page.goto('http://localhost:5173')
    await page.waitForLoadState('networkidle')
  })

  test('should display Auto elevation range initially', async ({ page }) => {
    const status = page.locator('text=/Elevation: Auto/')
    await expect(status).toBeVisible()
  })

  test('should update elevation range when panning', async ({ page }) => {
    const status = page.locator('text=/Elevation:/')

    // Get initial range
    const initialText = await status.textContent()

    // Pan the map (drag interaction)
    const mapContainer = page.locator('.ol-viewport')
    await mapContainer.dragTo(mapContainer, {
      sourcePosition: { x: 400, y: 300 },
      targetPosition: { x: 200, y: 300 },
    })

    // Wait for debounce
    await page.waitForTimeout(300)

    // Verify range changed (or at least that Auto is still showing)
    const newText = await status.textContent()
    expect(newText).toContain('Elevation:')
  })

  test('should lock elevation range when button clicked', async ({ page }) => {
    const lockButton = page.locator('button[aria-label="Lock color ramp"]')
    const status = page.locator('text=/Elevation:/')

    // Click lock button
    await lockButton.click()

    // Should now show locked icon and specific range
    await expect(page.locator('text=/🔒/')).toBeVisible()

    const lockedText = await status.textContent()
    expect(lockedText).toMatch(/\d+-\d+m/) // Should match "120-450m" format
  })

  test('should unlock elevation range when button clicked while locked', async ({ page }) => {
    const lockButton = page.locator('button[aria-label="Lock color ramp"]')

    // Lock first
    await lockButton.click()
    await expect(page.locator('text=/🔒/')).toBeVisible()

    // Unlock
    const unlockButton = page.locator('button[aria-label="Unlock color ramp"]')
    await unlockButton.click()

    // Should show Auto again
    const status = page.locator('text=/Elevation: Auto/')
    await expect(status).toBeVisible()
    await expect(page.locator('text=/🔓/')).toBeVisible()
  })

  test('should maintain locked range when panning', async ({ page }) => {
    const lockButton = page.locator('button[aria-label="Lock color ramp"]')
    const status = page.locator('text=/Elevation:/')

    // Lock color ramp
    await lockButton.click()

    const lockedText = await status.textContent()

    // Pan the map
    const mapContainer = page.locator('.ol-viewport')
    await mapContainer.dragTo(mapContainer, {
      sourcePosition: { x: 400, y: 300 },
      targetPosition: { x: 100, y: 300 },
    })

    // Wait for debounce
    await page.waitForTimeout(300)

    // Range should still be the same
    const newText = await status.textContent()
    expect(newText).toBe(lockedText)
  })
})
```

**Step 2: Run E2E test**

```bash
npm run test:e2e tests/e2e/dynamic-color-ramp.spec.ts
```

**Step 3: Fix any issues and re-run**

Iterate until all tests pass.

**Step 4: Commit**

```bash
git add tests/e2e/dynamic-color-ramp.spec.ts
git commit -m "test: add E2E tests for dynamic color ramp"
```

---

## Task 10: Final Integration and Documentation

**Files:**

- Modify: `README.md` or create feature documentation
- Modify: `CLAUDE.md` (if needed)

**Step 1: Update documentation**

Add to project README or create docs/features/dynamic-color-ramp.md:

```markdown
# Dynamic Color Ramp

TerraEdit features a dynamic elevation color ramp that automatically adjusts to show optimal contrast for the current viewport area.

## Features

- **Automatic adjustment**: Color ramp updates as you pan and zoom
- **Lock capability**: Lock the color ramp to preserve a specific elevation range
- **Persistent state**: Locked ranges are saved with your project
- **Instant response**: Client-side sampling provides immediate feedback

## Usage

### Dynamic Mode (Default)

The color ramp automatically adjusts to the elevation range visible in your current viewport. This provides optimal contrast for the area you're viewing.

### Locking the Color Ramp

1. Navigate to the area you want to preserve
2. Click the lock button (🔓) in the map toolbar
3. The color ramp will lock to the current elevation range
4. You can now pan to other areas and compare elevations using the locked range

### Unlocking

Click the unlock button (🔒) to return to dynamic mode.

## Technical Details

- **Sampling**: 100-400 pixel samples across the viewport (grid-based)
- **Debouncing**: 250ms delay prevents excessive updates during panning
- **Significance threshold**: Updates only when viewport changes by >10%
- **Color scheme**: 5-color gradient (blue → green → yellow → brown → white)
```

**Step 2: Update CLAUDE.md if needed**

Add relevant implementation details to the project instructions for future Claude sessions.

**Step 3: Run full test suite**

```bash
npm test
npm run test:e2e
npm run typecheck
npm run lint
```

**Step 4: Final commit**

```bash
git add README.md docs/ CLAUDE.md
git commit -m "docs: add documentation for dynamic color ramp feature"
```

**Step 5: Create pull request or merge to main**

```bash
git push origin feature/dynamic-color-ramp
```

---

## Summary

This implementation plan adds dynamic color ramp functionality through:

1. **State management**: Zustand store additions for lock state and elevation ranges
2. **Client-side sampling**: Direct pixel reading from OpenLayers WebGLTileLayer
3. **UI components**: MapToolbar and ElevationRampStatus for user control
4. **Map integration**: Debounced viewport tracking with significance threshold
5. **Persistence**: Project metadata saves lock state
6. **Edge case handling**: Tile loading, small ranges, project switching
7. **Testing**: Unit, integration, and E2E tests

The approach prioritizes:

- **Performance**: No network calls, GPU-accelerated updates
- **UX**: Instant feedback, intuitive lock/unlock
- **Robustness**: Comprehensive edge case handling
- **Testability**: TDD approach with tests for each component
