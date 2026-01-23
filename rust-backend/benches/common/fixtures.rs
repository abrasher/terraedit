//! Fixtures and helper types for benchmark setup.

use async_tiff::{decoder::DecoderRegistry, reader::ObjectReader, TIFF};
use object_store::{local::LocalFileSystem, path::Path};
use rust_backend::editing::coords::{GeoTransform, NativeBounds};
use rust_backend::editing::model::CompiledEdit;
use rust_backend::editing::tile_patch::apply_edits_to_tile;
use std::path::PathBuf;
use std::sync::Arc;
use tokio::runtime::Runtime;

/// Returns the repository root directory.
pub fn repo_root() -> PathBuf {
    // CARGO_MANIFEST_DIR is rust-backend/, so go up one level
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("Failed to get repo root")
        .to_path_buf()
}

/// Returns the path to the COG fixture file.
pub fn cog_fixture_path() -> PathBuf {
    repo_root().join("test-fixtures/sample-project/tile.cog.tif")
}

/// Panics with a helpful message if the COG fixture doesn't exist.
pub fn assert_cog_exists() {
    let path = cog_fixture_path();
    if !path.exists() {
        panic!(
            "COG fixture not found at: {}\n\
             Run the test fixture creation script or ensure the file exists.",
            path.display()
        );
    }
}

/// Hardcoded nodata value matching the tile server.
pub const NODATA_VALUE: f32 = -9999.0;

/// IFD info matching the tile server state structure.
#[derive(Debug, Clone)]
pub struct BenchIfdInfo {
    pub tile_width: u32,
    pub tile_height: u32,
    pub tile_cols: usize,
    pub tile_rows: usize,
    #[allow(dead_code)]
    pub image_width: u32,
    #[allow(dead_code)]
    pub image_height: u32,
    pub pixel_scale: [f64; 3],
    pub tiepoint: [f64; 6],
}

/// State wrapper for benchmark tile operations.
pub struct BenchTileServerState {
    pub tiff: TIFF,
    pub reader: ObjectReader,
    pub ifd_info: Vec<BenchIfdInfo>,
    pub decoder_registry: Arc<DecoderRegistry>,
    runtime: Runtime,
}

impl BenchTileServerState {
    /// Opens the COG fixture file. Blocks on async operations.
    pub fn open(cog_path: &std::path::Path) -> Result<Self, String> {
        let runtime = Runtime::new().map_err(|e| format!("Failed to create runtime: {}", e))?;

        let (tiff, reader, ifd_info, decoder_registry) = runtime.block_on(async {
            let path_str = cog_path.to_string_lossy();

            // Use absolute path handling like the actual tile server
            let (store, object_path) = if cog_path.is_absolute() {
                let store = Arc::new(
                    LocalFileSystem::new_with_prefix("/")
                        .map_err(|e| format!("Failed to create LocalFileSystem: {}", e))?,
                );
                let trimmed = path_str.trim_start_matches('/');
                let path = Path::from(trimmed);
                (store, path)
            } else {
                let current_dir = std::env::current_dir()
                    .map_err(|e| format!("Failed to get current directory: {}", e))?;
                let store = Arc::new(
                    LocalFileSystem::new_with_prefix(current_dir)
                        .map_err(|e| format!("Failed to create LocalFileSystem: {}", e))?,
                );
                let path = Path::from(path_str.as_ref());
                (store, path)
            };

            let reader = ObjectReader::new(store, object_path);

            let tiff = TIFF::try_open(Box::new(reader.clone()))
                .await
                .map_err(|e| format!("Failed to open TIFF: {}", e))?;

            let decoder_registry = Arc::new(DecoderRegistry::default());

            // Extract IFD info (matching tile server logic)
            let ifds_ref = tiff.ifds();
            let ifds = ifds_ref.as_ref();

            let base_ifd = ifds
                .iter()
                .max_by_key(|ifd| (ifd.image_width() as u64) * (ifd.image_height() as u64))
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

            let ifd_info: Vec<BenchIfdInfo> = ifds
                .iter()
                .map(|ifd| {
                    let image_width = ifd.image_width();
                    let image_height = ifd.image_height();
                    let tile_width = ifd.tile_width().unwrap_or(256);
                    let tile_height = ifd.tile_height().unwrap_or(256);

                    let tile_cols = ((image_width + tile_width - 1) / tile_width) as usize;
                    let tile_rows = ((image_height + tile_height - 1) / tile_height) as usize;

                    let scale_x = base_pixel_scale[0] * (base_width as f64 / image_width as f64);
                    let scale_y = base_pixel_scale[1] * (base_height as f64 / image_height as f64);

                    BenchIfdInfo {
                        tile_width,
                        tile_height,
                        tile_cols,
                        tile_rows,
                        image_width,
                        image_height,
                        pixel_scale: [scale_x, scale_y, base_pixel_scale[2]],
                        tiepoint: base_tiepoint,
                    }
                })
                .collect();

            Ok::<_, String>((tiff, reader, ifd_info, decoder_registry))
        })?;

        Ok(Self {
            tiff,
            reader,
            ifd_info,
            decoder_registry,
            runtime,
        })
    }

