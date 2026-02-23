# Channel Interpolation Implementation Plan

**Design spec:** `docs/specs/channel-interpolation.md`

This plan is organized into phases that build incrementally. Each phase produces testable, working code. Earlier phases focus on backend logic; later phases build the UI.

## Phase 1: Rust Backend - Channel Model

Core data structures and validation. No rendering yet.

### 1.1 Create channel module

**File:** `rust-backend/src/editing/channel.rs` (NEW)

Define core types:

```rust
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct CrossSectionPoint {
    pub offset_m: f64,
    pub elevation_m: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct CrossSection {
    pub points: Vec<CrossSectionPoint>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ChannelMode {
    Cut,
    Fill,
}
```

### 1.2 Implement CrossSection methods

```rust
impl CrossSection {
    /// Validate cross-section invariants
    pub fn validate(&self) -> Result<(), String> {
        if self.points.len() < 2 {
            return Err("Cross-section must have at least 2 points".into());
        }

        // Check sorted and strictly increasing
        for i in 1..self.points.len() {
            if self.points[i].offset_m <= self.points[i - 1].offset_m {
                return Err("Offsets must be strictly increasing".into());
            }
        }

        // Check includes centerline
        if !self.points.iter().any(|p| p.offset_m == 0.0) {
            return Err("Must include centerline point (offset = 0)".into());
        }

        // Check finite values
        for p in &self.points {
            if !p.offset_m.is_finite() || !p.elevation_m.is_finite() {
                return Err("Cross-section contains non-finite values".into());
            }
        }

        Ok(())
    }

    /// Get half-width (max absolute offset)
    pub fn half_width(&self) -> f64 {
        self.points
            .iter()
            .map(|p| p.offset_m.abs())
            .fold(0.0, f64::max)
    }

    /// Get elevation at offset with linear interpolation and edge clamping
    pub fn elevation_at_offset(&self, offset: f64) -> f64 {
        if self.points.is_empty() {
            return 0.0;
        }

        // Clamp to edges
        if offset <= self.points[0].offset_m {
            return self.points[0].elevation_m;
        }
        if offset >= self.points.last().unwrap().offset_m {
            return self.points.last().unwrap().elevation_m;
        }

        // Binary search for bracketing points
        let idx = self.points
            .partition_point(|p| p.offset_m <= offset)
            .saturating_sub(1);

        let a = &self.points[idx];
        let b = &self.points[idx + 1];

        let t = (offset - a.offset_m) / (b.offset_m - a.offset_m);
        a.elevation_m + t * (b.elevation_m - a.elevation_m)
    }

    /// Convert to elevation array at fixed offset steps (for fast tile rendering)
    pub fn to_elevation_array(&self, min_offset: f64, max_offset: f64, step: f64) -> Vec<f32> {
        let count = ((max_offset - min_offset) / step).ceil() as usize + 1;
        (0..count)
            .map(|i| {
                let offset = min_offset + i as f64 * step;
                self.elevation_at_offset(offset) as f32
            })
            .collect()
    }
}
```

**Tests:**

- `validate()` catches all invalid states
- `half_width()` returns correct value
- `elevation_at_offset()` interpolates correctly, clamps at edges
- `to_elevation_array()` produces correct length and values

### 1.3 Export from editing module

**File:** `rust-backend/src/editing/mod.rs`

Add:

```rust
pub mod channel;
pub use channel::{CrossSection, CrossSectionPoint, ChannelMode};
```

## Phase 2: Rust Backend - Channel Rendering

Tile application logic.

### 2.1 Create ChannelSpec

**File:** `rust-backend/src/editing/channel.rs`

