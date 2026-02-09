# MapView Decomposition & Tile Flash Fix Specification

> **Status**: Implemented. The decomposition is complete. A MapContext pattern was added on top of the hook structure described here - see "MapContext Addition" section below.

## Overview

Refactor MapView.tsx (1118 lines) into focused hooks and modules while implementing a double-buffering pattern to eliminate tile flash when edits change.

## Goals

1. **Fix tile flash** - No visual disruption when `editVersion` changes
2. **Decompose MapView** - From 1118 lines to ~300 line orchestrator
3. **Consolidate duplicate code** - Single color ramp implementation
4. **Preserve all functionality** - All current features continue to work
5. **Maintain test coverage** - Existing tests pass, add tests for new modules

## Non-Goals

- Changing the undo/redo architecture
- Modifying the backend tile server
- Adding new features beyond the flash fix

## Background

### Current Problems

1. **Tile Flash**: When `editVersion` changes, `dataSource.refresh()` clears all cached tiles immediately, causing a flash while new tiles load.

2. **God Component**: MapView.tsx has 1118 lines with 15+ refs, 35+ hooks, and 10+ distinct responsibilities:
   - Map initialization and projection registration
   - Tile layer creation and management
   - Color ramp sampling and updates (duplicated in two functions)
   - Drawing interactions
   - Select/Modify interactions
   - Cursor tracking
   - Keyboard handlers
   - Undo system setup
   - Edit loading
   - Error handling

3. **Duplicate Code**: `updateColorRamp` (lines 197-301) and `handleRefreshColorRamp` (lines 119-194) contain nearly identical 90-line implementations.

### Current Tile Refresh Flow

```
editVersion changes
    → useEffect detects change
    → dataSource.refresh() called
    → All tiles cleared immediately (FLASH)
    → New tiles fetched
    → Tiles render as they arrive
```

Note: In the current implementation, tiles still update even without a `?v=` query param because `dataSource.refresh()` clears OpenLayers' in-memory tile cache and forces refetching. The backend serves tiles based on the project's current edit state, so the same `{z,x,y}` URL can return different bytes over time.

However, for the double-buffer approach (two sources/layers temporarily active) and for any future HTTP/browser-level caching, the loader MUST include `editVersion` in the tile request URL.

## Design

### Double-Buffer Tile Layer Pattern

Instead of refreshing the existing layer, create a new layer with the updated `editVersion`, wait for its tiles to load, then crossfade and remove the old layer.

```
editVersion changes
    → Create new DataTileSource with new editVersion
    → Create new WebGLTileLayer (opacity: 0)
    → Add to map behind current layer
    → Wait for viewport tiles to load
    → Crossfade: new layer 0→1, old layer 1→0 (300ms)
    → Remove and dispose old layer
    → No flash!
```

### Layer Ordering (Non-Negotiable)

During a swap there may be up to four tile layers (color+hillshade pairs for old/new). We must guarantee:

- Raster tile layers are always below the vector edits layer.
- Raster tile layers preserve relative ordering between old/new during the crossfade.

Implementation requirement:

- Use `layer.setZIndex()` for deterministic ordering.
  - Example: raster layers zIndex 0/1, vector layer zIndex 10.
- Alternatively, use a dedicated `LayerGroup` for raster layers and swap within the group.

### TileLayerManager Class

A class that encapsulates the double-buffer pattern:

```typescript
interface TileLayerManagerConfig {
  map: Map
  tileGrid: TileGrid
  projection: string
  projectId: string
  elevationRange: [number, number]
  serverZByOlZ: number[]
  onLayersReady: (color: WebGLTileLayer, hillshade: WebGLTileLayer) => void
}

class TileLayerManager {
  // Current active layers
  private colorLayer: WebGLTileLayer | null
  private hillshadeLayer: WebGLTileLayer | null

  // Pending layers during swap
  private pendingColorLayer: WebGLTileLayer | null
  private pendingHillshadeLayer: WebGLTileLayer | null

  // State
  private currentEditVersion: number
  private isSwapping: boolean
  private queuedVersion: number | null // For rapid edits

  // Lifecycle
  initialize(config: TileLayerManagerConfig): void
  async updateEditVersion(version: number): Promise<void>
  setHillshadeEnabled(enabled: boolean): void
  updateStyleVariables(vars: StyleVariables): void
  getActiveLayer(): WebGLTileLayer | null
  dispose(): void
}
```

