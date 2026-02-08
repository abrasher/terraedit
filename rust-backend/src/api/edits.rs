//! Edit API endpoints per the edit-persistence specification.
//!
//! All endpoints operate on the active project (no project_id parameter).
//! All mutation endpoints return EditsSnapshot and persist to disk.

use crate::editing::channel::CrossSectionPoint;
use crate::editing::sample::{sample_line_endpoints, ElevationSampler};
use crate::editing::{EditSession, EditsSnapshot};
use crate::error::{ApiError, ApiErrorResponse, ApiResult};
use crate::storage::edits::{save_edits_file, EditFeature, EditProperties, EditsFileV1};
use crate::AppState;
use axum::extract::{Json, State};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::Arc;
use utoipa::ToSchema;

// ============================================================================
// Request/Response types per spec
// ============================================================================

#[derive(Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpsertEditInput {
    pub feature: EditFeature,
    #[serde(default)]
    pub layer_name: Option<String>,
}

#[derive(Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct RemoveEditInput {
    pub edit_id: String,
}

#[derive(Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SetLayerOrderInput {
    pub layer_ids: Vec<String>,
}

#[derive(Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct RenameLayerInput {
    pub edit_id: String,
    pub name: String,
}

#[derive(Deserialize, ToSchema)]
pub struct ClearEditsInput {}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SampleCrossSectionRequest {
    pub centerline: Vec<(f64, f64)>,
    pub which: String, // "start" or "end"
    pub width: f64,
    pub sample_interval: f64,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SampleCrossSectionResponse {
    pub points: Vec<CrossSectionPoint>,
    pub terrain_points: Vec<CrossSectionPoint>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SampleElevationRequest {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SampleElevationResponse {
    pub elevation: f64,
}

// ============================================================================
// Helper: Get active project context
// ============================================================================

struct ActiveProjectContext {
    project_id: String,
    project_name: String,
    project_dir: std::path::PathBuf,
    cog_path: Option<std::path::PathBuf>,
}

async fn get_active_project(state: &AppState) -> Result<ActiveProjectContext, ApiError> {
    let project_id = state
        .tile_server_runtime
        .active_project_id()
        .await
        .ok_or_else(ApiError::no_active_project)?;

    let project = state
        .project_manager
        .find_project_by_id_async(&project_id)
        .await
        .map_err(ApiError::project_not_found)?;

    let project_dir = state.project_manager.project_dir(&project.name);

    let cog_path = state
        .project_manager
        .resolve_project_cog_path(&project)
        .ok();

    Ok(ActiveProjectContext {
        project_id,
        project_name: project.name,
        project_dir,
        cog_path,
    })
}

// ============================================================================
// Helper: Persist edits to disk
// ============================================================================

/// Build `EditsFileV1` from a session (no I/O, safe to do while locked).
fn build_edits_file(session: &EditSession) -> Result<EditsFileV1, String> {
    Ok(EditsFileV1 {
        schema_version: crate::project::schema::EDITS_GEOJSON_SCHEMA_VERSION_V1,
        collection_type: "FeatureCollection".to_string(),
        crs: None,
        edit_version: session.edit_version,
        layer_order: session.layer_order.clone(),
        layer_names: session.layer_names.clone(),
        features: session.ordered_raw_features()?,
    })
}

/// Persist edits file asynchronously (outside EditStore lock).
async fn persist_edits_async(project_dir: &Path, edits: &EditsFileV1) -> Result<(), String> {
    let dir = project_dir.to_path_buf();
    let edits = edits.clone();

    tokio::task::spawn_blocking(move || save_edits_file(&dir, &edits))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

// ============================================================================
// Helper: Get snapshot from session
// ============================================================================

fn session_snapshot(session: &EditSession) -> Result<EditsSnapshot, String> {
    session.snapshot()
}

// ============================================================================
// Helper: Berm elevation sampling
// ============================================================================

fn berm_needs_sampling(feature: &EditFeature) -> bool {
    matches!(
        &feature.properties,
        EditProperties::Berm(p) if p.elevations.len() < 2
    )
}

fn maybe_sample_berm_elevations(
    feature: &mut EditFeature,
    sample_at: impl Fn(f64, f64) -> Option<f32>,
) -> Result<(), String> {
    let EditProperties::Berm(props) = &mut feature.properties else {
        return Ok(());
    };

    if props.elevations.len() >= 2 {
        return Ok(());
    }

    let coords = feature
        .geometry
        .get("coordinates")
        .and_then(|c| c.as_array())
        .ok_or("Invalid Berm geometry")?;

    if coords.len() < 2 {
        return Err("Empty Berm geometry".to_string());
    }

    let line: Vec<(f64, f64)> = coords
        .iter()
        .map(|c| {
            let lon = c.get(0).and_then(|v| v.as_f64()).unwrap_or(0.0);
            let lat = c.get(1).and_then(|v| v.as_f64()).unwrap_or(0.0);
            (lon, lat)
        })
        .collect();

    let (start, end) = sample_line_endpoints(&line, sample_at)?;
    props.elevations = vec![start, end];
    Ok(())
}

// ============================================================================
// Helper: Channel cross-section sampling
// ============================================================================

fn normalize_dir(dx: f64, dy: f64) -> Result<(f64, f64), String> {
    let len = (dx * dx + dy * dy).sqrt();
    if !len.is_finite() || len <= 1e-9 {
        return Err("Direction vector must have non-zero length".to_string());
    }
    Ok((dx / len, dy / len))
}

fn sample_cross_section_impl(
    centerline: &[(f64, f64)],
    which: &str,
    width: f64,
    sample_interval: f64,
    sample_at: impl Fn(f64, f64) -> Option<f32>,
) -> Result<(Vec<CrossSectionPoint>, Vec<CrossSectionPoint>), String> {
    if centerline.len() < 2 {
        return Err("Centerline must have at least 2 points".to_string());
    }
    if !width.is_finite() || width <= 0.0 {
        return Err("Width must be positive".to_string());
    }
    if !sample_interval.is_finite() || sample_interval <= 0.0 {
        return Err("Sample interval must be positive".to_string());
    }

    let (point, direction) = match which {
        "start" => {
            let p0 = centerline[0];
            let p1 = centerline[1];
            let dir = normalize_dir(p1.0 - p0.0, p1.1 - p0.1)?;
            (p0, dir)
        }
        "end" => {
            let n = centerline.len();
            let p0 = centerline[n - 1];
            let p1 = centerline[n - 2];
            let dir = normalize_dir(p0.0 - p1.0, p0.1 - p1.1)?;
            (p0, dir)
        }
        _ => return Err("which must be 'start' or 'end'".to_string()),
    };

    let perp = (-direction.1, direction.0);
    let half_width = width * 0.5;

    let mut terrain_points = Vec::new();
    let mut offset = -half_width;
    while offset <= half_width + 1e-9 {
        let sample_x = point.0 + perp.0 * offset;
        let sample_y = point.1 + perp.1 * offset;
        if let Some(elev) = sample_at(sample_x, sample_y) {
            terrain_points.push(CrossSectionPoint {
                offset_m: offset,
                elevation_m: elev as f64,
            });
        }
        offset += sample_interval;
    }

    if terrain_points.is_empty() || terrain_points.len() < 2 {
        return Err("Failed to sample enough points along cross-section".to_string());
    }

    if !terrain_points.iter().any(|p| p.offset_m.abs() < 1e-9) {
        let center_elev = sample_at(point.0, point.1)
            .ok_or_else(|| "Failed to sample centerline elevation".to_string())?;
        terrain_points.push(CrossSectionPoint {
            offset_m: 0.0,
            elevation_m: center_elev as f64,
        });
        terrain_points.sort_by(|a, b| {
            a.offset_m
                .partial_cmp(&b.offset_m)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
    }

    let simplified = simplify_cross_section(&terrain_points);

    Ok((simplified, terrain_points))
}

fn simplify_cross_section(points: &[CrossSectionPoint]) -> Vec<CrossSectionPoint> {
    if points.len() <= 3 {
        return points.to_vec();
    }

    let (mut min_e, mut max_e) = (f64::INFINITY, f64::NEG_INFINITY);
    for p in points {
        min_e = min_e.min(p.elevation_m);
        max_e = max_e.max(p.elevation_m);
    }
    let range = (max_e - min_e).max(0.0);
    let tolerance = (range * 0.02).max(0.1);

    let mut result = douglas_peucker_2d(points, tolerance);

    if !result.iter().any(|p| p.offset_m.abs() < 1e-9) {
        if let Some(center) = points.iter().find(|p| p.offset_m.abs() < 1e-9) {
            result.push(center.clone());
            result.sort_by(|a, b| {
                a.offset_m
                    .partial_cmp(&b.offset_m)
                    .unwrap_or(std::cmp::Ordering::Equal)
            });
        }
    }

    result
}

fn point_to_segment_distance_2d(p: (f64, f64), a: (f64, f64), b: (f64, f64)) -> f64 {
    let (px, py) = p;
    let (ax, ay) = a;
    let (bx, by) = b;

    let dx = bx - ax;
    let dy = by - ay;
    let len_sq = dx * dx + dy * dy;
    if len_sq <= 1e-12 {
        return ((px - ax).powi(2) + (py - ay).powi(2)).sqrt();
    }

    let t = (((px - ax) * dx + (py - ay) * dy) / len_sq).clamp(0.0, 1.0);
    let proj_x = ax + t * dx;
    let proj_y = ay + t * dy;

    ((px - proj_x).powi(2) + (py - proj_y).powi(2)).sqrt()
}

fn douglas_peucker_2d(points: &[CrossSectionPoint], tolerance: f64) -> Vec<CrossSectionPoint> {
    if points.len() <= 2 {
        return points.to_vec();
    }

    let mut keep = vec![false; points.len()];
    keep[0] = true;
    keep[points.len() - 1] = true;

    let mut stack = vec![(0usize, points.len() - 1)];
    while let Some((start, end)) = stack.pop() {
        if end <= start + 1 {
            continue;
        }

        let a = (points[start].offset_m, points[start].elevation_m);
        let b = (points[end].offset_m, points[end].elevation_m);

        let mut max_dist = -1.0;
        let mut index = None;
        for (i, p) in points.iter().enumerate().take(end).skip(start + 1) {
            let p = (p.offset_m, p.elevation_m);
            let dist = point_to_segment_distance_2d(p, a, b);
            if dist > max_dist {
                max_dist = dist;
                index = Some(i);
            }
        }

        if let Some(i) = index {
            if max_dist > tolerance {
                keep[i] = true;
                stack.push((start, i));
                stack.push((i, end));
            }
        }
    }

    let mut result = Vec::new();
    for (idx, p) in points.iter().enumerate() {
        if keep[idx] {
            result.push(p.clone());
        }
    }
    result
}

// ============================================================================
// Endpoints
// ============================================================================

/// GET /api/edits/snapshot - Returns current edit state snapshot.
#[utoipa::path(
    get,
    path = "/api/edits/snapshot",
    responses(
        (status = 200, body = EditsSnapshot),
        (status = 409, body = ApiErrorResponse, description = "No active project"),
        (status = 500, body = ApiErrorResponse, description = "Internal error")
    )
)]
pub async fn snapshot(State(state): State<Arc<AppState>>) -> ApiResult<EditsSnapshot> {
    let ctx = get_active_project(&state).await?;

    let session = state
        .edit_store
        .get_session(&ctx.project_id)
        .await
        .ok_or_else(ApiError::no_active_project)?;

    let snap = session_snapshot(&session).map_err(ApiError::internal)?;

    log::info!(
        "snapshot: project={}, edit_version={}, features={}",
        ctx.project_name,
        snap.edit_version,
        snap.features.len()
    );

    Ok(Json(snap))
}

/// POST /api/edits/upsert - Add or update an edit feature.
#[utoipa::path(
    post,
    path = "/api/edits/upsert",
    request_body = UpsertEditInput,
    responses(
        (status = 200, body = EditsSnapshot),
        (status = 400, body = ApiErrorResponse, description = "Invalid input"),
        (status = 409, body = ApiErrorResponse, description = "No active project"),
        (status = 500, body = ApiErrorResponse, description = "Internal error")
    )
)]
pub async fn upsert_edit(
    State(state): State<Arc<AppState>>,
    Json(input): Json<UpsertEditInput>,
) -> ApiResult<EditsSnapshot> {
    let ctx = get_active_project(&state).await?;
    let mut feature = input.feature;

    // Sample berm elevations if needed
    if berm_needs_sampling(&feature) {
        if let Some(cog_path) = &ctx.cog_path {
            let cog_str = cog_path.to_string_lossy();
            let sampler = ElevationSampler::new(&cog_str).map_err(ApiError::internal)?;
            maybe_sample_berm_elevations(&mut feature, |x, y| sampler.sample_at(x, y))
                .map_err(ApiError::bad_request)?;
        }
    }

    let ((snap, edits_file), _new_arc) = state
        .edit_store
        .mutate_session(
            &ctx.project_id,
            |session| -> Result<(EditsSnapshot, EditsFileV1), ApiError> {
                session
                    .upsert(feature, input.layer_name, None)
                    .map_err(ApiError::bad_request)?;

                let edits_file = build_edits_file(session).map_err(ApiError::internal)?;
                let snapshot = session_snapshot(session).map_err(ApiError::internal)?;
                Ok((snapshot, edits_file))
            },
        )
        .await?;

    persist_edits_async(&ctx.project_dir, &edits_file)
        .await
        .map_err(ApiError::internal)?;

    log::info!(
        "upsert: project={}, edit_version={}, features={}",
        ctx.project_name,
        snap.edit_version,
        snap.features.len()
    );

    Ok(Json(snap))
}

/// POST /api/edits/remove - Remove an edit by ID.
#[utoipa::path(
    post,
    path = "/api/edits/remove",
    request_body = RemoveEditInput,
    responses(
        (status = 200, body = EditsSnapshot),
        (status = 400, body = ApiErrorResponse, description = "Invalid input"),
        (status = 409, body = ApiErrorResponse, description = "No active project"),
        (status = 500, body = ApiErrorResponse, description = "Internal error")
    )
)]
pub async fn remove_edit(
    State(state): State<Arc<AppState>>,
    Json(input): Json<RemoveEditInput>,
) -> ApiResult<EditsSnapshot> {
    let ctx = get_active_project(&state).await?;

    let ((snap, edits_file), _new_arc) = state
        .edit_store
        .mutate_session(
            &ctx.project_id,
            |session| -> Result<(EditsSnapshot, EditsFileV1), ApiError> {
                session
                    .remove(&input.edit_id, None)
                    .map_err(ApiError::bad_request)?;

                let edits_file = build_edits_file(session).map_err(ApiError::internal)?;
                let snapshot = session_snapshot(session).map_err(ApiError::internal)?;
                Ok((snapshot, edits_file))
            },
        )
        .await?;

    persist_edits_async(&ctx.project_dir, &edits_file)
        .await
        .map_err(ApiError::internal)?;

    log::info!(
        "remove: project={}, edit_id={}, edit_version={}",
        ctx.project_name,
        input.edit_id,
        snap.edit_version
    );

    Ok(Json(snap))
}

