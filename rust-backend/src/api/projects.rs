use axum::{
    extract::{Json, State},
    http::StatusCode,
};
use log::info;
use rand::Rng;
use rand::distributions::Alphanumeric;
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use utoipa::ToSchema;

use crate::AppState;
use crate::cog_pipeline::{CogMetadata, get_cog_metadata};
use crate::editing::EditSession;
use crate::project::ProjectJson;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSummary {
    pub project_id: String,
    pub name: String,
    pub updated_at: u64,
    pub cog_path: Option<String>,
    pub epsg: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateProjectRequest {
    pub name: String,
    pub dtm_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct OpenProjectRequest {
    pub project_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ProjectOpenResponse {
    pub project: ProjectJson,
    pub cog_metadata: CogMetadata,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProjectRequest {
    pub project_id: String,
    pub color_ramp_locked: Option<bool>,
    pub locked_elevation_range: Option<Option<[f64; 2]>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProjectResponse {
    pub project: ProjectJson,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ProjectsRootResponse {
    pub path: String,
}

#[utoipa::path(
    get,
    path = "/api/projects/list",
    responses(
        (status = 200, body = [ProjectSummary]),
        (status = 500, body = String)
    )
)]
pub async fn list_projects(
    State(state): State<Arc<AppState>>,
) -> Result<Json<Vec<ProjectSummary>>, (StatusCode, String)> {
    let projects = state.project_manager.list_projects();

    Ok(Json(
        projects
            .into_iter()
            .map(|p| ProjectSummary {
                project_id: p.project_id,
                name: p.name,
                updated_at: p.updated_at,
                cog_path: p.cog_path,
                epsg: p.epsg,
            })
            .collect(),
    ))
}

fn new_project_id() -> String {
    let suffix: String = rand::thread_rng()
        .sample_iter(&Alphanumeric)
        .take(12)
        .map(char::from)
        .collect();
    format!("proj_{}", suffix)
}

#[utoipa::path(
    post,
    path = "/api/projects/create",
    request_body = CreateProjectRequest,
    responses(
        (status = 200, body = ProjectOpenResponse),
        (status = 500, body = String)
    )
)]
pub async fn create_project(
    State(state): State<Arc<AppState>>,
    Json(payload): Json<CreateProjectRequest>,
) -> Result<Json<ProjectOpenResponse>, (StatusCode, String)> {
    let mgr = &state.project_manager;

    let project_id = new_project_id();
    let mut project = mgr
        .create_project_skeleton(&payload.name, &project_id, &payload.dtm_path)
        .map_err(|e| {
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("create_project: {}", e),
            )
        })?;

    let project_dir = mgr.project_dir(&project.name);
    let cog_abs_path = project_dir.join("terrain.cog.tif");

    let conversion =
        crate::cog_pipeline::convert_to_cog(&payload.dtm_path, cog_abs_path.to_str().unwrap())
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?;

    let cog_metadata = get_cog_metadata(&conversion.output_path)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?;

    // Activate in tile server
    state
        .tile_server_runtime
        .set_active(
            Arc::new(
                crate::tile_server::TileServerState::open(&conversion.output_path)
                    .await
                    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?,
            ),
            conversion.output_path.clone(),
            project_id.clone(),
        )
        .await;

    mgr.write_project_with_cog(
        &mut project,
        "terrain.cog.tif".to_string(),
        cog_metadata.epsg.clone(),
    )
    .map_err(|e| {
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("create_project: {}", e),
        )
    })?;

    // Load edits (empty for new project) and persist initial empty state
    let session = EditSession::default();
    {
        let mut sessions = state.edit_store.sessions.lock().unwrap();
        sessions.insert(project.project_id.clone(), session);
    }
    
    // Persist initial empty edits file with new schema
    let edits_file = crate::storage::edits::EditsFileV1::empty();
    crate::storage::edits::save_edits_file(&project_dir, &edits_file)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?;

    info!(
        "create_project: created and activated project_id={}, name={}",
        project.project_id, project.name
    );

    Ok(Json(ProjectOpenResponse {
        project,
        cog_metadata,
    }))
}

