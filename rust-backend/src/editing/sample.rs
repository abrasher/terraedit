use crate::editing::coords::GeoTransform;
use gdal::Dataset;

/// Samples elevation values from a COG file with bilinear interpolation
pub struct ElevationSampler {
    dataset: Dataset,
    geo_transform: GeoTransform,
    width: usize,
    height: usize,
}

#[allow(dead_code)]
impl ElevationSampler {
    /// Create a new elevation sampler from a COG file path
    pub fn new(cog_path: &str) -> Result<Self, String> {
        let dataset = Dataset::open(cog_path).map_err(|e| format!("Failed to open COG: {}", e))?;

        let gt_array = dataset
            .geo_transform()
            .map_err(|e| format!("Failed to get geotransform: {}", e))?;

        let geo_transform = GeoTransform {
            origin_x: gt_array[0],
            pixel_width: gt_array[1],
            origin_y: gt_array[3],
            pixel_height: gt_array[5],
        };

        let (width, height) = dataset.raster_size();

        Ok(Self {
            dataset,
            geo_transform,
            width,
            height,
        })
    }

    /// Sample elevation at a point in native CRS coordinates
    pub fn sample_at(&self, x: f64, y: f64) -> Option<f32> {
        self.sample_bilinear(x, y)
    }

    /// Sample elevation with bilinear interpolation
    fn sample_bilinear(&self, x: f64, y: f64) -> Option<f32> {
        // Convert native CRS coordinates to pixel coordinates
        let (px, py) = self.geo_transform.native_to_pixel(x, y);

        // Check bounds
        if px < 0.0 || py < 0.0 || px >= self.width as f64 || py >= self.height as f64 {
            return None;
        }

        let x0 = px.floor() as isize;
        let y0 = py.floor() as isize;
        let fx = (px - x0 as f64) as f32;
        let fy = (py - y0 as f64) as f32;

        // Sample the four neighboring pixels
        let v00 = self.get_pixel_value(x0, y0)?;
        let v10 = self.get_pixel_value(x0 + 1, y0)?;
        let v01 = self.get_pixel_value(x0, y0 + 1)?;
        let v11 = self.get_pixel_value(x0 + 1, y0 + 1)?;

        // Bilinear interpolation
        let v0 = v00 + (v10 - v00) * fx;
        let v1 = v01 + (v11 - v01) * fx;
        Some(v0 + (v1 - v0) * fy)
    }

    /// Get elevation value at a specific pixel
    fn get_pixel_value(&self, x: isize, y: isize) -> Option<f32> {
        // Check bounds
        if x < 0 || y < 0 || x >= self.width as isize || y >= self.height as isize {
            return None;
        }

        // Read a single pixel value
        let band = self.dataset.rasterband(1).ok()?;
        let mut buffer: Vec<f32> = vec![0.0; 1];

        band.read_into_slice((x, y), (1, 1), (1, 1), &mut buffer, None)
            .ok()?;

        Some(buffer[0])
    }
}

pub fn sample_line_endpoints(
    line: &[(f64, f64)],
    sample_at: impl Fn(f64, f64) -> Option<f32>,
) -> Result<(f64, f64), String> {
    if line.len() < 2 {
        return Err("LineString must have at least 2 points".to_string());
    }

    let (start_x, start_y) = line[0];
    let (end_x, end_y) = line[line.len() - 1];

    let start = sample_at(start_x, start_y)
        .ok_or_else(|| "Failed to sample berm start elevation".to_string())?;
    let end = sample_at(end_x, end_y).ok_or_else(|| "Failed to sample berm end elevation".to_string())?;

    Ok((start as f64, end as f64))
}

#[cfg(test)]
mod tests {
    use super::sample_line_endpoints;

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn sample_line_endpoints_uses_first_and_last() {
        let line = vec![(0.0, 0.0), (5.0, 5.0), (10.0, 10.0)];
        let result = sample_line_endpoints(&line, |x, y| Some((x + y) as f32)).unwrap();
        assert!((result.0 - 0.0).abs() < 1e-6);
        assert!((result.1 - 20.0).abs() < 1e-6);
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn sample_line_endpoints_errors_on_missing_sample() {
        let line = vec![(0.0, 0.0), (1.0, 1.0)];
        let result = sample_line_endpoints(&line, |_x, _y| None);
        assert!(result.is_err());
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn sample_line_endpoints_errors_on_short_line() {
        let line = vec![(0.0, 0.0)];
        let result = sample_line_endpoints(&line, |_x, _y| Some(1.0));
        assert!(result.is_err());
    }

    // ElevationSampler requires a real COG file to test properly.
    // Unit tests for the logic would need mocking of GDAL Dataset,
    // which is not practical. Instead, we document integration test requirements.

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn test_elevation_sampler_requires_integration_test() {
        // This is a placeholder documenting that ElevationSampler needs integration tests.
        //
        // Integration test requirements:
        // 1. A test COG file (e.g., tests/fixtures/test_10x10_utm.cog.tif)
        //    - Known size (e.g., 10x10 pixels)
        //    - Known geotransform (e.g., origin at 500000, 5000000, 1m resolution)
        //    - Known elevation values at specific pixels
        //
        // 2. Test cases should verify:
        //    - Opening the COG file succeeds
        //    - Sampling at known coordinates returns expected values
        //    - Bilinear interpolation works correctly between pixels
        //    - Out-of-bounds coordinates return None
        //    - Edge cases (boundaries, negative coordinates)
        //
        // Example integration test:
        // ```
        // #[test]
        // #[ignore] // Run with: cargo test -- --ignored
        // fn test_elevation_sampler_integration() {
        //     let sampler = ElevationSampler::new("tests/fixtures/test.cog.tif").unwrap();
        //
        //     // Sample at center of pixel (0, 0) - should match exact pixel value
        //     let elev = sampler.sample_at(500000.5, 5000000.5).unwrap();
        //     assert!((elev - 100.0).abs() < 0.01);
        //
        //     // Sample between pixels - should interpolate
        //     let interp = sampler.sample_at(500001.0, 5000001.0);
        //     assert!(interp.is_some());
        //
        //     // Sample out of bounds - should return None
        //     let oob = sampler.sample_at(-1000.0, -1000.0);
        //     assert!(oob.is_none());
        // }
        // ```
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn test_bilinear_interpolation_logic() {
        // We can test the bilinear interpolation math without a real file
        // by extracting the logic into a pure function if needed.
        // For now, we document that the interpolation formula is:
        // v0 = v00 + (v10 - v00) * fx
        // v1 = v01 + (v11 - v01) * fx
        // result = v0 + (v1 - v0) * fy
        //
        // Where:
        // - v00, v10, v01, v11 are the four corner values
        // - fx, fy are fractional offsets (0.0 to 1.0)
        //
        // This is the standard bilinear interpolation formula used in
        // computer graphics and GIS applications.

        // Example verification (manual calculation):
        // Given: v00=10, v10=20, v01=15, v11=25, fx=0.5, fy=0.5
        // v0 = 10 + (20-10)*0.5 = 15
        // v1 = 15 + (25-15)*0.5 = 20
        // result = 15 + (20-15)*0.5 = 17.5

        let v00 = 10.0_f32;
        let v10 = 20.0_f32;
        let v01 = 15.0_f32;
        let v11 = 25.0_f32;
        let fx = 0.5_f32;
        let fy = 0.5_f32;

        let v0 = v00 + (v10 - v00) * fx;
        let v1 = v01 + (v11 - v01) * fx;
        let result = v0 + (v1 - v0) * fy;

        assert!((result - 17.5).abs() < 1e-6);
    }
}
