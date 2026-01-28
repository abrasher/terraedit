# MapView Decomposition & Tile Flash Fix Implementation Plan

**Date**: 2026-01-28
**Spec**: `docs/specs/mapview-decomposition.md`

## Overview

Decompose MapView.tsx (1118 lines) into focused hooks while implementing double-buffering to fix tile flash. Both changes are done together since extracting tile layer management naturally enables the double-buffer pattern.

## Phase 1: Foundation

### 1.1 Create directory structure and types

Create the new directories and shared types.

**Files**:

- `src/renderer/src/hooks/map/index.ts`
- `src/renderer/src/lib/map/types.ts`
- `src/renderer/src/lib/map/styles.ts`

**types.ts content**:

```typescript
import type Map from 'ol/Map'
import type TileGrid from 'ol/tilegrid/TileGrid'
import type WebGLTileLayer from 'ol/layer/WebGLTile'
import type DataTileSource from 'ol/source/DataTile'
import type VectorSource from 'ol/source/Vector'
import type VectorLayer from 'ol/layer/Vector'
import type { Feature } from 'ol'
import type { Geometry } from 'ol/geom'

export interface StyleVariables {
  minElev: number
  q1: number
  q2: number
  q3: number
  maxElev: number
  [key: string]: number
}

export interface TileLayerPair {
  color: WebGLTileLayer
  hillshade: WebGLTileLayer
  source: DataTileSource
}
```

**styles.ts content**: Extract `createElevationStyle` and `createHillshadedElevationStyle` from `map-utils.ts`, plus vector layer style function.

### 1.2 Create TileLayerManager class

Implement the double-buffer logic as a standalone class.

**File**: `src/renderer/src/lib/map/tile-layer-manager.ts`

**Key methods**:

- `constructor(config)` - Store configuration
- `initialize()` - Create initial layer pair, add to map
- `updateEditVersion(version)` - Double-buffer swap sequence
- `setHillshadeEnabled(enabled)` - Toggle visibility
- `updateStyleVariables(vars)` - Update color ramp
- `getColorLayer()` / `getHillshadeLayer()` - Access current layers
- `dispose()` - Clean up all layers

**Implementation details**:

- Track `isSwapping` and `queuedVersion` for rapid edits
- Use `waitForViewportTiles()` helper
- Use `crossfadeLayers()` helper with 300ms ease-out
- Enforce deterministic layer ordering (zIndex or LayerGroup)
- Crossfade both raster pairs (color + hillshade) in lockstep while preserving visible flags
- Always include `editVersion` in tile request URLs (loader closure)
- Log swap timing for debugging

### 1.3 Write TileLayerManager tests

**File**: `src/renderer/src/lib/map/tile-layer-manager.test.ts`

Avoid deep OpenLayers mocking. Use lightweight fakes that implement:

- event emitter (`on`/`un`)
- layer methods (`setOpacity`, `setVisible`, `setZIndex`, `dispose`)
- map methods (`addLayer`, `removeLayer`, `renderSync`)

Verify:

- Layer creation on initialize
- Swap sequence (create, wait, crossfade, dispose)
- Queued version handling
- Hillshade toggle
- Style variable updates
- Proper cleanup
- Swap abort on tileloaderror / watchdog timeout

## Phase 2: Core Hooks

### 2.1 Create useMapInitialization hook

Extract map creation logic from MapView.

**File**: `src/renderer/src/hooks/map/useMapInitialization.ts`

**Extracts from MapView**:

- Lines 340-387: Projection registration
- Lines 388-452: Tile metadata fetching, resolution calculation
- Lines 446-452: TileGrid creation
- Lines 510-577: VectorLayer creation, Map creation

**Changes from original**:

- Returns map, tileGrid, serverZByOlZ, vectorSource, vectorLayer
- Does NOT create tile layers (handled by useTileLayers)
- Does NOT set up interactions (handled by useMapInteractions)

### 2.2 Create useTileLayers hook

Wrap TileLayerManager for React lifecycle.

**File**: `src/renderer/src/hooks/map/useTileLayers.ts`

**Responsibilities**:

- Create TileLayerManager when map is ready
- Call `updateEditVersion` when editVersion changes
- Call `setHillshadeEnabled` when hillshadeEnabled changes
- Return current layers for other hooks to use
- Dispose on unmount

### 2.3 Create useUndoSystem hook

Extract undo/redo setup.

**File**: `src/renderer/src/hooks/map/useUndoSystem.ts`

**Extracts from MapView**:

- Lines 583-601: SyncQueue and UndoManager creation
- Lines 114-116: canUndo/canRedo state

**Changes from original**:

- Accepts vectorSource as prop (not from ref)
- Returns undoManager, syncQueue, canUndo, canRedo

## Phase 3: Interaction Hooks

### 3.1 Create useColorRamp hook

Consolidate duplicate color ramp logic.

**File**: `src/renderer/src/hooks/map/useColorRamp.ts`

**Extracts from MapView**:

- Lines 118-194: handleRefreshColorRamp
- Lines 196-301: updateColorRamp
- Lines 303-306: updateColorRampRef effect
- Lines 786-826: moveend listener setup