/// POST /api/edits/set_layer_order - Set the layer ordering.
#[utoipa::path(
    post,
    path = "/api/edits/set_layer_order",
    request_body = SetLayerOrderInput,
    responses(
        (status = 200, body = EditsSnapshot),
        (status = 400, body = ApiErrorResponse, description = "Invalid input"),
        (status = 409, body = ApiErrorResponse, description = "No active project"),
        (status = 500, body = ApiErrorResponse, description = "Internal error")
    )
)]
pub async fn set_layer_order(
    State(state): State<Arc<AppState>>,
    Json(input): Json<SetLayerOrderInput>,
) -> ApiResult<EditsSnapshot> {
    let ctx = get_active_project(&state).await?;

    let ((snap, edits_file), _new_arc) = state
        .edit_store
        .mutate_session(
            &ctx.project_id,
            |session| -> Result<(EditsSnapshot, EditsFileV1), ApiError> {
                session
                    .set_layer_order(input.layer_ids, None)
                    .map_err(ApiError::bad_request)?;

                let edits_file = build_edits_file(session).map_err(ApiError::internal)?;
                let snapshot = session_snapshot(session).map_err(ApiError::internal)?;
                Ok((snapshot, edits_file))
            },
        )
        .await?;

    persist_edits_async(&ctx.project_dir, &edits_file)
        .await
        .map_err(ApiError::internal)?;

    log::info!(
        "set_layer_order: project={}, edit_version={}",
        ctx.project_name,
        snap.edit_version
    );

    Ok(Json(snap))
}

