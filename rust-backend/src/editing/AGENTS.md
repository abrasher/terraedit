# TERRAIN EDITING SUBSYSTEM

**Generated:** 2026-01-11
**Commit:** 9a65222

## OVERVIEW

Non-destructive vector-over-raster editing. Edits stored as GeoJSON, compiled to optimized Rust structures, applied on-the-fly during tile requests.

## STRUCTURE

```
editing/
├── model.rs         # CompiledEdit types (Berm, Region)
├── patch.rs         # Raster patching logic
├── coords.rs        # NativeBounds, spatial utilities
├── geometry.rs      # Point-in-polygon, distance calculations
├── sample.rs        # Raster value sampling
└── mod.rs           # EditStore, EditSession
```

## KEY CONCEPTS

### Edit Types

**Berm** (LineString):

- Centerline polyline + elevation profile
- Top width, left/right slopes
- Applied as elevation buffer around line

**Region** (Polygon):

- Outer ring + holes
- **Absolute mode**: Set elevation to fixed value
- **Relative mode**: Offset by delta
- Edge blending (blend_distance parameter)

### Application Order

Edits applied **chronologically** by `created_at` timestamp. Later edits override earlier for same pixel.

### Spatial Optimization

`EditSession.relevant_edits()` filters by `NativeBounds.intersects()` - only checks edits that touch tile.

## WHERE TO LOOK

| Task                  | File                               | Notes                              |
| --------------------- | ---------------------------------- | ---------------------------------- |
| Add edit type         | `model.rs` + `../storage/edits.rs` | Enum + GeoJSON serialization       |
| Change patch logic    | `patch.rs`                         | `patch_cog_region()`               |
| Modify Berm rendering | `patch.rs`                         | Currently flat buffer, TODO: slope |
| Add geometry test     | `geometry.rs`                      | Point-in-poly, line distance       |
| Fix bounds calc       | `model.rs`                         | `CompiledEdit::from_feature()`     |

## DATA FLOW

```
Frontend draws vector
       ↓
save_edits() → GeoJSON (storage/edits.rs)
       ↓
add_edit() → EditStore (mod.rs)
       ↓
CompiledEdit::from_feature() (model.rs)
       ↓
patch_cog_region() (patch.rs)
       ↓
Modified raster returned during tile server requests
```

## PATTERNS

### Bounds Calculation (model.rs)

```rust
// Calculate tight bounds for spatial filtering
match &kind {
    CompiledEditKind::Berm { line, .. } => {
        for &(x, y) in line {
            minx = minx.min(x); // etc
        }
        // TODO: Expand by buffer width
    }
}
```

### Patch Application (patch.rs)

```rust
for edit in session.relevant_edits(&tile_bounds) {
    match &edit.kind {
        Berm { line, elevations, .. } => {
            // Apply elevation along centerline
        }
        Region { polygon, mode, elevation, .. } => {
            if point_in_polygon(&pt, &polygon[0]) {
                match mode {
                    Absolute => buffer[idx] = elevation,
                    Relative => buffer[idx] += elevation,
                }
            }
        }
    }
}
```

## ANTI-PATTERNS

| Pattern                    | Why Bad               | Do Instead                     |
| -------------------------- | --------------------- | ------------------------------ |
| Skip bounds check          | Process entire raster | Filter with `relevant_edits()` |
| Modify source COG          | Destructive           | Patch in-memory buffer         |
| Ignore edit order          | Wrong priority        | Sort by `created_at`           |
| Unbounded buffer expansion | Memory spike          | Clip to tile bounds            |

## NOTES

- **Coordinate space**: All geometry in native CRS (from DTM projection)
- **Polygon winding**: GeoJSON uses right-hand rule (counter-clockwise = exterior)
- **Berm slopes**: Currently unimplemented (flat buffer only)
- **Blend distance**: Planned for Region edges, not yet applied
