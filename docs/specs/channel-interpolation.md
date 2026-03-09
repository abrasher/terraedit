# Channel Interpolation Specification

## Overview

A terrain edit type that interpolates between two user-defined cross-sections along a centerline polyline. Used for defining channels (cuts or fills) from surveyed cross-section data.

## Goals

- Draw a polyline centerline representing the channel path
- Automatically sample terrain to create initial cross-sections at start and end
- Edit cross-section points (offset/elevation pairs) via graphical and tabular UI
- Support both cut (excavation) and fill (embankment) modes
- Interpolate smoothly between cross-sections of different widths and point counts
- Full undo/redo support for all operations

## Non-Goals

- Intermediate cross-sections along the centerline (MVP is start/end only)
- Asymmetric widths (left vs right extent differ) - MVP uses symmetric width
- Edge blending into surrounding terrain (hard edges for MVP)
- Per-project default persistence (session-only)

## Design Decisions

### Cross-section Data Model

Cross-sections are defined as offset/elevation pairs in meters:

```typescript
interface CrossSectionPoint {
  offset: number // Distance from centerline (m), negative = left, positive = right
  elevation: number // Absolute elevation (m)
}

interface CrossSection {
  points: CrossSectionPoint[] // Sorted by offset, must include offset=0
}
```

Key constraints:

- Offsets must be strictly increasing
- Must include centerline point (offset = 0)
- Minimum 2 points required
- Symmetric width: `half_width = max(|offset|)`

### Channel Properties

```typescript
interface ChannelProperties {
  type: 'channel'
  id: string
  createdAt: number
  enabled: boolean
  mode: 'cut' | 'fill'
  startCrossSection: CrossSection
  endCrossSection: CrossSection
}
```

### GeoJSON Serialization

```json
{
  "type": "Feature",
  "geometry": {
    "type": "LineString",
    "coordinates": [
      [500000.0, 4500000.0],
      [500100.0, 4500050.0]
    ]
  },
  "properties": {
    "id": "ch-abc123",
    "type": "channel",
    "createdAt": 1735200000,
    "enabled": true,
    "mode": "cut",
    "startCrossSection": {
      "points": [
        { "offset": -10.0, "elevation": 95.5 },
        { "offset": 0.0, "elevation": 90.0 },
        { "offset": 10.0, "elevation": 96.0 }
      ]
    },
    "endCrossSection": {
      "points": [
        { "offset": -15.0, "elevation": 93.0 },
        { "offset": 0.0, "elevation": 87.5 },
        { "offset": 15.0, "elevation": 94.0 }
      ]
    }
  }
}
```

### Interpolation Algorithm

When cross-sections have different widths or point counts, interpolation uses absolute offsets with clamping:

```
Given: start_xs, end_xs, station_fraction t in [0, 1], query offset_m

1. Compute half-widths:
   start_hw = max(|offset|) for start_xs
   end_hw = max(|offset|) for end_xs

2. Interpolate half-width at station:
   hw(t) = lerp(start_hw, end_hw, t)

3. Check bounds:
   if |offset_m| > hw(t): point is outside channel, no modification

4. Get elevation from each cross-section:
   start_elev = start_xs.elevation_at_offset(offset_m)  // clamp at edges
   end_elev = end_xs.elevation_at_offset(offset_m)      // clamp at edges

5. Interpolate:
   result = lerp(start_elev, end_elev, t)
```

Edge behavior (absolute offsets with extend/trim):

- If `offset_m` exceeds a cross-section's extent, use the elevation of the outermost point (clamp)
- When user increases width: new edge areas sample from terrain
- When user decreases width: points outside new width are removed

### Cross-section Elevation Lookup

```rust
impl CrossSection {
    fn elevation_at_offset(&self, offset: f64) -> f64 {
        // Points sorted by offset
        if offset <= self.points[0].offset {
            return self.points[0].elevation;  // Clamp left
        }
        if offset >= self.points.last().offset {
            return self.points.last().elevation;  // Clamp right
        }
        // Linear interpolation between bracketing points
        // Binary search + lerp
    }
}
```

### Performance Optimization

Per-pixel interpolation is expensive. Optimization strategy:

