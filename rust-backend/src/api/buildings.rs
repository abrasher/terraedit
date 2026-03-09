use crate::buildings::{
    ensure_buildings_initialized, extract_buildings_from_geojson, load_building_session,
    make_building_feature, now_ms, parse_polygon_geometry, sample_max_ground_in_polygon,
    save_building_session_async, BuildingFeature, BuildingImportGroupSummary,
    BuildingMutationResponse, BuildingSummary, BuildingsImportResult, BuildingsSnapshot,
    NewBuildingInput,
};
use crate::editing::sample::ElevationSampler;
use crate::error::{ApiError, ApiResult};
use crate::AppState;
use axum::extract::{Json, State};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use utoipa::ToSchema;

struct ActiveProjectContext {
    project_id: String,
    project_dir: PathBuf,
    cog_path: PathBuf,
    epsg: Option<String>,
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
        .map_err(|e| ApiError::internal(format!("active project COG path: {}", e)))?;

    Ok(ActiveProjectContext {
        project_id,
        project_dir,
        cog_path,
        epsg: project.epsg,
    })
}

async fn ensure_session_loaded(state: &AppState, ctx: &ActiveProjectContext) -> Result<(), ApiError> {
    if state
        .building_store
        .get_session(&ctx.project_id)
        .await
        .is_some()
    {
        return Ok(());
    }

    let session = load_building_session(&ctx.project_dir)
        .map_err(|e| ApiError::internal(format!("load building session: {}", e)))?;
    state
        .building_store
        .set_session(ctx.project_id.clone(), session)
        .await;
    Ok(())
}