```rust
use crate::editing::geometry::{
    precompute_segments, project_point_onto_polyline_indexed,
    PrecomputedSegment, SegmentSpatialIndex,
};

pub struct ChannelSpec {
    pub centerline: Vec<(f64, f64)>,
    pub precomputed_segments: Vec<PrecomputedSegment>,
    pub spatial_index: SegmentSpatialIndex,
    pub centerline_length: f64,
    pub mode: ChannelMode,
    pub start_cross_section: CrossSection,
    pub end_cross_section: CrossSection,
}

impl ChannelSpec {
    pub fn new(
        centerline: Vec<(f64, f64)>,
        mode: ChannelMode,
        start_cross_section: CrossSection,
        end_cross_section: CrossSection,
    ) -> Result<Self, String> {
        if centerline.len() < 2 {
            return Err("Centerline must have at least 2 points".into());
        }

        start_cross_section.validate()?;
        end_cross_section.validate()?;

        // Compute centerline length
        let mut length = 0.0;
        for w in centerline.windows(2) {
            let dx = w[1].0 - w[0].0;
            let dy = w[1].1 - w[0].1;
            length += (dx * dx + dy * dy).sqrt();
        }

        let precomputed = precompute_segments(&centerline);
        let max_hw = start_cross_section.half_width()
            .max(end_cross_section.half_width());
        let spatial_index = SegmentSpatialIndex::new(&precomputed, max_hw);

        Ok(Self {
            centerline,
            precomputed_segments: precomputed,
            spatial_index,
            centerline_length: length,
            mode,
            start_cross_section,
            end_cross_section,
        })
    }

    pub fn max_half_width(&self) -> f64 {
        self.start_cross_section.half_width()
            .max(self.end_cross_section.half_width())
    }

    pub fn influence_bounds(&self) -> (f64, f64, f64, f64) {
        let mut min_x = f64::INFINITY;
        let mut min_y = f64::INFINITY;
        let mut max_x = f64::NEG_INFINITY;
        let mut max_y = f64::NEG_INFINITY;

        for &(x, y) in &self.centerline {
            min_x = min_x.min(x);
            min_y = min_y.min(y);
            max_x = max_x.max(x);
            max_y = max_y.max(y);
        }

        let hw = self.max_half_width();
        (min_x - hw, min_y - hw, max_x + hw, max_y + hw)
    }
}
```

### 2.2 Implement interpolated elevation lookup

**File:** `rust-backend/src/editing/channel.rs`

```rust
/// Context for fast tile rendering with precomputed elevation arrays
pub struct ChannelTileContext {
    pub start_elevations: Vec<f32>,
    pub end_elevations: Vec<f32>,
    pub offset_min: f64,
    pub offset_step: f64,
    pub start_half_width: f64,
    pub end_half_width: f64,
    pub mode: ChannelMode,
}

impl ChannelTileContext {
    pub fn from_spec(spec: &ChannelSpec, step: f64) -> Self {
        let start_hw = spec.start_cross_section.half_width();
        let end_hw = spec.end_cross_section.half_width();
        let max_hw = start_hw.max(end_hw);

        let offset_min = -max_hw;
        let offset_max = max_hw;

        Self {
            start_elevations: spec.start_cross_section
                .to_elevation_array(offset_min, offset_max, step),
            end_elevations: spec.end_cross_section
                .to_elevation_array(offset_min, offset_max, step),
            offset_min,
            offset_step: step,
            start_half_width: start_hw,
            end_half_width: end_hw,
            mode: spec.mode,
        }
    }

    /// Get interpolated elevation at station fraction and offset
    /// Returns None if outside channel bounds
    pub fn elevation_at(&self, station_frac: f64, offset_m: f64) -> Option<f32> {
        // Interpolate half-width at this station
        let hw = self.start_half_width + station_frac * (self.end_half_width - self.start_half_width);

        // Check if within channel
        if offset_m.abs() > hw {
            return None;
        }

        // Convert offset to array index
        let idx_f = (offset_m - self.offset_min) / self.offset_step;
        let idx = idx_f.floor() as usize;
        let frac = idx_f - idx as f64;

        // Bounds check
        if idx >= self.start_elevations.len() - 1 {
            let start_e = *self.start_elevations.last()?;
            let end_e = *self.end_elevations.last()?;
            return Some(start_e + station_frac as f32 * (end_e - start_e));
        }

        // Bilinear interpolation: first along offset, then along station
        let start_e = self.start_elevations[idx]
            + frac as f32 * (self.start_elevations[idx + 1] - self.start_elevations[idx]);
        let end_e = self.end_elevations[idx]
            + frac as f32 * (self.end_elevations[idx + 1] - self.end_elevations[idx]);

        Some(start_e + station_frac as f32 * (end_e - start_e))
    }
}
```

### 2.3 Implement tile application

**File:** `rust-backend/src/editing/channel.rs`