1. **Precompute elevation arrays**: Before processing a tile, sample both cross-sections at fixed offset intervals (e.g., 0.5m steps)

2. **Fast per-pixel lookup**:
   - Project point onto centerline (get station, offset)
   - Compute interpolated half-width
   - Check bounds
   - Index into precomputed arrays + interpolate

```rust
struct ChannelTileContext {
    start_elevations: Vec<f32>,  // Precomputed at fixed offset steps
    end_elevations: Vec<f32>,
    offset_step: f64,
    offset_min: f64,
    max_half_width_start: f64,
    max_half_width_end: f64,
}
```

This reduces per-pixel work to array lookups and lerps.

### Tile Application

```rust
for each pixel (px, py) in tile:
    native_coords = geo_transform.pixel_to_native(px, py)

    // Skip nodata
    if existing == nodata: continue

    projection = project_point_onto_centerline(native_coords)

    // Check if within channel influence
    station_frac = projection.station_m / centerline_length
    hw = lerp(start_hw, end_hw, station_frac)
    if projection.signed_offset_m.abs() > hw: continue

    // Get interpolated surface elevation
    surface = channel_context.elevation_at(station_frac, projection.signed_offset_m)

    match mode:
        Cut  => grid[idx] = min(grid[idx], surface)
        Fill => grid[idx] = max(grid[idx], surface)
```

### Initial Cross-section Sampling

When user draws a channel centerline:

1. **Backend computes perpendicular direction**:
   - Start: `normalize(centerline[1] - centerline[0])`
   - End: `normalize(centerline[n-1] - centerline[n-2])`
   - Perpendicular: rotate 90 degrees

2. **Sample terrain at 1m intervals** along perpendicular line

3. **Simplify using Douglas-Peucker** with adaptive tolerance:

   ```rust
   let tolerance = (elevation_range * 0.02).max(0.1);  // 2% of range, min 0.1m
   ```

4. **Ensure invariants**:
   - Centerline point (offset=0) always preserved
   - Result has meaningful shape, not excessive points

UI shows both:

- Dashed line: original terrain (full 1m samples)
- Solid line with handles: simplified editable points

### Width Change Behavior

When user changes cross-section width:

**Increasing width:**

- Existing points keep absolute offsets
- New edge points sampled from terrain
- User sees original shape in center, terrain at new edges

**Decreasing width:**

- Points outside new width are removed
- Must maintain minimum 2 points including centerline

**Resample button:**

- Re-samples terrain at current width (1m intervals)
- Runs simplification
- Replaces current points (undoable)

### Influence Bounds

For spatial culling:

```rust
impl ChannelSpec {
    fn influence_bounds(&self) -> NativeBounds {
        let (min_x, min_y, max_x, max_y) = self.centerline_bounds();
        let max_hw = self.start_cross_section.half_width()
            .max(self.end_cross_section.half_width());

        NativeBounds {
            min_x: min_x - max_hw,
            min_y: min_y - max_hw,
            max_x: max_x + max_hw,
            max_y: max_y + max_hw,
        }
    }
}
```

## API Design

### New Endpoint: Sample Cross-section

```
POST /api/edits/sample_cross_section
```

Request:

```typescript
{
  centerline: [number, number][]  // Full centerline coordinates
  which: 'start' | 'end'          // Which end to sample
  width: number                   // Total width in meters
  sampleInterval: number          // e.g., 1.0 for 1m
}
```

Response:

```typescript
{
  points: CrossSectionPoint[]           // Simplified cross-section
  terrainPoints: CrossSectionPoint[]    // Full 1m-sampled terrain (for display)
}
```

Backend computes perpendicular direction from centerline endpoints.

## UI Design

### Cross-section Editor