async fn edit_version_for_project(state: &AppState, project_id: &str) -> u64 {
    state
        .edit_store
        .get_session(project_id)
        .await
        .map(|session| session.edit_version)
        .unwrap_or(0)
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BuildingsListInput {
    #[serde(default)]
    pub offset: Option<usize>,
    #[serde(default)]
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BuildingsListResponse {
    pub items: Vec<BuildingSummary>,
    pub snapshot: BuildingsSnapshot,
    pub terrain_version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BuildingQueryInput {
    pub extent_native: [f64; 4],
    #[serde(default)]
    pub offset: Option<usize>,
    #[serde(default)]
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BuildingQueryResponse {
    pub items: Vec<BuildingFeature>,
    pub snapshot: BuildingsSnapshot,
    pub terrain_version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema, Default)]
#[serde(rename_all = "camelCase")]
pub struct BuildingsGroupsInput {}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BuildingsGroupsResponse {
    pub groups: Vec<BuildingImportGroupSummary>,
    pub snapshot: BuildingsSnapshot,
    pub terrain_version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BuildingsImportInput {
    pub shapefile_path: String,
    #[serde(default)]
    pub height_field: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateBuildingInput {
    pub geometry: serde_json::Value,
    #[serde(default)]
    pub height_m: Option<f64>,
    #[serde(default)]
    pub enabled: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateBuildingGeometryInput {
    pub building_id: String,
    pub geometry: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct RemoveBuildingInput {
    pub building_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SetBuildingEnabledInput {
    pub building_id: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SetBuildingHeightInput {
    pub building_id: String,
    pub height_m: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ClearBuildingHeightOverrideInput {
    pub building_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SetGroupHeightOverrideInput {
    pub group_id: String,
    #[serde(default)]
    pub height_m: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SetBuildingsLayerLockInput {
    pub layer_locked: bool,
}

#[utoipa::path(
    get,
    path = "/api/buildings/snapshot",
    responses(
        (status = 200, body = BuildingsSnapshot),
        (status = 409, body = ApiErrorResponse),
        (status = 500, body = ApiErrorResponse)
    )
)]
pub async fn buildings_snapshot(State(state): State<Arc<AppState>>) -> ApiResult<BuildingsSnapshot> {
    let ctx = get_active_project(&state).await?;
    ensure_session_loaded(&state, &ctx).await?;

    let session = state
        .building_store
        .get_session(&ctx.project_id)
        .await
        .unwrap_or_default();

    Ok(Json(session.snapshot()))
}

#[utoipa::path(
    post,
    path = "/api/buildings/list",
    request_body = BuildingsListInput,
    responses(
        (status = 200, body = BuildingsListResponse),
        (status = 409, body = ApiErrorResponse),
        (status = 500, body = ApiErrorResponse)
    )
)]
pub async fn list_buildings(
    State(state): State<Arc<AppState>>,
    Json(input): Json<BuildingsListInput>,
) -> ApiResult<BuildingsListResponse> {
    let ctx = get_active_project(&state).await?;
    ensure_session_loaded(&state, &ctx).await?;

    let offset = input.offset.unwrap_or(0);
    let limit = input.limit.unwrap_or(200).max(1);

    let session = state
        .building_store
        .get_session(&ctx.project_id)
        .await
        .unwrap_or_default();

    let edit_version = edit_version_for_project(&state, &ctx.project_id).await;

    Ok(Json(BuildingsListResponse {
        items: session.list(offset, limit),
        snapshot: session.snapshot(),
        terrain_version: session.terrain_version(edit_version),
    }))
}

#[utoipa::path(
    post,
    path = "/api/buildings/groups",
    request_body = BuildingsGroupsInput,
    responses(
        (status = 200, body = BuildingsGroupsResponse),
        (status = 409, body = ApiErrorResponse),
        (status = 500, body = ApiErrorResponse)
    )
)]
pub async fn list_building_groups(
    State(state): State<Arc<AppState>>,
    Json(_input): Json<BuildingsGroupsInput>,
) -> ApiResult<BuildingsGroupsResponse> {
    let ctx = get_active_project(&state).await?;
    ensure_session_loaded(&state, &ctx).await?;

    let session = state
        .building_store
        .get_session(&ctx.project_id)
        .await
        .unwrap_or_default();

    let edit_version = edit_version_for_project(&state, &ctx.project_id).await;

    Ok(Json(BuildingsGroupsResponse {
        groups: session.list_import_groups(),
        snapshot: session.snapshot(),
        terrain_version: session.terrain_version(edit_version),
    }))
}

#[utoipa::path(
    post,
    path = "/api/buildings/query",
    request_body = BuildingQueryInput,
    responses(
        (status = 200, body = BuildingQueryResponse),
        (status = 400, body = ApiErrorResponse),
        (status = 409, body = ApiErrorResponse),
        (status = 500, body = ApiErrorResponse)
    )
)]
pub async fn query_buildings(
    State(state): State<Arc<AppState>>,
    Json(input): Json<BuildingQueryInput>,
) -> ApiResult<BuildingQueryResponse> {
    let ctx = get_active_project(&state).await?;
    ensure_session_loaded(&state, &ctx).await?;

    if input.extent_native[0] >= input.extent_native[2] || input.extent_native[1] >= input.extent_native[3] {
        return Err(ApiError::bad_request("extent_native must be [minX,minY,maxX,maxY]"));
    }

    let bounds = crate::editing::coords::NativeBounds::new(
        input.extent_native[0],
        input.extent_native[1],
        input.extent_native[2],
        input.extent_native[3],
    );

    let offset = input.offset.unwrap_or(0);
    let limit = input.limit.unwrap_or(1000).max(1);

    let session = state
        .building_store
        .get_session(&ctx.project_id)
        .await
        .unwrap_or_default();

    let edit_version = edit_version_for_project(&state, &ctx.project_id).await;

    Ok(Json(BuildingQueryResponse {
        items: session.query_bounds(&bounds, offset, limit),
        snapshot: session.snapshot(),
        terrain_version: session.terrain_version(edit_version),
    }))
}

fn reproject_shapefile_to_geojson(
    shapefile_path: &Path,
    target_epsg: Option<&str>,
) -> Result<tempfile::TempPath, String> {
    let temp = tempfile::Builder::new()
        .prefix("buildings-import-")
        .suffix(".geojson")
        .tempfile()
        .map_err(|e| format!("create temp geojson: {}", e))?;

    let temp_path = temp.into_temp_path();

    let mut cmd = Command::new("ogr2ogr");
    cmd.arg("-f")
        .arg("GeoJSON")
        .arg(temp_path.as_ref() as &Path)
        .arg(shapefile_path);

    if let Some(epsg) = target_epsg {
        cmd.arg("-t_srs").arg(epsg);
    }

    let output = cmd
        .output()
        .map_err(|e| format!("run ogr2ogr: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("ogr2ogr failed: {}", stderr.trim()));
    }

    Ok(temp_path)
}

fn load_geojson(path: &Path) -> Result<serde_json::Value, String> {
    let data = std::fs::read_to_string(path)
        .map_err(|e| format!("read {}: {}", path.display(), e))?;
    serde_json::from_str(&data).map_err(|e| format!("parse {}: {}", path.display(), e))
}

#[utoipa::path(
    post,
    path = "/api/buildings/import_shapefile",
    request_body = BuildingsImportInput,
    responses(
        (status = 200, body = BuildingsImportResult),
        (status = 400, body = ApiErrorResponse),
        (status = 409, body = ApiErrorResponse),
        (status = 500, body = ApiErrorResponse)
    )
)]
pub async fn import_shapefile(
    State(state): State<Arc<AppState>>,
    Json(input): Json<BuildingsImportInput>,
) -> ApiResult<BuildingsImportResult> {
    let ctx = get_active_project(&state).await?;
    ensure_session_loaded(&state, &ctx).await?;

    let shapefile_path = PathBuf::from(&input.shapefile_path);
    if !shapefile_path.exists() {
        return Err(ApiError::bad_request(format!(
            "shapefile does not exist: {}",
            shapefile_path.display()
        )));
    }

    let extension = shapefile_path
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    if extension != "shp" {
        return Err(ApiError::bad_request("only .shp imports are supported"));
    }

    let temp_geojson = reproject_shapefile_to_geojson(&shapefile_path, ctx.epsg.as_deref())
        .map_err(|e| ApiError::internal(format!("import shapefile reprojection: {}", e)))?;

    let geojson = load_geojson(temp_geojson.as_ref())
        .map_err(|e| ApiError::internal(format!("import shapefile parse: {}", e)))?;

    let extracted = extract_buildings_from_geojson(&geojson, input.height_field.as_deref())
        .map_err(|e| ApiError::bad_request(format!("import shapefile geometry error: {}", e)))?;

    let sampler = ElevationSampler::new(
        ctx.cog_path
            .to_str()
            .ok_or_else(|| ApiError::internal("invalid COG path UTF-8"))?,
    )
    .map_err(|e| ApiError::internal(format!("create elevation sampler: {}", e)))?;

    let existing_hashes: HashSet<String> = state
        .building_store
        .get_session(&ctx.project_id)
        .await
        .map(|session| {
            session
                .raw_by_id
                .values()
                .map(|f| f.properties.geometry_hash.clone())
                .collect()
        })
        .unwrap_or_default();

    let mut new_features = Vec::new();
    let mut seen_hashes = existing_hashes;
    let import_id = format!("import-{}", now_ms());
    let mut exploded_parts = 0usize;
    let mut skipped_duplicates = 0usize;

    for (geometry, source_height_m, source_feature_id) in extracted {
        let polygon = parse_polygon_geometry(&geometry)
            .map_err(|e| ApiError::bad_request(format!("invalid polygon geometry: {}", e)))?;
        let hash = crate::buildings::canonical_geometry_hash(&polygon);

        if seen_hashes.contains(&hash) {
            skipped_duplicates += 1;
            continue;
        }

        let default_height_m = state
            .building_store
            .get_session(&ctx.project_id)
            .await
            .map(|s| s.default_height_m)
            .unwrap_or(crate::storage::buildings::DEFAULT_BUILDING_HEIGHT_M);

        let height_m = source_height_m.unwrap_or(default_height_m);
        let base_ground_m = sample_max_ground_in_polygon(&sampler, &polygon)
            .map_err(|e| ApiError::internal(format!("sample base ground: {}", e)))?;

        let feature = make_building_feature(NewBuildingInput {
            geometry,
            enabled: true,
            source_height_m,
            height_m,
            height_overridden: false,
            base_ground_m,
            source_import_id: Some(import_id.clone()),
            source_feature_id,
        })
        .map_err(|e| ApiError::internal(format!("build imported feature: {}", e)))?;

        seen_hashes.insert(feature.properties.geometry_hash.clone());
        new_features.push(feature);
        exploded_parts += 1;
    }

    let (mutated_count, new_session) = state
        .building_store
        .mutate_session(&ctx.project_id, |session| {
            let mut imported = 0usize;
            for feature in &new_features {
                let changed = session.upsert_feature(feature.clone())?;
                if changed {
                    imported += 1;
                }
            }
            Ok::<usize, String>(imported)
        })
        .await
        .map_err(|e| ApiError::internal(format!("import mutate session: {}", e)))?;

    save_building_session_async(&ctx.project_dir, &new_session)
        .await
        .map_err(|e| ApiError::internal(format!("persist imported buildings: {}", e)))?;

    state
        .tile_server_runtime
        .invalidate_building_cache_for_project(&ctx.project_id)
        .await;

    let edit_version = edit_version_for_project(&state, &ctx.project_id).await;

    Ok(Json(BuildingsImportResult {
        imported: mutated_count,
        skipped_duplicates,
        exploded_parts,
        snapshot: new_session.snapshot(),
        terrain_version: new_session.terrain_version(edit_version),
    }))
}

fn compute_base_ground_for_geometry(
    geometry: &serde_json::Value,
    sampler: &ElevationSampler,
) -> Result<f64, String> {
    let polygon = parse_polygon_geometry(geometry)?;
    sample_max_ground_in_polygon(sampler, &polygon)
}

#[utoipa::path(
    post,
    path = "/api/buildings/create",
    request_body = CreateBuildingInput,
    responses(
        (status = 200, body = BuildingMutationResponse),
        (status = 400, body = ApiErrorResponse),
        (status = 409, body = ApiErrorResponse),
        (status = 500, body = ApiErrorResponse)
    )
)]
pub async fn create_building(
    State(state): State<Arc<AppState>>,
    Json(input): Json<CreateBuildingInput>,
) -> ApiResult<BuildingMutationResponse> {
    let ctx = get_active_project(&state).await?;
    ensure_session_loaded(&state, &ctx).await?;

    let sampler = ElevationSampler::new(
        ctx.cog_path
            .to_str()
            .ok_or_else(|| ApiError::internal("invalid COG path UTF-8"))?,
    )
    .map_err(|e| ApiError::internal(format!("create elevation sampler: {}", e)))?;

    let default_height_m = state
        .building_store
        .get_session(&ctx.project_id)
        .await
        .map(|s| s.default_height_m)
        .unwrap_or(crate::storage::buildings::DEFAULT_BUILDING_HEIGHT_M);

    let requested_height = input.height_m.unwrap_or(default_height_m);
    if !requested_height.is_finite() || requested_height <= 0.0 {
        return Err(ApiError::bad_request("height_m must be positive"));
    }

    let base_ground_m = compute_base_ground_for_geometry(&input.geometry, &sampler)
        .map_err(|e| ApiError::bad_request(format!("invalid building geometry: {}", e)))?;

    let feature = make_building_feature(NewBuildingInput {
        geometry: input.geometry,
        enabled: input.enabled.unwrap_or(true),
        source_height_m: None,
        height_m: requested_height,
        height_overridden: input.height_m.is_some(),
        base_ground_m,
        source_import_id: None,
        source_feature_id: None,
    })
    .map_err(|e| ApiError::bad_request(format!("create building: {}", e)))?;

    let building_id = feature.properties.building_id.clone();

    let (_, new_session) = state
        .building_store
        .mutate_session(&ctx.project_id, |session| session.upsert_feature(feature.clone()))
        .await
        .map_err(|e| ApiError::internal(format!("create building mutate: {}", e)))?;

    save_building_session_async(&ctx.project_dir, &new_session)
        .await
        .map_err(|e| ApiError::internal(format!("persist building create: {}", e)))?;

    state
        .tile_server_runtime
        .invalidate_building_cache_for_project(&ctx.project_id)
        .await;

    let edit_version = edit_version_for_project(&state, &ctx.project_id).await;
    let building = new_session.raw_by_id.get(&building_id).cloned();

    Ok(Json(BuildingMutationResponse {
        snapshot: new_session.snapshot(),
        building,
        terrain_version: new_session.terrain_version(edit_version),
    }))
}

#[utoipa::path(
    post,
    path = "/api/buildings/update_geometry",
    request_body = UpdateBuildingGeometryInput,
    responses(
        (status = 200, body = BuildingMutationResponse),
        (status = 400, body = ApiErrorResponse),
        (status = 404, body = ApiErrorResponse),
        (status = 409, body = ApiErrorResponse),
        (status = 500, body = ApiErrorResponse)
    )
)]
pub async fn update_building_geometry(
    State(state): State<Arc<AppState>>,
    Json(input): Json<UpdateBuildingGeometryInput>,
) -> ApiResult<BuildingMutationResponse> {
    let ctx = get_active_project(&state).await?;
    ensure_session_loaded(&state, &ctx).await?;

    let sampler = ElevationSampler::new(
        ctx.cog_path
            .to_str()
            .ok_or_else(|| ApiError::internal("invalid COG path UTF-8"))?,
    )
    .map_err(|e| ApiError::internal(format!("create elevation sampler: {}", e)))?;

    let base_ground_m = compute_base_ground_for_geometry(&input.geometry, &sampler)
        .map_err(|e| ApiError::bad_request(format!("invalid building geometry: {}", e)))?;

    let (_, new_session) = state
        .building_store
        .mutate_session(&ctx.project_id, |session| {
            session.update_geometry(&input.building_id, input.geometry.clone(), base_ground_m)
        })
        .await
        .map_err(|e| ApiError::bad_request(format!("update geometry: {}", e)))?;

    save_building_session_async(&ctx.project_dir, &new_session)
        .await
        .map_err(|e| ApiError::internal(format!("persist building geometry update: {}", e)))?;

    state
        .tile_server_runtime
        .invalidate_building_cache_for_project(&ctx.project_id)
        .await;

    let edit_version = edit_version_for_project(&state, &ctx.project_id).await;

    Ok(Json(BuildingMutationResponse {
        snapshot: new_session.snapshot(),
        building: new_session.raw_by_id.get(&input.building_id).cloned(),
        terrain_version: new_session.terrain_version(edit_version),
    }))
}