```rust
use crate::editing::coords::GeoTransform;
use rayon::prelude::*;

const PAR_THRESHOLD: usize = 32_768;
const ELEVATION_ARRAY_STEP: f64 = 0.5;  // 0.5m resolution for precomputed arrays

pub fn apply_channel_to_tile(
    grid: &mut [f32],
    width: usize,
    height: usize,
    geo_transform: &GeoTransform,
    channel: &ChannelSpec,
    nodata: Option<f32>,
) -> Result<(), String> {
    if grid.len() != width * height {
        return Err("grid length does not match width*height".into());
    }

    // Precompute elevation arrays for fast lookup
    let ctx = ChannelTileContext::from_spec(channel, ELEVATION_ARRAY_STEP);

    // Compute influence bounds in pixel coordinates
    let (inf_min_x, inf_min_y, inf_max_x, inf_max_y) = channel.influence_bounds();

    let (px_min_f, py_min_temp) = geo_transform.native_to_pixel(inf_min_x, inf_max_y);
    let (px_max_f, py_max_temp) = geo_transform.native_to_pixel(inf_max_x, inf_min_y);

    let py_min_f = py_min_temp.min(py_max_temp);
    let py_max_f = py_min_temp.max(py_max_temp);

    let py_start = (py_min_f.floor() as isize).max(0).min(height as isize - 1) as usize;
    let py_end = (py_max_f.ceil() as isize + 1).max(0).min(height as isize) as usize;
    let px_start = (px_min_f.floor() as isize).max(0).min(width as isize - 1) as usize;
    let px_end = (px_max_f.ceil() as isize + 1).max(0).min(width as isize) as usize;

    let win_pixels = (px_end - px_start) * (py_end - py_start);

    let process_pixel = |px: usize, py: usize, existing: f32| -> Option<f32> {
        if let Some(nd) = nodata {
            if existing == nd {
                return None;
            }
        }

        let (native_x, native_y) = geo_transform.pixel_to_native(px as f64 + 0.5, py as f64 + 0.5);

        let proj = project_point_onto_polyline_indexed(
            (native_x, native_y),
            &channel.precomputed_segments,
            &channel.spatial_index,
        )?;

        let station_frac = (proj.station_m / channel.centerline_length).clamp(0.0, 1.0);
        let surface = ctx.elevation_at(station_frac, proj.signed_offset_m)?;

        match ctx.mode {
            ChannelMode::Cut => {
                if surface < existing {
                    Some(surface)
                } else {
                    None
                }
            }
            ChannelMode::Fill => {
                if surface > existing {
                    Some(surface)
                } else {
                    None
                }
            }
        }
    };

    if win_pixels >= PAR_THRESHOLD {
        let row_start = py_start * width;
        let row_end = py_end * width;
        grid[row_start..row_end]
            .par_chunks_mut(width)
            .enumerate()
            .for_each(|(local_py, row)| {
                let py = py_start + local_py;
                for px in px_start..px_end {
                    if let Some(new_val) = process_pixel(px, py, row[px]) {
                        row[px] = new_val;
                    }
                }
            });
    } else {
        for py in py_start..py_end {
            for px in px_start..px_end {
                let idx = py * width + px;
                if let Some(new_val) = process_pixel(px, py, grid[idx]) {
                    grid[idx] = new_val;
                }
            }
        }
    }

    Ok(())
}
```

**Tests:**

- Cut mode lowers terrain
- Fill mode raises terrain
- Nodata pixels skipped
- Interpolation correct at various stations
- Performance acceptable for large tiles

## Phase 3: Rust Backend - Integration

Wire channel into the edit system.

### 3.1 Add Channel variant to CompiledEditKind

**File:** `rust-backend/src/editing/model.rs`

Add to `CompiledEditKind` enum:

```rust
pub enum CompiledEditKind {
    Berm { /* ... */ },
    Region { /* ... */ },
    Channel {
        centerline: Vec<(f64, f64)>,
        mode: ChannelMode,
        start_cross_section: CrossSection,
        end_cross_section: CrossSection,
    },
}
```

Update `CompiledEdit::from_feature()` to handle channel type.

### 3.2 Add channel serialization

**File:** `rust-backend/src/storage/edits.rs`

Add channel properties to `EditProperties`:

```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditProperties {
    // ... existing fields ...

    // Channel-specific
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mode: Option<ChannelMode>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start_cross_section: Option<CrossSection>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end_cross_section: Option<CrossSection>,
}
```

### 3.3 Wire into tile_patch

**File:** `rust-backend/src/editing/tile_patch.rs`

In the edit application loop, add channel handling:

```rust
CompiledEditKind::Channel {
    centerline,
    mode,
    start_cross_section,
    end_cross_section,
} => {
    let spec = ChannelSpec::new(
        centerline.clone(),
        *mode,
        start_cross_section.clone(),
        end_cross_section.clone(),
    )?;
    apply_channel_to_tile(grid, width, height, geo_transform, &spec, nodata)?;
}
```

### 3.4 Update bounds calculation

**File:** `rust-backend/src/editing/model.rs`

In `CompiledEdit::from_feature()`, compute native_bounds for channels using max half-width.

**Tests:**

