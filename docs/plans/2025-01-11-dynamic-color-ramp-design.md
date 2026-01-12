# Dynamic Color Ramp Design

**Date:** 2025-01-11
**Status:** Approved
**Author:** Claude Code

## Overview

Add dynamic color ramp functionality to TerraEdit that updates elevation coloring based on the current viewport when panning and zooming. Users can lock the color ramp to a specific elevation range for consistent visualization across different views.

## Goals

1. **Dynamic by default**: Color ramp automatically adjusts to show optimal contrast for the current viewport
2. **Lock capability**: Users can lock the color ramp to preserve a specific elevation range while navigating
3. **Instant response**: Client-side sampling provides immediate feedback without network latency
4. **Persistent state**: Lock state and elevation range are saved to the project

## Architecture

### Key Decision: Client-Side Sampling

After evaluating approaches, we chose **client-side pixel sampling** over backend API calls. This provides:
- **No network latency** - instant updates
- **Simpler architecture** - no new backend endpoint
- **Better UX** - immediate visual feedback
- **Always accurate** - samples exactly what the user sees

OpenLayers' `WebGLTileLayer.getData()` method allows reading pixel values directly from already-loaded tiles, making client-side sampling efficient and straightforward.

### Components

#### 1. State Management (Zustand Store)

**File:** `src/renderer/src/stores/project.ts`

Additions:
```typescript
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
```

**Persistence:**
- `colorRampLocked` and `lockedElevationRange` saved to project metadata
- `viewportElevationRange` is runtime-only (not persisted)

#### 2. Helper Function: Viewport Sampling

**File:** `src/renderer/src/lib/map-utils.ts`

```typescript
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
      const coord = [
        extent[0] + (width * i) / gridSize,
        extent[1] + (height * j) / gridSize
      ]
      const pixel = map.getPixelFromCoordinate(coord)
      const data = elevationLayer.getData(pixel)

      if (data && data.length > 0) {
        const elevation = data[0] // First band is elevation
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

**Sampling Strategy:**
- Default: 10x10 grid (100 samples) for balanced performance/accuracy
- Zoomed out (< zoom 10): 20x20 grid (400 samples) for larger areas
- Samples distributed evenly across viewport extent
- Skips nodata values (< -9000) and NaN/infinite values

#### 3. UI Components

**MapToolbar** (`src/renderer/src/components/MapToolbar.tsx`):
- Fixed position at top of map view
- Contains `ElevationRampStatus` component
- Minimal design with backdrop blur

**ElevationRampStatus** (`src/renderer/src/components/ElevationRampStatus.tsx`):
- Displays current elevation range
- Text: "Auto" when unlocked, "120-450m" when locked
- Toggle button with padlock icon (🔓/🔒)
- Tooltips: "Lock color ramp" / "Unlock color ramp"

### Data Flow

#### Dynamic Mode (Unlocked)

```
User pans/zooms
  ↓
OpenLayers 'moveend' event
  ↓
Debounce (250ms)
  ↓
hasSignificantExtentChange() check (<10% threshold)
  ↓
getViewportElevationStats(map, layer)
  ↓
Sample 100-400 pixels via layer.getData()
  ↓
Calculate min/max and quartiles (q1, q2, q3)
  ↓
setViewportElevationRange([min, max])
  ↓
layer.updateStyleVariables({ minElev, q1, q2, q3, maxElev })
  ↓
GPU re-renders with new colors (instant)
```

#### Locked Mode

```
User clicks lock button
  ↓
setViewportElevationRange([min, max]) → setLockedElevationRange()
  ↓
setColorRampLocked(true)
  ↓
Future updateColorRamp() calls check colorRampLocked
  ↓
