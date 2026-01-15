use crate::AppState;
use crate::editing::coords::NativeBounds;
use crate::editing::{EditSession, EditStore, ViewportContext};
use crate::storage::edits::EditFeature;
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
    with_session_mut(&state.edit_store, &input.project_id, |session| {
        let canonical_feature = session.upsert(input.feature, input.view_context)?;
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
