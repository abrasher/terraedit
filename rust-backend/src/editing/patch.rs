use crate::editing::channel::{apply_channel_to_tile, ChannelSpec};
use crate::editing::coords::{GeoTransform, NativeBounds};
use crate::editing::geometry::{point_in_polygon, point_to_polyline_distance};
use crate::editing::model::{CompiledEdit, CompiledEditKind, RegionMode};
use gdal::Dataset;

/// Patch a region of the COG with terrain edits
pub fn patch_cog_region(
    cog_path: &str,
    region_bounds: &NativeBounds,
    edits: Vec<&CompiledEdit>,
) -> Result<Vec<f32>, String> {
    // Open the COG dataset
    let dataset = Dataset::open(cog_path).map_err(|e| format!("Failed to open COG: {}", e))?;

    let band = dataset
        .rasterband(1)
        .map_err(|e| format!("Failed to get raster band: {}", e))?;

    // Get geotransform
    let gt_array = dataset
        .geo_transform()
        .map_err(|e| format!("Failed to get geotransform: {}", e))?;

    let geo_transform = GeoTransform {
        origin_x: gt_array[0],
        pixel_width: gt_array[1],
        origin_y: gt_array[3],
        pixel_height: gt_array[5],
    };

    // Convert region bounds to pixel coordinates
    let (px_min, py_min) = geo_transform.native_to_pixel(region_bounds.min_x, region_bounds.max_y);
    let (px_max, py_max) = geo_transform.native_to_pixel(region_bounds.max_x, region_bounds.min_y);

    let x_off = px_min.floor().max(0.0) as isize;
    let y_off = py_min.floor().max(0.0) as isize;
    let width = (px_max.ceil() - px_min.floor()).max(1.0) as usize;
    let height = (py_max.ceil() - py_min.floor()).max(1.0) as usize;

    // Read elevation data directly as Float32
    let mut grid: Vec<f32> = vec![0.0; width * height];
    band.read_into_slice(
        (x_off, y_off),
        (width, height),
        (width, height),
        &mut grid,
        None,
    )
    .map_err(|e| format!("Failed to read raster data: {}", e))?;

    // Edits are applied in the order provided (layer order).
    for edit in edits {
        if !edit.enabled {
            continue;
        }

        // Skip if edit doesn't overlap region
        if !edit.native_bounds.intersects(region_bounds) {
            continue;
        }

        match &edit.kind {
            CompiledEditKind::Region {
                polygon,
                mode,
                elevation,
                blend_distance: _,
            } => {
                // Apply Region edit
                for py in 0..height {
                    for px in 0..width {
                        // Convert pixel to native CRS coordinates
                        let native_x = geo_transform.origin_x
                            + (x_off as f64 + px as f64) * geo_transform.pixel_width;
                        let native_y = geo_transform.origin_y
                            + (y_off as f64 + py as f64) * geo_transform.pixel_height;
                        let point = (native_x, native_y);

                        if point_in_polygon(point, polygon) {
                            let idx = py * width + px;
                            match mode {
                                RegionMode::Absolute => grid[idx] = *elevation as f32,
                                RegionMode::Relative => grid[idx] += *elevation as f32,
                            }
                        }
                    }
                }
            }
            CompiledEditKind::Berm {
                line,
                top_width,
                left_slope: _,
                right_slope: _,
                elevations,
            } => {
                // Apply Berm edit
                let buffer = *top_width / 2.0;
                let target_elev = *elevations.first().unwrap_or(&0.0) as f32;

                for py in 0..height {
                    for px in 0..width {
                        // Convert pixel to native CRS coordinates
                        let native_x = geo_transform.origin_x
                            + (x_off as f64 + px as f64) * geo_transform.pixel_width;
                        let native_y = geo_transform.origin_y
                            + (y_off as f64 + py as f64) * geo_transform.pixel_height;
                        let point = (native_x, native_y);

                        let dist = point_to_polyline_distance(point, line);
                        if dist <= buffer {
                            let idx = py * width + px;
                            grid[idx] = target_elev;
                        }
                    }
                }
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
                apply_channel_to_tile(&mut grid, width, height, &geo_transform, &spec, None)?;
            }
        }
    }

    Ok(grid)
}

#[cfg(test)]
mod tests {
    // patch_cog_region requires integration testing with real COG files and GDAL.
    // Unit tests are not practical here due to the following dependencies:
    // 1. GDAL Dataset (requires real GeoTIFF files)
    // 2. Raster I/O operations
    // 3. CompiledEdit structures with real geometry
    //
    // Integration test requirements:
    //
    // 1. Test fixtures needed:
    //    - tests/fixtures/test_100x100_utm.cog.tif
    //      * 100x100 pixel COG
    //      * UTM projection (e.g., EPSG:32610)
    //      * Known geotransform and elevation values
    //      * Resolution: 1m
    //
    // 2. Test cases to implement:
    //    a) Region edit (Absolute mode):
    //       - Create polygon covering pixels [25-75, 25-75]
    //       - Set elevation to 500.0
    //       - Verify affected pixels changed to 500.0
    //       - Verify unaffected pixels unchanged
    //
    //    b) Region edit (Relative mode):
    //       - Create polygon covering known area
    //       - Apply +10.0 relative elevation
    //       - Verify pixels increased by 10.0
    //
    //    c) Berm edit:
    //       - Create polyline across raster
    //       - Set top_width and elevation
    //       - Verify pixels within buffer distance set to berm elevation
    //
    //    d) Multiple overlapping edits:
    //       - Apply several edits with different timestamps
    //       - Verify later edits override earlier ones
    //       - Verify deterministic ordering (created_at, then id)
    //
    //    e) Bounds optimization:
    //       - Apply edit outside region_bounds
    //       - Verify edit is skipped (performance check)
    //
    //    f) Edge cases:
    //       - Empty edits list
    //       - All edits disabled
    //       - Region bounds outside raster
    //
    // Example integration test structure:
    // ```
    // #[test]
    // #[ignore]
    // fn test_patch_cog_region_absolute_mode() {
    //     let cog_path = "tests/fixtures/test_100x100_utm.cog.tif";
    //     let region_bounds = NativeBounds::new(500025.0, 5000025.0, 500075.0, 5000075.0);
    //
    //     let polygon = vec![
    //         (500025.0, 5000025.0),
    //         (500075.0, 5000025.0),
    //         (500075.0, 5000075.0),
    //         (500025.0, 5000075.0),
    //     ];
    //
    //     let edit = CompiledEdit {
    //         id: 1,
    //         enabled: true,
    //         created_at: 1000,
    //         native_bounds: region_bounds,
    //         kind: CompiledEditKind::Region {
    //             polygon,
    //             mode: RegionMode::Absolute,
    //             elevation: 500.0,
    //             blend_distance: 0.0,
    //         },
    //     };
    //
    //     let result = patch_cog_region(cog_path, &region_bounds, vec![&edit]).unwrap();
    //
    //     // Verify all pixels in result are 500.0
    //     assert_eq!(result.len(), 50 * 50);
    //     for &elev in &result {
    //         assert!((elev - 500.0).abs() < 0.01);
    //     }
    // }
    // ```
    //
    // Note: These tests should be in src-tauri/tests/ directory for proper integration testing
}