#[utoipa::path(
    post,
    path = "/api/buildings/remove",
    request_body = RemoveBuildingInput,
    responses(
        (status = 200, body = BuildingMutationResponse),
        (status = 409, body = ApiErrorResponse),
        (status = 500, body = ApiErrorResponse)
    )
)]
pub async fn remove_building(
    State(state): State<Arc<AppState>>,
    Json(input): Json<RemoveBuildingInput>,
) -> ApiResult<BuildingMutationResponse> {
    let ctx = get_active_project(&state).await?;
    ensure_session_loaded(&state, &ctx).await?;

    let (_, new_session) = state
        .building_store
        .mutate_session(&ctx.project_id, |session| Ok::<bool, String>(session.remove(&input.building_id)))
        .await
        .map_err(|e| ApiError::internal(format!("remove building: {}", e)))?;

    save_building_session_async(&ctx.project_dir, &new_session)
        .await
        .map_err(|e| ApiError::internal(format!("persist remove building: {}", e)))?;

    state
        .tile_server_runtime
        .invalidate_building_cache_for_project(&ctx.project_id)
        .await;

    let edit_version = edit_version_for_project(&state, &ctx.project_id).await;

    Ok(Json(BuildingMutationResponse {
        snapshot: new_session.snapshot(),
        building: None,
        terrain_version: new_session.terrain_version(edit_version),
    }))
}