- Channel edit roundtrips through GeoJSON
- Channel applies correctly in tile rendering pipeline
- Channel integrates with berm/region edits (ordering respected)

## Milestone: Visual Demo (after Phase 3)

Before proceeding to the sampling API and frontend, create a throwaway demo script that visually validates the channel rendering. This allows verification that the core algorithm produces expected results.

### Demo Script

**File:** `rust-backend/src/bin/channel_demo.rs` (temporary, delete after validation)

The script should:

1. **Generate a synthetic Float32 GeoTIFF** as the base terrain (matching real DTM format)
2. **Create a channel** with known parameters:
   - Diagonal centerline across the tile
   - Start cross-section: V-shaped channel, 20m wide, 5m deep at center
   - End cross-section: Wider U-shaped channel, 30m wide, 3m deep at center
3. **Apply the channel** in both cut and fill modes
4. **Write outputs** to `rust-backend/target/channel_demo/`:
   - `base_terrain.tif` - synthetic Float32 GeoTIFF (tilted plane, ~100m elevation)
   - `after_cut.tif` - Float32 GeoTIFF with channel cut applied
   - `after_fill.tif` - Float32 GeoTIFF with channel fill applied
   - `before.png` - grayscale visualization of original terrain
   - `after_cut.png` - grayscale visualization after cut
   - `after_fill.png` - grayscale visualization after fill
   - `diff_cut.png` - difference image (where terrain was modified)

```rust
// Example structure (simplified)
fn main() {
    let grid_size = 512;  // 512x512 pixels
    let pixel_size = 1.0; // 1 meter per pixel

    // Create synthetic terrain: tilted plane with some noise
    // Base elevation ~100m, slight slope from NW to SE
    let mut terrain: Vec<f32> = Vec::with_capacity(grid_size * grid_size);
    for row in 0..grid_size {
        for col in 0..grid_size {
            let base = 100.0;
            let slope = (row + col) as f32 * 0.02;  // ~0.02m per pixel diagonal
            terrain.push(base + slope);
        }
    }

    // Write base terrain as Float32 GeoTIFF
    write_float32_geotiff("base_terrain.tif", &terrain, grid_size, pixel_size);

    // Define channel cross-sections
    let start_xs = CrossSection {
        points: vec![
            CrossSectionPoint { offset_m: -10.0, elevation_m: 100.0 },
            CrossSectionPoint { offset_m: -5.0, elevation_m: 97.0 },
            CrossSectionPoint { offset_m: 0.0, elevation_m: 95.0 },  // 5m deep V-shape
            CrossSectionPoint { offset_m: 5.0, elevation_m: 97.0 },
            CrossSectionPoint { offset_m: 10.0, elevation_m: 100.0 },
        ],
    };

    let end_xs = CrossSection {
        points: vec![
            CrossSectionPoint { offset_m: -15.0, elevation_m: 108.0 },
            CrossSectionPoint { offset_m: -10.0, elevation_m: 105.0 },
            CrossSectionPoint { offset_m: 0.0, elevation_m: 105.0 },  // 3m deep flat-bottom U-shape
            CrossSectionPoint { offset_m: 10.0, elevation_m: 105.0 },
            CrossSectionPoint { offset_m: 15.0, elevation_m: 108.0 },
        ],
    };

    // Centerline: diagonal across tile (in world coordinates)
    let centerline = vec![
        (50.0, 50.0),      // Start near corner
        (462.0, 462.0),    // End near opposite corner
    ];

    // GeoTransform: origin at (0,0), 1m pixels, north-up
    let geo_transform = GeoTransform {
        origin_x: 0.0,
        pixel_width: pixel_size,
        origin_y: grid_size as f64 * pixel_size,  // Top of raster
        pixel_height: -pixel_size,                 // North-up (negative)
    };

    // Apply cut mode
    let mut cut_terrain = terrain.clone();
    let channel_cut = ChannelSpec::new(
        centerline.clone(),
        ChannelMode::Cut,
        start_xs.clone(),
        end_xs.clone(),
    ).unwrap();
    apply_channel_to_tile(&mut cut_terrain, grid_size, grid_size, &geo_transform, &channel_cut, None).unwrap();
    write_float32_geotiff("after_cut.tif", &cut_terrain, grid_size, pixel_size);

    // Apply fill mode
    let mut fill_terrain = terrain.clone();
    let channel_fill = ChannelSpec::new(
        centerline.clone(),
        ChannelMode::Fill,
        start_xs.clone(),
        end_xs.clone(),
    ).unwrap();
    apply_channel_to_tile(&mut fill_terrain, grid_size, grid_size, &geo_transform, &channel_fill, None).unwrap();
    write_float32_geotiff("after_fill.tif", &fill_terrain, grid_size, pixel_size);

    // Write PNG visualizations for quick inspection
    write_terrain_png("before.png", &terrain, grid_size);
    write_terrain_png("after_cut.png", &cut_terrain, grid_size);
    write_terrain_png("after_fill.png", &fill_terrain, grid_size);
    write_diff_png("diff_cut.png", &terrain, &cut_terrain, grid_size);

    println!("Demo outputs written to rust-backend/target/channel_demo/");
    println!("  GeoTIFFs: base_terrain.tif, after_cut.tif, after_fill.tif");
    println!("  PNGs: before.png, after_cut.png, after_fill.png, diff_cut.png");
}

fn write_float32_geotiff(path: &str, data: &[f32], size: usize, pixel_size: f64) {
    // Use GDAL to write Float32 GeoTIFF with proper geotransform
    // Driver: "GTiff"
    // Data type: GDT_Float32
    // GeoTransform: [0, pixel_size, 0, size*pixel_size, 0, -pixel_size]
}
```

