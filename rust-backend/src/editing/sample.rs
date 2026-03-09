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

    /// Returns pixel size in native CRS units.
    pub fn pixel_size(&self) -> (f64, f64) {
        (
            self.geo_transform.pixel_width,
            self.geo_transform.pixel_height,
        )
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
    let end =
        sample_at(end_x, end_y).ok_or_else(|| "Failed to sample berm end elevation".to_string())?;

    Ok((start as f64, end as f64))
}

#[cfg(test)]
mod tests {
    use super::sample_line_endpoints;

    #[test]
    fn sample_line_endpoints_uses_first_and_last() {
        let line = vec![(0.0, 0.0), (5.0, 5.0), (10.0, 10.0)];
        let result = sample_line_endpoints(&line, |x, y| Some((x + y) as f32)).unwrap();
        assert!((result.0 - 0.0).abs() < 1e-6);
        assert!((result.1 - 20.0).abs() < 1e-6);
    }

    #[test]
    fn sample_line_endpoints_errors_on_missing_sample() {
        let line = vec![(0.0, 0.0), (1.0, 1.0)];
        let result = sample_line_endpoints(&line, |_x, _y| None);
        assert!(result.is_err());
    }

    #[test]
    fn sample_line_endpoints_errors_on_short_line() {
        let line = vec![(0.0, 0.0)];
        let result = sample_line_endpoints(&line, |_x, _y| Some(1.0));
        assert!(result.is_err());
    }

    // ElevationSampler requires a real COG file to test properly.
    // Unit tests for the logic would need mocking of GDAL Dataset,
    // which is not practical. Instead, we document integration test requirements.
}
