use crate::editing::coords::GeoTransform;
use crate::editing::geometry::{
    project_point_onto_polyline_indexed, PrecomputedSegment, ProjectedPoint, SegmentSpatialIndex,
};

use rayon::prelude::*;

// Only use Rayon when the edit window is large enough to amortize overhead.
// 32_768 is half a 256x256 tile.
const PAR_THRESHOLD: usize = 32_768;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct HeightKnot {
    pub station_m: f64,
    pub crest_elev_m: f64,
}

#[derive(Debug, Clone)]
pub struct HeightProfile {
    samples: Vec<HeightKnot>,
}

impl HeightProfile {
    pub fn new(mut samples: Vec<HeightKnot>) -> Result<Self, String> {
        if samples.is_empty() {
            return Err("HeightProfile requires at least one sample".to_string());
        }

        for s in &samples {
            if !s.station_m.is_finite() || !s.crest_elev_m.is_finite() {
                return Err("HeightProfile sample contains non-finite values".to_string());
            }
            if s.station_m < 0.0 {
                return Err("HeightProfile station_m must be >= 0".to_string());
            }
        }

        samples.sort_by(|a, b| {
            a.station_m
                .partial_cmp(&b.station_m)
                .unwrap_or(std::cmp::Ordering::Equal)
        });

        Ok(Self { samples })
    }

    /// Get the maximum crest elevation in the profile
    pub fn max_crest_elevation(&self) -> f64 {
        self.samples
            .iter()
            .map(|s| s.crest_elev_m)
            .fold(f64::NEG_INFINITY, f64::max)
    }