/// POST /api/edits/rename_layer - Rename a layer.
#[utoipa::path(
    post,
    path = "/api/edits/rename_layer",
    request_body = RenameLayerInput,
    responses(
        (status = 200, body = EditsSnapshot),
        (status = 400, body = ApiErrorResponse, description = "Invalid input"),
        (status = 409, body = ApiErrorResponse, description = "No active project"),
        (status = 500, body = ApiErrorResponse, description = "Internal error")
    )
)]
pub async fn rename_layer(
    State(state): State<Arc<AppState>>,
    Json(input): Json<RenameLayerInput>,
) -> ApiResult<EditsSnapshot> {
    let ctx = get_active_project(&state).await?;

    let ((snap, edits_file), _new_arc) = state
        .edit_store
        .mutate_session(
            &ctx.project_id,
            |session| -> Result<(EditsSnapshot, EditsFileV1), ApiError> {
                session
                    .rename_layer(&input.edit_id, &input.name)
                    .map_err(ApiError::bad_request)?;

                let edits_file = build_edits_file(session).map_err(ApiError::internal)?;
                let snapshot = session_snapshot(session).map_err(ApiError::internal)?;
                Ok((snapshot, edits_file))
            },
        )
        .await?;

    persist_edits_async(&ctx.project_dir, &edits_file)
        .await
        .map_err(ApiError::internal)?;

    log::info!(
        "rename_layer: project={}, edit_id={}, name={}, edit_version={}",
        ctx.project_name,
        input.edit_id,
        input.name,
        snap.edit_version
    );

    Ok(Json(snap))
}