#[utoipa::path(
    post,
    path = "/api/buildings/set_enabled",
    request_body = SetBuildingEnabledInput,
    responses(
        (status = 200, body = BuildingMutationResponse),
        (status = 400, body = ApiErrorResponse),
        (status = 409, body = ApiErrorResponse),
        (status = 500, body = ApiErrorResponse)
    )
)]
pub async fn set_building_enabled(
    State(state): State<Arc<AppState>>,
    Json(input): Json<SetBuildingEnabledInput>,
) -> ApiResult<BuildingMutationResponse> {
    let ctx = get_active_project(&state).await?;
    ensure_session_loaded(&state, &ctx).await?;

    let (_, new_session) = state
        .building_store
        .mutate_session(&ctx.project_id, |session| {
            session.set_enabled(&input.building_id, input.enabled)
        })
        .await
        .map_err(|e| ApiError::bad_request(format!("set enabled: {}", e)))?;

    save_building_session_async(&ctx.project_dir, &new_session)
        .await
        .map_err(|e| ApiError::internal(format!("persist set enabled: {}", e)))?;

    state
        .tile_server_runtime
        .invalidate_building_cache_for_project(&ctx.project_id)
        .await;

    let edit_version = edit_version_for_project(&state, &ctx.project_id).await;

    Ok(Json(BuildingMutationResponse {
        snapshot: new_session.snapshot(),
        building: new_session.raw_by_id.get(&input.building_id).cloned(),
        terrain_version: new_session.terrain_version(edit_version),
    }))
}

