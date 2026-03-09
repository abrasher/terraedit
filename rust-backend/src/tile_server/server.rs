use crate::buildings::apply_buildings_to_tile;
use crate::editing::coords::{GeoTransform, NativeBounds};
use crate::editing::tile_patch::apply_edits_to_tile;
use crate::tile_server::state::{IfdInfo, TileServerState};
use crate::AppState;
use axum::{
    extract::{Path, Query, State},
    http::{header, StatusCode},
    response::IntoResponse,
    routing::get,
    Router,
};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
use std::sync::Arc;
use tokio::sync::RwLock;
use tower_http::cors::CorsLayer;

const BUILDING_TILE_CACHE_CAPACITY: usize = 256;

#[derive(Default)]
struct BuildingTilePatchCache {
    entries: HashMap<String, Vec<f32>>,
    order: VecDeque<String>,
    capacity: usize,
}

impl BuildingTilePatchCache {
    fn with_capacity(capacity: usize) -> Self {
        Self {
            entries: HashMap::new(),
            order: VecDeque::new(),
            capacity,
        }
    }

    fn get(&mut self, key: &str) -> Option<Vec<f32>> {
        let value = self.entries.get(key)?.clone();
        self.touch(key);
        Some(value)
    }

    fn put(&mut self, key: String, value: Vec<f32>) {
        if self.entries.contains_key(&key) {
            self.entries.insert(key.clone(), value);
            self.touch(&key);
            return;
        }

        self.entries.insert(key.clone(), value);
        self.order.push_back(key);
        self.evict_if_needed();
    }

    fn invalidate_project(&mut self, project_id: &str) {
        let prefix = format!("{}:", project_id);
        let keys: Vec<String> = self
            .entries
            .keys()
            .filter(|k| k.starts_with(&prefix))
            .cloned()
            .collect();

        for key in keys {
            self.entries.remove(&key);
            self.order.retain(|k| k != &key);
        }
    }

    fn touch(&mut self, key: &str) {
        self.order.retain(|k| k != key);
        self.order.push_back(key.to_string());
    }

    fn evict_if_needed(&mut self) {
        while self.entries.len() > self.capacity {
            let Some(oldest) = self.order.pop_front() else {
                break;
            };
            self.entries.remove(&oldest);
        }
    }
}

#[derive(Default)]
pub struct TileServerRuntime {
    active: RwLock<Option<Arc<TileServerState>>>,
    active_cog_path: RwLock<Option<String>>,
    active_project_id: RwLock<Option<String>>,
    building_patch_cache: RwLock<BuildingTilePatchCache>,
}

impl TileServerRuntime {
    pub fn new() -> Self {
        Self {
            active: RwLock::new(None),
            active_cog_path: RwLock::new(None),
            active_project_id: RwLock::new(None),
            building_patch_cache: RwLock::new(
                BuildingTilePatchCache::with_capacity(BUILDING_TILE_CACHE_CAPACITY),
            ),
        }
    }
}

impl TileServerRuntime {
    pub async fn set_active(
        &self,
        state: Arc<TileServerState>,
        cog_path: String,
        project_id: String,
    ) {
        *self.active.write().await = Some(state);
        *self.active_cog_path.write().await = Some(cog_path);
        *self.active_project_id.write().await = Some(project_id);
    }

    pub async fn clear_active(&self) {
        *self.active.write().await = None;
        *self.active_cog_path.write().await = None;
        *self.active_project_id.write().await = None;
    }

    pub async fn has_active(&self) -> bool {
        self.active.read().await.is_some()
    }

    pub async fn active_cog_path(&self) -> Option<String> {
        self.active_cog_path.read().await.clone()
    }

    pub async fn active_project_id(&self) -> Option<String> {
        self.active_project_id.read().await.clone()
    }

    async fn active_state(&self) -> Option<Arc<TileServerState>> {
        self.active.read().await.clone()
    }

    pub async fn get_cached_building_patch(&self, key: &str) -> Option<Vec<f32>> {
        let mut cache = self.building_patch_cache.write().await;
        cache.get(key)
    }

    pub async fn cache_building_patch(&self, key: String, grid: Vec<f32>) {
        let mut cache = self.building_patch_cache.write().await;
        cache.put(key, grid);
    }

    pub async fn invalidate_building_cache_for_project(&self, project_id: &str) {
        let mut cache = self.building_patch_cache.write().await;
        cache.invalidate_project(project_id);
    }
}

#[derive(Serialize)]
pub struct MetadataResponse {
    pub zoom_levels: Vec<ZoomLevelInfo>,
}

#[derive(Serialize)]
pub struct ZoomLevelInfo {
    pub z: usize,
    pub tile_width: u32,
    pub tile_height: u32,
    pub tile_cols: usize,
    pub tile_rows: usize,
    pub image_width: u32,
    pub image_height: u32,
    pub origin: [f64; 2],
    pub pixel_size: [f64; 2],
}