#[cfg(test)]
mod camel_case_tests {
    use super::{RenameLayerInput, SetLayerOrderInput};

    #[test]
    fn set_layer_order_deserializes_camel_case_fields() {
        let value = serde_json::json!({
            "layerIds": ["e1", "e2"],
        });

        let input: SetLayerOrderInput =
            serde_json::from_value(value).expect("deserialize SetLayerOrderInput");

        assert_eq!(input.layer_ids, vec!["e1".to_string(), "e2".to_string()]);
    }

    #[test]
    fn rename_layer_deserializes_camel_case_fields() {
        let value = serde_json::json!({
            "editId": "e1",
            "name": "Layer 1",
        });

        let input: RenameLayerInput =
            serde_json::from_value(value).expect("deserialize RenameLayerInput");

        assert_eq!(input.edit_id, "e1");
        assert_eq!(input.name, "Layer 1");
    }
}

/// POST /api/edits/sample_cross_section - Sample channel cross-section from terrain.
#[utoipa::path(
    post,
    path = "/api/edits/sample_cross_section",
    request_body = SampleCrossSectionRequest,
    responses(
        (status = 200, description = "Cross-section sampled", body = SampleCrossSectionResponse),
        (status = 400, body = ApiErrorResponse, description = "Invalid request"),
        (status = 409, body = ApiErrorResponse, description = "No active project"),
        (status = 500, body = ApiErrorResponse, description = "Internal error")
    )
)]
pub async fn sample_cross_section(
    State(state): State<Arc<AppState>>,
    Json(req): Json<SampleCrossSectionRequest>,
) -> ApiResult<SampleCrossSectionResponse> {
    let ctx = get_active_project(&state).await?;
    let cog_path = ctx
        .cog_path
        .ok_or_else(|| ApiError::bad_request("Active project has no COG path"))?;

    let cog_str = cog_path
        .to_str()
        .ok_or_else(|| ApiError::internal("COG path contains invalid UTF-8"))?;
    let sampler = ElevationSampler::new(cog_str).map_err(ApiError::internal)?;

    let (points, terrain_points) = sample_cross_section_impl(
        &req.centerline,
        &req.which,
        req.width,
        req.sample_interval,
        |x, y| sampler.sample_at(x, y),
    )
    .map_err(ApiError::bad_request)?;

    Ok(Json(SampleCrossSectionResponse {
        points,
        terrain_points,
    }))
}