### Running the Demo

```bash
cd rust-backend
cargo run --bin channel_demo
open target/channel_demo/  # View output images

# Inspect GeoTIFFs with GDAL tools
gdalinfo target/channel_demo/base_terrain.tif
gdalinfo target/channel_demo/after_cut.tif

# Compare statistics
gdalinfo -stats target/channel_demo/base_terrain.tif
gdalinfo -stats target/channel_demo/after_cut.tif
```

### What to Verify

1. **GeoTIFF format**: Files are valid Float32 GeoTIFFs readable by GDAL/QGIS
2. **Cut mode**: Channel carves into terrain, visible as darker (lower elevation) diagonal stripe in PNG; `gdalinfo -stats` shows lower min elevation than base
3. **Fill mode**: Channel raises terrain, visible as lighter (higher elevation) diagonal stripe; `gdalinfo -stats` shows higher max elevation than base
4. **Width interpolation**: Channel visibly widens from start (20m) to end (30m)
5. **Cross-section shape**: Start has V-shape (pointed bottom), end has U-shape (flat bottom)
6. **Edge behavior**: Sharp edges where channel meets original terrain (no blending)
7. **No artifacts**: No unexpected spikes, gaps, or discontinuities
8. **Diff image**: Shows exactly where terrain was modified (non-black pixels)

### Optional: Load in QGIS

For detailed inspection, load the GeoTIFFs in QGIS:

1. Add `base_terrain.tif` and `after_cut.tif` as raster layers
2. Use the Identify tool to click and compare elevation values
3. Use raster calculator to create difference layer: `after_cut - base_terrain`

### Cleanup

After validation, delete:

- `rust-backend/src/bin/channel_demo.rs`
- `rust-backend/target/channel_demo/` directory

Or keep the demo as a development tool if useful for future debugging.

---

## Phase 4: Rust Backend - Cross-section Sampling API

### 4.1 Add sampling endpoint

**File:** `rust-backend/src/api/edits.rs`

```rust
#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SampleCrossSectionRequest {
    pub centerline: Vec<(f64, f64)>,
    pub which: String,  // "start" or "end"
    pub width: f64,
    pub sample_interval: f64,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SampleCrossSectionResponse {
    pub points: Vec<CrossSectionPoint>,
    pub terrain_points: Vec<CrossSectionPoint>,
}

#[utoipa::path(
    post,
    path = "/api/edits/sample_cross_section",
    request_body = SampleCrossSectionRequest,
    responses(
        (status = 200, description = "Cross-section sampled", body = SampleCrossSectionResponse),
        (status = 400, description = "Invalid request"),
    )
)]
pub async fn sample_cross_section(
    State(state): State<AppState>,
    Json(req): Json<SampleCrossSectionRequest>,
) -> Result<Json<SampleCrossSectionResponse>, ApiError> {
    // Implementation
}
```

### 4.2 Implement sampling logic