    pub fn crest_elevation_at(&self, station_m: f64) -> f64 {
        if self.samples.len() == 1 {
            return self.samples[0].crest_elev_m;
        }

        if station_m.is_nan() {
            return self.samples[0].crest_elev_m;
        }

        let first = self.samples[0];
        let last = self.samples[self.samples.len() - 1];

        if station_m <= first.station_m {
            return first.crest_elev_m;
        }
        if station_m >= last.station_m {
            return last.crest_elev_m;
        }

        // Find rightmost index where samples[i].station_m <= station_m
        let mut lo = 0_usize;
        let mut hi = self.samples.len() - 1;
        while lo + 1 < hi {
            let mid = (lo + hi) / 2;
            let mid_station = self.samples[mid].station_m;
            if mid_station <= station_m {
                lo = mid;
            } else {
                hi = mid;
            }
        }

        let a = self.samples[lo];
        let b = self.samples[hi];
        let denom = b.station_m - a.station_m;
        if denom <= 0.0 {
            return a.crest_elev_m;
        }

        let t = (station_m - a.station_m) / denom;
        a.crest_elev_m + (b.crest_elev_m - a.crest_elev_m) * t
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum BermCrossSection {
    TopWidthAndSlopes {
        top_width_m: f64,
        left_slope_hv: f64,
        right_slope_hv: f64,
    },
}

impl BermCrossSection {
    pub fn validate(&self) -> Result<(), String> {
        match *self {
            BermCrossSection::TopWidthAndSlopes {
                top_width_m,
                left_slope_hv,
                right_slope_hv,
            } => {
                if !top_width_m.is_finite() || top_width_m <= 0.0 {
                    return Err("top_width_m must be > 0".to_string());
                }
                if !left_slope_hv.is_finite() || left_slope_hv <= 0.0 {
                    return Err("left_slope_hv must be > 0".to_string());
                }
                if !right_slope_hv.is_finite() || right_slope_hv <= 0.0 {
                    return Err("right_slope_hv must be > 0".to_string());
                }
                Ok(())
            }
        }
    }

    fn surface_elevation(&self, crest_elev_m: f64, signed_offset_m: f64) -> f64 {
        match *self {
            BermCrossSection::TopWidthAndSlopes {
                top_width_m,
                left_slope_hv,
                right_slope_hv,
            } => {
                let half_top = top_width_m / 2.0;
                let abs_off = signed_offset_m.abs();
                if abs_off <= half_top {
                    return crest_elev_m;
                }

                let run = abs_off - half_top;
                let slope = if signed_offset_m >= 0.0 {
                    left_slope_hv
                } else {
                    right_slope_hv
                };

                let drop = run / slope;
                crest_elev_m - drop
            }
        }
    }
}

#[derive(Debug, Clone)]
pub struct BermSpec {
    pub centerline: Vec<(f64, f64)>,
    pub precomputed_segments: Vec<PrecomputedSegment>,
    pub spatial_index: SegmentSpatialIndex,
    pub cross_section: BermCrossSection,
    pub profile: HeightProfile,
}

impl BermSpec {
    /// Compute the maximum lateral extent of the berm from centerline
    pub fn max_lateral_extent(&self) -> f64 {
        match self.cross_section {
            BermCrossSection::TopWidthAndSlopes {
                top_width_m,
                left_slope_hv,
                right_slope_hv,
            } => {
                // Get maximum crest elevation from profile
                let max_crest = self.profile.max_crest_elevation();

                // Maximum extent is half top width + slope run
                let half_top = top_width_m / 2.0;
                let left_extent = half_top + (max_crest * left_slope_hv);
                let right_extent = half_top + (max_crest * right_slope_hv);

                left_extent.max(right_extent)
            }
        }
    }

    /// Compute bounding box for the centerline
    pub fn centerline_bounds(&self) -> (f64, f64, f64, f64) {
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

        (min_x, min_y, max_x, max_y)
    }

    /// Compute the influence bounds (centerline + max lateral extent)
    pub fn influence_bounds(&self) -> (f64, f64, f64, f64) {
        let (min_x, min_y, max_x, max_y) = self.centerline_bounds();
        let extent = self.max_lateral_extent();

        (
            min_x - extent,
            min_y - extent,
            max_x + extent,
            max_y + extent,
        )
    }

    pub fn validate(&self) -> Result<(), String> {
        if self.centerline.len() < 2 {
            return Err("Berm centerline must have at least 2 points".to_string());
        }

        let mut total = 0.0_f64;
        for w in self.centerline.windows(2) {
            let (ax, ay) = w[0];
            let (bx, by) = w[1];
            let dx = bx - ax;
            let dy = by - ay;
            total += (dx * dx + dy * dy).sqrt();
        }
        if !total.is_finite() || total <= 0.0 {
            return Err("Berm centerline length must be > 0".to_string());
        }

        self.cross_section.validate()?;
        Ok(())
    }

    fn surface_at_projection(&self, proj: &ProjectedPoint) -> f64 {
        let crest = self.profile.crest_elevation_at(proj.station_m);
        self.cross_section
            .surface_elevation(crest, proj.signed_offset_m)
    }
}

/// Apply a berm to an in-memory tile grid.
///
/// - `grid` is row-major `width * height` f32 elevations.
/// - `geo_transform` maps pixel coordinates to native CRS coordinates.
///   This should be the transform for the tile itself (pixel (0,0) = tile upper-left).
/// - Berm is fill-only: `grid[idx] = max(grid[idx], berm_surface)`.
pub fn apply_berm_to_tile(
    grid: &mut [f32],
    width: usize,
    height: usize,
    geo_transform: &GeoTransform,
    berm: &BermSpec,
    nodata: Option<f32>,
) -> Result<(), String> {
    berm.validate()?;

    if grid.len() != width * height {
        return Err("grid length does not match width*height".to_string());
    }

    // Compute influence bounds and convert to pixel coordinates
    let (inf_min_x, inf_min_y, inf_max_x, inf_max_y) = berm.influence_bounds();

    // Convert bounds to pixel coordinates
    // Note: For north-up rasters (negative pixel_height), max_y in native coords
    // maps to min pixel_y, and vice versa
    let (px_min_f, py_min_temp) = geo_transform.native_to_pixel(inf_min_x, inf_max_y);
    let (px_max_f, py_max_temp) = geo_transform.native_to_pixel(inf_max_x, inf_min_y);

    // Ensure py_min < py_max regardless of raster orientation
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
                    let existing = *cell;

                    if let Some(nd) = nodata {
                        if existing == nd {
                            continue;
                        }
                    }

                    // Pixel center coordinates
                    let (native_x, native_y) =
                        geo_transform.pixel_to_native(px as f64 + 0.5, py as f64 + 0.5);
                    let point = (native_x, native_y);

                    let Some(proj) = project_point_onto_polyline_indexed(
                        point,
                        &berm.precomputed_segments,
                        &berm.spatial_index,
                    ) else {
                        continue;
                    };

                    let surface = berm.surface_at_projection(&proj) as f32;
                    if surface > existing {
                        *cell = surface;
                    }
                }
            });
    } else {
        for py in py_start..py_end {
            for px in px_start..px_end {
                let idx = py * width + px;
                let existing = grid[idx];

                if let Some(nd) = nodata {
                    if existing == nd {
                        continue;
                    }
                }

                // Pixel center coordinates
                let (native_x, native_y) =
                    geo_transform.pixel_to_native(px as f64 + 0.5, py as f64 + 0.5);
                let point = (native_x, native_y);

                let Some(proj) = project_point_onto_polyline_indexed(
                    point,
                    &berm.precomputed_segments,
                    &berm.spatial_index,
                ) else {
                    continue;
                };

                let surface = berm.surface_at_projection(&proj) as f32;
                if surface > existing {
                    grid[idx] = surface;
                }
            }
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::editing::geometry::precompute_segments;
    use image::{ImageBuffer, Luma};
    use std::path::PathBuf;

    #[test]
    fn height_profile_interpolates_and_clamps() {
        let profile = HeightProfile::new(vec![
            HeightKnot {
                station_m: 10.0,
                crest_elev_m: 100.0,
            },
            HeightKnot {
                station_m: 30.0,
                crest_elev_m: 120.0,
            },
        ])
        .unwrap();

        // Clamp before first
        assert!((profile.crest_elevation_at(0.0) - 100.0).abs() < 1e-9);
        // Interpolate
        assert!((profile.crest_elevation_at(20.0) - 110.0).abs() < 1e-9);
        // Clamp after last
        assert!((profile.crest_elevation_at(1000.0) - 120.0).abs() < 1e-9);
    }

    #[test]
    fn apply_berm_to_small_tile_fill_only() {
        let mut grid = vec![0.0_f32; 25];
        // Seed one pixel to be above berm surface
        grid[2 * 5 + 2] = 9.8;

        let gt = GeoTransform {
            origin_x: 0.0,
            pixel_width: 1.0,
            origin_y: 0.0,
            pixel_height: 1.0,
        };

        let centerline = vec![(0.0, 2.5), (5.0, 2.5)];
        let cross_section = BermCrossSection::TopWidthAndSlopes {
            top_width_m: 1.0,
            left_slope_hv: 1.0,
            right_slope_hv: 1.0,
        };
        let profile = HeightProfile::new(vec![
            HeightKnot {
                station_m: 0.0,
                crest_elev_m: 10.0,
            },
            HeightKnot {
                station_m: 100.0,
                crest_elev_m: 10.0,
            },
        ])
        .unwrap();

        let precomputed = precompute_segments(&centerline);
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
        let spatial_index = SegmentSpatialIndex::new(&precomputed, buffer);

        let berm = BermSpec {
            centerline,
            precomputed_segments: precomputed,
            spatial_index,
            cross_section,
            profile,
        };

        apply_berm_to_tile(&mut grid, 5, 5, &gt, &berm, None).unwrap();

        // Row y=2.5 (py=2) should be within top width => 10.0, except the seeded pixel 9.8 should become 10.
        for px in 0..5 {
            let v = grid[2 * 5 + px];
            assert!((v - 10.0).abs() < 1e-6);
        }

        // Adjacent rows y=1.5 and y=3.5: offset=1.0 => run=0.5 => drop=0.5 => 9.5
        for &py in &[1_usize, 3_usize] {
            for px in 0..5 {
                let idx = py * 5 + px;
                let v = grid[idx];
                // Pixel (2,2) was seeded but is on centerline row; elsewhere should be 9.5
                assert!((v - 9.5).abs() < 1e-6);
            }
        }

        // Far rows y=0.5 and y=4.5: offset=2.0 => run=1.5 => drop=1.5 => 8.5
        for &py in &[0_usize, 4_usize] {
            for px in 0..5 {
                let v = grid[py * 5 + px];
                assert!((v - 8.5).abs() < 1e-6);
            }
        }

        // Ensure fill-only: if we set a value above 10, it should remain.
        let mut grid2 = vec![0.0_f32; 25];
        grid2[2 * 5 + 2] = 11.0;
        apply_berm_to_tile(&mut grid2, 5, 5, &gt, &berm, None).unwrap();
        assert!((grid2[2 * 5 + 2] - 11.0).abs() < 1e-6);
    }

    #[test]
    fn berm_is_consistent_across_resolutions_world_space() {
        // Simulates two zoom levels / overviews that cover the same world extent
        // at different resolutions.
        let extent_m = 256.0_f64;
        let y_line = extent_m / 2.0;
        let top_width_m = 10.0;

        let centerline = vec![(0.0, y_line), (extent_m, y_line)];
        let cross_section = BermCrossSection::TopWidthAndSlopes {
            top_width_m,
            left_slope_hv: 2.0,
            right_slope_hv: 2.0,
        };
        let profile = HeightProfile::new(vec![
            HeightKnot {
                station_m: 0.0,
                crest_elev_m: 10.0,
            },
            // Allow stations beyond line length; clamped to this endpoint.
            HeightKnot {
                station_m: 1_000_000.0,
                crest_elev_m: 10.0,
            },
        ])
        .unwrap();

        let precomputed = precompute_segments(&centerline);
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
        let spatial_index = SegmentSpatialIndex::new(&precomputed, buffer);

        let berm = BermSpec {
            centerline,
            precomputed_segments: precomputed,
            spatial_index,
            cross_section,
            profile,
        };

        // High-res tile: 256x256 @ 1m/px
        let mut hi = vec![0.0_f32; 256 * 256];
        let hi_gt = GeoTransform {
            origin_x: 0.0,
            pixel_width: extent_m / 256.0,
            origin_y: 0.0,
            pixel_height: extent_m / 256.0,
        };
        apply_berm_to_tile(&mut hi, 256, 256, &hi_gt, &berm, None).unwrap();

        // Low-res tile: 128x128 @ 2m/px (same world extent)
        let mut lo = vec![0.0_f32; 128 * 128];
        let lo_gt = GeoTransform {
            origin_x: 0.0,
            pixel_width: extent_m / 128.0,
            origin_y: 0.0,
            pixel_height: extent_m / 128.0,
        };
        apply_berm_to_tile(&mut lo, 128, 128, &lo_gt, &berm, None).unwrap();

        fn crest_center_and_span_world(
            grid: &[f32],
            width: usize,
            height: usize,
            gt: &GeoTransform,
            y_line: f64,
            crest: f32,
        ) -> (f64, f64) {
            let col = width / 2;

            // Crest band: rows where value is (approximately) the crest elevation.
            let eps = 1e-3_f32;
            let mut min_row: Option<usize> = None;
            let mut max_row: Option<usize> = None;
            for row in 0..height {
                let v = grid[row * width + col];
                if (v - crest).abs() <= eps {
                    min_row = Some(min_row.map_or(row, |m| m.min(row)));
                    max_row = Some(max_row.map_or(row, |m| m.max(row)));
                }
            }

            let Some(min_r) = min_row else {
                return (f64::INFINITY, 0.0);
            };
            let Some(max_r) = max_row else {
                return (f64::INFINITY, 0.0);
            };

            let y_min = gt.origin_y + (min_r as f64 + 0.5) * gt.pixel_height;
            let y_max = gt.origin_y + (max_r as f64 + 0.5) * gt.pixel_height;
            let center_world_y = (y_min + y_max) / 2.0;
            let center_dist = (center_world_y - y_line).abs();

            let span_world = ((max_r - min_r + 1) as f64) * gt.pixel_height.abs();

            (center_dist, span_world)
        }

        let (hi_center_dist, hi_span) =
            crest_center_and_span_world(&hi, 256, 256, &hi_gt, y_line, 10.0);
        let (lo_center_dist, lo_span) =
            crest_center_and_span_world(&lo, 128, 128, &lo_gt, y_line, 10.0);

        // Crest center should be within half a pixel of the target world Y.
        assert!(hi_center_dist <= (hi_gt.pixel_height.abs() * 0.5 + 1e-6));
        assert!(lo_center_dist <= (lo_gt.pixel_height.abs() * 0.5 + 1e-6));

        // Top width in world units should be consistent within 1 pixel.
        assert!((hi_span - top_width_m).abs() <= hi_gt.pixel_height.abs() + 1e-6);
        assert!((lo_span - top_width_m).abs() <= lo_gt.pixel_height.abs() + 1e-6);
    }

    fn grid_min_max(grid: &[f32], nodata: Option<f32>) -> Option<(f32, f32)> {
        let mut min_v = f32::INFINITY;
        let mut max_v = f32::NEG_INFINITY;

        for &v in grid {
            if let Some(nd) = nodata {
                if v == nd {
                    continue;
                }
            }
            if v.is_finite() {
                min_v = min_v.min(v);
                max_v = max_v.max(v);
            }
        }

        if !min_v.is_finite() || !max_v.is_finite() {
            return None;
        }
        Some((min_v, max_v))
    }

    fn write_grid_png(
        path: &std::path::Path,
        grid: &[f32],
        width: usize,
        height: usize,
        min_v: f32,
        max_v: f32,
    ) {
        let (min_v, max_v) = if !min_v.is_finite() || !max_v.is_finite() || min_v >= max_v {
            (0.0_f32, 1.0_f32)
        } else {
            (min_v, max_v)
        };

        let mut img: ImageBuffer<Luma<u8>, Vec<u8>> = ImageBuffer::new(width as u32, height as u32);
        for y in 0..height {
            for x in 0..width {
                let v = grid[y * width + x];
                let t = ((v - min_v) / (max_v - min_v)).clamp(0.0, 1.0);
                let px = (t * 255.0).round() as u8;
                img.put_pixel(x as u32, y as u32, Luma([px]));
            }
        }

        img.save(path).expect("failed to save png");
    }

    #[test]
    fn berm_writes_debug_pngs() {
        use gdal::Dataset;

        fn extract_top_left_tile_256(
            band: &gdal::raster::RasterBand,
            tile_size: usize,
            fill_value: f32,
        ) -> Vec<f32> {
            let band_w = band.x_size() as usize;
            let band_h = band.y_size() as usize;

            let read_w = band_w.min(tile_size);
            let read_h = band_h.min(tile_size);

            let mut tile = vec![fill_value; tile_size * tile_size];
            let mut window = vec![0.0_f32; read_w * read_h];
            band.read_into_slice(
                (0, 0),
                (read_w, read_h),
                (read_w, read_h),
                &mut window,
                None,
            )
            .expect("failed to read raster window");

            for y in 0..read_h {
                let src_off = y * read_w;
                let dst_off = y * tile_size;
                tile[dst_off..dst_off + read_w].copy_from_slice(&window[src_off..src_off + read_w]);
            }

            tile
        }

        fn crest_center_and_span_world(
            grid: &[f32],
            width: usize,
            height: usize,
            gt: &GeoTransform,
            x_probe: f64,
            y_line: f64,
            crest: f32,
            nodata: Option<f32>,
        ) -> (f64, f64) {
            let (px, _) = gt.native_to_pixel(x_probe, y_line);
            let mut col = px.floor() as isize;
            col = col.clamp(0, width.saturating_sub(1) as isize);
            let col = col as usize;

            let eps = 1e-2_f32;
            let mut min_row: Option<usize> = None;
            let mut max_row: Option<usize> = None;
            for row in 0..height {
                let v = grid[row * width + col];
                if let Some(nd) = nodata {
                    if v == nd {
                        continue;
                    }
                }
                if (v - crest).abs() <= eps {
                    min_row = Some(min_row.map_or(row, |m| m.min(row)));
                    max_row = Some(max_row.map_or(row, |m| m.max(row)));
                }
            }

            let Some(min_r) = min_row else {
                return (f64::INFINITY, 0.0);
            };
            let Some(max_r) = max_row else {
                return (f64::INFINITY, 0.0);
            };

            let y_min = gt.origin_y + (min_r as f64 + 0.5) * gt.pixel_height;
            let y_max = gt.origin_y + (max_r as f64 + 0.5) * gt.pixel_height;
            let center_world_y = (y_min + y_max) / 2.0;
            let center_dist = (center_world_y - y_line).abs();

            let span_world = ((max_r - min_r + 1) as f64) * gt.pixel_height.abs();

            (center_dist, span_world)
        }

        let tif_path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("tests")
            .join("fixtures")
            .join("projects")
            .join("sample-project")
            .join("tile.tif");
        if !tif_path.exists() {
            eprintln!(
                "Skipping test: tile.tif not found at {}",
                tif_path.display()
            );
            return;
        }

        let dataset = Dataset::open(&tif_path).expect("failed to open tile.tif");
        let base_band = dataset.rasterband(1).expect("failed to open raster band");

        let base_gt = dataset
            .geo_transform()
            .expect("failed to read geotransform");
        if base_gt[2] != 0.0 || base_gt[4] != 0.0 {
            panic!("rotated geotransform not supported in berm debug test");
        }

        let (base_w, base_h) = dataset.raster_size();

        // We want four levels: base + 3 overviews.
        let overview_count = base_band
            .overview_count()
            .expect("failed to read overview count") as usize;
        assert!(
            overview_count >= 3,
            "tile.tif needs at least 3 overviews (has {})",
            overview_count
        );

        let tile_size = 256_usize;

        let nodata = base_band.no_data_value().map(|v| v as f32);
        let fill_value = nodata.unwrap_or(0.0_f32);

        // Collect 4 raster bands (base + first 3 overviews).
        let mut bands: Vec<(usize, gdal::raster::RasterBand)> = Vec::new();
        bands.push((0, base_band));
        for i in 0..3 {
            let ov = bands[0]
                .1
                .overview(i)
                .expect("failed to open overview band");
            bands.push((i as usize + 1, ov));
        }

        // Read the top-left tile from each band.
        let mut befores: Vec<(usize, Vec<f32>, GeoTransform)> = Vec::new();
        for (z, band) in &bands {
            let band_w = band.x_size() as f64;
            let band_h = band.y_size() as f64;

            let scale_x = (base_w as f64) / band_w;
            let scale_y = (base_h as f64) / band_h;

            let tile_gt = GeoTransform {
                origin_x: base_gt[0],
                pixel_width: base_gt[1] * scale_x,
                origin_y: base_gt[3],
                pixel_height: base_gt[5] * scale_y,
            };

            let tile = extract_top_left_tile_256(band, tile_size, fill_value);
            befores.push((*z, tile, tile_gt));
        }

        // Choose a crest elevation above all the extracted data so the berm is always visible.
        let mut global_max = 0.0_f32;
        for (_, grid, _) in &befores {
            if let Some((_, mx)) = grid_min_max(grid, nodata) {
                global_max = global_max.max(mx);
            }
        }
        let crest = (global_max as f64) + 2.0;
        let crest_f32 = crest as f32;

        // Berm is anchored in world space near the dataset upper-left so it appears in all zoom levels.
        let y_line = base_gt[3] - 64.0;
        let x0 = base_gt[0] + 10.0;
        let x1 = base_gt[0] + 118.0;
        let x_probe = base_gt[0] + 64.0;
        let top_width_m = 10.0;

        let centerline = vec![(x0, y_line), (x1, y_line)];
        let cross_section = BermCrossSection::TopWidthAndSlopes {
            top_width_m,
            left_slope_hv: 2.0,
            right_slope_hv: 2.0,
        };
        let profile = HeightProfile::new(vec![
            HeightKnot {
                station_m: 0.0,
                crest_elev_m: crest,
            },
            // Allowed to extend past actual line length; clamps beyond this station.
            HeightKnot {
                station_m: 1_000_000.0,
                crest_elev_m: crest,
            },
        ])
        .unwrap();

        let precomputed = precompute_segments(&centerline);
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
        let spatial_index = SegmentSpatialIndex::new(&precomputed, buffer);

        let berm = BermSpec {
            centerline,
            precomputed_segments: precomputed,
            spatial_index,
            cross_section,
            profile,
        };

        let out_dir: PathBuf = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("berm_debug");
        std::fs::create_dir_all(&out_dir).expect("failed to create output dir");

        for (z, before, tile_gt) in befores {
            let mut after = before.clone();
            apply_berm_to_tile(&mut after, tile_size, tile_size, &tile_gt, &berm, nodata).unwrap();

            let (min_before, max_before) =
                grid_min_max(&before, nodata).unwrap_or((0.0_f32, 1.0_f32));

            write_grid_png(
                &out_dir.join(format!("before_z{}.png", z)),
                &before,
                tile_size,
                tile_size,
                min_before,
                max_before,
            );
            write_grid_png(
                &out_dir.join(format!("after_z{}.png", z)),
                &after,
                tile_size,
                tile_size,
                min_before,
                max_before,
            );

            // Assert the berm's location and top width are consistent in world units.
            let (center_dist, span_world) = crest_center_and_span_world(
                &after, tile_size, tile_size, &tile_gt, x_probe, y_line, crest_f32, nodata,
            );

            assert!(center_dist <= (tile_gt.pixel_height.abs() * 0.5 + 1e-6));
            assert!((span_world - top_width_m).abs() <= tile_gt.pixel_height.abs() + 1e-6);
        }

        eprintln!("Wrote berm debug images to {}", out_dir.display());
    }

    #[test]
    fn berm_applies_with_north_up_raster() {
        // Test that berms render correctly with north-up (negative pixel_height) rasters
        // This is a regression test for the bbox pre-check bug

        let mut grid = vec![0.0_f32; 100]; // 10x10 grid

        // North-up raster: origin at top, negative pixel_height
        let gt = GeoTransform {
            origin_x: 0.0,
            pixel_width: 1.0,
            origin_y: 10.0,     // Top of raster at y=10
            pixel_height: -1.0, // North-up (negative)
        };

        // Horizontal berm across middle of tile
        let centerline = vec![(0.0, 5.0), (10.0, 5.0)];
        let cross_section = BermCrossSection::TopWidthAndSlopes {
            top_width_m: 2.0,
            left_slope_hv: 1.0,
            right_slope_hv: 1.0,
        };
        let profile = HeightProfile::new(vec![
            HeightKnot {
                station_m: 0.0,
                crest_elev_m: 10.0,
            },
            HeightKnot {
                station_m: 100.0,
                crest_elev_m: 10.0,
            },
        ])
        .unwrap();

        let precomputed = precompute_segments(&centerline);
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
        let spatial_index = SegmentSpatialIndex::new(&precomputed, buffer);

        let berm = BermSpec {
            centerline,
            precomputed_segments: precomputed,
            spatial_index,
            cross_section,
            profile,
        };

        apply_berm_to_tile(&mut grid, 10, 10, &gt, &berm, None).unwrap();

        // Check that berm was applied (some pixels should be elevated)
        let max_value = grid.iter().fold(f32::NEG_INFINITY, |a, &b| a.max(b));
        assert!(
            max_value > 5.0,
            "Berm should have elevated some pixels to at least 5.0, got max {}",
            max_value
        );

        // Check centerline row (y=5.0 in native coords = pixel row 5)
        // Pixel row 5 should have elevated values
        let row_5_max = (0..10)
            .map(|px| grid[5 * 10 + px])
            .fold(f32::NEG_INFINITY, |a, b| a.max(b));
        assert!(
            row_5_max > 8.0,
            "Centerline row should have elevation > 8.0, got {}",
            row_5_max
        );
    }
}
