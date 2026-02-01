use crate::editing::coords::GeoTransform;
use crate::editing::geometry::{
    precompute_segments, project_point_onto_polyline_indexed, PrecomputedSegment,
    SegmentSpatialIndex,
};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

// Only use Rayon when the edit window is large enough to amortize overhead.
// 32_768 is half a 256x256 tile.
const PAR_THRESHOLD: usize = 32_768;
// 0.5m resolution for precomputed arrays.
const ELEVATION_ARRAY_STEP_M: f64 = 0.5;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CrossSectionPoint {
    #[serde(rename = "offset")]
    pub offset_m: f64,
    #[serde(rename = "elevation")]
    pub elevation_m: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct CrossSection {
    pub points: Vec<CrossSectionPoint>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum ChannelMode {
    Cut,
    Fill,
}

impl CrossSection {
    /// Validate cross-section invariants.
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

    /// Get half-width (max absolute offset).
    pub fn half_width(&self) -> f64 {
        self.points
            .iter()
            .map(|p| p.offset_m.abs())
            .fold(0.0, f64::max)
    }

    /// Left extent (meters) from centerline.
    pub fn left_extent(&self) -> f64 {
        if self.points.is_empty() {
            return 0.0;
        }
        let min_offset = self.points.first().map(|p| p.offset_m).unwrap_or(0.0);
        if min_offset < 0.0 {
            -min_offset
        } else {
            0.0
        }
    }

    /// Right extent (meters) from centerline.
    pub fn right_extent(&self) -> f64 {
        if self.points.is_empty() {
            return 0.0;
        }
        let max_offset = self.points.last().map(|p| p.offset_m).unwrap_or(0.0);
        if max_offset > 0.0 {
            max_offset
        } else {
            0.0
        }
    }

    /// Get elevation at offset with linear interpolation and edge clamping.
    pub fn elevation_at_offset(&self, offset: f64) -> f64 {
        if self.points.is_empty() {
            return 0.0;
        }

        // Clamp to edges
        if offset <= self.points[0].offset_m {
            return self.points[0].elevation_m;
        }
        if offset
            >= self
                .points
                .last()
                .map(|p| p.offset_m)
                .unwrap_or(f64::INFINITY)
        {
            return self.points.last().map(|p| p.elevation_m).unwrap_or(0.0);
        }

        // Binary search for bracketing points
        let idx = self
            .points
            .partition_point(|p| p.offset_m <= offset)
            .saturating_sub(1);
        let a = &self.points[idx];
        let b = &self.points[idx + 1];

        let t = (offset - a.offset_m) / (b.offset_m - a.offset_m);
        a.elevation_m + t * (b.elevation_m - a.elevation_m)
    }

    /// Convert to elevation array at fixed offset steps (for fast tile rendering).
    pub fn to_elevation_array(&self, min_offset: f64, max_offset: f64, step: f64) -> Vec<f32> {
        if !min_offset.is_finite() || !max_offset.is_finite() || !step.is_finite() || step <= 0.0 {
            return Vec::new();
        }
        if max_offset < min_offset {
            return Vec::new();
        }

        let count = ((max_offset - min_offset) / step).ceil() as usize + 1;
        (0..count)
            .map(|i| {
                let offset = min_offset + i as f64 * step;
                self.elevation_at_offset(offset) as f32
            })
            .collect()
    }
}

pub struct ChannelSpec {
    pub centerline: Vec<(f64, f64)>,
    pub precomputed_segments: Vec<PrecomputedSegment>,
    pub spatial_index: SegmentSpatialIndex,
    pub centerline_length: f64,
    pub start_point: (f64, f64),
    pub end_point: (f64, f64),
    // Unit vectors pointing along the digitized centerline.
    // Used to enforce hard cutoffs at the start/end planes.
    pub start_dir: (f64, f64),
    pub end_dir: (f64, f64),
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
        if !length.is_finite() || length <= 1e-9 {
            return Err("Centerline length must be > 0".into());
        }

        let start_point = centerline[0];
        let end_point = *centerline
            .last()
            .ok_or_else(|| "Centerline must have at least 2 points".to_string())?;

        let start_dir = {
            let dx = centerline[1].0 - centerline[0].0;
            let dy = centerline[1].1 - centerline[0].1;
            let d = (dx * dx + dy * dy).sqrt();
            if d <= 1e-9 || !d.is_finite() {
                return Err("Centerline start segment must have non-zero length".into());
            }
            (dx / d, dy / d)
        };
        let end_dir = {
            let n = centerline.len();
            let dx = centerline[n - 1].0 - centerline[n - 2].0;
            let dy = centerline[n - 1].1 - centerline[n - 2].1;
            let d = (dx * dx + dy * dy).sqrt();
            if d <= 1e-9 || !d.is_finite() {
                return Err("Centerline end segment must have non-zero length".into());
            }
            (dx / d, dy / d)
        };

        let precomputed = precompute_segments(&centerline);
        let max_hw = start_cross_section
            .half_width()
            .max(end_cross_section.half_width());
        let spatial_index = SegmentSpatialIndex::new(&precomputed, max_hw);

        Ok(Self {
            centerline,
            precomputed_segments: precomputed,
            spatial_index,
            centerline_length: length,
            start_point,
            end_point,
            start_dir,
            end_dir,
            mode,
            start_cross_section,
            end_cross_section,
        })
    }

    pub fn max_half_width(&self) -> f64 {
        // Used for conservative spatial indexing / culling.
        self.start_cross_section
            .half_width()
            .max(self.end_cross_section.half_width())
    }

    pub fn max_left_extent(&self) -> f64 {
        self.start_cross_section
            .left_extent()
            .max(self.end_cross_section.left_extent())
    }

    pub fn max_right_extent(&self) -> f64 {
        self.start_cross_section
            .right_extent()
            .max(self.end_cross_section.right_extent())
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

fn dot(a: (f64, f64), b: (f64, f64)) -> f64 {
    a.0 * b.0 + a.1 * b.1
}

fn is_outside_hard_endplanes(spec: &ChannelSpec, p: (f64, f64)) -> bool {
    // Reject anything behind the start plane.
    let v0 = (p.0 - spec.start_point.0, p.1 - spec.start_point.1);
    if dot(v0, spec.start_dir) < 0.0 {
        return true;
    }

    // Reject anything beyond the end plane.
    let v1 = (p.0 - spec.end_point.0, p.1 - spec.end_point.1);
    if dot(v1, spec.end_dir) > 0.0 {
        return true;
    }

    false
}

/// Context for fast tile rendering with precomputed elevation arrays.
pub struct ChannelTileContext {
    pub start_elevations: Vec<f32>,
    pub end_elevations: Vec<f32>,
    pub offset_min: f64,
    pub offset_step: f64,
    pub start_left_extent: f64,
    pub start_right_extent: f64,
    pub end_left_extent: f64,
    pub end_right_extent: f64,
    pub mode: ChannelMode,
}

impl ChannelTileContext {
    pub fn from_spec(spec: &ChannelSpec, step: f64) -> Self {
        let start_left = spec.start_cross_section.left_extent();
        let start_right = spec.start_cross_section.right_extent();
        let end_left = spec.end_cross_section.left_extent();
        let end_right = spec.end_cross_section.right_extent();

        let max_left = start_left.max(end_left);
        let max_right = start_right.max(end_right);

        let offset_min = -max_left;
        let offset_max = max_right;

        Self {
            start_elevations: spec
                .start_cross_section
                .to_elevation_array(offset_min, offset_max, step),
            end_elevations: spec
                .end_cross_section
                .to_elevation_array(offset_min, offset_max, step),
            offset_min,
            offset_step: step,
            start_left_extent: start_left,
            start_right_extent: start_right,
            end_left_extent: end_left,
            end_right_extent: end_right,
            mode: spec.mode,
        }
    }

    /// Get interpolated elevation at station fraction and offset.
    /// Returns None if outside channel bounds.
    pub fn elevation_at(&self, station_frac: f64, offset_m: f64) -> Option<f32> {
        if !station_frac.is_finite() || !offset_m.is_finite() {
            return None;
        }
        if self.start_elevations.is_empty() || self.end_elevations.is_empty() {
            return None;
        }

        let t = station_frac.clamp(0.0, 1.0);
        // Interpolate extents at this station.
        let left_hw = self.start_left_extent + t * (self.end_left_extent - self.start_left_extent);
        let right_hw =
            self.start_right_extent + t * (self.end_right_extent - self.start_right_extent);
        if !left_hw.is_finite() || !right_hw.is_finite() {
            return None;
        }

        // Check if within channel.
        if offset_m < 0.0 {
            if (-offset_m) > left_hw {
                return None;
            }
        } else if offset_m > 0.0 && offset_m > right_hw {
            return None;
        }

        let len = self.start_elevations.len();
        if len < 2 {
            let start_e = *self.start_elevations.first()?;
            let end_e = *self.end_elevations.first()?;
            return Some(start_e + t as f32 * (end_e - start_e));
        }

        // Convert offset to array index
        let mut idx_f = (offset_m - self.offset_min) / self.offset_step;
        if idx_f.is_nan() {
            return None;
        }
        if idx_f <= 0.0 {
            idx_f = 0.0;
        }

        let max_f = (len - 1) as f64;
        if idx_f >= max_f {
            let start_e = *self.start_elevations.last()?;
            let end_e = *self.end_elevations.last()?;
            return Some(start_e + t as f32 * (end_e - start_e));
        }

        let idx = idx_f.floor() as usize;
        let frac = (idx_f - idx as f64) as f32;

        // Bilinear interpolation: first along offset, then along station
        let start_e = self.start_elevations[idx]
            + frac * (self.start_elevations[idx + 1] - self.start_elevations[idx]);
        let end_e = self.end_elevations[idx]
            + frac * (self.end_elevations[idx + 1] - self.end_elevations[idx]);

        Some(start_e + t as f32 * (end_e - start_e))
    }
}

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

    let ctx = ChannelTileContext::from_spec(channel, ELEVATION_ARRAY_STEP_M);

    // Compute influence bounds in pixel coordinates
    let (inf_min_x, inf_min_y, inf_max_x, inf_max_y) = channel.influence_bounds();
    let (px_min_temp, py_min_temp) = geo_transform.native_to_pixel(inf_min_x, inf_max_y);
    let (px_max_temp, py_max_temp) = geo_transform.native_to_pixel(inf_max_x, inf_min_y);

    let px_min_f = px_min_temp.min(px_max_temp);
    let px_max_f = px_min_temp.max(px_max_temp);
    let py_min_f = py_min_temp.min(py_max_temp);
    let py_max_f = py_min_temp.max(py_max_temp);

    let py_start = (py_min_f.floor() as isize).max(0).min(height as isize - 1) as usize;
    let py_end = (py_max_f.ceil() as isize + 1).max(0).min(height as isize) as usize;
    let px_start = (px_min_f.floor() as isize).max(0).min(width as isize - 1) as usize;
    let px_end = (px_max_f.ceil() as isize + 1).max(0).min(width as isize) as usize;

    let win_pixels = (px_end - px_start) * (py_end - py_start);

    let process_pixel = |px: usize, py: usize, existing: f32| -> Option<f32> {
        if let Some(nd) = nodata {
            if (existing - nd).abs() < 1e-6 {
                return None;
            }
        }

        let (native_x, native_y) = geo_transform.pixel_to_native(px as f64 + 0.5, py as f64 + 0.5);

        // Enforce hard cutoffs at the start/end of the centerline.
        if is_outside_hard_endplanes(channel, (native_x, native_y)) {
            return None;
        }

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
                for (px, cell) in row.iter_mut().enumerate().take(px_end).skip(px_start) {
                    let existing = *cell;
                    if let Some(new_val) = process_pixel(px, py, existing) {
                        *cell = new_val;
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

#[cfg(test)]
mod tests {
    use super::*;

    fn xs(points: &[(f64, f64)]) -> CrossSection {
        CrossSection {
            points: points
                .iter()
                .map(|(o, e)| CrossSectionPoint {
                    offset_m: *o,
                    elevation_m: *e,
                })
                .collect(),
        }
    }

    #[test]
    fn validate_catches_invalid_states() {
        let cs = CrossSection { points: vec![] };
        assert!(cs.validate().is_err());

        let cs = xs(&[(-1.0, 1.0)]);
        assert!(cs.validate().is_err());

        let cs = xs(&[(0.0, 1.0), (0.0, 2.0)]);
        assert!(cs.validate().unwrap_err().contains("strictly"));

        let cs = xs(&[(-1.0, 1.0), (1.0, 2.0)]);
        assert!(cs.validate().unwrap_err().contains("centerline"));

        let cs = xs(&[(0.0, f64::NAN), (1.0, 2.0)]);
        assert!(cs.validate().unwrap_err().contains("non-finite"));
    }

    #[test]
    fn half_width_returns_max_abs_offset() {
        let cs = xs(&[(-10.0, 1.0), (0.0, 2.0), (7.0, 3.0)]);
        assert!((cs.half_width() - 10.0).abs() < 1e-9);
    }

    #[test]
    fn left_right_extent_are_asymmetric() {
        let cs = xs(&[(-30.0, 1.0), (0.0, 2.0), (20.0, 3.0)]);
        assert!((cs.left_extent() - 30.0).abs() < 1e-9);
        assert!((cs.right_extent() - 20.0).abs() < 1e-9);
        assert!((cs.half_width() - 30.0).abs() < 1e-9);
    }

    #[test]
    fn elevation_at_offset_interpolates_and_clamps() {
        let cs = xs(&[(-10.0, 100.0), (0.0, 90.0), (10.0, 100.0)]);
        assert!((cs.elevation_at_offset(-20.0) - 100.0).abs() < 1e-9);
        assert!((cs.elevation_at_offset(20.0) - 100.0).abs() < 1e-9);
        assert!((cs.elevation_at_offset(0.0) - 90.0).abs() < 1e-9);
        assert!((cs.elevation_at_offset(-5.0) - 95.0).abs() < 1e-9);
        assert!((cs.elevation_at_offset(5.0) - 95.0).abs() < 1e-9);
    }

    #[test]
    fn to_elevation_array_produces_expected_length_and_values() {
        let cs = xs(&[(-10.0, 100.0), (0.0, 90.0), (10.0, 100.0)]);
        let arr = cs.to_elevation_array(-10.0, 10.0, 5.0);
        assert_eq!(arr.len(), 5);
        assert!((arr[0] - 100.0).abs() < 1e-6);
        assert!((arr[2] - 90.0).abs() < 1e-6);
        assert!((arr[4] - 100.0).abs() < 1e-6);
    }

    #[test]
    fn channel_spec_validates_centerline_and_builds_index() {
        let start = xs(&[(-5.0, 100.0), (0.0, 90.0), (5.0, 100.0)]);
        let end = start.clone();
        let spec =
            ChannelSpec::new(vec![(0.0, 0.0), (10.0, 0.0)], ChannelMode::Cut, start, end).unwrap();
        assert!(spec.centerline_length > 0.0);
        let (minx, miny, maxx, maxy) = spec.influence_bounds();
        assert!(minx < 0.0);
        assert!(maxx > 10.0);
        assert!(miny < 0.0);
        assert!(maxy > 0.0);
    }

    #[test]
    fn channel_tile_context_interpolates_between_cross_sections() {
        let start = xs(&[(-5.0, 100.0), (0.0, 90.0), (5.0, 100.0)]);
        let end = xs(&[(-5.0, 100.0), (0.0, 80.0), (5.0, 100.0)]);
        let spec =
            ChannelSpec::new(vec![(0.0, 0.0), (10.0, 0.0)], ChannelMode::Cut, start, end).unwrap();
        let ctx = ChannelTileContext::from_spec(&spec, 1.0);

        let mid = ctx.elevation_at(0.5, 0.0).unwrap();
        assert!((mid - 85.0).abs() < 1e-6);

        // Outside interpolated width
        assert!(ctx.elevation_at(0.5, 1_000.0).is_none());
    }

    #[test]
    fn channel_tile_context_enforces_asymmetric_widths() {
        let start = xs(&[(-30.0, 0.0), (0.0, -3.0), (20.0, 0.0)]);
        let end = xs(&[(-30.0, 0.0), (0.0, -4.0), (20.0, 0.0)]);
        let spec =
            ChannelSpec::new(vec![(0.0, 0.0), (10.0, 0.0)], ChannelMode::Cut, start, end).unwrap();
        let ctx = ChannelTileContext::from_spec(&spec, 1.0);

        // Right side beyond 20m should be outside.
        assert!(ctx.elevation_at(0.5, 25.0).is_none());
        // Left side beyond 30m should be outside.
        assert!(ctx.elevation_at(0.5, -31.0).is_none());
        // Within bounds should be inside.
        assert!(ctx.elevation_at(0.5, 19.0).is_some());
        assert!(ctx.elevation_at(0.5, -29.0).is_some());
    }

    #[test]
    fn apply_channel_to_tile_cut_lowers_within_width() {
        let width = 64;
        let height = 64;
        let mut grid = vec![100.0_f32; width * height];

        let gt = GeoTransform {
            origin_x: 0.0,
            origin_y: 0.0,
            pixel_width: 1.0,
            pixel_height: 1.0,
        };

        let start = xs(&[(-5.0, 100.0), (0.0, 90.0), (5.0, 100.0)]);
        let end = start.clone();
        let centerline = vec![(0.0, 32.5), (63.0, 32.5)];
        let spec = ChannelSpec::new(centerline, ChannelMode::Cut, start, end).unwrap();

        apply_channel_to_tile(&mut grid, width, height, &gt, &spec, None).unwrap();

        // Pixel exactly on centerline should be cut down.
        let idx = 32 * width + 10;
        assert!((grid[idx] - 90.0).abs() < 1e-6);

        // Pixel outside width should remain unchanged.
        let idx_outside = 40 * width + 10;
        assert!((grid[idx_outside] - 100.0).abs() < 1e-6);
    }

    #[test]
    fn apply_channel_to_tile_fill_raises_within_width_and_skips_nodata() {
        let width = 64;
        let height = 64;
        let mut grid = vec![100.0_f32; width * height];
        let nodata = -9999.0_f32;
        let nd_idx = 32 * width + 10;
        grid[nd_idx] = nodata;

        let gt = GeoTransform {
            origin_x: 0.0,
            origin_y: 0.0,
            pixel_width: 1.0,
            pixel_height: 1.0,
        };

        let start = xs(&[(-5.0, 110.0), (0.0, 110.0), (5.0, 110.0)]);
        let end = start.clone();
        let centerline = vec![(0.0, 32.5), (63.0, 32.5)];
        let spec = ChannelSpec::new(centerline, ChannelMode::Fill, start, end).unwrap();

        apply_channel_to_tile(&mut grid, width, height, &gt, &spec, Some(nodata)).unwrap();

        // Nodata pixel should remain unchanged.
        assert_eq!(grid[nd_idx], nodata);

        // Nearby non-nodata pixel on centerline should raise.
        let idx = 32 * width + 11;
        assert!((grid[idx] - 110.0).abs() < 1e-6);
    }

    #[test]
    fn apply_channel_to_tile_does_not_extend_past_endplanes() {
        let width = 64;
        let height = 64;
        let mut grid = vec![100.0_f32; width * height];

        let gt = GeoTransform {
            origin_x: 0.0,
            origin_y: 0.0,
            pixel_width: 1.0,
            pixel_height: 1.0,
        };

        let start = xs(&[(-10.0, 100.0), (0.0, 90.0), (10.0, 100.0)]);
        let end = start.clone();
        // Short horizontal line segment.
        let centerline = vec![(20.0, 32.5), (40.0, 32.5)];
        let spec = ChannelSpec::new(centerline, ChannelMode::Cut, start, end).unwrap();

        apply_channel_to_tile(&mut grid, width, height, &gt, &spec, None).unwrap();

        // Point within width but before start plane should remain unchanged.
        let idx_before = 32 * width + 10;
        assert!((grid[idx_before] - 100.0).abs() < 1e-6);

        // Point within width but beyond end plane should remain unchanged.
        let idx_after = 32 * width + 50;
        assert!((grid[idx_after] - 100.0).abs() < 1e-6);

        // Point inside segment should cut.
        let idx_inside = 32 * width + 30;
        assert!((grid[idx_inside] - 90.0).abs() < 1e-6);
    }
}