```
+--------------------------------------------------+
| Channel Properties                               |
+--------------------------------------------------+
| Mode: [Cut v]                                    |
|                                                  |
| +----------------------------------------------+ |
| | Start Cross-section | End Cross-section      | |
| +----------------------------------------------+ |
|                                                  |
| Width: [20.0] m  [Resample]  [Reset to terrain]  |
|                                                  |
| +----------------------------------------------+ |
| |     .---.          96.0m                     | |
| |    /     \                                   | |
| |---*-------*--- 90.0m  (terrain = dashed)     | |
| |  /         \                                 | |
| | *-----------* 88.0m   (edited = solid)       | |
| |-10m   0m   +10m                              | |
| +----------------------------------------------+ |
|                                                  |
| > Table View                                     |
| +----------+------------+-----+                  |
| | Offset   | Elevation  |     |                  |
| +----------+------------+-----+                  |
| | -10.0 m  | 95.5 m     | [x] |                  |
| |   0.0 m  | 88.0 m     | [x] |                  |
| |  10.0 m  | 96.0 m     | [x] |                  |
| +----------+------------+-----+                  |
| [+ Add Point]                                    |
+--------------------------------------------------+
```

### Graph Interactions

- **Drag point vertically**: Adjust elevation (live preview, commit on mouseup)
- **Click on line**: Add new point at that offset
- **Select point + Delete**: Remove point (if not centerline, if > 2 points remain)
- **Hover**: Show offset/elevation tooltip

### Table Interactions

- **Edit cell**: NumberInput pattern (commit on blur/Enter)
- **Add row**: Prompts for offset, samples terrain for initial elevation
- **Delete row**: Removes point (with validation)
- **Auto-sort**: Table always sorted by offset

### Undo Support

All cross-section changes are undoable:

- Single undo entry per commit (drag release, blur, Enter)
- Batch point changes create single undo entry
- Width changes with resample are undoable

## Validation

### Frontend Validation

```typescript
function validateCrossSection(cs: CrossSection): string | null {
  if (cs.points.length < 2) {
    return 'Need at least 2 points'
  }

  for (let i = 1; i < cs.points.length; i++) {
    if (cs.points[i].offset <= cs.points[i - 1].offset) {
      return 'Offsets must be strictly increasing'
    }
  }

  if (!cs.points.some((p) => p.offset === 0)) {
    return 'Must include centerline point (offset = 0)'
  }

  return null // Valid
}
```

### Backend Validation

Same rules enforced in Rust, invalid cross-sections rejected by upsert API.

## File Structure

### New Files

```
rust-backend/src/editing/
  channel.rs                    # Channel model, interpolation, tile application

src/renderer/src/
  components/properties/
    CrossSectionGraph.tsx       # SVG cross-section visualization
    CrossSectionTable.tsx       # Tabular cross-section editor
    ChannelPropertiesEditor.tsx # Full channel property panel
  lib/properties/
    useChannelProperties.ts     # Read channel properties hook
```

### Modified Files

```
rust-backend/src/
  editing/mod.rs               # Export channel module
  editing/model.rs             # Add Channel variant
  editing/tile_patch.rs        # Wire channel application
  storage/edits.rs             # Channel serialization
  api/edits.rs                 # sample_cross_section endpoint

src/renderer/src/
  lib/edits/types.ts           # Channel types
  lib/edits/convert.ts         # Channel OL conversion
  stores/project.ts            # channelDefaults
  components/MapView.tsx       # Channel drawing mode
  components/FloatingToolbar.tsx  # Channel tool button
  components/PropertiesPanel.tsx  # Route to channel editor
```

## Testing Requirements

### Rust Unit Tests

- `CrossSection::elevation_at_offset` - interpolation and clamping
- `CrossSection::half_width` - computation
- `ChannelSpec::interpolated_elevation_at` - various stations and offsets
- `apply_channel_to_tile` - cut mode, fill mode, nodata handling
- `simplify_cross_section` - Douglas-Peucker with centerline preservation
- Integration with berm/region edits (ordering)

### Frontend Unit Tests

- `CrossSectionGraph` - render, drag interaction, add/remove points
- `CrossSectionTable` - input validation, sorting, add/delete rows
- `ChannelPropertiesEditor` - mode switching, tab switching, integration
- `useChannelProperties` - reads from OL feature, defaults fallback
- `validateCrossSection` - all validation rules

### E2E Tests

Note: Requires real raster fixture (`tests/fixtures/projects/sample-project/tile.tif`). Tests should be skipped until fixture exists.

- Draw channel, verify tiles update
- Edit cross-section point, verify terrain changes
- Switch mode (cut/fill), verify behavior changes
- Undo/redo cross-section changes
- Width change with resample
