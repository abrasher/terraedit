use super::berm::{apply_berm_to_tile, BermCrossSection, BermSpec, HeightKnot, HeightProfile};
use super::channel::{apply_channel_to_tile, ChannelSpec};
use super::coords::{GeoTransform, NativeBounds};
use super::geometry::{point_in_polygon, point_to_segment_distance};
use super::model::{
    CompiledEdit, CompiledEditKind, CompiledRegionControlPoint, CompiledRegionTriangle, RegionMode,
};

use rayon::prelude::*;

// Only use Rayon when the edit window is large enough to amortize overhead.
// 32_768 is half a 256x256 tile.
const PAR_THRESHOLD: usize = 32_768;

fn barycentric_weights(
    point: (f64, f64),
    a: (f64, f64),
    b: (f64, f64),
    c: (f64, f64),
) -> Option<(f64, f64, f64)> {
    let v0 = (b.0 - a.0, b.1 - a.1);
    let v1 = (c.0 - a.0, c.1 - a.1);
    let v2 = (point.0 - a.0, point.1 - a.1);
    let denom = v0.0 * v1.1 - v1.0 * v0.1;
    if denom.abs() < 1e-12 {
        return None;
    }

    let inv_denom = 1.0 / denom;
    let v = (v2.0 * v1.1 - v1.0 * v2.1) * inv_denom;
    let w = (v0.0 * v2.1 - v2.0 * v0.1) * inv_denom;
    let u = 1.0 - v - w;

    Some((u, v, w))
}

fn interpolate_from_tin(
    point: (f64, f64),
    control_points: &[CompiledRegionControlPoint],
    triangles: &[CompiledRegionTriangle],
) -> Option<f64> {
    if control_points.is_empty() {
        return None;
    }

    for tri in triangles {
        if point.0 < tri.bounds.min_x
            || point.0 > tri.bounds.max_x
            || point.1 < tri.bounds.min_y
            || point.1 > tri.bounds.max_y
        {
            continue;
        }

        let a = &control_points[tri.indices[0]];
        let b = &control_points[tri.indices[1]];
        let c = &control_points[tri.indices[2]];
        let Some((wa, wb, wc)) = barycentric_weights(point, (a.x, a.y), (b.x, b.y), (c.x, c.y))
        else {
            continue;
        };

        let eps = 1e-8;
        if wa >= -eps && wb >= -eps && wc >= -eps {
            return Some(a.elevation * wa + b.elevation * wb + c.elevation * wc);
        }
    }

    // Outside triangle coverage: smooth fallback using inverse-distance weighting.
    let mut weighted_sum = 0.0;
    let mut weight_sum = 0.0;
    for cp in control_points {
        let dx = point.0 - cp.x;
        let dy = point.1 - cp.y;
        let dist_sq = dx * dx + dy * dy;
        if dist_sq < 1e-12 {
            return Some(cp.elevation);
        }
        let w = 1.0 / dist_sq;
        weighted_sum += cp.elevation * w;
        weight_sum += w;
    }
    if weight_sum <= 0.0 {
        None
    } else {
        Some(weighted_sum / weight_sum)
    }
}

fn point_to_ring_distance(point: (f64, f64), ring: &[(f64, f64)]) -> f64 {
    if ring.len() < 2 {
        return f64::INFINITY;
    }

    let mut min_distance = f64::INFINITY;
    for segment in ring.windows(2) {
        min_distance = min_distance.min(point_to_segment_distance(point, segment[0], segment[1]));
    }
    min_distance
}

fn point_to_polygon_boundary_distance(point: (f64, f64), polygon: &[Vec<(f64, f64)>]) -> f64 {
    polygon
        .iter()
        .map(|ring| point_to_ring_distance(point, ring))
        .fold(f64::INFINITY, f64::min)
}

