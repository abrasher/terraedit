//! Deterministic edit generation for benchmarks.

use rand::rngs::StdRng;
use rand::{Rng, SeedableRng};
use rust_backend::editing::coords::NativeBounds;
use rust_backend::editing::model::{CompiledEdit, CompiledEditKind, RegionMode};

/// Workload profile for edit generation.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WorkloadProfile {
    /// Only region edits
    Regions,
    /// Only berm edits
    Berms,
    /// Mixed edits (70% regions, 30% berms)
    Mixed,
}

impl std::fmt::Display for WorkloadProfile {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            WorkloadProfile::Regions => write!(f, "regions"),
            WorkloadProfile::Berms => write!(f, "berms"),
            WorkloadProfile::Mixed => write!(f, "mixed"),
        }
    }
}

/// Edit placement strategy relative to tile bounds.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EditPlacement {
    /// Edits that intersect the tile bounds
    Intersecting,
    /// Edits that do NOT intersect the tile bounds
    Disjoint,
}

impl std::fmt::Display for EditPlacement {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            EditPlacement::Intersecting => write!(f, "intersecting"),
            EditPlacement::Disjoint => write!(f, "disjoint"),
        }
    }
}

/// Mixed ratio: 70% regions, 30% berms
const MIXED_REGION_RATIO: f64 = 0.7;

/// Default number of points for berm polylines
const DEFAULT_BERM_POINTS: usize = 20;

/// Fixed seed for reproducibility
const DEFAULT_SEED: u64 = 42;

/// Maximum berm_count * (points - 1) for berm matrix benchmarks
pub const BERM_MATRIX_CAP: u32 = 10000;

/// Check if a berm matrix combination should run based on CAP.
pub fn berm_matrix_should_run(berm_count: usize, points: usize) -> bool {
    if points < 2 {
        return false;
    }
    let segments = points - 1;
    (berm_count * segments) as u32 <= BERM_MATRIX_CAP
}

/// Generate edits with the specified parameters.
pub fn generate_edits(
    count: usize,
    profile: WorkloadProfile,
    placement: EditPlacement,
    tile_bounds: &NativeBounds,
    seed: Option<u64>,
) -> Vec<CompiledEdit> {
    generate_edits_with_berm_points(
        count,
        profile,
        placement,
        tile_bounds,
        DEFAULT_BERM_POINTS,
        seed,
    )
}

/// Generate edits with custom berm point count.
pub fn generate_edits_with_berm_points(
    count: usize,
    profile: WorkloadProfile,
    placement: EditPlacement,
    tile_bounds: &NativeBounds,
    berm_points: usize,
    seed: Option<u64>,
) -> Vec<CompiledEdit> {
    let mut rng = StdRng::seed_from_u64(seed.unwrap_or(DEFAULT_SEED));
    let mut edits = Vec::with_capacity(count);

    for i in 0..count {
        let is_region = match profile {
            WorkloadProfile::Regions => true,
            WorkloadProfile::Berms => false,
            WorkloadProfile::Mixed => rng.gen::<f64>() < MIXED_REGION_RATIO,
        };

        let edit = if is_region {
            generate_region_edit(i, tile_bounds, placement, &mut rng)
        } else {
            generate_berm_edit(i, tile_bounds, placement, berm_points, &mut rng)
        };

        edits.push(edit);
    }

    edits
}

/// Generate berm edits specifically for the berm matrix benchmark.
pub fn generate_berm_matrix_edits(
    berm_count: usize,
    points: usize,
    placement: EditPlacement,
    tile_bounds: &NativeBounds,
    seed: Option<u64>,
) -> Vec<CompiledEdit> {
    let mut rng = StdRng::seed_from_u64(seed.unwrap_or(DEFAULT_SEED));
    let mut edits = Vec::with_capacity(berm_count);

    for i in 0..berm_count {
        let edit = generate_berm_edit(i, tile_bounds, placement, points, &mut rng);
        edits.push(edit);
    }

    edits
}

