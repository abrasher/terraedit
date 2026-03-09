use std::fs;
use std::path::Path;
use utoipa::OpenApi;

#[derive(OpenApi)]
#[openapi(
    info(title = "TerraEdit Backend API", version = "0.1.0"),
    paths(
        crate::api::dtm::dtm_metadata,
        crate::api::dtm::dtm_to_cog,
        crate::api::projects::list_projects,
        crate::api::projects::create_project,
        crate::api::projects::open_project,
        crate::api::projects::update_project,
        // Buildings
        crate::api::buildings::buildings_snapshot,
        crate::api::buildings::import_shapefile,
        crate::api::buildings::query_buildings,
        crate::api::buildings::list_building_groups,
        crate::api::buildings::create_building,
        crate::api::buildings::update_building_geometry,
        crate::api::buildings::remove_building,
        crate::api::buildings::set_building_enabled,
        crate::api::buildings::set_building_height,
        crate::api::buildings::clear_building_height_override,
        crate::api::buildings::set_group_height_override,
        crate::api::buildings::set_layer_lock,
        crate::api::buildings::list_buildings,
        // Edit endpoints (all operate on active project)
        crate::api::edits::snapshot,
        crate::api::edits::upsert_edit,
        crate::api::edits::remove_edit,
        crate::api::edits::clear_edits,
        crate::api::edits::set_layer_order,
        crate::api::edits::rename_layer,
        crate::api::edits::sample_cross_section,
        crate::api::edits::sample_elevation,
    ),
    components(
        schemas(
            // DTM
            crate::api::dtm::ConvertInput,
            crate::api::dtm::ConvertResult,
            // Projects
            crate::api::projects::ProjectSummary,
            crate::api::projects::CreateProjectRequest,
            crate::api::projects::OpenProjectRequest,
            crate::api::projects::ProjectOpenResponse,
            crate::api::projects::UpdateProjectRequest,
            crate::api::projects::UpdateProjectResponse,
            // Buildings - request/response types
            crate::api::buildings::BuildingsImportInput,
            crate::buildings::BuildingsImportResult,
            crate::api::buildings::BuildingQueryInput,
            crate::api::buildings::BuildingQueryResponse,
            crate::api::buildings::BuildingsGroupsInput,
            crate::api::buildings::BuildingsGroupsResponse,
            crate::api::buildings::BuildingsListInput,
            crate::api::buildings::BuildingsListResponse,
            crate::api::buildings::CreateBuildingInput,
            crate::api::buildings::UpdateBuildingGeometryInput,
            crate::api::buildings::RemoveBuildingInput,
            crate::api::buildings::SetBuildingEnabledInput,
            crate::api::buildings::SetBuildingHeightInput,
            crate::api::buildings::ClearBuildingHeightOverrideInput,
            crate::api::buildings::SetGroupHeightOverrideInput,
            crate::api::buildings::SetBuildingsLayerLockInput,
            // Edits - request types
            crate::api::edits::UpsertEditInput,
            crate::api::edits::RemoveEditInput,
            crate::api::edits::SetLayerOrderInput,
            crate::api::edits::RenameLayerInput,
            crate::api::edits::ClearEditsInput,
            crate::api::edits::SampleCrossSectionRequest,
            crate::api::edits::SampleCrossSectionResponse,
            crate::api::edits::SampleElevationRequest,
            crate::api::edits::SampleElevationResponse,
            // Edits - response types
            crate::error::ApiErrorBody,
            crate::error::ApiErrorResponse,
            crate::editing::EditsSnapshot,
            crate::buildings::BuildingFeature,
            crate::buildings::BuildingProperties,
            crate::buildings::BuildingSummary,
            crate::buildings::BuildingImportGroupSummary,
            crate::buildings::BuildingsSnapshot,
            crate::buildings::BuildingMutationResponse,
            // Edit feature types
            crate::storage::edits::EditFeature,
            crate::storage::edits::EditProperties,
            crate::storage::edits::BermProperties,
            crate::storage::edits::RegionProperties,
            crate::storage::edits::RegionControlPoint,
            crate::storage::edits::ChannelProperties,
            crate::editing::channel::CrossSection,
            crate::editing::channel::CrossSectionPoint,
            crate::editing::channel::ChannelMode,
            crate::storage::edits::EditsFileV1,
            // Project types
            crate::project::schema::ProjectJson,
            crate::project::schema::LayerEntry,
            // Common types
            crate::editing::ViewportContext,
            crate::editing::coords::NativeBounds,
            crate::processing::cog::CogMetadata,
        )
    )
)]
pub struct ApiDoc;

pub fn write_openapi_json(path: impl AsRef<Path>) -> Result<(), String> {
    let doc = ApiDoc::openapi();
    let json = serde_json::to_string_pretty(&doc).map_err(|e| e.to_string())?;

    if let Some(parent) = path.as_ref().parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    fs::write(path, json).map_err(|e| e.to_string())?;
    Ok(())
}