```rust
fn sample_cross_section_impl(
    sampler: &ElevationSampler,
    centerline: &[(f64, f64)],
    which: &str,
    width: f64,
    sample_interval: f64,
) -> Result<(Vec<CrossSectionPoint>, Vec<CrossSectionPoint>), String> {
    // Get endpoint and direction
    let (point, direction) = match which {
        "start" => {
            let p0 = centerline[0];
            let p1 = centerline[1];
            let dir = normalize((p1.0 - p0.0, p1.1 - p0.1));
            (p0, dir)
        }
        "end" => {
            let n = centerline.len();
            let p0 = centerline[n - 1];
            let p1 = centerline[n - 2];
            let dir = normalize((p0.0 - p1.0, p0.1 - p1.1));
            (p0, dir)
        }
        _ => return Err("which must be 'start' or 'end'".into()),
    };

    // Perpendicular direction (rotate 90 degrees)
    let perp = (-direction.1, direction.0);

    // Sample at intervals
    let half_width = width / 2.0;
    let mut terrain_points = Vec::new();

    let num_samples = (width / sample_interval).ceil() as i32 + 1;
    for i in 0..num_samples {
        let offset = -half_width + i as f64 * sample_interval;
        let sample_x = point.0 + perp.0 * offset;
        let sample_y = point.1 + perp.1 * offset;

        if let Some(elev) = sampler.sample_at(sample_x, sample_y) {
            terrain_points.push(CrossSectionPoint {
                offset_m: offset,
                elevation_m: elev as f64,
            });
        }
    }

    // Ensure centerline point exists
    if !terrain_points.iter().any(|p| p.offset_m == 0.0) {
        let center_elev = sampler.sample_at(point.0, point.1)
            .ok_or("Failed to sample centerline elevation")?;
        terrain_points.push(CrossSectionPoint {
            offset_m: 0.0,
            elevation_m: center_elev as f64,
        });
        terrain_points.sort_by(|a, b| a.offset_m.partial_cmp(&b.offset_m).unwrap());
    }

    // Simplify for editing
    let simplified = simplify_cross_section(&terrain_points);

    Ok((simplified, terrain_points))
}
```

### 4.3 Implement Douglas-Peucker simplification

```rust
fn simplify_cross_section(points: &[CrossSectionPoint]) -> Vec<CrossSectionPoint> {
    if points.len() <= 3 {
        return points.to_vec();
    }

    // Compute elevation range for adaptive tolerance
    let (min_e, max_e) = points.iter()
        .map(|p| p.elevation_m)
        .fold((f64::MAX, f64::MIN), |(mn, mx), e| (mn.min(e), mx.max(e)));

    let range = max_e - min_e;
    let tolerance = (range * 0.02).max(0.1);  // 2% of range, min 0.1m

    // Run Douglas-Peucker treating (offset, elevation) as 2D points
    let mut result = douglas_peucker_2d(points, tolerance);

    // Ensure centerline point is preserved
    if !result.iter().any(|p| p.offset_m == 0.0) {
        if let Some(center) = points.iter().find(|p| p.offset_m == 0.0) {
            result.push(center.clone());
            result.sort_by(|a, b| a.offset_m.partial_cmp(&b.offset_m).unwrap());
        }
    }

    result
}

fn douglas_peucker_2d(points: &[CrossSectionPoint], tolerance: f64) -> Vec<CrossSectionPoint> {
    // Standard Douglas-Peucker implementation
    // ...
}
```

**Tests:**

- Sampling produces valid cross-section
- Simplification preserves centerline point
- Simplification reduces point count appropriately
- Handles edge cases (point outside DTM)

## Phase 5: Frontend - Types and Store

### 5.1 Add channel types

**File:** `src/renderer/src/lib/edits/types.ts`

```typescript
export interface CrossSectionPoint {
  offset: number
  elevation: number
}

export interface CrossSection {
  points: CrossSectionPoint[]
}

export type ChannelMode = 'cut' | 'fill'

export interface ChannelProperties {
  type: 'channel'
  id: string
  createdAt: number
  enabled: boolean
  mode: ChannelMode
  startCrossSection: CrossSection
  endCrossSection: CrossSection
}

export type EditProperties = BermProperties | RegionProperties | ChannelProperties

export function isChannelProperties(props: EditProperties): props is ChannelProperties {
  return props.type === 'channel'
}
```

### 5.2 Add channel conversion

**File:** `src/renderer/src/lib/edits/convert.ts`

Add channel handling in `olFeatureToEditFeature()` and `editFeatureToOlFeature()`.

### 5.3 Add channel defaults to store

**File:** `src/renderer/src/stores/project.ts`

```typescript
interface ProjectStoreState {
  // ... existing ...

  channelDefaults: {
    width: number
    mode: ChannelMode
  }

  setChannelDefault: <K extends keyof ProjectStoreState['channelDefaults']>(
    key: K,
    value: ProjectStoreState['channelDefaults'][K]
  ) => void
}

// Initial values
channelDefaults: {
  width: 20,
  mode: 'cut',
}
```

**Tests:**

- Type guards work correctly
- OL conversion roundtrips
- Defaults initialize and update