/// Generate a single region edit (square polygon).
fn generate_region_edit(
    index: usize,
    tile_bounds: &NativeBounds,
    placement: EditPlacement,
    rng: &mut StdRng,
) -> CompiledEdit {
    let id = format!("region_{}", index);

    // Region size: 10-20% of tile dimensions
    let width = tile_bounds.width();
    let height = tile_bounds.height();
    let size_x = width * (0.1 + rng.gen::<f64>() * 0.1);
    let size_y = height * (0.1 + rng.gen::<f64>() * 0.1);

    let (min_x, min_y) = match placement {
        EditPlacement::Intersecting => {
            // Place within tile bounds with some padding
            let x = tile_bounds.min_x + rng.gen::<f64>() * (width - size_x);
            let y = tile_bounds.min_y + rng.gen::<f64>() * (height - size_y);
            (x, y)
        }
        EditPlacement::Disjoint => {
            // Place outside tile bounds (offset by 2x tile width to ensure no intersection)
            let offset = width * 2.0;
            let x = tile_bounds.max_x + offset + rng.gen::<f64>() * width;
            let y = tile_bounds.max_y + offset + rng.gen::<f64>() * height;
            (x, y)
        }
    };

    let max_x = min_x + size_x;
    let max_y = min_y + size_y;

    // Simple square polygon (outer ring, closed)
    let polygon = vec![vec![
        (min_x, min_y),
        (max_x, min_y),
        (max_x, max_y),
        (min_x, max_y),
        (min_x, min_y), // Close the ring
    ]];

    let native_bounds = NativeBounds::new(min_x, min_y, max_x, max_y);

    CompiledEdit {
        id,
        created_at: index as u64,
        enabled: true,
        native_bounds,
        kind: CompiledEditKind::Region {
            polygon,
            mode: RegionMode::Absolute,
            elevation: 100.0 + (index as f64),
            blend_distance: 0.0,
        },
    }
}

/// Generate a single berm edit (polyline).
fn generate_berm_edit(
    index: usize,
    tile_bounds: &NativeBounds,
    placement: EditPlacement,
    num_points: usize,
    rng: &mut StdRng,
) -> CompiledEdit {
    let id = format!("berm_{}", index);
    let num_points = num_points.max(2); // Ensure at least 2 points

    let width = tile_bounds.width();
    let height = tile_bounds.height();

    // Generate line within or outside bounds
    let (base_x, base_y) = match placement {
        EditPlacement::Intersecting => {
            // Start within tile bounds
            let x = tile_bounds.min_x + width * 0.1;
            let y = tile_bounds.min_y + height * 0.1;
            (x, y)
        }
        EditPlacement::Disjoint => {
            // Start outside tile bounds
            let offset = width * 2.0;
            let x = tile_bounds.max_x + offset;
            let y = tile_bounds.max_y + offset;
            (x, y)
        }
    };

    // Generate polyline points
    let line_length = width * 0.8; // 80% of tile width
    let step = line_length / (num_points - 1) as f64;

    let mut line = Vec::with_capacity(num_points);
    let mut min_x = f64::INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut max_y = f64::NEG_INFINITY;

    for i in 0..num_points {
        // Add some random variation perpendicular to the line direction
        let variation = (rng.gen::<f64>() - 0.5) * height * 0.1;
        let x = base_x + (i as f64) * step;
        let y = base_y + variation + height * 0.4; // Center vertically with variation

        line.push((x, y));
        min_x = min_x.min(x);
        min_y = min_y.min(y);
        max_x = max_x.max(x);
        max_y = max_y.max(y);
    }

    // Expand bounds by top_width to account for berm extent
    let top_width = 5.0;
    let native_bounds = NativeBounds::new(
        min_x - top_width,
        min_y - top_width,
        max_x + top_width,
        max_y + top_width,
    );

    // Linear elevation profile
    let start_elev = 100.0 + (index as f64);
    let end_elev = start_elev + 10.0;

    CompiledEdit {
        id,
        created_at: index as u64,
        enabled: true,
        native_bounds,
        kind: CompiledEditKind::Berm {
            line,
            top_width,
            left_slope: 2.0,
            right_slope: 2.0,
            elevations: vec![start_elev, end_elev],
        },
    }
}

/// Assert that all generated edits intersect the tile bounds.
pub fn assert_all_intersect(edits: &[CompiledEdit], bounds: &NativeBounds) {
    for (i, edit) in edits.iter().enumerate() {
        assert!(
            edit.native_bounds.intersects(bounds),
            "Edit {} ({}) does not intersect tile bounds.\n\
             Edit bounds: {:?}\n\
             Tile bounds: {:?}",
            i,
            edit.id,
            edit.native_bounds,
            bounds
        );
    }
}

