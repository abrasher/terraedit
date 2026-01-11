use crate::AppState;
use crate::editing::EditStore;
use crate::editing::coords::GeoTransform;
use crate::editing::tile_patch::apply_edits_to_tile;
use crate::tile_server::state::{IfdInfo, TileServerState};
use crate::tile_server::{TileCache, TileCacheKey};
use axum::{
    Router,
    extract::{Path, Query, State},
    http::{StatusCode, header},
    response::IntoResponse,
    routing::get,
};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tokio::sync::RwLock;
use tower_http::cors::CorsLayer;

const DEFAULT_TILE_CACHE_SIZE: usize = 500 * 1024 * 1024;

#[derive(Default)]
pub struct TileServerRuntime {
    active: RwLock<Option<Arc<TileServerState>>>,
    active_cog_path: RwLock<Option<String>>,
    active_project_id: RwLock<Option<String>>,
    tile_cache: Arc<TileCache>,
}

impl TileServerRuntime {
    pub fn new() -> Self {
        Self {
            active: RwLock::new(None),
            active_cog_path: RwLock::new(None),
            active_project_id: RwLock::new(None),
            tile_cache: Arc::new(TileCache::new(DEFAULT_TILE_CACHE_SIZE)),
        }
    }

    pub fn with_cache_size(max_size_bytes: usize) -> Self {
        Self {
            active: RwLock::new(None),
            active_cog_path: RwLock::new(None),
            active_project_id: RwLock::new(None),
            tile_cache: Arc::new(TileCache::new(max_size_bytes)),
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
        self.tile_cache.clear().await;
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

    pub fn tile_cache(&self) -> Arc<TileCache> {
        Arc::clone(&self.tile_cache)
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
    pub v: Option<u64>,
}

fn decode_f32_tile(bytes: &[u8], expected_pixels: usize) -> Result<Vec<f32>, String> {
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

fn encode_f32_tile(values: &[f32]) -> Vec<u8> {
    let mut out = Vec::with_capacity(values.len() * 4);
    for v in values {
        out.extend_from_slice(&v.to_le_bytes());
    }
    out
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

    let (project_id, edit_version) = match (params.p, params.v) {
        (Some(p), Some(v)) => (p, v),
        (Some(p), None) => {
            let sessions = edit_store.sessions.lock().unwrap();
            let version = sessions.get(&p).map(|s| s.edit_version).unwrap_or(0);
            (p, version)
        }
        (None, Some(v)) => {
            let active_id = runtime.active_project_id().await;
            match active_id {
                Some(id) => (id, v),
                None => {
                    return (StatusCode::BAD_REQUEST, "edit_version requires project_id")
                        .into_response();
                }
            }
        }
        (None, None) => {
            let active_id = runtime.active_project_id().await;
            match active_id {
                Some(id) => {
                    let sessions = edit_store.sessions.lock().unwrap();
                    let version = sessions.get(&id).map(|s| s.edit_version).unwrap_or(0);
                    (id, version)
                }
                None => {
                    return (StatusCode::BAD_REQUEST, "Missing project_id parameter")
                        .into_response();
                }
            }
        }
    };

    let cache_key = TileCacheKey {
        project_id: project_id.clone(),
        edit_version,
        z,
        x,
        y,
    };

    let cache = runtime.tile_cache();

    if let Some(cached_data) = cache.get(&cache_key).await {
        return (
            StatusCode::OK,
            [
                (header::CONTENT_TYPE, "application/octet-stream"),
                (header::ACCESS_CONTROL_ALLOW_ORIGIN, "*"),
            ],
            cached_data,
        )
            .into_response();
    }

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

    let mut out_bytes = bytes.to_vec();
    let expected_pixels = (info.tile_width as usize) * (info.tile_height as usize);

    if let (Ok(mut grid), Some(tile_gt)) = (
        decode_f32_tile(&out_bytes, expected_pixels),
        tile_geotransform_for_request(info, x, y),
    ) {
        let sessions = edit_store.sessions.lock().unwrap();
        if let Some(session) = sessions.get(&project_id) {
            match session.ordered_compiled_edits() {
                Ok(compiled_edits) => {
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
                Err(e) => {
                    log::warn!(
                        "Failed to get compiled edits for project {}: {}",
                        project_id,
                        e
                    );
                }
            }
        }
        out_bytes = encode_f32_tile(&grid);
    }

    let tile_data = out_bytes.clone();
    cache.insert(cache_key, tile_data).await;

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

pub fn create_router(
    _runtime: Arc<TileServerRuntime>,
    _edit_store: Arc<EditStore>,
) -> Router<Arc<AppState>> {
    Router::new()
        .route("/tiles/:z/:x/:y", get(get_tile))
        .route("/metadata", get(get_metadata))
        .layer(CorsLayer::permissive())
}