    /// Fetches raw tile bytes for the given z/x/y coordinates.
    pub fn fetch_tile(&self, z: usize, x: u32, y: u32) -> Result<Vec<u8>, String> {
        self.runtime.block_on(async {
            let ifds = self.tiff.ifds();
            let ifd = ifds
                .as_ref()
                .get(z)
                .ok_or_else(|| format!("Invalid zoom level: {}", z))?;

            let tile = ifd
                .fetch_tile(x as usize, y as usize, &self.reader)
                .await
                .map_err(|e| format!("Failed to fetch tile: {}", e))?;

            let bytes = tile
                .decode(&self.decoder_registry)
                .map_err(|e| format!("Failed to decode tile: {}", e))?;

            Ok(bytes.to_vec())
        })
    }

    /// Returns a canonical stable tile (z, x, y) that exists in the COG.
    /// Uses zoom level 0 and tile (0, 0) as the canonical tile.
    pub fn canonical_tile(&self) -> (usize, u32, u32) {
        // Use the base IFD (z=0) and first tile
        (0, 0, 0)
    }

    /// Computes NativeBounds for a specific tile.
    pub fn tile_bounds(&self, z: usize, x: u32, y: u32) -> Option<NativeBounds> {
        let info = self.ifd_info.get(z)?;
        let gt = self.tile_geotransform(z, x, y)?;

        // Tile covers tile_width x tile_height pixels
        let (min_x, max_y) = gt.pixel_to_native(0.0, 0.0);
        let (max_x, min_y) =
            gt.pixel_to_native(info.tile_width as f64, info.tile_height as f64);

        Some(NativeBounds::new(
            min_x.min(max_x),
            min_y.min(max_y),
            min_x.max(max_x),
            min_y.max(max_y),
        ))
    }

    /// Computes the GeoTransform for a specific tile (matching tile server logic).
    pub fn tile_geotransform(&self, z: usize, x: u32, y: u32) -> Option<GeoTransform> {
        let info = self.ifd_info.get(z)?;

        let scale_x = info.pixel_scale[0];
        let scale_y = info.pixel_scale[1];

        if !scale_x.is_finite() || !scale_y.is_finite() || scale_x <= 0.0 || scale_y <= 0.0 {
            return None;
        }

        let tie_i = info.tiepoint[0];
        let tie_j = info.tiepoint[1];
        let tie_x = info.tiepoint[3];
        let tie_y = info.tiepoint[4];

        if !tie_i.is_finite() || !tie_j.is_finite() || !tie_x.is_finite() || !tie_y.is_finite() {
            return None;
        }

        let dataset_origin_x = tie_x - tie_i * scale_x;
        let dataset_origin_y = tie_y - tie_j * scale_y;

        let pixel_width = scale_x;
        let pixel_height = -scale_y;

        let tile_origin_x =
            dataset_origin_x + (x as f64) * (info.tile_width as f64) * pixel_width;
        let tile_origin_y =
            dataset_origin_y + (y as f64) * (info.tile_height as f64) * pixel_height;

        Some(GeoTransform {
            origin_x: tile_origin_x,
            pixel_width,
            origin_y: tile_origin_y,
            pixel_height,
        })
    }
}



/// Decode raw tile bytes to f32 grid (matching tile server logic).
pub fn decode_f32_tile(bytes: &[u8], expected_pixels: usize) -> Result<Vec<f32>, String> {
    let expected_bytes = expected_pixels
        .checked_mul(4)
        .ok_or_else(|| "tile byte length overflow".to_string())?;

    if bytes.len() != expected_bytes {
        return Err(format!(
            "unexpected tile byte length: got {}, expected {}",
            bytes.len(),
            expected_bytes
        ));
    }

    let mut out = Vec::with_capacity(expected_pixels);
    for chunk in bytes.chunks_exact(4) {
        let b: [u8; 4] = chunk
            .try_into()
            .map_err(|_| "failed to read f32 chunk".to_string())?;
        out.push(f32::from_le_bytes(b));
    }

    Ok(out)
}

/// Encode f32 grid to raw bytes (matching tile server logic).
pub fn encode_f32_tile(values: &[f32]) -> Vec<u8> {
    let mut out = Vec::with_capacity(values.len() * 4);
    for v in values {
        out.extend_from_slice(&v.to_le_bytes());
    }
    out
}

/// Applies edits to a tile grid in-place (convenience wrapper).
pub fn apply_edits(
    grid: &mut [f32],
    width: usize,
    height: usize,
    gt: &GeoTransform,
    edits: &[&CompiledEdit],
) -> Result<(), String> {
    apply_edits_to_tile(grid, width, height, gt, edits, Some(NODATA_VALUE))
}
