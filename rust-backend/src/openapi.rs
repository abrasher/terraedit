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