#[utoipa::path(
    post,
    path = "/api/buildings/set_height",
    request_body = SetBuildingHeightInput,
    responses(
        (status = 200, body = BuildingMutationResponse),
        (status = 400, body = ApiErrorResponse),
        (status = 409, body = ApiErrorResponse),
        (status = 500, body = ApiErrorResponse)
    )
)]
pub async fn set_building_height(
    State(state): State<Arc<AppState>>,
    Json(input): Json<SetBuildingHeightInput>,
) -> ApiResult<BuildingMutationResponse> {
    let ctx = get_active_project(&state).await?;
    ensure_session_loaded(&state, &ctx).await?;

    let (_, new_session) = state
        .building_store
        .mutate_session(&ctx.project_id, |session| {
            session.set_height(&input.building_id, input.height_m)
        })
        .await
        .map_err(|e| ApiError::bad_request(format!("set height: {}", e)))?;

    save_building_session_async(&ctx.project_dir, &new_session)
        .await
        .map_err(|e| ApiError::internal(format!("persist set height: {}", e)))?;

    state
        .tile_server_runtime
        .invalidate_building_cache_for_project(&ctx.project_id)
        .await;

    let edit_version = edit_version_for_project(&state, &ctx.project_id).await;

    Ok(Json(BuildingMutationResponse {
        snapshot: new_session.snapshot(),
        building: new_session.raw_by_id.get(&input.building_id).cloned(),
        terrain_version: new_session.terrain_version(edit_version),
    }))
}