## Phase 6: Frontend - Drawing Tool

### 6.1 Add channel to DrawMode

**File:** `src/renderer/src/components/MapView.tsx`

Update `DrawMode` type:

```typescript
type DrawMode = 'none' | 'polygon' | 'linestring' | 'channel'
```

### 6.2 Add channel tool button

**File:** `src/renderer/src/components/FloatingToolbar.tsx`

Add button for channel tool (use appropriate icon, e.g., `Waves` from lucide).

### 6.3 Implement channel drawing

**File:** `src/renderer/src/components/MapView.tsx`

On `drawend` for channel mode:

```typescript
if (drawType === 'channel') {
  const coords = (geometry as LineString).getCoordinates()

  // Sample cross-sections from backend
  const [startResponse, endResponse] = await Promise.all([
    sampleCrossSection({
      centerline: coords,
      which: 'start',
      width: channelDefaults.width,
      sampleInterval: 1.0,
    }),
    sampleCrossSection({
      centerline: coords,
      which: 'end',
      width: channelDefaults.width,
      sampleInterval: 1.0,
    }),
  ])

  // Set properties on OL feature
  feature.set('mode', channelDefaults.mode)
  feature.set('startCrossSection', { points: startResponse.points })
  feature.set('endCrossSection', { points: endResponse.points })
  feature.set('startTerrainCrossSection', { points: startResponse.terrainPoints })
  feature.set('endTerrainCrossSection', { points: endResponse.terrainPoints })

  // Create with undo support
  createFeatureWithUndo({
    /* ... */
  })
}
```

**Tests:**

- Drawing creates channel feature
- Cross-sections sampled from backend
- Feature synced to backend

## Phase 7: Frontend - Cross-section Graph

### 7.1 Create CrossSectionGraph component

**File:** `src/renderer/src/components/properties/CrossSectionGraph.tsx` (NEW)

Props:

```typescript
interface CrossSectionGraphProps {
  crossSection: CrossSection
  terrainCrossSection?: CrossSection // Original terrain (dashed line)
  onChange: (crossSection: CrossSection) => void
  onCommit: () => void
}
```

Implementation:

- SVG canvas with viewBox computed from data bounds
- Terrain line (dashed gray) behind edited line (solid blue)
- Draggable point handles
- Click on line to add point
- Auto-scaling axes with labels

Interactions:

- `onMouseDown` on point: start drag, track which point
- `onMouseMove`: update point elevation in local state, call `onChange`
- `onMouseUp`: call `onCommit`
- `onClick` on line segment: add new point

**Tests:**

- Renders cross-section correctly
- Drag updates elevation
- Commit called on mouseup
- Add point works

### 7.2 Create CrossSectionTable component

**File:** `src/renderer/src/components/properties/CrossSectionTable.tsx` (NEW)

Props:

```typescript
interface CrossSectionTableProps {
  crossSection: CrossSection
  onChange: (crossSection: CrossSection) => void
  onCommit: () => void
}
```

Features:

