use axum::{
    body::Body,
    http::{Method, Request, StatusCode},
};
use rust_backend::{
    AppState, editing::EditStore, project::ProjectManager, tile_server::TileServerRuntime,
};
use serde_json::json;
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
        .route(
            "/api/edits/list",
            axum::routing::get(rust_backend::api::edits::list_edits),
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
            axum::routing::post(rust_backend::api::edits::clear_project_edits),
        )
        .route(
            "/api/edits/set_layer_order",
            axum::routing::post(rust_backend::api::edits::set_layer_order),
        )
        .with_state(state)
}

// TODO: Re-enable after edit-persistence spec implementation
#[tokio::test]
#[ignore]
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

// TODO: Re-enable after edit-persistence spec implementation
#[tokio::test]
#[ignore]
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

    assert_eq!(response.status(), StatusCode::INTERNAL_SERVER_ERROR);
}

// TODO: Re-enable after edit-persistence spec implementation
#[tokio::test]
#[ignore]
async fn test_list_edits_empty() {
    let app = create_test_app().await;

    let response = app
        .oneshot(
            Request::builder()
                .uri("/api/edits/list?project_id=test-project")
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

// TODO: Re-enable after edit-persistence spec implementation
#[tokio::test]
#[ignore]
async fn test_clear_project_edits() {
    let app = create_test_app().await;

    // Clear edits
    let clear_response = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/edits/clear?project_id=test-project")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(clear_response.status(), StatusCode::OK);

    let clear_body = axum::body::to_bytes(clear_response.into_body(), usize::MAX)
        .await
        .unwrap();
    let clear_json: serde_json::Value = serde_json::from_slice(&clear_body).unwrap();
    assert!(clear_json["edit_version"].is_number());

    // Verify edits are cleared
    let list_response = app
        .oneshot(
            Request::builder()
                .uri("/api/edits/list?project_id=test-project")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();

    let list_body = axum::body::to_bytes(list_response.into_body(), usize::MAX)
        .await
        .unwrap();
    assert_eq!(&list_body[..], b"[]");
}

// TODO: Re-enable after edit-persistence spec implementation
#[tokio::test]
#[ignore]
async fn test_set_layer_order() {
    let app = create_test_app().await;

    // Set layer order on empty project (should not error)
    let response = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/edits/set_layer_order")
                .header("content-type", "application/json")
                .body(Body::from(
                    json!({
                        "project_id": "test-project",
                        "layer_ids": [],
                        "view_context": null
                    })
                    .to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();

    // Should succeed even with empty layer list
    assert_eq!(response.status(), StatusCode::OK);
}
