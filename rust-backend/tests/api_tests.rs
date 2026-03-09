//! API integration tests.
//!
//! Note: Edit endpoints require an active project to be set, which requires
//! the full project creation flow. These tests are marked #[ignore] for now.

use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use rust_backend::{
    buildings::BuildingStore, editing::EditStore, project::ProjectManager,
    tile_server::TileServerRuntime, AppState,
};
use std::sync::Arc;
use tokio::sync::broadcast;
use tower::ServiceExt;

// Helper to create test app
async fn create_test_app() -> axum::Router {
    let tmp_dir = tempfile::tempdir().unwrap();
    let projects_root = tmp_dir.path().join("projects");

    let (shutdown_tx, _) = broadcast::channel(1);

    let state = Arc::new(AppState {
        project_manager: Arc::new(ProjectManager::new(projects_root)),
        edit_store: Arc::new(EditStore::default()),
        building_store: Arc::new(BuildingStore::default()),
        tile_server_runtime: Arc::new(TileServerRuntime::new()),
        shutdown_tx,
    });

    // Replicate router from main.rs
    axum::Router::new()
        .route(
            "/api/dtm/metadata",
            axum::routing::get(rust_backend::api::dtm::dtm_metadata),
        )
        .route(
            "/api/projects/list",
            axum::routing::get(rust_backend::api::projects::list_projects),
        )
        // Edit endpoints (all operate on active project)
        .route(
            "/api/edits/snapshot",
            axum::routing::get(rust_backend::api::edits::snapshot),
        )
        .route(
            "/api/edits/upsert",
            axum::routing::post(rust_backend::api::edits::upsert_edit),
        )
        .route(
            "/api/edits/remove",
            axum::routing::post(rust_backend::api::edits::remove_edit),
        )
        .route(
            "/api/edits/clear",
            axum::routing::post(rust_backend::api::edits::clear_edits),
        )
        .route(
            "/api/edits/set_layer_order",
            axum::routing::post(rust_backend::api::edits::set_layer_order),
        )
        .route(
            "/api/edits/rename_layer",
            axum::routing::post(rust_backend::api::edits::rename_layer),
        )
        .with_state(state)
}

#[tokio::test]
async fn test_list_projects_empty() {
    let app = create_test_app().await;

    let response = app
        .oneshot(
            Request::builder()
                .uri("/api/projects/list")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(response.status(), StatusCode::OK);

    let body = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    assert_eq!(&body[..], b"[]");
}

#[tokio::test]
async fn test_dtm_metadata_not_found() {
    let app = create_test_app().await;

    let response = app
        .oneshot(
            Request::builder()
                .uri("/api/dtm/metadata?path=/non/existent.tif")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(response.status(), StatusCode::NOT_FOUND);

    let body = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    let json: serde_json::Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(json["error"]["code"], "COG_NOT_FOUND");
}

#[tokio::test]
async fn test_edit_snapshot_requires_active_project() {
    let app = create_test_app().await;

    // Should fail with 409 Conflict when no active project
    let response = app
        .oneshot(
            Request::builder()
                .uri("/api/edits/snapshot")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(response.status(), StatusCode::CONFLICT);

    let body = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    let json: serde_json::Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(json["error"]["code"], "NO_ACTIVE_PROJECT");
}

#[tokio::test]
async fn test_edit_upsert_requires_active_project() {
    let app = create_test_app().await;

    let response = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/edits/upsert")
                .header("content-type", "application/json")
                .body(Body::from(
                    serde_json::json!({
                        "feature": {
                            "type": "Feature",
                            "geometry": {
                                "type": "Polygon",
                                "coordinates": [[[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 0.0]]]
                            },
                            "properties": {
                                "id": "test-edit",
                                "createdAt": 1234567890,
                                "enabled": true,
                                "type": "region",
                                "mode": "absolute",
                                "elevation": 100.0,
                                "blendDistance": 0.0
                            }
                        }
                    })
                    .to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(response.status(), StatusCode::CONFLICT);
}

#[tokio::test]
async fn test_edit_clear_requires_active_project() {
    let app = create_test_app().await;

    let response = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/edits/clear")
                .header("content-type", "application/json")
                .body(Body::from("{}"))
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(response.status(), StatusCode::CONFLICT);
}