/// Assert that no generated edits intersect the tile bounds.
pub fn assert_none_intersect(edits: &[CompiledEdit], bounds: &NativeBounds) {
    for (i, edit) in edits.iter().enumerate() {
        assert!(
            !edit.native_bounds.intersects(bounds),
            "Edit {} ({}) unexpectedly intersects tile bounds.\n\
             Edit bounds: {:?}\n\
             Tile bounds: {:?}",
            i,
            edit.id,
            edit.native_bounds,
            bounds
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_generate_regions_intersecting() {
        let bounds = NativeBounds::new(1000.0, 2000.0, 1256.0, 2256.0);
        let edits = generate_edits(
            10,
            WorkloadProfile::Regions,
            EditPlacement::Intersecting,
            &bounds,
            Some(42),
        );

        assert_eq!(edits.len(), 10);
        assert_all_intersect(&edits, &bounds);

        for edit in &edits {
            assert!(matches!(edit.kind, CompiledEditKind::Region { .. }));
        }
    }

    #[test]
    fn test_generate_regions_disjoint() {
        let bounds = NativeBounds::new(1000.0, 2000.0, 1256.0, 2256.0);
        let edits = generate_edits(
            10,
            WorkloadProfile::Regions,
            EditPlacement::Disjoint,
            &bounds,
            Some(42),
        );

        assert_eq!(edits.len(), 10);
        assert_none_intersect(&edits, &bounds);
    }

    #[test]
    fn test_generate_berms_intersecting() {
        let bounds = NativeBounds::new(1000.0, 2000.0, 1256.0, 2256.0);
        let edits = generate_edits(
            10,
            WorkloadProfile::Berms,
            EditPlacement::Intersecting,
            &bounds,
            Some(42),
        );

        assert_eq!(edits.len(), 10);
        assert_all_intersect(&edits, &bounds);

        for edit in &edits {
            assert!(matches!(edit.kind, CompiledEditKind::Berm { .. }));
        }
    }

    #[test]
    fn test_generate_mixed() {
        let bounds = NativeBounds::new(1000.0, 2000.0, 1256.0, 2256.0);
        let edits = generate_edits(
            100,
            WorkloadProfile::Mixed,
            EditPlacement::Intersecting,
            &bounds,
            Some(42),
        );

        assert_eq!(edits.len(), 100);

        let region_count = edits
            .iter()
            .filter(|e| matches!(e.kind, CompiledEditKind::Region { .. }))
            .count();
        let berm_count = edits
            .iter()
            .filter(|e| matches!(e.kind, CompiledEditKind::Berm { .. }))
            .count();

        // With 70/30 ratio and 100 edits, expect roughly 70 regions and 30 berms
        // Allow some variance due to randomness
        assert!(
            region_count >= 50 && region_count <= 90,
            "Expected ~70 regions, got {}",
            region_count
        );
        assert!(
            berm_count >= 10 && berm_count <= 50,
            "Expected ~30 berms, got {}",
            berm_count
        );
    }

    #[test]
    fn test_deterministic_generation() {
        let bounds = NativeBounds::new(1000.0, 2000.0, 1256.0, 2256.0);

        let edits1 = generate_edits(
            10,
            WorkloadProfile::Mixed,
            EditPlacement::Intersecting,
            &bounds,
            Some(42),
        );
        let edits2 = generate_edits(
            10,
            WorkloadProfile::Mixed,
            EditPlacement::Intersecting,
            &bounds,
            Some(42),
        );

        assert_eq!(edits1.len(), edits2.len());
        for (e1, e2) in edits1.iter().zip(edits2.iter()) {
            assert_eq!(e1.id, e2.id);
            // Compare bounds approximately
            assert!((e1.native_bounds.min_x - e2.native_bounds.min_x).abs() < 1e-9);
        }
    }

    #[test]
    fn test_berm_matrix_cap() {
        assert!(berm_matrix_should_run(1, 5)); // 1 * 4 = 4
        assert!(berm_matrix_should_run(100, 100)); // 100 * 99 = 9900
        assert!(!berm_matrix_should_run(100, 102)); // 100 * 101 = 10100 > 10000
        assert!(!berm_matrix_should_run(100, 500)); // 100 * 499 = 49900 > 10000
    }

    #[test]
    fn test_berm_matrix_edits() {
        let bounds = NativeBounds::new(1000.0, 2000.0, 1256.0, 2256.0);
        let edits =
            generate_berm_matrix_edits(5, 50, EditPlacement::Intersecting, &bounds, Some(42));

        assert_eq!(edits.len(), 5);
        for edit in &edits {
            if let CompiledEditKind::Berm { line, .. } = &edit.kind {
                assert_eq!(line.len(), 50);
            } else {
                panic!("Expected berm edit");
            }
        }
    }
}