#[utoipa::path(
    post,
    path = "/api/buildings/clear_height_override",
    request_body = ClearBuildingHeightOverrideInput,
    responses(
        (status = 200, body = BuildingMutationResponse),
        (status = 400, body = ApiErrorResponse),
        (status = 409, body = ApiErrorResponse),
        (status = 500, body = ApiErrorResponse)
    )
)]
pub async fn clear_building_height_override(
    State(state): State<Arc<AppState>>,
    Json(input): Json<ClearBuildingHeightOverrideInput>,
) -> ApiResult<BuildingMutationResponse> {
    let ctx = get_active_project(&state).await?;
    ensure_session_loaded(&state, &ctx).await?;

    let (_, new_session) = state
        .building_store
        .mutate_session(&ctx.project_id, |session| {
            session.clear_height_override(&input.building_id)
        })
        .await
        .map_err(|e| ApiError::bad_request(format!("clear height override: {}", e)))?;

    save_building_session_async(&ctx.project_dir, &new_session)
        .await
        .map_err(|e| ApiError::internal(format!("persist clear height override: {}", e)))?;

    state
        .tile_server_runtime
        .invalidate_building_cache_for_project(&ctx.project_id)
        .await;

    let edit_version = edit_version_for_project(&state, &ctx.project_id).await;

    Ok(Json(BuildingMutationResponse {
        snapshot: new_session.snapshot(),
        building: new_session.raw_by_id.get(&input.building_id).cloned(),
        terrain_version: new_session.terrain_version(edit_version),
    }))
}

