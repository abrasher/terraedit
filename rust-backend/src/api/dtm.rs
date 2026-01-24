use crate::AppState;
use crate::cog_pipeline::{CogMetadata, get_cog_metadata};
use axum::{
    Json,
    extract::{Query, State},
    http::StatusCode,
};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use utoipa::{IntoParams, ToSchema};

#[derive(Deserialize, IntoParams)]
#[serde(rename_all = "camelCase")]
pub struct MetadataParams {
    pub path: String,
}

#[utoipa::path(
    get,
    path = "/api/dtm/metadata",
    params(MetadataParams),
    responses(
        (status = 200, body = CogMetadata),
        (status = 500, body = String)
    )
)]
pub async fn dtm_metadata(
    Query(params): Query<MetadataParams>,
) -> Result<Json<CogMetadata>, (StatusCode, String)> {
    get_cog_metadata(&params.path)
        .map(Json)
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))
}

#[derive(Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ConvertInput {
    pub path: String,
    pub project_name: String,
}

#[derive(Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ConvertResult {
    pub cog_path: String,
    pub epsg: String,
}

#[utoipa::path(
    post,
    path = "/api/dtm/convert",
    request_body = ConvertInput,
    responses(
        (status = 200, body = ConvertResult),
        (status = 500, body = String)
    )
)]
pub async fn dtm_to_cog(
    State(state): State<Arc<AppState>>,
    Json(input): Json<ConvertInput>,
) -> Result<Json<ConvertResult>, (StatusCode, String)> {
    let project_manager = &state.project_manager;
    let project_dir = project_manager.project_dir(&input.project_name);
    let output_path = project_dir.join("terrain.cog.tif");

    // Ensure project directory exists
    if !project_dir.exists() {
        std::fs::create_dir_all(&project_dir)
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    }

    let result = crate::cog_pipeline::convert_to_cog(&input.path, output_path.to_str().unwrap())
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?;

    Ok(Json(ConvertResult {
        cog_path: output_path.to_str().unwrap().to_string(),
        epsg: result.epsg,
    }))
}

#[cfg(test)]
mod tests {
    use super::{ConvertInput, ConvertResult};

    #[test]
    fn convert_input_deserializes_camel_case_fields() {
        let value = serde_json::json!({
            "path": "/tmp/terrain.tif",
            "projectName": "Demo",
        });

        let input: ConvertInput = serde_json::from_value(value).expect("deserialize ConvertInput");

        assert_eq!(input.project_name, "Demo");
    }

    #[test]
    fn convert_result_serializes_camel_case_fields() {
        let result = ConvertResult {
            cog_path: "/tmp/terrain.cog.tif".to_string(),
            epsg: "EPSG:3857".to_string(),
        };

        let value = serde_json::to_value(result).expect("serialize ConvertResult");

        assert!(value.get("cogPath").is_some());
        assert!(value.get("cog_path").is_none());
    }
}