### Tile Load Detection

Tile load completion detection must not assume an "expected" tile count derived from extent math alone.

Preferred approach: track tiles that actually start loading and wait until those complete.

```typescript
async function waitForViewportTiles(
  source: DataTileSource,
  map: Map,
  tileGrid: TileGrid
): Promise<void> {
  // Track tiles that actually start loading, then wait for end/error.
  // This avoids hangs from overscan/preload/pixelRatio/zoom rounding differences.
  const started = new Set<string>()
  const finished = new Set<string>()
  let errorCount = 0

  return new Promise((resolve) => {
    const keyFor = (e: unknown): string => {
      // Implementation will use OL event APIs to derive a stable key.
      // e.g., `${z}/${x}/${y}` from tileCoord.
      return String((e as { tile?: { tileCoord?: number[] } })?.tile?.tileCoord ?? '')
    }

    const maybeResolve = () => {
      if (started.size > 0 && finished.size >= started.size) {
        cleanup()
        resolve()
      }
    }

    const onStart = (e: unknown) => {
      started.add(keyFor(e))
    }

    const onEnd = (e: unknown) => {
      finished.add(keyFor(e))
      maybeResolve()
    }

    const onError = (e: unknown) => {
      errorCount++
      finished.add(keyFor(e))
      // Policy decision handled by TileLayerManager (see Error Handling).
      maybeResolve()
    }

    const cleanup = () => {
      source.un('tileloadstart', onStart)
      source.un('tileloadend', onEnd)
      source.un('tileloaderror', onError)
    }

    source.on('tileloadstart', onStart)
    source.on('tileloadend', onEnd)
    source.on('tileloaderror', onError)

    // Kick the render loop once to ensure tile requests are initiated.
    map.renderSync?.()

    // Handle edge case: if no tiles start loading (e.g., viewport outside data),
    // resolve after a short delay to avoid hanging forever.
    setTimeout(() => {
      if (started.size === 0) {
        cleanup()
        resolve()
      }
    }, 100)
  })
}
```

### Crossfade Animation

Smooth 300ms crossfade using requestAnimationFrame:

```typescript
function crossfadeLayers(
  oldLayer: WebGLTileLayer,
  newLayer: WebGLTileLayer,
  duration: number = 300
): Promise<void> {
  return new Promise((resolve) => {
    const startTime = performance.now()

    const animate = (currentTime: number) => {
      const elapsed = currentTime - startTime
      const progress = Math.min(elapsed / duration, 1)

      // Ease-out curve for smooth deceleration
      const eased = 1 - Math.pow(1 - progress, 3)

      newLayer.setOpacity(eased)
      oldLayer.setOpacity(1 - eased)

      if (progress < 1) {
        requestAnimationFrame(animate)
      } else {
        resolve()
      }
    }

    requestAnimationFrame(animate)
  })
}
```

### Rapid Edit Handling

If another edit arrives while swapping:

```typescript
async updateEditVersion(version: number): Promise<void> {
  if (this.isSwapping) {
    // Queue this version, will be processed after current swap
    this.queuedVersion = version
    return
  }

  this.isSwapping = true

  try {
    await this.performSwap(version)
  } finally {
    this.isSwapping = false

    // Process queued version if any
    if (this.queuedVersion !== null) {
      const queued = this.queuedVersion
      this.queuedVersion = null
      await this.updateEditVersion(queued)
    }
  }
}
```

## File Structure