#[utoipa::path(
    post,
    path = "/api/projects/open",
    request_body = OpenProjectRequest,
    responses(
        (status = 200, body = ProjectOpenResponse),
        (status = 404, body = String),
        (status = 500, body = String)
    )
)]
pub async fn open_project(
    State(state): State<Arc<AppState>>,
    Json(payload): Json<OpenProjectRequest>,
) -> Result<Json<ProjectOpenResponse>, (StatusCode, String)> {
    let mgr = &state.project_manager;

    let project = mgr
        .find_project_by_id(&payload.project_id)
        .map_err(|e| (StatusCode::NOT_FOUND, format!("open_project: {}", e)))?;

    let cog_path = mgr
        .resolve_project_cog_path(&project)
        .map_err(|e| {
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("open_project: {}", e),
            )
        })?
        .to_string_lossy()
        .to_string();

    let cog_metadata =
        get_cog_metadata(&cog_path).map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?;

    // Activate in tile server
    state
        .tile_server_runtime
        .set_active(
            Arc::new(
                crate::tile_server::TileServerState::open(&cog_path)
                    .await
                    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?,
            ),
            cog_path.clone(),
            payload.project_id.clone(),
        )
        .await;

    // Load edits with metadata (layer_order, layer_names, edit_version)
    let project_dir = mgr.project_dir(&project.name);
    let edits = crate::storage::edits::load_edits_file(&project_dir)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?;

    let session = EditSession::from_features_with_metadata(
        edits.features,
        Some(edits.layer_order),
        Some(edits.layer_names),
        Some(edits.edit_version),
    )
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?;

    state
        .edit_store
        .sessions
        .lock()
        .unwrap()
        .insert(project.project_id.clone(), session);

    info!(
        "open_project: activated project_id={}, name={}",
        project.project_id, project.name
    );

    Ok(Json(ProjectOpenResponse {
        project,
        cog_metadata,
    }))
}

#[utoipa::path(
    post,
    path = "/api/projects/update",
    request_body = UpdateProjectRequest,
    responses(
        (status = 200, body = UpdateProjectResponse),
        (status = 404, body = String),
        (status = 500, body = String)
    )
)]
pub async fn update_project(
    State(state): State<Arc<AppState>>,
    Json(payload): Json<UpdateProjectRequest>,
) -> Result<Json<UpdateProjectResponse>, (StatusCode, String)> {
    let mgr = &state.project_manager;

    let mut project = mgr
        .find_project_by_id(&payload.project_id)
        .map_err(|e| (StatusCode::NOT_FOUND, format!("update_project: {}", e)))?;

    // Update fields if provided
    if let Some(color_ramp_locked) = payload.color_ramp_locked {
        project.color_ramp_locked = color_ramp_locked;
    }

    if let Some(locked_elevation_range) = payload.locked_elevation_range {
        project.locked_elevation_range = locked_elevation_range;
    }

    // Update timestamp
    project.updated_at = now_ms();

    // Write to disk
    mgr.write_project(&project)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, format!("update_project: {}", e)))?;

    info!(
        "update_project: updated project_id={}, name={}, color_ramp_locked={}, locked_elevation_range={:?}",
        project.project_id,
        project.name,
        project.color_ramp_locked,
        project.locked_elevation_range
    );

    Ok(Json(UpdateProjectResponse { project }))
}

#[utoipa::path(
    get,
    path = "/api/projects/root",
    responses(
        (status = 200, body = ProjectsRootResponse),
        (status = 500, body = String)
    )
)]
pub async fn get_projects_root(
    State(state): State<Arc<AppState>>,
) -> Result<Json<ProjectsRootResponse>, (StatusCode, String)> {
    let path = state.project_manager.projects_root()
        .to_string_lossy()
        .to_string();
    Ok(Json(ProjectsRootResponse { path }))
}

fn now_ms() -> u64 {
    let dur = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    dur.as_millis() as u64
}

#[cfg(test)]
mod tests {
    use super::ProjectSummary;

    #[test]
    fn project_summary_serializes_camel_case_fields() {
        let summary = ProjectSummary {
            project_id: "proj_123".to_string(),
            name: "Test Project".to_string(),
            updated_at: 123,
            cog_path: Some("/tmp/terrain.cog.tif".to_string()),
            epsg: Some("EPSG:26917".to_string()),
        };

        let value = serde_json::to_value(summary).expect("serialize ProjectSummary");

        assert!(value.get("projectId").is_some());
        assert!(value.get("updatedAt").is_some());
        assert!(value.get("cogPath").is_some());
        assert!(value.get("project_id").is_none());
        assert!(value.get("updated_at").is_none());
        assert!(value.get("cog_path").is_none());
    }
}