/// Apply a list of compiled edits to a single tile grid in-place.
///
/// Edits are applied in the order provided (should match layer order from EditSession).
/// Later edits override earlier ones for overlapping pixels.
///
/// # Arguments
/// * `grid` - Mutable f32 array of elevation values (row-major, top-to-bottom)
/// * `width` - Tile width in pixels
/// * `height` - Tile height in pixels
/// * `tile_geotransform` - Geotransform for this specific tile
/// * `edits` - Slice of compiled edits to apply (in layer order)
/// * `nodata` - Optional nodata value to skip (won't modify pixels with this value)
///
/// # Returns
/// Ok(()) on success, Err if inputs are invalid
pub fn apply_edits_to_tile(
    grid: &mut [f32],
    width: usize,
    height: usize,
    tile_geotransform: &GeoTransform,
    edits: &[&CompiledEdit],
    nodata: Option<f32>,
) -> Result<(), String> {
    // Validate inputs
    if grid.len() != width * height {
        return Err(format!(
            "Grid size mismatch: expected {} ({} x {}), got {}",
            width * height,
            width,
            height,
            grid.len()
        ));
    }

    // Apply each edit in order
    for edit in edits {
        if !edit.enabled {
            continue;
        }

        match &edit.kind {
            CompiledEditKind::Region {
                polygon,
                mode,
                elevation,
                blend_distance,
                control_points,
                triangles,
            } => {
                apply_region_edit(
                    grid,
                    width,
                    height,
                    tile_geotransform,
                    polygon,
                    &edit.native_bounds,
                    *mode,
                    *elevation,
                    *blend_distance,
                    control_points,
                    triangles,
                    nodata,
                );
            }
            CompiledEditKind::Berm {
                line,
                top_width,
                left_slope,
                right_slope,
                elevations,
            } => {
                apply_berm_edit(
                    grid,
                    width,
                    height,
                    tile_geotransform,
                    line,
                    *top_width,
                    *left_slope,
                    *right_slope,
                    elevations,
                    nodata,
                )?;
            }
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
                apply_channel_to_tile(grid, width, height, tile_geotransform, &spec, nodata)?;
            }
        }
    }

    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn apply_region_edit(
    grid: &mut [f32],
    width: usize,
    height: usize,
    gt: &GeoTransform,
    polygon: &[Vec<(f64, f64)>],
    poly_bounds: &NativeBounds,
    mode: RegionMode,
    elevation: f64,
    blend_distance: f64,
    control_points: &[CompiledRegionControlPoint],
    triangles: &[CompiledRegionTriangle],
    nodata: Option<f32>,
) {
    // Compute pixel range that could be affected by this polygon
    // Convert polygon bounds to pixel coordinates
    // Note: For north-up rasters (negative pixel_height), max_y in native coords
    // maps to min pixel_y, and vice versa
    let (px_min_temp, py_min_temp) = gt.native_to_pixel(poly_bounds.min_x, poly_bounds.max_y);
    let (px_max_temp, py_max_temp) = gt.native_to_pixel(poly_bounds.max_x, poly_bounds.min_y);

    // Ensure min < max regardless of raster orientation
    let px_min_f = px_min_temp.min(px_max_temp);
    let px_max_f = px_min_temp.max(px_max_temp);
    let py_min_f = py_min_temp.min(py_max_temp);
    let py_max_f = py_min_temp.max(py_max_temp);

    // Clamp to tile bounds (inclusive range)
    let py_start = (py_min_f.floor() as isize).max(0).min(height as isize - 1) as usize;
    let py_end = (py_max_f.ceil() as isize + 1).max(0).min(height as isize) as usize;
    let px_start = (px_min_f.floor() as isize).max(0).min(width as isize - 1) as usize;
    let px_end = (px_max_f.ceil() as isize + 1).max(0).min(width as isize) as usize;

    let win_w = px_end.saturating_sub(px_start);
    let win_h = py_end.saturating_sub(py_start);
    let win_pixels = win_w * win_h;

    // Keep per-edit ordering deterministic by only parallelizing within an edit.
    if win_pixels >= PAR_THRESHOLD {
        let row_start = py_start * width;
        let row_end = py_end * width;
        grid[row_start..row_end]
            .par_chunks_mut(width)
            .enumerate()
            .for_each(|(local_py, row)| {
                let py = py_start + local_py;

                for (px, cell) in row.iter_mut().enumerate().take(px_end).skip(px_start) {
                    // Skip nodata pixels
                    if let Some(nd) = nodata {
                        if (*cell - nd).abs() < 1e-6 {
                            continue;
                        }
                    }

                    // Convert pixel to native CRS coordinates
                    let native_x = gt.origin_x + (px as f64 + 0.5) * gt.pixel_width;
                    let native_y = gt.origin_y + (py as f64 + 0.5) * gt.pixel_height;
                    let point = (native_x, native_y);

                    if point_in_polygon(point, polygon) {
                        let target_elevation =
                            interpolate_from_tin(point, control_points, triangles)
                                .unwrap_or(elevation);
                        let blend_factor = if blend_distance > 0.0 {
                            (point_to_polygon_boundary_distance(point, polygon) / blend_distance)
                                .clamp(0.0, 1.0)
                        } else {
                            1.0
                        };

                        match mode {
                            RegionMode::Absolute => {
                                let base = *cell as f64;
                                let blended =
                                    base * (1.0 - blend_factor) + target_elevation * blend_factor;
                                *cell = blended as f32;
                            }
                            RegionMode::Relative => {
                                *cell += (target_elevation * blend_factor) as f32;
                            }
                        }
                    }
                }
            });
    } else {
        for py in py_start..py_end {
            for px in px_start..px_end {
                let idx = py * width + px;

                // Skip nodata pixels
                if let Some(nd) = nodata {
                    if (grid[idx] - nd).abs() < 1e-6 {
                        continue;
                    }
                }

                // Convert pixel to native CRS coordinates
                let native_x = gt.origin_x + (px as f64 + 0.5) * gt.pixel_width;
                let native_y = gt.origin_y + (py as f64 + 0.5) * gt.pixel_height;
                let point = (native_x, native_y);

                if point_in_polygon(point, polygon) {
                    let target_elevation =
                        interpolate_from_tin(point, control_points, triangles).unwrap_or(elevation);
                    let blend_factor = if blend_distance > 0.0 {
                        (point_to_polygon_boundary_distance(point, polygon) / blend_distance)
                            .clamp(0.0, 1.0)
                    } else {
                        1.0
                    };

                    match mode {
                        RegionMode::Absolute => {
                            let base = grid[idx] as f64;
                            let blended =
                                base * (1.0 - blend_factor) + target_elevation * blend_factor;
                            grid[idx] = blended as f32;
                        }
                        RegionMode::Relative => {
                            grid[idx] += (target_elevation * blend_factor) as f32;
                        }
                    }
                }
            }
        }
    }
}

