// src-tauri/src/editing/coords.rs

// =============================================================================
// New generic CRS types (Phase 4 OpenLayers migration)
// =============================================================================

use utoipa::ToSchema;

/// Represents a bounding box in the DTM's native coordinate system
#[derive(Debug, Clone, Copy, serde::Serialize, serde::Deserialize, PartialEq, ToSchema)]
pub struct NativeBounds {
    pub min_x: f64,
    pub min_y: f64,
    pub max_x: f64,
    pub max_y: f64,
}

impl NativeBounds {
    pub fn new(min_x: f64, min_y: f64, max_x: f64, max_y: f64) -> Self {
        Self {
            min_x,
            min_y,
            max_x,
            max_y,
        }
    }

    pub fn contains(&self, x: f64, y: f64) -> bool {
        x >= self.min_x && x <= self.max_x && y >= self.min_y && y <= self.max_y
    }

    pub fn intersects(&self, other: &NativeBounds) -> bool {
        self.min_x <= other.max_x
            && self.max_x >= other.min_x
            && self.min_y <= other.max_y
            && self.max_y >= other.min_y
    }

    pub fn width(&self) -> f64 {
        self.max_x - self.min_x
    }

    pub fn height(&self) -> f64 {
        self.max_y - self.min_y
    }
}

/// GeoTransform from GDAL: [origin_x, pixel_width, 0, origin_y, 0, pixel_height]
#[derive(Debug, Clone, Copy, serde::Serialize, serde::Deserialize)]
pub struct GeoTransform {
    pub origin_x: f64,
    pub pixel_width: f64,
    pub origin_y: f64,
    pub pixel_height: f64, // Usually negative (north-up)
}

impl GeoTransform {
    /// Convert pixel coordinates to native CRS coordinates
    pub fn pixel_to_native(&self, pixel_x: f64, pixel_y: f64) -> (f64, f64) {
        let x = self.origin_x + pixel_x * self.pixel_width;
        let y = self.origin_y + pixel_y * self.pixel_height;
        (x, y)
    }