```
src/renderer/src/
├── components/
│   ├── MapView.tsx                    # ~300 lines, orchestrator
│   └── MapContent.tsx                 # useMapContent() hook for map-dependent logic
├── contexts/
│   └── MapContext.tsx                 # MapProvider, useMap(), useMapOptional()
├── hooks/
│   └── map/
│       ├── index.ts                   # Re-exports
│       ├── useTileLayers.ts           # Tile layer lifecycle + TileLayerManager
│       ├── useMapInitialization.ts    # Map creation, projection, tile grid
│       ├── useColorRamp.ts            # Color ramp logic (consolidated)
│       ├── useDrawingTools.ts         # Draw interactions
│       ├── useMapInteractions.ts      # Select, Modify, cursor tracking
│       └── useUndoSystem.ts           # UndoManager + SyncQueue setup
└── lib/
    └── map/
        ├── tile-layer-manager.ts      # TileLayerManager class
        ├── styles.ts                  # Layer style definitions
        └── types.ts                   # Shared types
```

## MapContext Addition

The hooks described above now access the map instance via `useMap()` context hook rather than receiving `map` as a prop. This simplifies hook signatures and avoids prop drilling.

**Key files**:

- `contexts/MapContext.tsx` - Provides `MapProvider`, `useMap()`, `useMapOptional()`
- `components/MapContent.tsx` - `useMapContent()` orchestrates all map-dependent hooks

**Hook signature changes**:

- `useTileLayers` - no longer takes `map`, `tileGrid`, `serverZByOlZ` (uses `useMap()`)
- `useColorRamp` - no longer takes `map`, `isMapInitialized`
- `useMapInteractions` - no longer takes `map`, `vectorSource`, `isMapInitialized`
- `useDrawingTools` - no longer takes `map`, `vectorSource`
- `useUndoSystem` - no longer takes `vectorSource` (takes no args)

**Structure**:

1. `useMapInitialization` creates the map, tileGrid, vectorSource, etc.
2. `MapView` wraps content in `<MapProvider value={{ map, tileGrid, ... }}>`
3. `useMapContent()` inside provider calls all hooks via `useMap()`

## Hook Specifications

### useMapInitialization

**Purpose**: Handle map creation, projection registration, and tile metadata fetching.

**Input**:

```typescript
interface UseMapInitializationProps {
  containerRef: RefObject<HTMLDivElement>
  project: ProjectOpenResponse
}
```

**Output**:

```typescript
interface UseMapInitializationResult {
  map: Map | null
  tileGrid: TileGrid | null
  serverZByOlZ: number[]
  vectorSource: VectorSource
  vectorLayer: VectorLayer
  isLoading: boolean
  error: Error | null
}
```

**Responsibilities**:

- Fetch backend URL
- Register projection with proj4 (fetching from epsg.io if needed)
- Fetch tile metadata from backend
- Calculate resolutions and server Z mapping
- Create TileGrid
- Create VectorSource and VectorLayer
- Create Map instance with View
- Return initialized objects

### useTileLayers

**Purpose**: Manage tile layers with double-buffering for flash-free updates.

**Input**:

```typescript
interface UseTileLayersProps {
  map: Map | null
  tileGrid: TileGrid | null
  serverZByOlZ: number[]
  projectId: string
  projection: string
  elevationRange: [number, number]
  editVersion: number
  hillshadeEnabled: boolean
}
```

**Output**:

```typescript
interface UseTileLayersResult {
  colorLayer: WebGLTileLayer | null
  hillshadeLayer: WebGLTileLayer | null
  dataSource: DataTileSource | null
  isSwapping: boolean
}
```

**Responsibilities**:

- Create and manage TileLayerManager instance
- Initialize layers when map is ready
- Trigger double-buffer swap when editVersion changes
- Handle hillshade toggle
- Clean up on unmount

### useColorRamp

**Purpose**: Handle color ramp sampling and style variable updates.

**Input**:

```typescript
interface UseColorRampProps {
  map: Map | null
  colorLayer: WebGLTileLayer | null
  hillshadeLayer: WebGLTileLayer | null
  elevationRange: [number, number]
  isMapInitialized: boolean
}
```

**Output**:

```typescript
interface UseColorRampResult {
  handleRefreshColorRamp: () => void
}
```

**Responsibilities**:

- Sample viewport for elevation statistics
- Calculate quartiles
- Update layer style variables
- Respect colorRampLocked state
- Set up moveend listener for auto-updates
- Consolidate duplicate logic into single implementation