/// POST /api/edits/sample_elevation - Sample base terrain elevation from the original COG.
#[utoipa::path(
    post,
    path = "/api/edits/sample_elevation",
    request_body = SampleElevationRequest,
    responses(
        (status = 200, description = "Elevation sampled", body = SampleElevationResponse),
        (status = 400, body = ApiErrorResponse, description = "Invalid request"),
        (status = 409, body = ApiErrorResponse, description = "No active project"),
        (status = 500, body = ApiErrorResponse, description = "Internal error")
    )
)]
pub async fn sample_elevation(
    State(state): State<Arc<AppState>>,
    Json(req): Json<SampleElevationRequest>,
) -> ApiResult<SampleElevationResponse> {
    if !req.x.is_finite() || !req.y.is_finite() {
        return Err(ApiError::bad_request(
            "x and y must be finite coordinates in native CRS",
        ));
    }

    let ctx = get_active_project(&state).await?;
    let cog_path = ctx
        .cog_path
        .ok_or_else(|| ApiError::bad_request("Active project has no COG path"))?;

    let cog_str = cog_path
        .to_str()
        .ok_or_else(|| ApiError::internal("COG path contains invalid UTF-8"))?;
    let sampler = ElevationSampler::new(cog_str).map_err(ApiError::internal)?;
    let elevation = sampler.sample_at(req.x, req.y).ok_or_else(|| {
        ApiError::bad_request("Failed to sample elevation at the given coordinate")
    })?;

    Ok(Json(SampleElevationResponse {
        elevation: elevation as f64,
    }))
}