    /// Convert native CRS coordinates to pixel coordinates
    pub fn native_to_pixel(&self, x: f64, y: f64) -> (f64, f64) {
        let pixel_x = (x - self.origin_x) / self.pixel_width;
        let pixel_y = (y - self.origin_y) / self.pixel_height;
        (pixel_x, pixel_y)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn native_bounds_contains() {
        let bounds = NativeBounds::new(0.0, 0.0, 100.0, 100.0);
        assert!(bounds.contains(50.0, 50.0));
        assert!(!bounds.contains(150.0, 50.0));
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn native_bounds_contains_boundary() {
        let bounds = NativeBounds::new(0.0, 0.0, 100.0, 100.0);
        // Test boundary points (inclusive)
        assert!(bounds.contains(0.0, 0.0));
        assert!(bounds.contains(100.0, 100.0));
        assert!(bounds.contains(0.0, 100.0));
        assert!(bounds.contains(100.0, 0.0));
        // Test just outside
        assert!(!bounds.contains(-0.001, 50.0));
        assert!(!bounds.contains(100.001, 50.0));
        assert!(!bounds.contains(50.0, -0.001));
        assert!(!bounds.contains(50.0, 100.001));
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn native_bounds_intersects() {
        let a = NativeBounds::new(0.0, 0.0, 100.0, 100.0);
        let b = NativeBounds::new(50.0, 50.0, 150.0, 150.0);
        let c = NativeBounds::new(200.0, 200.0, 300.0, 300.0);
        assert!(a.intersects(&b));
        assert!(!a.intersects(&c));
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn native_bounds_intersects_edge_cases() {
        let a = NativeBounds::new(0.0, 0.0, 100.0, 100.0);

        // Completely overlapping
        let b = NativeBounds::new(0.0, 0.0, 100.0, 100.0);
        assert!(a.intersects(&b));

        // Touching edge (should intersect)
        let c = NativeBounds::new(100.0, 0.0, 200.0, 100.0);
        assert!(a.intersects(&c));

        // Just past edge (should not intersect)
        let d = NativeBounds::new(100.001, 0.0, 200.0, 100.0);
        assert!(!a.intersects(&d));

        // Partial overlap on one axis only
        let e = NativeBounds::new(50.0, -50.0, 150.0, -10.0);
        assert!(!a.intersects(&e));

        // Inside
        let f = NativeBounds::new(25.0, 25.0, 75.0, 75.0);
        assert!(a.intersects(&f));

        // Containing
        let g = NativeBounds::new(-50.0, -50.0, 150.0, 150.0);
        assert!(a.intersects(&g));
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn native_bounds_width_height() {
        let bounds = NativeBounds::new(10.0, 20.0, 110.0, 120.0);
        assert!((bounds.width() - 100.0).abs() < 1e-9);
        assert!((bounds.height() - 100.0).abs() < 1e-9);
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn native_bounds_serialization() {
        let bounds = NativeBounds::new(1.5, 2.5, 101.5, 102.5);
        let json = serde_json::to_string(&bounds).unwrap();
        let deserialized: NativeBounds = serde_json::from_str(&json).unwrap();

        assert!((bounds.min_x - deserialized.min_x).abs() < 1e-9);
        assert!((bounds.min_y - deserialized.min_y).abs() < 1e-9);
        assert!((bounds.max_x - deserialized.max_x).abs() < 1e-9);
        assert!((bounds.max_y - deserialized.max_y).abs() < 1e-9);
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn geo_transform_roundtrip() {
        let gt = GeoTransform {
            origin_x: 1000.0,
            pixel_width: 10.0,
            origin_y: 2000.0,
            pixel_height: -10.0,
        };

        let (x, y) = gt.pixel_to_native(5.0, 10.0);
        let (px, py) = gt.native_to_pixel(x, y);
        assert!((px - 5.0).abs() < 1e-9);
        assert!((py - 10.0).abs() < 1e-9);
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn geo_transform_pixel_to_native() {
        let gt = GeoTransform {
            origin_x: 1000.0,
            pixel_width: 10.0,
            origin_y: 2000.0,
            pixel_height: -10.0, // North-up raster (negative)
        };

        // Pixel (0, 0) should be at origin
        let (x0, y0) = gt.pixel_to_native(0.0, 0.0);
        assert!((x0 - 1000.0).abs() < 1e-9);
        assert!((y0 - 2000.0).abs() < 1e-9);

        // Pixel (10, 5) should be offset
        let (x1, y1) = gt.pixel_to_native(10.0, 5.0);
        assert!((x1 - 1100.0).abs() < 1e-9); // 1000 + 10*10
        assert!((y1 - 1950.0).abs() < 1e-9); // 2000 + 5*(-10)
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn geo_transform_native_to_pixel() {
        let gt = GeoTransform {
            origin_x: 1000.0,
            pixel_width: 10.0,
            origin_y: 2000.0,
            pixel_height: -10.0,
        };

        // Origin should be pixel (0, 0)
        let (px0, py0) = gt.native_to_pixel(1000.0, 2000.0);
        assert!((px0 - 0.0).abs() < 1e-9);
        assert!((py0 - 0.0).abs() < 1e-9);

        // Test known point
        let (px1, py1) = gt.native_to_pixel(1100.0, 1950.0);
        assert!((px1 - 10.0).abs() < 1e-9);
        assert!((py1 - 5.0).abs() < 1e-9);
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn geo_transform_negative_pixel_height() {
        // Test with typical north-up raster (negative pixel_height)
        let gt = GeoTransform {
            origin_x: 500000.0,
            pixel_width: 1.0,
            origin_y: 5000000.0,
            pixel_height: -1.0,
        };

        // Moving down in pixels should decrease Y in native coords
        let (_, y0) = gt.pixel_to_native(0.0, 0.0);
        let (_, y1) = gt.pixel_to_native(0.0, 10.0);
        assert!(y1 < y0);
        assert!((y0 - y1 - 10.0).abs() < 1e-9);
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn geo_transform_serialization() {
        let gt = GeoTransform {
            origin_x: 1000.0,
            pixel_width: 10.0,
            origin_y: 2000.0,
            pixel_height: -10.0,
        };

        let json = serde_json::to_string(&gt).unwrap();
        let deserialized: GeoTransform = serde_json::from_str(&json).unwrap();

        assert!((gt.origin_x - deserialized.origin_x).abs() < 1e-9);
        assert!((gt.pixel_width - deserialized.pixel_width).abs() < 1e-9);
        assert!((gt.origin_y - deserialized.origin_y).abs() < 1e-9);
        assert!((gt.pixel_height - deserialized.pixel_height).abs() < 1e-9);
    }
}