const HARDCODED_NODATA_F32: f32 = -9999.0;

#[derive(Debug, Deserialize)]
pub struct TileQueryParams {
    pub p: Option<String>,
}

/// Validate and cast tile bytes to f32 slice (zero-copy).
fn validate_tile_bytes(bytes: &[u8], expected_pixels: usize) -> Result<&[f32], String> {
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

    bytemuck::try_cast_slice(bytes)
        .map_err(|e| format!("failed to cast tile bytes to f32 slice: {}", e))
}

/// Decode tile bytes to owned Vec<f32> (copies).
fn decode_f32_tile_owned(bytes: &[u8], expected_pixels: usize) -> Result<Vec<f32>, String> {
    validate_tile_bytes(bytes, expected_pixels).map(<[f32]>::to_vec)
}

fn encode_f32_tile(values: &[f32]) -> Vec<u8> {
    bytemuck::allocation::pod_collect_to_vec(values)
}

fn tile_geotransform_for_request(info: &IfdInfo, tile_x: u32, tile_y: u32) -> Option<GeoTransform> {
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

    let tile_origin_x = dataset_origin_x + (tile_x as f64) * (info.tile_width as f64) * pixel_width;
    let tile_origin_y =
        dataset_origin_y + (tile_y as f64) * (info.tile_height as f64) * pixel_height;

    Some(GeoTransform {
        origin_x: tile_origin_x,
        pixel_width,
        origin_y: tile_origin_y,
        pixel_height,
    })
}

pub async fn get_tile(
    Path((z, x, y)): Path<(u32, u32, u32)>,
    Query(params): Query<TileQueryParams>,
    State(state): State<Arc<AppState>>,
) -> impl IntoResponse {
    let runtime = &state.tile_server_runtime;
    let edit_store = &state.edit_store;
    let building_store = &state.building_store;
    let Some(tiff_state) = runtime.active_state().await else {
        return (StatusCode::CONFLICT, "No active DTM").into_response();
    };

    let ifds = tiff_state.tiff.ifds();

    let Some(ifd) = ifds.as_ref().get(z as usize) else {
        return (StatusCode::NOT_FOUND, "Invalid zoom level").into_response();
    };

    let Some(info) = tiff_state.ifd_info.get(z as usize) else {
        return (StatusCode::NOT_FOUND, "Invalid zoom level").into_response();
    };

    if x as usize >= info.tile_cols || y as usize >= info.tile_rows {
        return (StatusCode::NOT_FOUND, "Tile out of bounds").into_response();
    };

    let project_id = match params.p {
        Some(p) => p,
        None => match runtime.active_project_id().await {
            Some(id) => id,
            None => {
                return (StatusCode::BAD_REQUEST, "Missing project_id parameter").into_response();
            }
        },
    };

    // Grab Arc sessions and release locks immediately.
    let edit_session_opt = edit_store.get_session(&project_id).await;
    let building_session_opt = building_store.get_session(&project_id).await;

    let tile = match ifd
        .fetch_tile(x as usize, y as usize, &tiff_state.reader)
        .await
    {
        Ok(t) => t,
        Err(e) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("Failed to fetch tile: {}", e),
            )
                .into_response();
        }
    };

    let bytes = match tile.decode(&tiff_state.decoder_registry) {
        Ok(b) => b,
        Err(e) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("Failed to decode tile: {}", e),
            )
                .into_response();
        }
    };

    let expected_pixels = (info.tile_width as usize) * (info.tile_height as usize);

    let Some(tile_gt) = tile_geotransform_for_request(info, x, y) else {
        // No valid geotransform - return raw bytes.
        return (
            StatusCode::OK,
            [
                (header::CONTENT_TYPE, "application/octet-stream"),
                (header::ACCESS_CONTROL_ALLOW_ORIGIN, "*"),
            ],
            bytes.to_vec(),
        )
            .into_response();
    };

    // Compute tile bounds - handle both positive and negative pixel_height.
    let tile_bounds = NativeBounds::new(
        tile_gt
            .origin_x
            .min(tile_gt.origin_x + (info.tile_width as f64) * tile_gt.pixel_width),
        (tile_gt.origin_y + (info.tile_height as f64) * tile_gt.pixel_height).min(tile_gt.origin_y),
        tile_gt
            .origin_x
            .max(tile_gt.origin_x + (info.tile_width as f64) * tile_gt.pixel_width),
        (tile_gt.origin_y + (info.tile_height as f64) * tile_gt.pixel_height).max(tile_gt.origin_y),
    );

    let compiled_buildings = building_session_opt
        .as_ref()
        .map(|session| session.relevant_buildings(&tile_bounds))
        .unwrap_or_default();

    let compiled_edits = if let Some(session) = edit_session_opt.as_ref() {
        match session.relevant_edits(&tile_bounds) {
            Ok(edits) => edits,
            Err(e) => {
                log::warn!(
                    "Failed to get compiled edits for project {}: {}",
                    project_id,
                    e
                );
                return (
                    StatusCode::OK,
                    [
                        (header::CONTENT_TYPE, "application/octet-stream"),
                        (header::ACCESS_CONTROL_ALLOW_ORIGIN, "*"),
                    ],
                    bytes.to_vec(),
                )
                    .into_response();
            }
        }
    } else {
        Vec::new()
    };

    if compiled_buildings.is_empty() && compiled_edits.is_empty() {
        // FAST PATH: No edits apply - return raw bytes.
        return (
            StatusCode::OK,
            [
                (header::CONTENT_TYPE, "application/octet-stream"),
                (header::ACCESS_CONTROL_ALLOW_ORIGIN, "*"),
            ],
            bytes.to_vec(),
        )
            .into_response();
    }

    let building_version = building_session_opt
        .as_ref()
        .map(|session| session.buildings_version)
        .unwrap_or(0);

    // SLOW PATH: Apply buildings first, then edits.
    let mut grid = if compiled_buildings.is_empty() {
        match decode_f32_tile_owned(bytes.as_ref(), expected_pixels) {
            Ok(grid) => grid,
            Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, e).into_response(),
        }
    } else {
        let cache_key = format!("{}:{}:{}:{}:{}", project_id, building_version, z, x, y);
        if let Some(cached) = runtime.get_cached_building_patch(&cache_key).await {
            cached
        } else {
            let mut decoded = match decode_f32_tile_owned(bytes.as_ref(), expected_pixels) {
                Ok(grid) => grid,
                Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, e).into_response(),
            };

            if let Err(e) = apply_buildings_to_tile(
                &mut decoded,
                info.tile_width as usize,
                info.tile_height as usize,
                &tile_gt,
                &compiled_buildings,
                Some(HARDCODED_NODATA_F32),
            ) {
                log::warn!(
                    "Failed to apply buildings to tile z={}/x={}/y={}: {}",
                    z,
                    x,
                    y,
                    e
                );
            }

            runtime.cache_building_patch(cache_key, decoded.clone()).await;
            decoded
        }
    };

    if !compiled_edits.is_empty() {
        if let Err(e) = apply_edits_to_tile(
            &mut grid,
            info.tile_width as usize,
            info.tile_height as usize,
            &tile_gt,
            &compiled_edits,
            Some(HARDCODED_NODATA_F32),
        ) {
            log::warn!(
                "Failed to apply edits to tile z={}/x={}/y={}: {}",
                z,
                x,
                y,
                e
            );
        }
    }

    let out_bytes = encode_f32_tile(&grid);

    (
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "application/octet-stream"),
            (header::ACCESS_CONTROL_ALLOW_ORIGIN, "*"),
        ],
        out_bytes,
    )
        .into_response()
}