/// POST /api/edits/clear - Clear all edits from the active project.
#[utoipa::path(
    post,
    path = "/api/edits/clear",
    request_body = ClearEditsInput,
    responses(
        (status = 200, body = EditsSnapshot),
        (status = 409, body = ApiErrorResponse, description = "No active project"),
        (status = 500, body = ApiErrorResponse, description = "Internal error")
    )
)]
pub async fn clear_edits(
    State(state): State<Arc<AppState>>,
    Json(_input): Json<ClearEditsInput>,
) -> ApiResult<EditsSnapshot> {
    let ctx = get_active_project(&state).await?;

    let ((snap, edits_file), _new_arc) = state
        .edit_store
        .mutate_session(
            &ctx.project_id,
            |session| -> Result<(EditsSnapshot, EditsFileV1), ApiError> {
                session.clear();

                let edits_file = build_edits_file(session).map_err(ApiError::internal)?;
                let snapshot = session_snapshot(session).map_err(ApiError::internal)?;
                Ok((snapshot, edits_file))
            },
        )
        .await?;

    persist_edits_async(&ctx.project_dir, &edits_file)
        .await
        .map_err(ApiError::internal)?;

    log::info!(
        "clear: project={}, edit_version={}",
        ctx.project_name,
        snap.edit_version
    );

    Ok(Json(snap))
}

// ============================================================================
// Tests
// ============================================================================

