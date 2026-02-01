//! Unified error types for the TerraEdit backend.
//!
//! Design:
//! - `ApiErrorKind` (thiserror): typed variants for API errors
//! - `ApiError`: HTTP response wrapper implementing `IntoResponse`
//! - internal errors can carry `anyhow::Error` for context chaining

use axum::{
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde::Serialize;
use thiserror::Error;
use utoipa::ToSchema;

/// Typed error variants for API responses.
/// Each variant maps to a specific HTTP status code and error code string.
#[derive(Debug, Error)]
pub enum ApiErrorKind {
    // 400 Bad Request
    #[error("Invalid input: {0}")]
    BadRequest(String),

    #[error("Invalid geometry: {0}")]
    InvalidGeometry(String),

    #[error("Invalid project name: {0}")]
    InvalidProjectName(String),

    // 404 Not Found
    #[error("Project not found: {0}")]
    ProjectNotFound(String),

    #[error("Edit not found: {0}")]
    EditNotFound(String),

    #[error("COG file not found: {0}")]
    CogNotFound(String),

    // 409 Conflict
    #[error("No active project")]
    NoActiveProject,

    #[error("Project already exists: {0}")]
    ProjectAlreadyExists(String),

    // 500 Internal Server Error
    #[error("Internal error: {0}")]
    Internal(#[from] anyhow::Error),

    #[error("GDAL error: {0}")]
    Gdal(String),

    #[error("IO error: {0}")]
    Io(String),

    #[error("Serialization error: {0}")]
    Serialization(String),

    #[error("Lock poisoned")]
    LockPoisoned,

    #[error("Invalid UTF-8 in path")]
    InvalidUtf8Path,
}

impl ApiErrorKind {
    /// HTTP status code for this error kind.
    pub fn status_code(&self) -> StatusCode {
        match self {
            Self::BadRequest(_) | Self::InvalidGeometry(_) | Self::InvalidProjectName(_) => {
                StatusCode::BAD_REQUEST
            }

            Self::ProjectNotFound(_) | Self::EditNotFound(_) | Self::CogNotFound(_) => {
                StatusCode::NOT_FOUND
            }

            Self::NoActiveProject | Self::ProjectAlreadyExists(_) => StatusCode::CONFLICT,

            Self::Internal(_)
            | Self::Gdal(_)
            | Self::Io(_)
            | Self::Serialization(_)
            | Self::LockPoisoned
            | Self::InvalidUtf8Path => StatusCode::INTERNAL_SERVER_ERROR,
        }
    }

    /// Stable string code for this error kind.
    pub fn code(&self) -> &'static str {
        match self {
            Self::BadRequest(_) => "BAD_REQUEST",
            Self::InvalidGeometry(_) => "INVALID_GEOMETRY",
            Self::InvalidProjectName(_) => "INVALID_PROJECT_NAME",
            Self::ProjectNotFound(_) => "PROJECT_NOT_FOUND",
            Self::EditNotFound(_) => "EDIT_NOT_FOUND",
            Self::CogNotFound(_) => "COG_NOT_FOUND",
            Self::NoActiveProject => "NO_ACTIVE_PROJECT",
            Self::ProjectAlreadyExists(_) => "PROJECT_ALREADY_EXISTS",
            Self::Internal(_) => "INTERNAL_ERROR",
            Self::Gdal(_) => "GDAL_ERROR",
            Self::Io(_) => "IO_ERROR",
            Self::Serialization(_) => "SERIALIZATION_ERROR",
            Self::LockPoisoned => "LOCK_POISONED",
            Self::InvalidUtf8Path => "INVALID_UTF8_PATH",
        }
    }
}

/// JSON response body for errors.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct ApiErrorBody {
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<serde_json::Value>,
}

/// API error response wrapper.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct ApiErrorResponse {
    pub error: ApiErrorBody,
}

/// Main API error type returned by handlers.
#[derive(Debug)]
pub struct ApiError {
    pub kind: ApiErrorKind,
    pub details: Option<serde_json::Value>,
}

impl ApiError {
    pub fn new(kind: ApiErrorKind) -> Self {
        Self {
            kind,
            details: None,
        }
    }

    pub fn with_details(kind: ApiErrorKind, details: serde_json::Value) -> Self {
        Self {
            kind,
            details: Some(details),
        }
    }

    pub fn bad_request(message: impl Into<String>) -> Self {
        Self::new(ApiErrorKind::BadRequest(message.into()))
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self::new(ApiErrorKind::Internal(anyhow::anyhow!(message.into())))
    }

    pub fn no_active_project() -> Self {
        Self::new(ApiErrorKind::NoActiveProject)
    }

    pub fn project_not_found(id: impl Into<String>) -> Self {
        Self::new(ApiErrorKind::ProjectNotFound(id.into()))
    }

    pub fn project_already_exists(message: impl Into<String>) -> Self {
        Self::new(ApiErrorKind::ProjectAlreadyExists(message.into()))
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let status = self.kind.status_code();
        let body = ApiErrorResponse {
            error: ApiErrorBody {
                code: self.kind.code().to_string(),
                message: self.kind.to_string(),
                details: self.details,
            },
        };
        (status, Json(body)).into_response()
    }
}

impl From<ApiErrorKind> for ApiError {
    fn from(kind: ApiErrorKind) -> Self {
        Self::new(kind)
    }
}

impl From<std::io::Error> for ApiError {
    fn from(err: std::io::Error) -> Self {
        Self::new(ApiErrorKind::Io(err.to_string()))
    }
}

impl From<serde_json::Error> for ApiError {
    fn from(err: serde_json::Error) -> Self {
        Self::new(ApiErrorKind::Serialization(err.to_string()))
    }
}

/// Result alias for API handlers.
pub type ApiResult<T> = Result<Json<T>, ApiError>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn error_kind_maps_to_correct_status() {
        assert_eq!(
            ApiErrorKind::BadRequest("test".into()).status_code(),
            StatusCode::BAD_REQUEST
        );
        assert_eq!(
            ApiErrorKind::ProjectNotFound("test".into()).status_code(),
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            ApiErrorKind::NoActiveProject.status_code(),
            StatusCode::CONFLICT
        );
        assert_eq!(
            ApiErrorKind::LockPoisoned.status_code(),
            StatusCode::INTERNAL_SERVER_ERROR
        );
    }

    #[test]
    fn error_serializes_to_expected_json_shape() {
        let err = ApiError::bad_request("invalid input");
        let body = ApiErrorResponse {
            error: ApiErrorBody {
                code: err.kind.code().to_string(),
                message: err.kind.to_string(),
                details: None,
            },
        };
        let json = serde_json::to_value(&body).expect("serialize error response");

        assert!(json.get("error").is_some());
        assert_eq!(json["error"]["code"], "BAD_REQUEST");
        assert!(json["error"]["message"]
            .as_str()
            .expect("error message should be string")
            .contains("invalid input"));
    }
}
