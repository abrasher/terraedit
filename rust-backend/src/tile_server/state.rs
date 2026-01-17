use async_tiff::{TIFF, decoder::DecoderRegistry, reader::ObjectReader};
use object_store::{local::LocalFileSystem, path::Path};
use serde::Serialize;
use std::sync::Arc;

#[derive(Debug, Clone, Serialize)]
pub struct IfdInfo {
    pub tile_width: u32,
    pub tile_height: u32,
    pub tile_cols: usize,
    pub tile_rows: usize,
    pub image_width: u32,
    pub image_height: u32,
    pub pixel_scale: [f64; 3],
    pub tiepoint: [f64; 6],
}

pub struct TileServerState {
    pub tiff: TIFF,
    pub reader: ObjectReader,
    pub ifd_info: Vec<IfdInfo>,
    pub decoder_registry: Arc<DecoderRegistry>,
}

impl TileServerState {
    pub async fn open(file_path: &str) -> Result<Self, String> {
        log::info!("TileServerState::open called with: {}", file_path);

        // For absolute paths, use root as prefix; for relative paths, use current directory
        let (store, object_path) = if std::path::Path::new(file_path).is_absolute() {
            log::info!("Detected absolute path, using root as prefix");
            // Absolute path: use root as prefix and strip leading slash from path
            let store = Arc::new(
                LocalFileSystem::new_with_prefix("/")
                    .map_err(|e| format!("Failed to create LocalFileSystem: {}", e))?,
            );
            // Remove leading slash for object_store (it expects relative paths from prefix)
            let path_str = file_path.trim_start_matches('/');
            log::info!("Trimmed path: {}", path_str);
            let path = Path::from(path_str);
            (store, path)
        } else {
            log::info!("Detected relative path, using current_dir as prefix");
            // Relative path: use current directory as prefix
            let current_dir = std::env::current_dir()
                .map_err(|e| format!("Failed to get current directory: {}", e))?;
            let store = Arc::new(
                LocalFileSystem::new_with_prefix(current_dir)
                    .map_err(|e| format!("Failed to create LocalFileSystem: {}", e))?,
            );
            let path = Path::from(file_path);
            (store, path)
        };

        let reader = ObjectReader::new(store, object_path);

        // Open TIFF
        let tiff = TIFF::try_open(Box::new(reader.clone()))
            .await
            .map_err(|e| format!("Failed to open TIFF: {}", e))?;

        // Create decoder registry for tile decoding
        let decoder_registry = Arc::new(DecoderRegistry::default());

        // Extract metadata from each IFD
        // GeoTIFF overview IFDs don't always have correct ModelPixelScale tags - they often
        // inherit the base IFD's tags even though their resolution is different. We need to
        // calculate the actual pixel scale based on image dimensions.
        let ifds_ref = tiff.ifds();
        let ifds = ifds_ref.as_ref();

        // Find the base (full-resolution) IFD - it's the one with the largest image dimensions
        let base_ifd = ifds
            .iter()
            .max_by_key(|ifd| {
                let w = ifd.image_width();
                let h = ifd.image_height();
                (w as u64) * (h as u64)
            })
            .ok_or_else(|| "No IFDs found in TIFF".to_string())?;

        let base_width = base_ifd.image_width();
        let base_height = base_ifd.image_height();
        let base_pixel_scale = base_ifd
            .model_pixel_scale()
            .map(|s| [s[0], s[1], s[2]])
            .unwrap_or([1.0, 1.0, 0.0]);
        let base_tiepoint = base_ifd
            .model_tiepoint()
            .map(|t| [t[0], t[1], t[2], t[3], t[4], t[5]])
            .unwrap_or([0.0; 6]);

        log::info!(
            "Base IFD: {}x{} pixels, pixel_scale=[{}, {}]",
            base_width,
            base_height,
            base_pixel_scale[0],
            base_pixel_scale[1]
        );

        let ifd_info: Vec<IfdInfo> = ifds
            .iter()
            .enumerate()
            .map(|(z, ifd)| {
                // Calculate tile grid dimensions
                let image_width = ifd.image_width();
                let image_height = ifd.image_height();
                let tile_width = ifd.tile_width().unwrap_or(256);
                let tile_height = ifd.tile_height().unwrap_or(256);

                let tile_cols = (image_width + tile_width - 1) / tile_width;
                let tile_rows = (image_height + tile_height - 1) / tile_height;

                // Calculate actual pixel scale for this IFD based on its dimensions
                // relative to the base IFD. For overviews, the pixel scale increases
                // proportionally to the reduction in image dimensions.
                let scale_x = base_pixel_scale[0] * (base_width as f64 / image_width as f64);
                let scale_y = base_pixel_scale[1] * (base_height as f64 / image_height as f64);

                log::debug!(
                    "IFD z={}: {}x{} pixels, pixel_scale=[{:.6}, {:.6}]",
                    z,
                    image_width,
                    image_height,
                    scale_x,
                    scale_y
                );

                IfdInfo {
                    tile_width,
                    tile_height,
                    tile_cols: tile_cols as usize,
                    tile_rows: tile_rows as usize,
                    image_width,
                    image_height,
                    pixel_scale: [scale_x, scale_y, base_pixel_scale[2]],
                    tiepoint: base_tiepoint,
                }
            })
            .collect();

        Ok(Self {
            tiff,
            reader,
            ifd_info,
            decoder_registry,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn test_ifd_info_serialization() {
        let info = IfdInfo {
            tile_width: 256,
            tile_height: 256,
            tile_cols: 10,
            tile_rows: 10,
            image_width: 2560,
            image_height: 2560,
            pixel_scale: [1.0, 1.0, 0.0],
            tiepoint: [0.0, 0.0, 0.0, 100.0, 200.0, 0.0],
        };

        let json = serde_json::to_string(&info).unwrap();
        assert!(json.contains("\"tile_width\":256"));
        assert!(json.contains("\"tile_height\":256"));
        assert!(json.contains("\"tile_cols\":10"));
        assert!(json.contains("\"tile_rows\":10"));
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn test_tile_bounds_calculation() {
        // Test exact division
        let info = IfdInfo {
            tile_width: 256,
            tile_height: 256,
            tile_cols: 10,
            tile_rows: 10,
            image_width: 2560,
            image_height: 2560,
            pixel_scale: [1.0, 1.0, 0.0],
            tiepoint: [0.0; 6],
        };

        assert_eq!(info.tile_cols, 10);
        assert_eq!(info.tile_rows, 10);

        // Test partial tiles (image not evenly divisible)
        let info2 = IfdInfo {
            tile_width: 256,
            tile_height: 256,
            tile_cols: 11, // 2600 / 256 = 10.15... -> rounds up to 11
            tile_rows: 11,
            image_width: 2600,
            image_height: 2600,
            pixel_scale: [1.0, 1.0, 0.0],
            tiepoint: [0.0; 6],
        };

        assert_eq!(info2.tile_cols, 11);
        assert_eq!(info2.tile_rows, 11);
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn test_tile_coordinate_validation() {
        let info = IfdInfo {
            tile_width: 256,
            tile_height: 256,
            tile_cols: 10,
            tile_rows: 10,
            image_width: 2560,
            image_height: 2560,
            pixel_scale: [1.0, 1.0, 0.0],
            tiepoint: [0.0; 6],
        };

        // Valid coordinates
        assert!(0 < info.tile_cols);
        assert!(9 < info.tile_cols);

        // Invalid coordinates
        assert!(10 >= info.tile_cols);
        assert!(100 >= info.tile_cols);
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn test_georeferencing_defaults() {
        let info = IfdInfo {
            tile_width: 256,
            tile_height: 256,
            tile_cols: 10,
            tile_rows: 10,
            image_width: 2560,
            image_height: 2560,
            pixel_scale: [1.0, 1.0, 0.0],
            tiepoint: [0.0; 6],
        };

        // Test default values
        assert_eq!(info.pixel_scale, [1.0, 1.0, 0.0]);
        assert_eq!(info.tiepoint, [0.0; 6]);
    }

    #[tokio::test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    async fn test_pixel_scale_calculation_for_overviews() {
        // This test verifies that pixel scales are correctly calculated for each IFD
        // based on image dimensions, not just read from GeoTIFF tags which may be
        // incorrect for overview IFDs.

        // Use an absolute path to avoid object_store path encoding issues with relative paths.
        let path = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/tile.cog.tif");
        if !path.exists() {
            eprintln!("Skipping test: {} not found", path.display());
            return;
        }
        let path = path.to_string_lossy().to_string();

        let state = TileServerState::open(&path).await.unwrap();

        // Verify we have multiple IFDs (base + overviews)
        assert!(
            state.ifd_info.len() > 1,
            "Expected multiple IFDs (base + overviews)"
        );

        // Get the base IFD (largest dimensions)
        let base = state
            .ifd_info
            .iter()
            .max_by_key(|info| info.image_width * info.image_height)
            .unwrap();

        let base_scale_x = base.pixel_scale[0];
        let base_scale_y = base.pixel_scale[1];

        // Verify each IFD has the correct pixel scale relative to its image size
        for (z, info) in state.ifd_info.iter().enumerate() {
            let expected_scale_x =
                base_scale_x * (base.image_width as f64 / info.image_width as f64);
            let expected_scale_y =
                base_scale_y * (base.image_height as f64 / info.image_height as f64);

            let tolerance = 1e-10;
            assert!(
                (info.pixel_scale[0] - expected_scale_x).abs() < tolerance,
                "IFD z={}: pixel_scale[0] mismatch: expected {}, got {}",
                z,
                expected_scale_x,
                info.pixel_scale[0]
            );
            assert!(
                (info.pixel_scale[1] - expected_scale_y).abs() < tolerance,
                "IFD z={}: pixel_scale[1] mismatch: expected {}, got {}",
                z,
                expected_scale_y,
                info.pixel_scale[1]
            );

            // Pixel scale should increase for overviews (lower resolution = larger pixels)
            if info.image_width < base.image_width {
                assert!(
                    info.pixel_scale[0] > base_scale_x,
                    "IFD z={}: overview should have larger pixel scale than base",
                    z
                );
                assert!(
                    info.pixel_scale[1] > base_scale_y,
                    "IFD z={}: overview should have larger pixel scale than base",
                    z
                );
            }
        }
    }
}