#[cfg(test)]
mod tests {
    use super::{maybe_sample_berm_elevations, sample_cross_section_impl, simplify_cross_section};
    use crate::editing::channel::CrossSectionPoint;
    use crate::storage::edits::{BermProperties, EditFeature, EditProperties};
    use serde_json::json;

    #[test]
    fn maybe_sample_berm_elevations_fills_missing() {
        let mut feature = EditFeature {
            feature_type: "Feature".to_string(),
            geometry: json!({
                "type": "LineString",
                "coordinates": [[0.0, 0.0], [1.0, 1.0]]
            }),
            properties: EditProperties::Berm(BermProperties {
                id: Some("b1".to_string()),
                created_at: 1,
                enabled: true,
                edit_type: "berm".to_string(),
                elevations: vec![],
                top_width: 2.0,
                left_slope: 2.0,
                right_slope: 2.0,
            }),
        };

        maybe_sample_berm_elevations(&mut feature, |x, y| Some((x + y) as f32))
            .expect("sample berm elevations");

        let EditProperties::Berm(props) = feature.properties else {
            panic!("Expected berm properties");
        };
        assert_eq!(props.elevations, vec![0.0, 2.0]);
    }

    #[test]
    fn maybe_sample_berm_elevations_errors_on_missing_sample() {
        let mut feature = EditFeature {
            feature_type: "Feature".to_string(),
            geometry: json!({
                "type": "LineString",
                "coordinates": [[0.0, 0.0], [1.0, 1.0]]
            }),
            properties: EditProperties::Berm(BermProperties {
                id: Some("b2".to_string()),
                created_at: 1,
                enabled: true,
                edit_type: "berm".to_string(),
                elevations: vec![],
                top_width: 2.0,
                left_slope: 2.0,
                right_slope: 2.0,
            }),
        };

        let result = maybe_sample_berm_elevations(&mut feature, |_x, _y| None);
        assert!(result.is_err());
    }

    #[test]
    fn sample_cross_section_impl_samples_start_perpendicular() {
        let centerline = vec![(0.0, 0.0), (10.0, 0.0)];
        let (simplified, terrain) =
            sample_cross_section_impl(&centerline, "start", 4.0, 2.0, |_x, y| {
                Some((100.0 + y) as f32)
            })
            .expect("sample cross section");

        assert_eq!(terrain.len(), 3);
        assert!(terrain.iter().any(|p| p.offset_m == 0.0));
        assert_eq!(terrain[0].offset_m, -2.0);
        assert_eq!(terrain[2].offset_m, 2.0);

        assert!(simplified.iter().any(|p| p.offset_m == 0.0));
    }

    #[test]
    fn sample_cross_section_impl_errors_on_invalid_inputs() {
        let centerline = vec![(0.0, 0.0), (10.0, 0.0)];
        let result = sample_cross_section_impl(&centerline, "middle", 4.0, 1.0, |_x, _y| Some(1.0));
        assert!(result.is_err());
    }

    #[test]
    fn sample_cross_section_impl_errors_on_missing_samples() {
        let centerline = vec![(0.0, 0.0), (10.0, 0.0)];
        let result = sample_cross_section_impl(&centerline, "start", 4.0, 1.0, |_x, _y| None);
        assert!(result.is_err());
    }

    #[test]
    fn simplify_cross_section_preserves_centerline() {
        let points = vec![
            CrossSectionPoint {
                offset_m: -2.0,
                elevation_m: 10.0,
            },
            CrossSectionPoint {
                offset_m: -1.0,
                elevation_m: 10.0,
            },
            CrossSectionPoint {
                offset_m: 0.0,
                elevation_m: 10.0,
            },
            CrossSectionPoint {
                offset_m: 1.0,
                elevation_m: 10.0,
            },
            CrossSectionPoint {
                offset_m: 2.0,
                elevation_m: 10.0,
            },
        ];

        let simplified = simplify_cross_section(&points);
        assert!(simplified.iter().any(|p| p.offset_m == 0.0));
        assert!(simplified.len() >= 2);
    }
}
