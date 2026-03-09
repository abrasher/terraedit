use axum::extract::{Json, State};
use log::info;
use rand::distributions::Alphanumeric;
use rand::Rng;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;
use utoipa::ToSchema;

use crate::buildings;
use crate::editing::EditSession;
use crate::error::{ApiError, ApiResult};
use crate::processing::cog::{convert_to_cog, read_cog_metadata, CogMetadata};
use crate::project::validate_project_name;
use crate::project::ProjectJson;
use crate::AppState;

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
    pub last_extent: Option<Option<[f64; 4]>>,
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
        (status = 500, body = ApiErrorResponse)
    )
)]
pub async fn list_projects(State(state): State<Arc<AppState>>) -> ApiResult<Vec<ProjectSummary>> {
    let projects = state.project_manager.list_projects_async().await;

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
        (status = 400, body = ApiErrorResponse),
        (status = 409, body = ApiErrorResponse),
        (status = 500, body = ApiErrorResponse)
    )
)]
pub async fn create_project(
    State(state): State<Arc<AppState>>,
    Json(payload): Json<CreateProjectRequest>,
) -> ApiResult<ProjectOpenResponse> {
    let mgr = &state.project_manager;

    let project_id = new_project_id();
    let project_name = validate_project_name(&payload.name)
        .map_err(|e| ApiError::bad_request(format!("Invalid project name: {}", e)))?;

    let mut project = mgr
        .create_project_skeleton_async(&project_name, &project_id, &payload.dtm_path)
        .await
        .map_err(|e| {
            if e.contains("already exists") {
                ApiError::project_already_exists(e)
            } else {
                ApiError::internal(format!("create_project: {}", e))
            }
        })?;

    let project_dir = mgr.project_dir(&project.name);
    let cog_abs_path = project_dir.join("terrain.cog.tif");
    let cog_abs_str = cog_abs_path
        .to_str()
        .ok_or_else(|| ApiError::new(crate::error::ApiErrorKind::InvalidUtf8Path))?;

    let conversion = convert_to_cog(&payload.dtm_path, cog_abs_str)
        .map_err(|e| ApiError::internal(format!("create_project: {}", e)))?;

    let cog_metadata = read_cog_metadata(&conversion.output_path)
        .map_err(|e| ApiError::internal(format!("create_project: {}", e)))?;

    // Activate in tile server
    state
        .tile_server_runtime
        .set_active(
            Arc::new(
                crate::tile_server::TileServerState::open(&conversion.output_path)
                    .await
                    .map_err(|e| ApiError::internal(format!("create_project: {}", e)))?,
            ),
            conversion.output_path.clone(),
            project_id.clone(),
        )
        .await;

    mgr.write_project_with_cog_async(
        &mut project,
        "terrain.cog.tif".to_string(),
        cog_metadata.epsg.clone(),
    )
    .await
    .map_err(|e| ApiError::internal(format!("create_project: {}", e)))?;

    // Load edits (empty for new project) and persist initial empty state
    let session = EditSession::default();
    state
        .edit_store
        .set_session(project.project_id.clone(), session)
        .await;

    // Persist initial empty edits file with new schema
    let edits_file = crate::storage::edits::EditsFileV1::empty();
    crate::storage::edits::save_edits_file_async(&project_dir, &edits_file)
        .await
        .map_err(|e| ApiError::internal(format!("create_project: {}", e)))?;

    // Initialize buildings storage/session.
    buildings::ensure_buildings_initialized(&project_dir)
        .map_err(|e| ApiError::internal(format!("create_project: {}", e)))?;
    let buildings_session = buildings::load_building_session(&project_dir)
        .map_err(|e| ApiError::internal(format!("create_project: {}", e)))?;
    state
        .building_store
        .set_session(project.project_id.clone(), buildings_session)
        .await;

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
        (status = 404, body = ApiErrorResponse),
        (status = 500, body = ApiErrorResponse)
    )
)]
pub async fn open_project(
    State(state): State<Arc<AppState>>,
    Json(payload): Json<OpenProjectRequest>,
) -> ApiResult<ProjectOpenResponse> {
    let open_start = Instant::now();
    let mgr = &state.project_manager;

    let project = mgr
        .find_project_by_id_async(&payload.project_id)
        .await
        .map_err(|e| ApiError::project_not_found(format!("open_project: {}", e)))?;

    let cog_path = mgr
        .resolve_project_cog_path(&project)
        .map_err(|e| ApiError::internal(format!("open_project: {}", e)))?
        .to_string_lossy()
        .to_string();

    let project_dir = mgr.project_dir(&project.name);
    let active_project_id = state.tile_server_runtime.active_project_id().await;
    let is_already_active = active_project_id.as_deref() == Some(payload.project_id.as_str());

    info!(
        "open_project: begin project_id={}, already_active={}",
        payload.project_id, is_already_active
    );

    if is_already_active {
        let branch_start = Instant::now();
        let session_exists = state
            .edit_store
            .get_session(&payload.project_id)
            .await
            .is_some();
        let buildings_session_exists = state
            .building_store
            .get_session(&payload.project_id)
            .await
            .is_some();

        let metadata_start = Instant::now();
        let cog_metadata = read_cog_metadata_async(cog_path.clone()).await?;
        let metadata_elapsed = metadata_start.elapsed();

        let edits_elapsed;
        if !session_exists {
            let edits_start = Instant::now();
            let session = load_edit_session_async(project_dir.clone()).await?;
            state
                .edit_store
                .set_session(project.project_id.clone(), session)
                .await;
            edits_elapsed = edits_start.elapsed();
        } else {
            edits_elapsed = std::time::Duration::ZERO;
        }

        let buildings_elapsed;
        if !buildings_session_exists {
            let buildings_start = Instant::now();
            let buildings_session =
                crate::api::buildings::load_building_session_async(project_dir.clone()).await?;
            state
                .building_store
                .set_session(project.project_id.clone(), buildings_session)
                .await;
            buildings_elapsed = buildings_start.elapsed();
        } else {
            buildings_elapsed = std::time::Duration::ZERO;
        }

        info!(
            "open_project: reused active project_id={}, name={}, session_reloaded={}, buildings_session_reloaded={}, metadata_ms={}, edits_load_ms={}, buildings_load_ms={}, branch_total_ms={}, total_ms={}",
            project.project_id,
            project.name,
            !session_exists,
            !buildings_session_exists,
            metadata_elapsed.as_millis(),
            edits_elapsed.as_millis(),
            buildings_elapsed.as_millis(),
            branch_start.elapsed().as_millis(),
            open_start.elapsed().as_millis()
        );

        return Ok(Json(ProjectOpenResponse {
            project,
            cog_metadata,
        }));
    }

    let branch_start = Instant::now();
    let project_dir_for_edits = project_dir.clone();
    let project_dir_for_buildings = project_dir.clone();
    let (metadata_result, tile_result, edits_result, buildings_result) = tokio::try_join!(
        async {
            let part_start = Instant::now();
            let metadata = read_cog_metadata_async(cog_path.clone()).await?;
            Ok::<_, ApiError>((metadata, part_start.elapsed()))
        },
        async {
            let part_start = Instant::now();
            let tile_state = crate::tile_server::TileServerState::open(&cog_path)
                .await
                .map_err(|e| ApiError::internal(format!("open_project: {}", e)))?;
            Ok::<_, ApiError>((tile_state, part_start.elapsed()))
        },
        async {
            let part_start = Instant::now();
            let session = load_edit_session_async(project_dir_for_edits).await?;
            Ok::<_, ApiError>((session, part_start.elapsed()))
        },
        async {
            let part_start = Instant::now();
            let buildings_session =
                crate::api::buildings::load_building_session_async(project_dir_for_buildings)
                    .await?;
            Ok::<_, ApiError>((buildings_session, part_start.elapsed()))
        }
    )?;

    let (cog_metadata, metadata_elapsed) = metadata_result;
    let (tile_state, tile_elapsed) = tile_result;
    let (session, edits_elapsed) = edits_result;
    let (buildings_session, buildings_elapsed) = buildings_result;

    state
        .tile_server_runtime
        .set_active(
            Arc::new(tile_state),
            cog_path.clone(),
            payload.project_id.clone(),
        )
        .await;

    state
        .edit_store
        .set_session(project.project_id.clone(), session)
        .await;
    state
        .building_store
        .set_session(project.project_id.clone(), buildings_session)
        .await;

    info!(
        "open_project: activated project_id={}, name={}, metadata_ms={}, tile_state_open_ms={}, edits_load_ms={}, buildings_load_ms={}, branch_total_ms={}, total_ms={}",
        project.project_id,
        project.name,
        metadata_elapsed.as_millis(),
        tile_elapsed.as_millis(),
        edits_elapsed.as_millis(),
        buildings_elapsed.as_millis(),
        branch_start.elapsed().as_millis(),
        open_start.elapsed().as_millis()
    );

    Ok(Json(ProjectOpenResponse {
        project,
        cog_metadata,
    }))
}

