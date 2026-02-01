# Subplan A: Error Boundary + API Response Unification

## Goal

Establish a unified error handling foundation that all API endpoints use, enabling subsequent subplans to replace `unwrap()` calls with proper error propagation.

## Current State

### Error Types in Use

| Module            | Return Type                                     | Example                      |
| ----------------- | ----------------------------------------------- | ---------------------------- |
| `api/edits.rs`    | `Result<Json<T>, (StatusCode, Json<ApiError>)>` | Structured with code/message |
| `api/projects.rs` | `Result<Json<T>, (StatusCode, String)>`         | Plain string                 |
| `api/dtm.rs`      | `Result<Json<T>, (StatusCode, String)>`         | Plain string                 |

### Problems

1. Inconsistent error response format across endpoints
2. Frontend must handle two different error shapes
3. No structured error codes in `projects`/`dtm` endpoints
4. No error context chain (hard to debug)

## Target State

All API endpoints return:

```rust
Result<Json<T>, ApiError>
```

Where `ApiError` implements `IntoResponse` and produces:

```json
{
  "error": {
    "code": "PROJECT_NOT_FOUND",
    "message": "Project with id 'xyz' not found",
    "details": null
  }
}
```

## Implementation Steps

### Step 1: Add thiserror to Cargo.toml

```toml
# Cargo.toml - add to [dependencies]
thiserror = "1"
```

Note: `anyhow` is already present (line 17).

### Step 2: Create `src/error.rs`

```rust
//! Unified error types for the TerraEdit backend.
//!
//! Design:
//! - `ApiErrorKind` (thiserror): Typed variants for all API errors
//! - `ApiError`: HTTP response wrapper with IntoResponse impl
//! - Internal errors use anyhow for context chaining

use axum::{
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde::Serialize;
use thiserror::Error;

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
    /// Get the HTTP status code for this error kind.
    pub fn status_code(&self) -> StatusCode {
        match self {
            Self::BadRequest(_)
            | Self::InvalidGeometry(_)
            | Self::InvalidProjectName(_) => StatusCode::BAD_REQUEST,

            Self::ProjectNotFound(_)
            | Self::EditNotFound(_)
            | Self::CogNotFound(_) => StatusCode::NOT_FOUND,

            Self::NoActiveProject
            | Self::ProjectAlreadyExists(_) => StatusCode::CONFLICT,

            Self::Internal(_)
            | Self::Gdal(_)
            | Self::Io(_)
            | Self::Serialization(_)
            | Self::LockPoisoned
            | Self::InvalidUtf8Path => StatusCode::INTERNAL_SERVER_ERROR,
        }
    }

    /// Get the error code string for this error kind.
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
#[derive(Debug, Clone, Serialize)]
pub struct ApiErrorBody {
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<serde_json::Value>,
}

/// API error response wrapper.
#[derive(Debug, Clone, Serialize)]
pub struct ApiErrorResponse {
    pub error: ApiErrorBody,
}

/// The main API error type that implements IntoResponse.
#[derive(Debug)]
pub struct ApiError {
    pub kind: ApiErrorKind,
    pub details: Option<serde_json::Value>,
}

impl ApiError {
    pub fn new(kind: ApiErrorKind) -> Self {
        Self { kind, details: None }
    }

    pub fn with_details(kind: ApiErrorKind, details: serde_json::Value) -> Self {
        Self {
            kind,
            details: Some(details),
        }
    }

    // Convenience constructors matching existing api/edits.rs patterns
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

/// Result type alias for API handlers.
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
        let json = serde_json::to_value(&body).unwrap();

        assert!(json.get("error").is_some());
        assert_eq!(json["error"]["code"], "BAD_REQUEST");
        assert!(json["error"]["message"].as_str().unwrap().contains("invalid input"));
    }
}
```

### Step 3: Update `src/lib.rs`

Add the error module export:

```rust
pub mod api;
pub mod cog_pipeline;
pub mod editing;
pub mod error;  // NEW
pub mod openapi;
pub mod processing;
pub mod project;
pub mod storage;
pub mod tile_server;
```

### Step 4: Migrate `api/edits.rs`

Replace the local `ApiError` definition with imports from the new module:

```rust
// Remove these lines (19-61):
// pub struct ApiError { ... }
// pub struct ApiErrorBody { ... }
// impl ApiError { ... }
// type ApiResult<T> = ...
// fn api_err(...) { ... }

// Add this import:
use crate::error::{ApiError, ApiResult};
```

Update error construction sites:

```rust
// Before:
api_err(StatusCode::CONFLICT, ApiError::no_active_project())

// After:
ApiError::no_active_project()
```

The `.map_err()` patterns change from:

```rust
.map_err(|e| api_err(StatusCode::INTERNAL_SERVER_ERROR, ApiError::internal(e)))?
```

to:

```rust
.map_err(|e| ApiError::internal(e))?
```

### Step 5: Migrate `api/projects.rs`

Change return types from `(StatusCode, String)` to `ApiError`:

```rust
// Before:
pub async fn create_project(...) -> Result<Json<ProjectOpenResponse>, (StatusCode, String)>

// After:
pub async fn create_project(...) -> ApiResult<ProjectOpenResponse>
```

Update error sites:

```rust
// Before:
.map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, format!("create_project: {}", e)))?;

// After:
.map_err(|e| ApiError::internal(format!("create_project: {}", e)))?;

// Before:
.map_err(|e| (StatusCode::NOT_FOUND, format!("open_project: {}", e)))?;

// After:
.map_err(|e| ApiError::project_not_found(e))?;
```

### Step 6: Migrate `api/dtm.rs`

Same pattern as `api/projects.rs`:

```rust
// Before:
pub async fn dtm_metadata(...) -> Result<Json<CogMetadata>, (StatusCode, String)>

// After:
pub async fn dtm_metadata(...) -> ApiResult<CogMetadata>
```

### Step 7: Update OpenAPI Schema (if using utoipa)

Add `ToSchema` derive to error types if needed for OpenAPI generation.

## Files Modified

| File                  | Changes                                                           |
| --------------------- | ----------------------------------------------------------------- |
| `Cargo.toml`          | Add `thiserror = "1"`                                             |
| `src/error.rs`        | NEW - unified error types                                         |
| `src/lib.rs`          | Add `pub mod error;`                                              |
| `src/api/edits.rs`    | Replace local ApiError with import, update all `.map_err()` calls |
| `src/api/projects.rs` | Change return types, update error construction                    |
| `src/api/dtm.rs`      | Change return types, update error construction                    |

## Verification

```bash
cd rust-backend
cargo build
cargo test
cargo clippy -- -D warnings
```

## Frontend Impact

The error response JSON shape is now consistent:

```json
{ "error": { "code": "...", "message": "...", "details": null } }
```

Previously `projects` and `dtm` returned plain strings. Frontend may need updates if it relied on parsing the raw string body. The structured format is better - frontend can switch on `error.code`.

## Rollback Strategy

If issues arise, revert by:

1. Delete `src/error.rs`
2. Remove `pub mod error;` from `lib.rs`
3. Restore original error handling in each API module
4. Remove `thiserror` from `Cargo.toml`
