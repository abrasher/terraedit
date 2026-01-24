//! Edit API endpoints per the edit-persistence specification.
//!
//! All endpoints operate on the active project (no project_id parameter).
//! All mutation endpoints return EditsSnapshot and persist to disk.

use crate::AppState;
use crate::editing::sample::{ElevationSampler, sample_line_endpoints};
use crate::editing::{EditSession, EditsSnapshot};
use crate::storage::edits::{EditFeature, EditProperties, EditsFileV1, save_edits_file};
use axum::{
    extract::{Json, State},
    http::StatusCode,
};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use utoipa::ToSchema;

/// Error response per spec.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct ApiError {
    pub error: ApiErrorBody,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct ApiErrorBody {
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<serde_json::Value>,
}

impl ApiError {
    fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            error: ApiErrorBody {
                code: code.to_string(),
                message: message.into(),
                details: None,
            },
        }
    }

    fn no_active_project() -> Self {
        Self::new("NO_ACTIVE_PROJECT", "No active project is open")
    }

    fn bad_request(message: impl Into<String>) -> Self {
        Self::new("BAD_REQUEST", message)
    }

    fn internal(message: impl Into<String>) -> Self {
        Self::new("INTERNAL_ERROR", message)
    }
}

type ApiResult<T> = Result<Json<T>, (StatusCode, Json<ApiError>)>;

fn api_err(status: StatusCode, error: ApiError) -> (StatusCode, Json<ApiError>) {
    (status, Json(error))
}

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

// ============================================================================
// Helper: Get active project context
// ============================================================================

struct ActiveProjectContext {
    project_id: String,
    project_name: String,
    project_dir: std::path::PathBuf,
    cog_path: Option<std::path::PathBuf>,
}