async fn read_cog_metadata_async(cog_path: String) -> Result<CogMetadata, ApiError> {
    tokio::task::spawn_blocking(move || read_cog_metadata(&cog_path))
        .await
        .map_err(|e| ApiError::internal(format!("open_project: metadata task join error: {}", e)))?
        .map_err(|e| ApiError::internal(format!("open_project: {}", e)))
}

async fn load_edit_session_async(project_dir: PathBuf) -> Result<EditSession, ApiError> {
    let edits = crate::storage::edits::load_edits_file_async(project_dir)
        .await
        .map_err(|e| ApiError::internal(format!("open_project: {}", e)))?;

    EditSession::from_features_with_metadata(
        edits.features,
        Some(edits.layer_order),
        Some(edits.layer_names),
        Some(edits.edit_version),
    )
    .map_err(|e| ApiError::internal(format!("open_project: {}", e)))
}

#[utoipa::path(
    post,
    path = "/api/projects/update",
    request_body = UpdateProjectRequest,
    responses(
        (status = 200, body = UpdateProjectResponse),
        (status = 404, body = ApiErrorResponse),
        (status = 500, body = ApiErrorResponse)
    )
)]
pub async fn update_project(
    State(state): State<Arc<AppState>>,
    Json(payload): Json<UpdateProjectRequest>,
) -> ApiResult<UpdateProjectResponse> {
    let mgr = &state.project_manager;

    let mut project = mgr
        .find_project_by_id_async(&payload.project_id)
        .await
        .map_err(|e| ApiError::project_not_found(format!("update_project: {}", e)))?;

    // Update fields if provided
    if let Some(color_ramp_locked) = payload.color_ramp_locked {
        project.color_ramp_locked = color_ramp_locked;
    }

    if let Some(locked_elevation_range) = payload.locked_elevation_range {
        project.locked_elevation_range = locked_elevation_range;
    }

    if let Some(last_extent) = payload.last_extent {
        project.last_extent = last_extent;
    }

    // Update timestamp
    project.updated_at = now_ms();

    // Write to disk
    mgr.write_project_async(&project)
        .await
        .map_err(|e| ApiError::internal(format!("update_project: {}", e)))?;

    info!(
        "update_project: updated project_id={}, name={}, color_ramp_locked={}, locked_elevation_range={:?}, last_extent={:?}",
        project.project_id,
        project.name,
        project.color_ramp_locked,
        project.locked_elevation_range,
        project.last_extent
    );

    Ok(Json(UpdateProjectResponse { project }))
}

#[utoipa::path(
    get,
    path = "/api/projects/root",
    responses(
        (status = 200, body = ProjectsRootResponse),
        (status = 500, body = ApiErrorResponse)
    )
)]
pub async fn get_projects_root(
    State(state): State<Arc<AppState>>,
) -> ApiResult<ProjectsRootResponse> {
    let path = state
        .project_manager
        .projects_root()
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