### useDrawingTools

**Purpose**: Manage draw interactions for creating edits.

**Input**:

```typescript
interface UseDrawingToolsProps {
  map: Map | null
  vectorSource: VectorSource
  undoManager: UndoManager | null
  projectId: string | null
  drawMode: DrawMode
  channelDefaults: ChannelDefaults
  colorLayer: WebGLTileLayer | null
  onDrawComplete: () => void
  onError: (title: string, message: string) => void
}
```

**Output**: None (side effects only)

**Responsibilities**:

- Create/remove Draw interaction based on drawMode
- Handle drawend events
- Sample elevations for berms
- Apply channel sampling for channels
- Create features via undo system
- Clean up on mode change

### useMapInteractions

**Purpose**: Handle selection, modification, and cursor tracking.

**Input**:

```typescript
interface UseMapInteractionsProps {
  map: Map | null
  vectorSource: VectorSource
  colorLayer: WebGLTileLayer | null
  undoManager: UndoManager | null
  isMapInitialized: boolean
}
```

**Output**:

```typescript
interface UseMapInteractionsResult {
  cursorCoords: { x: number; y: number } | null
  cursorElevation: number | null
}
```

**Responsibilities**:

- Create Select interaction with custom style
- Create ModifyFeature interaction
- Wire geometry trigger for undo support
- Track cursor coordinates
- Sample cursor elevation
- Handle Escape key to clear selection

### useUndoSystem

**Purpose**: Set up undo/redo infrastructure.

**Input**:

```typescript
interface UseUndoSystemProps {
  vectorSource: VectorSource
  onEditVersionChange?: (version: number) => void
}
```

**Output**:

```typescript
interface UseUndoSystemResult {
  undoManager: UndoManager | null
  syncQueue: SyncQueue | null
  canUndo: boolean
  canRedo: boolean
}
```

**Responsibilities**:

- Create SyncQueue
- Create UndoManager with context
- Register globally for menu handlers
- Subscribe to state changes
- Set up version listener
- Clean up on unmount

## Refactored MapView Structure

```typescript
export function MapView({ project, onBackToStart }: MapViewProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null)

  // UI state
  const [drawMode, setDrawMode] = useState<DrawMode>('none')
  const [errorDialog, setErrorDialog] = useState<ErrorDialogState>(initialErrorState)

  // Store selectors
  const editVersion = useProjectStore((s) => s.editVersion)
  const hillshadeEnabled = useProjectStore((s) => s.hillshadeEnabled)
  const projectId = useProjectStore((s) => s.projectId)
  const layers = useProjectStore((s) => s.layers)
  const channelDefaults = useProjectStore((s) => s.channelDefaults)

  // Derived values from project
  const { bounds, elevationRange, projection } = useMemo(() => ..., [project])

  // 1. Initialize map, tile grid, vector layer
  const {
    map,
    tileGrid,
    serverZByOlZ,
    vectorSource,
    vectorLayer,
    isLoading,
    error: initError
  } = useMapInitialization({ containerRef: mapContainerRef, project })

  // 2. Set up undo system
  const { undoManager, canUndo, canRedo } = useUndoSystem({
    vectorSource,
  })

  // 3. Manage tile layers with double-buffering
  const { colorLayer, hillshadeLayer, isSwapping } = useTileLayers({
    map,
    tileGrid,
    serverZByOlZ,
    projectId: project.project.projectId,
    projection,
    elevationRange,
    editVersion,
    hillshadeEnabled,
  })

  // 4. Color ramp management
  const { handleRefreshColorRamp } = useColorRamp({
    map,
    colorLayer,
    hillshadeLayer,
    elevationRange,
    isMapInitialized: !!map,
  })

  // 5. Map interactions (select, modify, cursor)
  const { cursorCoords, cursorElevation } = useMapInteractions({
    map,
    vectorSource,
    colorLayer,
    undoManager,
    isMapInitialized: !!map,
  })

  // 6. Drawing tools
  useDrawingTools({
    map,
    vectorSource,
    undoManager,
    projectId,
    drawMode,
    channelDefaults,
    colorLayer,
    onDrawComplete: () => setDrawMode('none'),
    onError: (title, message) => setErrorDialog({ isOpen: true, title, message }),
  })

  // 7. Load existing edits on mount
  useEffect(() => {
    if (!map || !undoManager) return
    void loadExistingEdits(vectorSource)
  }, [map, undoManager])

  // 8. Trigger vector layer redraw when layers change
  useEffect(() => {
    vectorLayer?.changed()
  }, [layers, vectorLayer])

  // Derived state
  const hasBermEdits = layers.some((l) => l.type === 'berm')

  // Handlers
  const handleZoomToBerm = useCallback(() => { ... }, [map, vectorSource, layers])

  // Render
  return (
    <div data-testid="map-view" className="relative h-full w-full">
      <div ref={mapContainerRef} className="h-full w-full" />

      <FloatingToolbar
        isLoading={isLoading || isSwapping}
        hasDTM={bounds.length > 0}
        canZoomToBerm={hasBermEdits}
        drawMode={drawMode}
        isHillshadeEnabled={hillshadeEnabled}
        onOpenDTM={onBackToStart}
        onZoomToBerm={handleZoomToBerm}
        onDrawModeChange={setDrawMode}
        onHillshadeToggle={() => setHillshadeEnabled(!hillshadeEnabled)}
      />

      <SettingsSidebar />

      <div className="absolute top-4 left-20 ...">
        {project.project.name}
      </div>

      <StatusBar
        cursorCoords={cursorCoords}
        cursorElevation={cursorElevation}
        onRefreshColorRamp={handleRefreshColorRamp}
      />

      <ErrorDialog
        isOpen={errorDialog.isOpen}
        title={errorDialog.title}
        message={errorDialog.message}
        onClose={() => setErrorDialog(initialErrorState)}
      />
    </div>
  )
}
```

