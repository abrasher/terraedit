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
        crate::api::edits::list_edits,
        crate::api::edits::upsert_edit,
        crate::api::edits::remove_edit,
        crate::api::edits::clear_project_edits,
        crate::api::edits::set_layer_order,
    ),
    components(
        schemas(
            crate::api::dtm::ConvertInput,
            crate::api::dtm::ConvertResult,
            crate::api::projects::ProjectSummary,
            crate::api::projects::CreateProjectRequest,
            crate::api::projects::OpenProjectRequest,
            crate::api::projects::ProjectOpenResponse,
            crate::api::projects::UpdateProjectRequest,
            crate::api::projects::UpdateProjectResponse,
            crate::api::edits::UpsertEditInput,
            crate::api::edits::UpsertEditResponse,
            crate::api::edits::EditVersionResponse,
            crate::api::edits::ProjectEditStateResponse,
            crate::api::edits::SetLayerOrderInput,
            crate::storage::edits::EditFeature,
            crate::storage::edits::EditProperties,
            crate::storage::edits::BermProperties,
            crate::storage::edits::RegionProperties,
            crate::project::schema::ProjectJson,
            crate::project::schema::LayerEntry,
            crate::editing::ViewportContext,
            crate::editing::coords::NativeBounds,
            crate::cog_pipeline::CogMetadata,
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
