use crate::AppState;
use crate::editing::coords::NativeBounds;
use crate::editing::sample::{ElevationSampler, sample_line_endpoints};
use crate::editing::{EditSession, EditStore, ViewportContext};
use crate::storage::edits::{EditFeature, EditProperties};
use axum::{
    extract::{Json, Query, State},
    http::StatusCode,
};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use utoipa::{IntoParams, ToSchema};

#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct UpsertEditResponse {
    pub canonical_feature: EditFeature,
    pub edit_version: u64,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct EditVersionResponse {
    pub edit_version: u64,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct ProjectEditStateResponse {
    pub edit_version: u64,
    pub layer_order: Vec<String>,
    pub edits: Vec<EditFeature>,
    pub viewport_context: Option<ViewportContext>,
}

#[derive(Deserialize, ToSchema)]
pub struct UpsertEditInput {
    pub project_id: String,
    pub feature: EditFeature,
    pub view_context: Option<ViewportContext>,
}

#[derive(Deserialize, IntoParams)]
pub struct RemoveEditParams {
    pub project_id: String,
    pub edit_id: String,
    pub view_context: Option<ViewportContext>,
}

#[derive(Deserialize, IntoParams)]
pub struct ListEditsParams {
    pub project_id: String,
}

#[derive(Deserialize, ToSchema)]
pub struct ProjectViewportInput {
    pub project_id: String,
    pub server_z: u8,
    pub extent_native: NativeBounds,
}

fn with_session_mut<T>(
    store: &EditStore,
    project_id: &str,
    f: impl FnOnce(&mut EditSession) -> Result<T, String>,
) -> Result<T, String> {
    let mut sessions = store.sessions.lock().unwrap();
    let session = sessions
        .entry(project_id.to_string())
        .or_insert_with(EditSession::default);
    f(session)
}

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

#[utoipa::path(
    post,
    path = "/api/edits/upsert",
    request_body = UpsertEditInput,
    responses(
        (status = 200, body = UpsertEditResponse),
        (status = 500, body = String)
    )
)]
pub async fn upsert_edit(
    State(state): State<Arc<AppState>>,
    Json(input): Json<UpsertEditInput>,
) -> Result<Json<UpsertEditResponse>, (StatusCode, String)> {
    let mut feature = input.feature;

    if berm_needs_sampling(&feature) {
        let project = state
            .project_manager
            .find_project_by_id(&input.project_id)
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?;
        let cog_path = state
            .project_manager
            .resolve_project_cog_path(&project)
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?;
        let cog_path = cog_path
            .to_str()
            .ok_or_else(|| (StatusCode::INTERNAL_SERVER_ERROR, "Invalid COG path".to_string()))?;
        let sampler = ElevationSampler::new(cog_path)
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?;
        maybe_sample_berm_elevations(&mut feature, |x, y| sampler.sample_at(x, y))
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?;
    }

    with_session_mut(&state.edit_store, &input.project_id, |session| {
        let canonical_feature = session.upsert(feature, input.view_context)?;
        Ok(Json(UpsertEditResponse {
            canonical_feature,
            edit_version: session.edit_version,
        }))
    })
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))
}

#[utoipa::path(
    post,
    path = "/api/edits/remove",
    params(RemoveEditParams),
    responses(
        (status = 200, body = EditVersionResponse),
        (status = 500, body = String)
    )
)]
pub async fn remove_edit(
    State(state): State<Arc<AppState>>,
    Query(params): Query<RemoveEditParams>,
) -> Result<Json<EditVersionResponse>, (StatusCode, String)> {
    with_session_mut(&state.edit_store, &params.project_id, |session| {
        session.remove(&params.edit_id, params.view_context)?;
        Ok(Json(EditVersionResponse {
            edit_version: session.edit_version,
        }))
    })
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))
}

#[utoipa::path(
    get,
    path = "/api/edits/list",
    params(ListEditsParams),
    responses(
        (status = 200, body = [EditFeature]),
        (status = 500, body = String)
    )
)]
pub async fn list_edits(
    State(state): State<Arc<AppState>>,
    Query(params): Query<ListEditsParams>,
) -> Result<Json<Vec<EditFeature>>, (StatusCode, String)> {
    let sessions = state.edit_store.sessions.lock().unwrap();
    if let Some(session) = sessions.get(&params.project_id) {
        session
            .ordered_raw_features()
            .map(Json)
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))
    } else {
        Ok(Json(Vec::new()))
    }
}

#[derive(Deserialize, IntoParams)]
pub struct ClearProjectEditsParams {
    pub project_id: String,
}

#[utoipa::path(
    post,
    path = "/api/edits/clear",
    params(ClearProjectEditsParams),
    responses(
        (status = 200, body = EditVersionResponse),
        (status = 500, body = String)
    )
)]
pub async fn clear_project_edits(
    State(state): State<Arc<AppState>>,
    Query(params): Query<ClearProjectEditsParams>,
) -> Result<Json<EditVersionResponse>, (StatusCode, String)> {
    with_session_mut(&state.edit_store, &params.project_id, |session| {
        session.raw_by_id.clear();
        session.compiled_by_id.clear();
        session.layer_order.clear();
        session.edit_version += 1;
        Ok(Json(EditVersionResponse {
            edit_version: session.edit_version,
        }))
    })
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))
}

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

#[derive(Deserialize, ToSchema)]
pub struct SetLayerOrderInput {
    pub project_id: String,
    pub layer_ids: Vec<String>,
    pub view_context: Option<ViewportContext>,
}

#[utoipa::path(
    post,
    path = "/api/edits/set_layer_order",
    request_body = SetLayerOrderInput,
    responses(
        (status = 200, body = EditVersionResponse),
        (status = 500, body = String)
    )
)]
pub async fn set_layer_order(
    State(state): State<Arc<AppState>>,
    Json(input): Json<SetLayerOrderInput>,
) -> Result<Json<EditVersionResponse>, (StatusCode, String)> {
    with_session_mut(&state.edit_store, &input.project_id, |session| {
        session.set_layer_order(input.layer_ids, input.view_context)?;
        Ok(Json(EditVersionResponse {
            edit_version: session.edit_version,
        }))
    })
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))
}