## Error Handling

### Tile Load Failures

Since this is a local app, tile load failures likely indicate serious problems (backend crash, performance regression, corrupted project).

Policy:

- If a swap detects tile load errors or a swap takes "too long", do NOT swap.
- Keep the old layers visible.
- Surface a clear error message to the user (non-blocking if possible).

Implementation:

- Use a swap watchdog timeout (default 10s) for the viewport tile load wait.
- If watchdog fires or any `tileloaderror` occurs during the swap:
  - Abort the swap.
  - Remove/dispose the pending layers.
  - Keep old layers.
  - Trigger an error notification (dialog or toast).

### Swap Failures

If crossfade fails mid-animation (e.g., component unmounts):

- Clean up both old and new layers
- Log warning but don't show error dialog

## Testing Requirements

### Unit Tests

**TileLayerManager.test.ts**:

- Creates layers on initialize
- Swaps layers on editVersion change
- Queues rapid version changes
- Cleans up on dispose
- Handles hillshade toggle

**useTileLayers.test.ts**:

- Initializes manager when map ready
- Triggers swap on editVersion change
- Cleans up on unmount

**useColorRamp.test.ts**:

- Samples viewport correctly
- Updates style variables
- Respects locked state
- Sets up moveend listener

### Integration Tests

- Existing E2E tests pass unchanged
- Draw edit, verify no flash (visual or timing-based)
- Rapid edits, verify no flash
- Toggle hillshade, verify layers switch

Note: Unit tests should avoid deep OpenLayers mocking. Prefer lightweight fakes for:

- event emitter (`on`/`un`)
- layer methods (`setOpacity`, `setVisible`, `setZIndex`, `dispose`)
- map methods (`addLayer`, `removeLayer`, `getView`, `renderSync`)

### Manual Testing Checklist

- [ ] Create project, map renders without flash
- [ ] Draw berm, tiles update without flash
- [ ] Draw region, tiles update without flash
- [ ] Rapid drawing (multiple edits quickly), no flash
- [ ] Toggle hillshade during swap, correct behavior
- [ ] Color ramp updates work after swap
- [ ] Selection works after swap
- [ ] Modification works after swap
- [ ] Undo/redo work correctly
- [ ] Cursor elevation tracking works
- [ ] All existing functionality preserved