#[utoipa::path(
    post,
    path = "/api/buildings/set_group_height_override",
    request_body = SetGroupHeightOverrideInput,
    responses(
        (status = 200, body = BuildingMutationResponse),
        (status = 400, body = ApiErrorResponse),
        (status = 409, body = ApiErrorResponse),
        (status = 500, body = ApiErrorResponse)
    )
)]
pub async fn set_group_height_override(
    State(state): State<Arc<AppState>>,
    Json(input): Json<SetGroupHeightOverrideInput>,
) -> ApiResult<BuildingMutationResponse> {
    let ctx = get_active_project(&state).await?;
    ensure_session_loaded(&state, &ctx).await?;

    let (_, new_session) = state
        .building_store
        .mutate_session(&ctx.project_id, |session| {
            session.set_group_height_override(&input.group_id, input.height_m)
        })
        .await
        .map_err(|e| ApiError::bad_request(format!("set group height override: {}", e)))?;

    save_building_session_async(&ctx.project_dir, &new_session)
        .await
        .map_err(|e| ApiError::internal(format!("persist group height override: {}", e)))?;

    state
        .tile_server_runtime
        .invalidate_building_cache_for_project(&ctx.project_id)
        .await;

    let edit_version = edit_version_for_project(&state, &ctx.project_id).await;

    Ok(Json(BuildingMutationResponse {
        snapshot: new_session.snapshot(),
        building: None,
        terrain_version: new_session.terrain_version(edit_version),
    }))
}

#[utoipa::path(
    post,
    path = "/api/buildings/set_layer_lock",
    request_body = SetBuildingsLayerLockInput,
    responses(
        (status = 200, body = BuildingMutationResponse),
        (status = 409, body = ApiErrorResponse),
        (status = 500, body = ApiErrorResponse)
    )
)]
pub async fn set_layer_lock(
    State(state): State<Arc<AppState>>,
    Json(input): Json<SetBuildingsLayerLockInput>,
) -> ApiResult<BuildingMutationResponse> {
    let ctx = get_active_project(&state).await?;
    ensure_session_loaded(&state, &ctx).await?;

    let (_, new_session) = state
        .building_store
        .mutate_session(&ctx.project_id, |session| Ok::<bool, String>(session.set_layer_locked(input.layer_locked)))
        .await
        .map_err(|e| ApiError::internal(format!("set layer lock: {}", e)))?;

    save_building_session_async(&ctx.project_dir, &new_session)
        .await
        .map_err(|e| ApiError::internal(format!("persist layer lock: {}", e)))?;

    let edit_version = edit_version_for_project(&state, &ctx.project_id).await;

    Ok(Json(BuildingMutationResponse {
        snapshot: new_session.snapshot(),
        building: None,
        terrain_version: new_session.terrain_version(edit_version),
    }))
}

pub async fn load_building_session_async(project_dir: PathBuf) -> Result<crate::buildings::BuildingSession, ApiError> {
    ensure_buildings_initialized(&project_dir)
        .map_err(|e| ApiError::internal(format!("ensure buildings initialized: {}", e)))?;

    tokio::task::spawn_blocking(move || load_building_session(project_dir))
        .await
        .map_err(|e| ApiError::internal(format!("load building session join error: {}", e)))?
        .map_err(|e| ApiError::internal(format!("load building session: {}", e)))
}
