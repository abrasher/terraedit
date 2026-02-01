use crate::error::{ApiError, ApiErrorKind, ApiResult};
use crate::processing::cog::{convert_to_cog, read_cog_metadata, CogMetadata};
use crate::AppState;
use axum::{
    Json,
    extract::{Query, State},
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
        (status = 404, body = crate::error::ApiErrorResponse),
        (status = 500, body = crate::error::ApiErrorResponse)
    )
)]
pub async fn dtm_metadata(
    Query(params): Query<MetadataParams>,
) -> ApiResult<CogMetadata> {
    if !std::path::Path::new(&params.path).exists() {
        return Err(ApiError::new(ApiErrorKind::CogNotFound(params.path)));
    }

    read_cog_metadata(&params.path)
        .map(Json)
        .map_err(|e| ApiError::internal(format!("dtm_metadata: {}", e)))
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
        (status = 500, body = crate::error::ApiErrorResponse)
    )
)]
pub async fn dtm_to_cog(
    State(state): State<Arc<AppState>>,
    Json(input): Json<ConvertInput>,
) -> ApiResult<ConvertResult> {
    let project_manager = &state.project_manager;
    let project_dir = project_manager.project_dir(&input.project_name);
    let output_path = project_dir.join("terrain.cog.tif");

    // Ensure project directory exists
    if !project_dir.exists() {
        std::fs::create_dir_all(&project_dir)
            .map_err(|e| ApiError::internal(format!("dtm_to_cog: {}", e)))?;
    }

    let output_str = output_path
        .to_str()
        .ok_or_else(|| ApiError::new(ApiErrorKind::InvalidUtf8Path))?;

    let result = convert_to_cog(&input.path, output_str)
        .map_err(|e| ApiError::internal(format!("dtm_to_cog: {}", e)))?;

    Ok(Json(ConvertResult {
        cog_path: output_str.to_string(),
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