async fn get_active_project(state: &AppState) -> Result<ActiveProjectContext, (StatusCode, Json<ApiError>)> {
    let project_id = state
        .tile_server_runtime
        .active_project_id()
        .await
        .ok_or_else(|| api_err(StatusCode::CONFLICT, ApiError::no_active_project()))?;

    let project = state
        .project_manager
        .find_project_by_id(&project_id)
        .map_err(|e| api_err(StatusCode::CONFLICT, ApiError::new("PROJECT_NOT_FOUND", e)))?;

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
// Helper: Persist session to disk
// ============================================================================

fn persist_session(
    session: &EditSession,
    project_dir: &std::path::Path,
) -> Result<(), String> {
    let features = session.ordered_raw_features()?;

    let file = EditsFileV1 {
        schema_version: crate::project::schema::EDITS_GEOJSON_SCHEMA_VERSION_V1,
        collection_type: "FeatureCollection".to_string(),
        crs: None,
        edit_version: session.edit_version,
        layer_order: session.layer_order.clone(),
        layer_names: session.layer_names.clone(),
        features,
    };

    save_edits_file(project_dir, &file)?;
    Ok(())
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
// Endpoints
// ============================================================================

/// GET /api/edits/snapshot - Returns current edit state snapshot.
#[utoipa::path(
    get,
    path = "/api/edits/snapshot",
    responses(
        (status = 200, body = EditsSnapshot),
        (status = 409, body = ApiError, description = "No active project"),
        (status = 500, body = ApiError, description = "Internal error")
    )
)]
pub async fn snapshot(
    State(state): State<Arc<AppState>>,
) -> ApiResult<EditsSnapshot> {
    let ctx = get_active_project(&state).await?;

    let sessions = state.edit_store.sessions.lock().unwrap();
    let session = sessions
        .get(&ctx.project_id)
        .ok_or_else(|| api_err(StatusCode::CONFLICT, ApiError::no_active_project()))?;

    let snap = session_snapshot(session)
        .map_err(|e| api_err(StatusCode::INTERNAL_SERVER_ERROR, ApiError::internal(e)))?;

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
        (status = 400, body = ApiError, description = "Invalid input"),
        (status = 409, body = ApiError, description = "No active project"),
        (status = 500, body = ApiError, description = "Internal error")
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
            let sampler = ElevationSampler::new(&cog_str)
                .map_err(|e| api_err(StatusCode::INTERNAL_SERVER_ERROR, ApiError::internal(e)))?;
            maybe_sample_berm_elevations(&mut feature, |x, y| sampler.sample_at(x, y))
                .map_err(|e| api_err(StatusCode::BAD_REQUEST, ApiError::bad_request(e)))?;
        }
    }

    let snap = {
        let mut sessions = state.edit_store.sessions.lock().unwrap();
        let session = sessions
            .entry(ctx.project_id.clone())
            .or_insert_with(EditSession::default);

        session
            .upsert(feature, input.layer_name, None)
            .map_err(|e| api_err(StatusCode::BAD_REQUEST, ApiError::bad_request(e)))?;

        // Persist
        persist_session(session, &ctx.project_dir)
            .map_err(|e| api_err(StatusCode::INTERNAL_SERVER_ERROR, ApiError::internal(e)))?;

        session_snapshot(session)
            .map_err(|e| api_err(StatusCode::INTERNAL_SERVER_ERROR, ApiError::internal(e)))?
    };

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
        (status = 400, body = ApiError, description = "Invalid input"),
        (status = 409, body = ApiError, description = "No active project"),
        (status = 500, body = ApiError, description = "Internal error")
    )
)]
pub async fn remove_edit(
    State(state): State<Arc<AppState>>,
    Json(input): Json<RemoveEditInput>,
) -> ApiResult<EditsSnapshot> {
    let ctx = get_active_project(&state).await?;

    let snap = {
        let mut sessions = state.edit_store.sessions.lock().unwrap();
        let session = sessions
            .get_mut(&ctx.project_id)
            .ok_or_else(|| api_err(StatusCode::CONFLICT, ApiError::no_active_project()))?;

        session
            .remove(&input.edit_id, None)
            .map_err(|e| api_err(StatusCode::BAD_REQUEST, ApiError::bad_request(e)))?;

        persist_session(session, &ctx.project_dir)
            .map_err(|e| api_err(StatusCode::INTERNAL_SERVER_ERROR, ApiError::internal(e)))?;

        session_snapshot(session)
            .map_err(|e| api_err(StatusCode::INTERNAL_SERVER_ERROR, ApiError::internal(e)))?
    };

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
        (status = 400, body = ApiError, description = "Invalid input"),
        (status = 409, body = ApiError, description = "No active project"),
        (status = 500, body = ApiError, description = "Internal error")
    )
)]
pub async fn set_layer_order(
    State(state): State<Arc<AppState>>,
    Json(input): Json<SetLayerOrderInput>,
) -> ApiResult<EditsSnapshot> {
    let ctx = get_active_project(&state).await?;

    let snap = {
        let mut sessions = state.edit_store.sessions.lock().unwrap();
        let session = sessions
            .get_mut(&ctx.project_id)
            .ok_or_else(|| api_err(StatusCode::CONFLICT, ApiError::no_active_project()))?;

        session
            .set_layer_order(input.layer_ids, None)
            .map_err(|e| api_err(StatusCode::BAD_REQUEST, ApiError::bad_request(e)))?;

        persist_session(session, &ctx.project_dir)
            .map_err(|e| api_err(StatusCode::INTERNAL_SERVER_ERROR, ApiError::internal(e)))?;

        session_snapshot(session)
            .map_err(|e| api_err(StatusCode::INTERNAL_SERVER_ERROR, ApiError::internal(e)))?
    };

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
        (status = 400, body = ApiError, description = "Invalid input"),
        (status = 409, body = ApiError, description = "No active project"),
        (status = 500, body = ApiError, description = "Internal error")
    )
)]
pub async fn rename_layer(
    State(state): State<Arc<AppState>>,
    Json(input): Json<RenameLayerInput>,
) -> ApiResult<EditsSnapshot> {
    let ctx = get_active_project(&state).await?;

    let snap = {
        let mut sessions = state.edit_store.sessions.lock().unwrap();
        let session = sessions
            .get_mut(&ctx.project_id)
            .ok_or_else(|| api_err(StatusCode::CONFLICT, ApiError::no_active_project()))?;

        session
            .rename_layer(&input.edit_id, &input.name)
            .map_err(|e| api_err(StatusCode::BAD_REQUEST, ApiError::bad_request(e)))?;

        persist_session(session, &ctx.project_dir)
            .map_err(|e| api_err(StatusCode::INTERNAL_SERVER_ERROR, ApiError::internal(e)))?;

        session_snapshot(session)
            .map_err(|e| api_err(StatusCode::INTERNAL_SERVER_ERROR, ApiError::internal(e)))?
    };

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

/// POST /api/edits/clear - Clear all edits from the active project.
#[utoipa::path(
    post,
    path = "/api/edits/clear",
    request_body = ClearEditsInput,
    responses(
        (status = 200, body = EditsSnapshot),
        (status = 409, body = ApiError, description = "No active project"),
        (status = 500, body = ApiError, description = "Internal error")
    )
)]
pub async fn clear_edits(
    State(state): State<Arc<AppState>>,
    Json(_input): Json<ClearEditsInput>,
) -> ApiResult<EditsSnapshot> {
    let ctx = get_active_project(&state).await?;

    let snap = {
        let mut sessions = state.edit_store.sessions.lock().unwrap();
        let session = sessions
            .get_mut(&ctx.project_id)
            .ok_or_else(|| api_err(StatusCode::CONFLICT, ApiError::no_active_project()))?;

        session.clear();

        persist_session(session, &ctx.project_dir)
            .map_err(|e| api_err(StatusCode::INTERNAL_SERVER_ERROR, ApiError::internal(e)))?;

        session_snapshot(session)
            .map_err(|e| api_err(StatusCode::INTERNAL_SERVER_ERROR, ApiError::internal(e)))?
    };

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
    use super::maybe_sample_berm_elevations;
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

        maybe_sample_berm_elevations(&mut feature, |x, y| Some((x + y) as f32)).unwrap();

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
}