**Changes from original**:

- Single implementation that handles both refresh and auto-update
- Checks colorRampLocked internally
- Returns only `handleRefreshColorRamp`

Note: This should remove the verbose debug logging in MapView for color ramp (keep minimal logs or route through logger).

### 3.2 Create useMapInteractions hook

Extract select, modify, and cursor tracking.

**File**: `src/renderer/src/hooks/map/useMapInteractions.ts`

**Extracts from MapView**:

- Lines 603-693: Select interaction with custom style
- Lines 680-693: ModifyFeature interaction + geometry trigger
- Lines 828-849: Escape key handler
- Lines 882-930: Pointer move handler for cursor coords/elevation

**Changes from original**:

- Accepts dependencies as props
- Returns cursorCoords, cursorElevation

### 3.3 Create useDrawingTools hook

Extract draw interaction logic.

**File**: `src/renderer/src/hooks/map/useDrawingTools.ts`

**Extracts from MapView**:

- Lines 942-1038: Draw mode handling, drawend handler

**Changes from original**:

- Accepts callbacks for completion and errors
- Does not manage drawMode state (passed as prop)

## Phase 4: Integration

### 4.1 Refactor MapView to use hooks

Replace inline code with hook calls.

**Target**: MapView.tsx reduced to ~300 lines

**Structure**:

1. Refs and state declarations (~20 lines)
2. Store selectors (~15 lines)
3. Derived values from project (~10 lines)
4. Hook calls (~30 lines)
5. Additional effects (~30 lines)
6. Handlers (~40 lines)
7. Render (~60 lines)

### 4.2 Create hook index file

**File**: `src/renderer/src/hooks/map/index.ts`

```typescript
export { useMapInitialization } from './useMapInitialization'
export { useTileLayers } from './useTileLayers'
export { useUndoSystem } from './useUndoSystem'
export { useColorRamp } from './useColorRamp'
export { useMapInteractions } from './useMapInteractions'
export { useDrawingTools } from './useDrawingTools'
```

### 4.3 Update imports in MapView

Remove old imports, add new hook imports.

## Phase 5: Testing & Cleanup

### 5.1 Write hook tests

**Files**:

- `src/renderer/src/hooks/map/useTileLayers.test.ts`
- `src/renderer/src/hooks/map/useColorRamp.test.ts`
- `src/renderer/src/hooks/map/useMapInteractions.test.ts`

Focus on:

- Proper initialization sequences
- Cleanup on unmount
- Dependency change handling

### 5.2 Run existing tests

Verify all existing tests pass:

```bash
npm run test:run
npm run test:e2e
```

### 5.3 Manual testing

Follow checklist from spec:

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

### 5.4 Remove dead code

- Remove any unused imports from MapView
- Remove extracted code that's now in hooks
- Clean up any temporary scaffolding

### 5.5 Update documentation

- Update CLAUDE.md if any patterns changed
- Update feature-map.md to mark tile flash as fixed

## Implementation Order

```
1.1 Directory structure + types
1.2 TileLayerManager class
1.3 TileLayerManager tests
    ↓
2.1 useMapInitialization
2.2 useTileLayers
2.3 useUndoSystem
    ↓
3.1 useColorRamp
3.2 useMapInteractions
3.3 useDrawingTools
    ↓
4.1 Refactor MapView
4.2 Hook index
4.3 Update imports
    ↓
5.1 Hook tests
5.2 Run existing tests
5.3 Manual testing
5.4 Remove dead code
5.5 Update docs
```

## Risk Mitigation

### Risk: Breaking existing functionality

**Mitigation**:

- Extract one hook at a time
- Run tests after each extraction
- Keep original code commented until hook is verified

### Risk: OpenLayers lifecycle issues

**Mitigation**:

- Careful cleanup in useEffect returns
- Track initialization state to prevent operations on disposed objects
- Add null checks before layer operations

### Risk: Race conditions in double-buffer

**Mitigation**:

- `isSwapping` flag prevents concurrent swaps
- `queuedVersion` handles rapid edits
- Watchdog timeout if tiles never load (abort swap, keep old layers, surface error)

### Risk: Memory leaks

**Mitigation**:

- Call `layer.dispose()` after removing from map
- Clear all refs in cleanup
- Verify with Chrome DevTools memory profiler

## Estimated Effort

| Phase                      | Estimated Time  |
| -------------------------- | --------------- |
| Phase 1: Foundation        | 2-3 hours       |
| Phase 2: Core Hooks        | 3-4 hours       |
| Phase 3: Interaction Hooks | 2-3 hours       |
| Phase 4: Integration       | 2-3 hours       |
| Phase 5: Testing & Cleanup | 2-3 hours       |
| **Total**                  | **11-16 hours** |

## Success Criteria

1. **Tile flash eliminated**: Drawing an edit shows no flash
2. **MapView reduced**: From 1118 lines to ~300 lines
3. **Tests pass**: All existing unit and E2E tests pass
4. **No regressions**: All features work as before
5. **Code is cleaner**: Clear separation of concerns, no duplicate code