- Table with Offset, Elevation columns
- NumberInput cells (commit on blur/Enter)
- Add row button (prompts for offset)
- Delete row button (validates min points, can't delete centerline)
- Auto-sorts by offset

**Tests:**

- Renders table correctly
- Edit cell updates value
- Add row works
- Delete row works with validation

## Phase 8: Frontend - Channel Properties Editor

### 8.1 Create useChannelProperties hook

**File:** `src/renderer/src/lib/properties/useChannelProperties.ts` (NEW)

```typescript
interface ChannelPropertiesValues {
  mode: ChannelMode
  startCrossSection: CrossSection
  endCrossSection: CrossSection
  startTerrainCrossSection: CrossSection | null
  endTerrainCrossSection: CrossSection | null
}

export function useChannelProperties(featureId: string | null): ChannelPropertiesValues {
  // Read from OL feature or return defaults
}
```

### 8.2 Create ChannelPropertiesEditor component

**File:** `src/renderer/src/components/properties/ChannelPropertiesEditor.tsx` (NEW)

Structure:

```typescript
function ChannelPropertiesEditor({ featureId }: { featureId: string | null }) {
  const values = useChannelProperties(featureId)
  const [activeTab, setActiveTab] = useState<'start' | 'end'>('start')
  const [localValues, setLocalValues] = useState(values)

  // Mode selector
  // Tab switcher: Start | End
  // Per tab:
  //   - Width input with Resample button
  //   - CrossSectionGraph
  //   - Collapsible CrossSectionTable
  //   - Reset to terrain button
}
```

### 8.3 Integrate into PropertiesPanel

**File:** `src/renderer/src/components/PropertiesPanel.tsx`

Add routing for channel type:

```typescript
{selectedLayerType === 'channel' && (
  <ChannelPropertiesEditor featureId={selectedLayerId} />
)}
```

**Tests:**

- Mode switching works
- Tab switching works
- Graph and table update together
- Reset to terrain works

## Phase 9: Frontend - Undo/Redo

### 9.1 Update feature creation trigger

**File:** `src/renderer/src/lib/undo/triggers/featureTrigger.ts`

Handle channel in `createFeature()`:

```typescript
if (type === 'channel') {
  const defaults = useProjectStore.getState().channelDefaults
  olFeature.set('mode', defaults.mode)
  // Cross-sections already set from sampling
}
```

### 9.2 Add cross-section property setters

**File:** `src/renderer/src/lib/undo/triggers/propertyTrigger.ts`

```typescript
export function setChannelCrossSection(
  featureId: string,
  which: 'start' | 'end',
  crossSection: CrossSection
): boolean {
  const property = which === 'start' ? 'startCrossSection' : 'endCrossSection'
  return setPropertyFromRegistry(featureId, property, crossSection)
}

export function setChannelMode(featureId: string, mode: ChannelMode): boolean {
  return setPropertyFromRegistry(featureId, 'mode', mode)
}
```

**Tests:**

- Cross-section changes are undoable
- Mode changes are undoable
- Backend sync triggered

## Phase 10: API Codegen and Documentation

### 10.1 Update OpenAPI schema

Run after all Rust changes:

```bash
npm run gen:openapi
```

### 10.2 Regenerate frontend API hooks

```bash
npm run gen:api
```

### 10.3 Update feature-map.md

**File:** `docs/feature-map.md`

Add channel feature status:

```markdown
### Channel (LineString with cross-sections)

- **Working**: Channel edits exist end-to-end (frontend + backend + tile rendering)
- **Working**: Cut and fill modes
- **Working**: Cross-section editing via graph and table UI
- **Working**: Cross-section sampling from terrain
- **Planned**: Intermediate cross-sections along centerline
- **Planned**: Asymmetric widths (different left/right extent)
- **Planned**: Edge blending
```

## Phase 11: Testing

### 11.1 Rust unit tests

Add to `rust-backend/src/editing/channel.rs`:

- All `CrossSection` methods
- `ChannelSpec` construction and validation
- `ChannelTileContext` elevation lookup
- `apply_channel_to_tile` for cut and fill modes
- `simplify_cross_section`

### 11.2 Frontend unit tests

- `CrossSectionGraph.test.tsx`
- `CrossSectionTable.test.tsx`
- `ChannelPropertiesEditor.test.tsx`
- `useChannelProperties.test.ts`
- Type guards and conversion functions

### 11.3 E2E tests (blocked on fixture)

**File:** `tests/e2e/channel.spec.ts`

```typescript
test.skip('draw channel and verify tiles update', async () => {
  // Requires tests/fixtures/projects/sample-project/tile.tif
})
```

## Checkpoints

After each phase:

1. `cargo test` in rust-backend - all tests pass
2. `npm run test:run` - all frontend tests pass
3. `npm run typecheck` - no type errors
4. Manual verification in dev mode

## File Structure Summary

### New Files

```
rust-backend/src/editing/
  channel.rs                         # Channel model, rendering, sampling

src/renderer/src/
  components/properties/
    CrossSectionGraph.tsx            # SVG cross-section editor
    CrossSectionTable.tsx            # Table cross-section editor
    ChannelPropertiesEditor.tsx      # Full channel property panel
  lib/properties/
    useChannelProperties.ts          # Channel properties hook
```

### Modified Files

```
rust-backend/src/
  editing/mod.rs                     # Export channel
  editing/model.rs                   # Channel variant in CompiledEditKind
  editing/tile_patch.rs              # Wire channel application
  storage/edits.rs                   # Channel serialization
  api/edits.rs                       # sample_cross_section endpoint

src/renderer/src/
  lib/edits/types.ts                 # Channel types
  lib/edits/convert.ts               # Channel OL conversion
  stores/project.ts                  # channelDefaults
  components/MapView.tsx             # Channel drawing mode
  components/FloatingToolbar.tsx     # Channel tool button
  components/PropertiesPanel.tsx     # Route to channel editor
  lib/undo/triggers/featureTrigger.ts    # Channel creation
  lib/undo/triggers/propertyTrigger.ts   # Cross-section setters

docs/
  feature-map.md                     # Update with channel status
```