fn line_length_m(line: &[(f64, f64)]) -> f64 {
    line.windows(2)
        .map(|w| {
            let dx = w[1].0 - w[0].0;
            let dy = w[1].1 - w[0].1;
            (dx * dx + dy * dy).sqrt()
        })
        .sum()
}

#[allow(clippy::too_many_arguments)]
fn apply_berm_edit(
    grid: &mut [f32],
    width: usize,
    height: usize,
    gt: &GeoTransform,
    line: &[(f64, f64)],
    top_width: f64,
    left_slope: f64,
    right_slope: f64,
    elevations: &[f64],
    nodata: Option<f32>,
) -> Result<(), String> {
    let (start_elev, end_elev) = match elevations.len() {
        0 => {
            return Err("Berm edit requires start/end elevations".to_string());
        }
        1 => (elevations[0], elevations[0]),
        _ => (elevations[0], elevations[elevations.len() - 1]),
    };

    let line_length = line_length_m(line);
    let profile = HeightProfile::new(vec![
        HeightKnot {
            station_m: 0.0,
            crest_elev_m: start_elev,
        },
        HeightKnot {
            station_m: line_length,
            crest_elev_m: end_elev,
        },
    ])?;

    let centerline = line.to_vec();
    let cross_section = BermCrossSection::TopWidthAndSlopes {
        top_width_m: top_width,
        left_slope_hv: left_slope,
        right_slope_hv: right_slope,
    };

    let precomputed = crate::editing::geometry::precompute_segments(&centerline);
    let max_crest = profile.max_crest_elevation();
    let buffer = match cross_section {
        BermCrossSection::TopWidthAndSlopes {
            top_width_m,
            left_slope_hv,
            right_slope_hv,
        } => {
            let half_top = top_width_m / 2.0;
            let left_extent = half_top + max_crest * left_slope_hv;
            let right_extent = half_top + max_crest * right_slope_hv;
            left_extent.max(right_extent)
        }
    };
    let spatial_index = crate::editing::geometry::SegmentSpatialIndex::new(&precomputed, buffer);

    let berm = BermSpec {
        centerline,
        precomputed_segments: precomputed,
        spatial_index,
        cross_section,
        profile,
    };

    apply_berm_to_tile(grid, width, height, gt, &berm, nodata)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_north_up_gt(tile_size: usize) -> GeoTransform {
        GeoTransform {
            origin_x: 0.0,
            origin_y: tile_size as f64,
            pixel_width: 1.0,
            pixel_height: -1.0,
        }
    }

    fn big_square_polygon(tile_size: usize) -> Vec<Vec<(f64, f64)>> {
        // Covers the whole tile in native coordinates for the north-up geotransform above.
        vec![vec![
            (0.0, 0.0),
            (tile_size as f64, 0.0),
            (tile_size as f64, tile_size as f64),
            (0.0, tile_size as f64),
            (0.0, 0.0),
        ]]
    }

    fn big_square_bounds(tile_size: usize) -> NativeBounds {
        NativeBounds::new(0.0, 0.0, tile_size as f64, tile_size as f64)
    }

    fn berm_across_middle(tile_size: usize) -> (Vec<(f64, f64)>, NativeBounds) {
        let y = (tile_size as f64) / 2.0;
        let line = vec![(0.0, y), (tile_size as f64, y)];
        let bounds = NativeBounds::new(0.0, y, tile_size as f64, y);
        (line, bounds)
    }

    #[test]
    fn apply_edits_to_tile_is_deterministic_with_parallel_paths() {
        // Ensure we exceed PAR_THRESHOLD (32_768).
        let width = 256;
        let height = 256;
        let gt = make_north_up_gt(width);

        // Region edit that covers entire tile (forces region parallel path).
        let polygon = big_square_polygon(width);
        let region = CompiledEdit {
            id: "region".to_string(),
            created_at: 1,
            enabled: true,
            native_bounds: big_square_bounds(width),
            kind: CompiledEditKind::Region {
                polygon,
                mode: RegionMode::Absolute,
                elevation: 123.0,
                blend_distance: 0.0,
                control_points: Vec::new(),
                triangles: Vec::new(),
            },
        };

        // Berm edit that spans across the tile (forces berm parallel path).
        let (line, berm_bounds) = berm_across_middle(width);
        let berm = CompiledEdit {
            id: "berm".to_string(),
            created_at: 2,
            enabled: true,
            native_bounds: berm_bounds,
            kind: CompiledEditKind::Berm {
                line,
                top_width: 40.0,
                left_slope: 2.0,
                right_slope: 2.0,
                elevations: vec![130.0, 130.0],
            },
        };

        let edits = vec![&region, &berm];

        let mut grid1 = vec![0.0_f32; width * height];
        let mut grid2 = vec![0.0_f32; width * height];

        apply_edits_to_tile(&mut grid1, width, height, &gt, &edits, None).unwrap();
        apply_edits_to_tile(&mut grid2, width, height, &gt, &edits, None).unwrap();

        assert_eq!(grid1, grid2);
    }

    #[test]
    fn test_apply_edits_to_tile_grid_size_validation() {
        let mut grid = vec![100.0; 99]; // Wrong size
        let gt = GeoTransform {
            origin_x: 0.0,
            origin_y: 10.0,
            pixel_width: 1.0,
            pixel_height: -1.0,
        };

        let result = apply_edits_to_tile(&mut grid, 10, 10, &gt, &[], None);
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("Grid size mismatch"));
    }

    #[test]
    fn test_apply_region_edit_absolute_mode() {
        // 10x10 grid, all initialized to 100.0
        let mut grid = vec![100.0; 100];
        let width = 10;
        let height = 10;

        // Identity-like geotransform: origin at (0, 10), 1m pixels, north-up
        let gt = GeoTransform {
            origin_x: 0.0,
            origin_y: 10.0,
            pixel_width: 1.0,
            pixel_height: -1.0,
        };

        // Square polygon covering pixels [2..5, 2..5] in native coords [2..5, 5..8]
        // (remembering north-up: pixel y=2 → native y = 10 - 2.5 = 7.5)
        let polygon = vec![vec![
            (2.0, 5.0),
            (5.0, 5.0),
            (5.0, 8.0),
            (2.0, 8.0),
            (2.0, 5.0),
        ]];

        let edit = CompiledEdit {
            id: "r1".to_string(),
            created_at: 1,
            enabled: true,
            native_bounds: super::super::coords::NativeBounds::new(2.0, 5.0, 5.0, 8.0),
            kind: CompiledEditKind::Region {
                polygon,
                mode: RegionMode::Absolute,
                elevation: 500.0,
                blend_distance: 0.0,
                control_points: Vec::new(),
                triangles: Vec::new(),
            },
        };

        let edits = vec![&edit];
        apply_edits_to_tile(&mut grid, width, height, &gt, &edits, None).unwrap();

        // Check that pixels inside polygon changed to 500.0
        // Pixel coords where polygon affects: roughly [2..5, 2..5]
        for py in 0..height {
            for px in 0..width {
                let idx = py * width + px;
                let native_x = gt.origin_x + (px as f64 + 0.5) * gt.pixel_width;
                let native_y = gt.origin_y + (py as f64 + 0.5) * gt.pixel_height;

                let inside = native_x >= 2.0 && native_x < 5.0 && native_y >= 5.0 && native_y < 8.0;

                if inside {
                    assert!(
                        (grid[idx] - 500.0).abs() < 0.01,
                        "Pixel ({}, {}) should be 500.0, got {}",
                        px,
                        py,
                        grid[idx]
                    );
                } else {
                    assert_eq!(
                        grid[idx], 100.0,
                        "Pixel ({}, {}) should remain 100.0",
                        px, py
                    );
                }
            }
        }
    }

    #[test]
    fn test_apply_region_edit_relative_mode() {
        let mut grid = vec![100.0; 100];
        let width = 10;
        let height = 10;

        let gt = GeoTransform {
            origin_x: 0.0,
            origin_y: 10.0,
            pixel_width: 1.0,
            pixel_height: -1.0,
        };

        let polygon = vec![vec![
            (2.0, 5.0),
            (5.0, 5.0),
            (5.0, 8.0),
            (2.0, 8.0),
            (2.0, 5.0),
        ]];

        let edit = CompiledEdit {
            id: "r2".to_string(),
            created_at: 2,
            enabled: true,
            native_bounds: super::super::coords::NativeBounds::new(2.0, 5.0, 5.0, 8.0),
            kind: CompiledEditKind::Region {
                polygon,
                mode: RegionMode::Relative,
                elevation: 10.0,
                blend_distance: 0.0,
                control_points: Vec::new(),
                triangles: Vec::new(),
            },
        };

        let edits = vec![&edit];
        apply_edits_to_tile(&mut grid, width, height, &gt, &edits, None).unwrap();

        // Check that pixels inside polygon increased by 10.0
        for py in 0..height {
            for px in 0..width {
                let idx = py * width + px;
                let native_x = gt.origin_x + (px as f64 + 0.5) * gt.pixel_width;
                let native_y = gt.origin_y + (py as f64 + 0.5) * gt.pixel_height;

                let inside = native_x >= 2.0 && native_x < 5.0 && native_y >= 5.0 && native_y < 8.0;

                if inside {
                    assert!(
                        (grid[idx] - 110.0).abs() < 0.01,
                        "Pixel ({}, {}) should be 110.0, got {}",
                        px,
                        py,
                        grid[idx]
                    );
                } else {
                    assert_eq!(grid[idx], 100.0);
                }
            }
        }
    }

    #[test]
    fn test_apply_region_edit_uses_tin_control_points() {
        let mut grid = vec![0.0; 25];
        let width = 5;
        let height = 5;

        let gt = GeoTransform {
            origin_x: 0.0,
            origin_y: 5.0,
            pixel_width: 1.0,
            pixel_height: -1.0,
        };

        let polygon = vec![vec![
            (0.0, 0.0),
            (5.0, 0.0),
            (5.0, 5.0),
            (0.0, 5.0),
            (0.0, 0.0),
        ]];

        let edit = CompiledEdit {
            id: "r-tin".to_string(),
            created_at: 1,
            enabled: true,
            native_bounds: super::super::coords::NativeBounds::new(0.0, 0.0, 5.0, 5.0),
            kind: CompiledEditKind::Region {
                polygon,
                mode: RegionMode::Absolute,
                elevation: 0.0,
                blend_distance: 0.0,
                control_points: vec![
                    CompiledRegionControlPoint {
                        id: "a".to_string(),
                        x: 1.5,
                        y: 3.5,
                        elevation: 100.0,
                    },
                    CompiledRegionControlPoint {
                        id: "b".to_string(),
                        x: 3.5,
                        y: 3.5,
                        elevation: 200.0,
                    },
                    CompiledRegionControlPoint {
                        id: "c".to_string(),
                        x: 1.5,
                        y: 1.5,
                        elevation: 300.0,
                    },
                ],
                triangles: vec![CompiledRegionTriangle {
                    indices: [0, 1, 2],
                    bounds: super::super::coords::NativeBounds::new(1.5, 1.5, 3.5, 3.5),
                }],
            },
        };

        apply_edits_to_tile(&mut grid, width, height, &gt, &[&edit], None).unwrap();

        // Pixel center (2.5, 2.5) lies on BC edge -> expected 0.5 * 200 + 0.5 * 300 = 250.
        let idx = 2 * width + 2;
        assert!(
            (grid[idx] - 250.0).abs() < 0.1,
            "expected ~250, got {}",
            grid[idx]
        );
    }

    #[test]
    fn test_apply_region_edit_blends_polygon_edges() {
        let mut grid = vec![100.0; 25];
        let width = 5;
        let height = 5;

        let gt = GeoTransform {
            origin_x: 0.0,
            origin_y: 5.0,
            pixel_width: 1.0,
            pixel_height: -1.0,
        };

        let polygon = vec![vec![
            (0.0, 0.0),
            (5.0, 0.0),
            (5.0, 5.0),
            (0.0, 5.0),
            (0.0, 0.0),
        ]];

        let edit = CompiledEdit {
            id: "r-blend".to_string(),
            created_at: 1,
            enabled: true,
            native_bounds: super::super::coords::NativeBounds::new(0.0, 0.0, 5.0, 5.0),
            kind: CompiledEditKind::Region {
                polygon,
                mode: RegionMode::Absolute,
                elevation: 200.0,
                blend_distance: 2.0,
                control_points: Vec::new(),
                triangles: Vec::new(),
            },
        };

        apply_edits_to_tile(&mut grid, width, height, &gt, &[&edit], None).unwrap();

        // Center reaches full target.
        let center = grid[2 * width + 2];
        assert!(
            (center - 200.0).abs() < 0.1,
            "expected center ~200, got {}",
            center
        );

        // Edge pixel 0.5m from boundary blends 25% toward 200 from 100 -> 125.
        let edge = grid[0];
        assert!(
            (edge - 125.0).abs() < 1.0,
            "expected edge ~125, got {}",
            edge
        );
    }

    #[test]
    fn test_apply_berm_edit() {
        let mut grid = vec![0.0; 25];
        let width = 5;
        let height = 5;

        let gt = GeoTransform {
            origin_x: 0.0,
            origin_y: 0.0,
            pixel_width: 1.0,
            pixel_height: 1.0,
        };

        // Horizontal line along y=2.5 with 4m length.
        let line = vec![(0.0, 2.5), (4.0, 2.5)];

        let edit = CompiledEdit {
            id: "b1".to_string(),
            created_at: 3,
            enabled: true,
            native_bounds: super::super::coords::NativeBounds::new(0.0, 2.5, 4.0, 2.5),
            kind: CompiledEditKind::Berm {
                line: line.clone(),
                top_width: 1.0,
                left_slope: 2.0,
                right_slope: 2.0,
                elevations: vec![10.0, 14.0],
            },
        };

        let edits = vec![&edit];
        apply_edits_to_tile(&mut grid, width, height, &gt, &edits, None).unwrap();

        // Centerline samples should interpolate between 10 and 14 along the line.
        let center_start = grid[2 * width + 0];
        let center_end = grid[2 * width + 3];
        assert!((center_start - 10.5).abs() < 1e-6);
        assert!((center_end - 13.5).abs() < 1e-6);

        // One meter offset from centerline should apply slope drop (2:1).
        let slope_sample = grid[1 * width + 2];
        assert!((slope_sample - 12.25).abs() < 1e-6);
    }

    #[test]
    fn test_apply_berm_edit_errors_without_elevations() {
        let mut grid = vec![-1.0; 25];
        let width = 5;
        let height = 5;

        let gt = GeoTransform {
            origin_x: 0.0,
            origin_y: 0.0,
            pixel_width: 1.0,
            pixel_height: 1.0,
        };

        let edit = CompiledEdit {
            id: "b2".to_string(),
            created_at: 4,
            enabled: true,
            native_bounds: super::super::coords::NativeBounds::new(0.0, 2.5, 4.0, 2.5),
            kind: CompiledEditKind::Berm {
                line: vec![(0.0, 2.5), (4.0, 2.5)],
                top_width: 1.0,
                left_slope: 2.0,
                right_slope: 2.0,
                elevations: vec![],
            },
        };

        let edits = vec![&edit];
        let result = apply_edits_to_tile(&mut grid, width, height, &gt, &edits, None);
        assert!(result.is_err());
        assert!(result
            .unwrap_err()
            .contains("Berm edit requires start/end elevations"));
    }

    #[test]
    fn test_apply_berm_edit_invalid_slope_errors() {
        let mut grid = vec![0.0; 25];
        let width = 5;
        let height = 5;

        let gt = GeoTransform {
            origin_x: 0.0,
            origin_y: 0.0,
            pixel_width: 1.0,
            pixel_height: 1.0,
        };

        let edit = CompiledEdit {
            id: "b3".to_string(),
            created_at: 5,
            enabled: true,
            native_bounds: super::super::coords::NativeBounds::new(0.0, 2.5, 4.0, 2.5),
            kind: CompiledEditKind::Berm {
                line: vec![(0.0, 2.5), (4.0, 2.5)],
                top_width: 1.0,
                left_slope: 0.0,
                right_slope: 2.0,
                elevations: vec![10.0, 12.0],
            },
        };

        let edits = vec![&edit];
        let result = apply_edits_to_tile(&mut grid, width, height, &gt, &edits, None);
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("left_slope_hv must be > 0"));
    }

    #[test]
    fn test_multiple_overlapping_edits() {
        let mut grid = vec![100.0; 100];
        let width = 10;
        let height = 10;

        let gt = GeoTransform {
            origin_x: 0.0,
            origin_y: 10.0,
            pixel_width: 1.0,
            pixel_height: -1.0,
        };

        // First edit: set [2..5, 5..8] to 300.0
        let polygon1 = vec![vec![
            (2.0, 5.0),
            (5.0, 5.0),
            (5.0, 8.0),
            (2.0, 8.0),
            (2.0, 5.0),
        ]];
        let edit1 = CompiledEdit {
            id: "r1".to_string(),
            created_at: 1,
            enabled: true,
            native_bounds: super::super::coords::NativeBounds::new(2.0, 5.0, 5.0, 8.0),
            kind: CompiledEditKind::Region {
                polygon: polygon1,
                mode: RegionMode::Absolute,
                elevation: 300.0,
                blend_distance: 0.0,
                control_points: Vec::new(),
                triangles: Vec::new(),
            },
        };

        // Second edit: set [3..6, 6..9] to 400.0 (overlaps with first)
        let polygon2 = vec![vec![
            (3.0, 6.0),
            (6.0, 6.0),
            (6.0, 9.0),
            (3.0, 9.0),
            (3.0, 6.0),
        ]];
        let edit2 = CompiledEdit {
            id: "r2".to_string(),
            created_at: 2,
            enabled: true,
            native_bounds: super::super::coords::NativeBounds::new(3.0, 6.0, 6.0, 9.0),
            kind: CompiledEditKind::Region {
                polygon: polygon2,
                mode: RegionMode::Absolute,
                elevation: 400.0,
                blend_distance: 0.0,
                control_points: Vec::new(),
                triangles: Vec::new(),
            },
        };

        let edits = vec![&edit1, &edit2];
        apply_edits_to_tile(&mut grid, width, height, &gt, &edits, None).unwrap();

        // Overlap region [3..5, 6..8] should have 400.0 (second edit wins)
        for py in 0..height {
            for px in 0..width {
                let idx = py * width + px;
                let native_x = gt.origin_x + (px as f64 + 0.5) * gt.pixel_width;
                let native_y = gt.origin_y + (py as f64 + 0.5) * gt.pixel_height;

                let in_first =
                    native_x >= 2.0 && native_x < 5.0 && native_y >= 5.0 && native_y < 8.0;
                let in_second =
                    native_x >= 3.0 && native_x < 6.0 && native_y >= 6.0 && native_y < 9.0;

                if in_second {
                    // Second edit wins
                    assert!(
                        (grid[idx] - 400.0).abs() < 0.01,
                        "Pixel ({}, {}) in overlap should be 400.0, got {}",
                        px,
                        py,
                        grid[idx]
                    );
                } else if in_first {
                    // Only first edit
                    assert!(
                        (grid[idx] - 300.0).abs() < 0.01,
                        "Pixel ({}, {}) in first only should be 300.0, got {}",
                        px,
                        py,
                        grid[idx]
                    );
                } else {
                    assert_eq!(grid[idx], 100.0);
                }
            }
        }
    }

    #[test]
    fn test_nodata_handling() {
        let mut grid = vec![100.0; 100];
        // Set some pixels to nodata value
        grid[22] = -9999.0;
        grid[23] = -9999.0;

        let width = 10;
        let height = 10;

        let gt = GeoTransform {
            origin_x: 0.0,
            origin_y: 10.0,
            pixel_width: 1.0,
            pixel_height: -1.0,
        };

        // Polygon covering entire tile
        let polygon = vec![vec![
            (0.0, 0.0),
            (10.0, 0.0),
            (10.0, 10.0),
            (0.0, 10.0),
            (0.0, 0.0),
        ]];

        let edit = CompiledEdit {
            id: "r1".to_string(),
            created_at: 1,
            enabled: true,
            native_bounds: super::super::coords::NativeBounds::new(0.0, 0.0, 10.0, 10.0),
            kind: CompiledEditKind::Region {
                polygon,
                mode: RegionMode::Absolute,
                elevation: 500.0,
                blend_distance: 0.0,
                control_points: Vec::new(),
                triangles: Vec::new(),
            },
        };

        let edits = vec![&edit];
        apply_edits_to_tile(&mut grid, width, height, &gt, &edits, Some(-9999.0)).unwrap();

        // Nodata pixels should not be modified
        assert_eq!(grid[22], -9999.0);
        assert_eq!(grid[23], -9999.0);

        // Other pixels should be 500.0
        for (idx, &val) in grid.iter().enumerate() {
            if idx != 22 && idx != 23 {
                assert_eq!(val, 500.0);
            }
        }
    }

    #[test]
    fn test_disabled_edit_is_skipped() {
        let mut grid = vec![100.0; 100];
        let width = 10;
        let height = 10;

        let gt = GeoTransform {
            origin_x: 0.0,
            origin_y: 10.0,
            pixel_width: 1.0,
            pixel_height: -1.0,
        };

        let polygon = vec![vec![
            (0.0, 0.0),
            (10.0, 0.0),
            (10.0, 10.0),
            (0.0, 10.0),
            (0.0, 0.0),
        ]];

        let edit = CompiledEdit {
            id: "r1".to_string(),
            created_at: 1,
            enabled: false, // Disabled
            native_bounds: super::super::coords::NativeBounds::new(0.0, 0.0, 10.0, 10.0),
            kind: CompiledEditKind::Region {
                polygon,
                mode: RegionMode::Absolute,
                elevation: 500.0,
                blend_distance: 0.0,
                control_points: Vec::new(),
                triangles: Vec::new(),
            },
        };

        let edits = vec![&edit];
        apply_edits_to_tile(&mut grid, width, height, &gt, &edits, None).unwrap();

        // Grid should be unchanged
        for &val in &grid {
            assert_eq!(val, 100.0);
        }
    }
}