pub async fn get_metadata(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let runtime = &state.tile_server_runtime;
    let Some(tiff_state) = runtime.active_state().await else {
        return (StatusCode::CONFLICT, "No active DTM").into_response();
    };

    let zoom_levels: Vec<_> = tiff_state
        .ifd_info
        .iter()
        .enumerate()
        .map(|(z, info)| ZoomLevelInfo {
            z,
            tile_width: info.tile_width,
            tile_height: info.tile_height,
            tile_cols: info.tile_cols,
            tile_rows: info.tile_rows,
            image_width: info.image_width,
            image_height: info.image_height,
            origin: [info.tiepoint[3], info.tiepoint[4]],
            pixel_size: [info.pixel_scale[0], info.pixel_scale[1]],
        })
        .collect();

    axum::Json(MetadataResponse { zoom_levels }).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_tile_bytes_rejects_wrong_length() {
        let bytes = vec![0u8; 3];
        let err = validate_tile_bytes(&bytes, 1).unwrap_err();
        assert!(err.contains("unexpected tile byte length"));
    }

    #[test]
    fn validate_tile_bytes_rejects_misaligned_input() {
        // Make a slice that is the right length but intentionally misaligned for f32.
        let bytes = vec![0u8; 5];
        let misaligned = &bytes[1..];
        let err = validate_tile_bytes(misaligned, 1).unwrap_err();
        assert!(err.contains("failed to cast tile bytes"));
    }

    #[test]
    fn encode_f32_tile_round_trips_bytes() {
        let values = [1.0_f32, 2.0_f32, 3.5_f32];
        let bytes = encode_f32_tile(&values);
        let slice = validate_tile_bytes(&bytes, values.len()).expect("validate bytes");
        assert_eq!(slice, values);
    }
}

pub fn create_router() -> Router<Arc<AppState>> {
    Router::new()
        .route("/:z/:x/:y", get(get_tile))
        .route("/metadata", get(get_metadata))
        .layer(CorsLayer::permissive())
}