Early return if locked (no style updates)
```

### Error Handling

#### Frontend Errors

- **No valid samples**: Returns `null`, keep existing color ramp
- **Invalid range**: `min >= max` or NaN → skip update, log warning
- **Layer not ready**: `getData()` returns `undefined` → skip, retry on next event
- **Small elevation range**: `max - min < 1.0` → fall back to global project range

#### Edge Cases

1. **Initial map load**: Wait for `postrender` event before first sampling
2. **Rapid pan/zoom**: Debounce prevents excessive sampling
3. **Tiles still loading**: Check source state, retry on `tileloadend`
4. **Lock during sampling**: Sampling completes but store check prevents update
5. **Project switch**: Reset all color ramp state to defaults
6. **COG regeneration**: Layer reloads automatically, sampling recalculates
7. **Zoomed out**: Increase sample density to 400 points
8. **Zoomed in**: Fall back to global range if elevation variance < 1.0m
9. **Hillshade toggle**: Both layers updated with same range variables

### Performance Optimizations

- **Debounce**: 250ms delay prevents excessive calls
- **Significance threshold**: Skip updates if <10% viewport change
- **Fixed sample count**: 100-400 samples regardless of viewport size
- **No network calls**: All data in memory
- **GPU updates**: `updateStyleVariables()` is instant
- **Concurrency safety**: Ref flag prevents overlapping sampling

### Color Scheme

Same 5-color scheme as current implementation:
- Deep blue (0, 22, 55) - low elevations
- Green (0, 128, 0) - lowlands
- Yellow (255, 255, 0) - mid elevations
- Brown (139, 69, 19) - highlands
- White (255, 255, 255) - peaks

Quartiles calculated dynamically:
- `q1 = min + (max - min) * 0.25`
- `q2 = min + (max - min) * 0.5`
- `q3 = min + (max - min) * 0.75`

## Testing Strategy

### Unit Tests

1. **`hasSignificantExtentChange`**: Verify 10% threshold logic
2. **`getViewportElevationStats`**: Mock map/layer, test min/max calculation
3. **`ElevationRampStatus`**: Test rendering and interaction
4. **Store actions**: Test state updates and non-undoable behavior
5. **Debounce behavior**: Verify multiple rapid events result in single call

### Integration Tests (Manual/E2E)

1. Dynamic mode: Pan map, verify range updates
2. Lock functionality: Lock, pan to different area, verify no change
3. Significance threshold: Tiny pan should not trigger update
4. Project persistence: Save/load preserves locked state
5. Edge cases: Very zoomed in/out, rapid pans, hillshade toggle

### Performance Benchmarks

- `getViewportElevationStats()`: <10ms for 100 samples
- Debounce: Max 1 call per 250ms
- Memory: No growth with repeated sampling

## Implementation Notes

### Files to Modify

1. **`src/renderer/src/stores/project.ts`**
   - Add color ramp state properties
   - Add setter actions

2. **`src/renderer/src/lib/map-utils.ts`**
   - Add `getViewportElevationStats()` function
   - `hasSignificantExtentChange()` already exists

3. **`src/renderer/src/components/MapView.tsx`**
   - Add `moveend` event listener with debounce
   - Implement `updateColorRamp()` function
   - Pass elevation layer ref to sampling function

4. **`src/renderer/src/components/MapToolbar.tsx`** (new)
   - Create toolbar container component

5. **`src/renderer/src/components/ElevationRampStatus.tsx`** (new)
   - Create status display and toggle button

6. **`src/renderer/src/components/SettingsSidebar.tsx`** (optional)
   - If adding settings for sample density or threshold

### Dependencies

No new dependencies required. Uses:
- OpenLayers existing API (`WebGLTileLayer.getData()`)
- Existing Zustand store
- Existing React components

### Migration Path

- Current fixed color ramp becomes fallback when sampling fails
- Existing `elevation_range` from project metadata used as global fallback
- No breaking changes to existing data or API

## Future Enhancements

Possible future improvements (out of scope for initial implementation):
- Configurable sample density in settings
- Custom color schemes per project
- Histogram visualization of elevation distribution
- Multiple color ramp presets (terrain-sensitive, bathymetry, etc.)
- Per-layer color ramps when multiple DTMs are supported

## References

- [OpenLayers Contour Interpolation Example](https://openlayers.org/en/latest/examples/contour-interpolation.html) - Shows `layer.getData()` usage
- [OpenLayers DataTile API](https://openlayers.org/en/latest/apidoc/module-ol_source_DataTile-DataTileSource.html)
- Previous implementation: `~/code/terrain-editor-tauri-old` (backend-based approach)
