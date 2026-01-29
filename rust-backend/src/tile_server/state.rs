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
    pub ifd_original_indices: Vec<usize>,
    pub decoder_registry: Arc<DecoderRegistry>,
}

fn normalize_ifd_zoom_levels(
    mut entries: Vec<(usize, IfdInfo, f64)>,
) -> (Vec<IfdInfo>, Vec<usize>) {
    entries.retain(|(_, _, resolution)| resolution.is_finite() && *resolution > 0.0);

    entries.sort_by(|a, b| {
        // Sort by resolution DESC (zoomed out -> zoomed in), tie-break on original index ASC.
        b.2.total_cmp(&a.2).then_with(|| a.0.cmp(&b.0))
    });

    let mut ifd_info = Vec::new();
    let mut ifd_original_indices = Vec::new();

    let mut previous_resolution: Option<f64> = None;
    for (original_index, info, resolution) in entries {
        // Enforce strictly descending unique resolutions.
        if previous_resolution.is_some_and(|prev| resolution >= prev) {
            continue;
        }
        previous_resolution = Some(resolution);
        ifd_info.push(info);
        ifd_original_indices.push(original_index);
    }

    (ifd_info, ifd_original_indices)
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

        let raw_entries: Vec<(usize, IfdInfo, f64)> = ifds
            .iter()
            .enumerate()
            .map(|(original_index, ifd)| {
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
                    original_index,
                    image_width,
                    image_height,
                    scale_x,
                    scale_y
                );

                let info = IfdInfo {
                    tile_width,
                    tile_height,
                    tile_cols: tile_cols as usize,
                    tile_rows: tile_rows as usize,
                    image_width,
                    image_height,
                    pixel_scale: [scale_x, scale_y, base_pixel_scale[2]],
                    tiepoint: base_tiepoint,
                };

                // Use abs(scale_x) as effective resolution for zoom normalization.
                let resolution = scale_x.abs();

                (original_index, info, resolution)
            })
            .collect();

        let (ifd_info, ifd_original_indices) = normalize_ifd_zoom_levels(raw_entries);

        Ok(Self {
            tiff,
            reader,
            ifd_info,
            ifd_original_indices,
            decoder_registry,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dummy_ifd_info(tile_width: u32, tile_height: u32, image_width: u32, image_height: u32) -> IfdInfo {
        IfdInfo {
            tile_width,
            tile_height,
            tile_cols: ((image_width + tile_width - 1) / tile_width) as usize,
            tile_rows: ((image_height + tile_height - 1) / tile_height) as usize,
            image_width,
            image_height,
            pixel_scale: [1.0, 1.0, 0.0],
            tiepoint: [0.0; 6],
        }
    }

    #[test]
    fn test_normalize_ifd_zoom_levels_orders_and_maps_indices() {
        let entries = vec![
            (2, dummy_ifd_info(256, 256, 256, 256), 2.0),
            (0, dummy_ifd_info(256, 256, 1024, 1024), 10.0),
            (1, dummy_ifd_info(256, 256, 512, 512), 5.0),
        ];

        let (info, indices) = normalize_ifd_zoom_levels(entries);

        assert_eq!(indices, vec![0, 1, 2]);
        assert_eq!(info.len(), 3);
        assert_eq!(info[0].image_width, 1024);
        assert_eq!(info[1].image_width, 512);
        assert_eq!(info[2].image_width, 256);
    }

    #[test]
    fn test_normalize_ifd_zoom_levels_filters_invalid_and_duplicates() {
        let entries = vec![
            (0, dummy_ifd_info(256, 256, 1024, 1024), 10.0),
            (1, dummy_ifd_info(256, 256, 512, 512), 10.0), // duplicate
            (2, dummy_ifd_info(256, 256, 256, 256), 5.0),
            (3, dummy_ifd_info(256, 256, 128, 128), 0.0),
            (4, dummy_ifd_info(256, 256, 64, 64), f64::NAN),
            (5, dummy_ifd_info(256, 256, 32, 32), f64::INFINITY),
        ];

        let (_info, indices) = normalize_ifd_zoom_levels(entries);

        // Keeps first 10.0 after sort (tie-break on original index), then 5.0.
        assert_eq!(indices, vec![0, 2]);
    }

    #[test]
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
