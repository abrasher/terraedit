use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use rust_backend::{
    AppState, editing::EditStore, project::manager::ProjectManager, tile_server::TileServerRuntime,
};
use std::sync::Arc;
use tokio::sync::broadcast;
use tower::ServiceExt;

async fn create_test_app_with_cog() -> axum::Router {
    let tmp_dir = tempfile::tempdir().unwrap();
    let projects_root = tmp_dir.path().join("projects");

    let (shutdown_tx, _) = broadcast::channel(1);

    let state = Arc::new(AppState {
        project_manager: Arc::new(ProjectManager::new(projects_root)),
        edit_store: Arc::new(EditStore::default()),
        tile_server_runtime: Arc::new(TileServerRuntime::new()),
        shutdown_tx,
    });

    axum::Router::new()
        .route(
            "/tiles/:z/:x/:y",
            axum::routing::get(rust_backend::tile_server::server::get_tile),
        )
        .route(
            "/metadata",
            axum::routing::get(rust_backend::tile_server::server::get_metadata),
        )
        .with_state(state)
}

#[tokio::test]
#[ignore] // TODO: Re-enable after edit-persistence spec implementation
async fn test_metadata_endpoint_with_cog() {
    let tmp_dir = tempfile::tempdir().unwrap();
    let projects_root = tmp_dir.path().join("projects");

    let (shutdown_tx, _) = broadcast::channel(1);

    let state = Arc::new(AppState {
        project_manager: Arc::new(ProjectManager::new(projects_root)),
        edit_store: Arc::new(EditStore::default()),
        tile_server_runtime: Arc::new(TileServerRuntime::new()),
        shutdown_tx,
    });

    let cog_path = std::path::PathBuf::from("tests/fixtures/tile.cog.tif");
    if !cog_path.exists() {
        eprintln!("Skipping test: fixture file not found");
        return;
    }

    let cog_path_str = cog_path.to_string_lossy().to_string();
    let tile_server_state = rust_backend::tile_server::state::TileServerState::open(&cog_path_str)
        .await
        .expect("Failed to open COG");

    state
        .tile_server_runtime
        .set_active(
            Arc::new(tile_server_state),
            cog_path_str,
            "test_project".to_string(),
        )
        .await;

    let app = axum::Router::new()
        .route(
            "/metadata",
            axum::routing::get(rust_backend::tile_server::server::get_metadata),
        )
        .with_state(state);

    let request = Request::builder()
        .uri("/metadata")
        .body(Body::empty())
        .unwrap();

    let response = app.oneshot(request).await.unwrap();

    assert_eq!(response.status(), StatusCode::OK);

    let body = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    let json: serde_json::Value = serde_json::from_slice(&body).unwrap();

    assert!(json.get("zoom_levels").is_some());
    let zoom_levels = json["zoom_levels"].as_array().unwrap();
    assert!(!zoom_levels.is_empty());

    let first_level = &zoom_levels[0];
    assert!(first_level.get("z").is_some());
    assert!(first_level.get("tile_width").is_some());
    assert!(first_level.get("tile_height").is_some());
}

#[tokio::test]
#[ignore] // TODO: Re-enable after edit-persistence spec implementation
async fn test_get_tile_endpoint() {
    let tmp_dir = tempfile::tempdir().unwrap();
    let projects_root = tmp_dir.path().join("projects");

    let (shutdown_tx, _) = broadcast::channel(1);

    let state = Arc::new(AppState {
        project_manager: Arc::new(ProjectManager::new(projects_root)),
        edit_store: Arc::new(EditStore::default()),
        tile_server_runtime: Arc::new(TileServerRuntime::new()),
        shutdown_tx,
    });

    let cog_path = std::path::PathBuf::from("tests/fixtures/tile.cog.tif");
    if !cog_path.exists() {
        eprintln!("Skipping test: fixture file not found");
        return;
    }

    let cog_path_str = cog_path.to_string_lossy().to_string();
    let tile_server_state = rust_backend::tile_server::state::TileServerState::open(&cog_path_str)
        .await
        .expect("Failed to open COG");

    state
        .tile_server_runtime
        .set_active(
            Arc::new(tile_server_state),
            cog_path_str,
            "test_project".to_string(),
        )
        .await;

    let app = axum::Router::new()
        .route(
            "/tiles/:z/:x/:y",
            axum::routing::get(rust_backend::tile_server::server::get_tile),
        )
        .with_state(state);

    let request = Request::builder()
        .uri("/tiles/0/0/0")
        .body(Body::empty())
        .unwrap();

    let response = app.clone().oneshot(request).await.unwrap();

    assert_eq!(response.status(), StatusCode::OK);

    let content_type = response.headers().get("content-type").unwrap();
    assert_eq!(content_type, "application/octet-stream");

    let cors = response
        .headers()
        .get("access-control-allow-origin")
        .unwrap();
    assert_eq!(cors, "*");

    let body = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    assert!(!body.is_empty());
}

#[tokio::test]
#[ignore] // TODO: Re-enable after edit-persistence spec implementation
async fn test_tile_caching() {
    let tmp_dir = tempfile::tempdir().unwrap();
    let projects_root = tmp_dir.path().join("projects");

    let (shutdown_tx, _) = broadcast::channel(1);

    let state = Arc::new(AppState {
        project_manager: Arc::new(ProjectManager::new(projects_root)),
        edit_store: Arc::new(EditStore::default()),
        tile_server_runtime: Arc::new(TileServerRuntime::new()),
        shutdown_tx,
    });

    let cog_path = std::path::PathBuf::from("tests/fixtures/tile.cog.tif");
    if !cog_path.exists() {
        eprintln!("Skipping test: fixture file not found");
        return;
    }

    let cog_path_str = cog_path.to_string_lossy().to_string();
    let tile_server_state = rust_backend::tile_server::state::TileServerState::open(&cog_path_str)
        .await
        .expect("Failed to open COG");

    state
        .tile_server_runtime
        .set_active(
            Arc::new(tile_server_state),
            cog_path_str,
            "test_project".to_string(),
        )
        .await;

    let app = axum::Router::new()
        .route(
            "/tiles/:z/:x/:y",
            axum::routing::get(rust_backend::tile_server::server::get_tile),
        )
        .with_state(Arc::clone(&state));

    // TODO: Re-enable when tile_cache method exists
    // let cache = state.tile_server_runtime.tile_cache();
    // let initial_stats = cache.stats().await;
    // assert_eq!(initial_stats.entry_count, 0);

    let request = Request::builder()
        .uri("/tiles/0/0/0")
        .body(Body::empty())
        .unwrap();

    let response = app.clone().oneshot(request).await.unwrap();
    assert_eq!(response.status(), StatusCode::OK);

    // TODO: Re-enable when tile_cache method exists
    // let stats_after_first = cache.stats().await;
    // assert!(stats_after_first.entry_count >= 1);

    let request2 = Request::builder()
        .uri("/tiles/0/0/0")
        .body(Body::empty())
        .unwrap();

    let response2 = app.clone().oneshot(request2).await.unwrap();
    assert_eq!(response2.status(), StatusCode::OK);
}

#[tokio::test]
#[ignore] // TODO: Re-enable after edit-persistence spec implementation
async fn test_tile_with_project_and_version_params() {
    let tmp_dir = tempfile::tempdir().unwrap();
    let projects_root = tmp_dir.path().join("projects");

    let (shutdown_tx, _) = broadcast::channel(1);

    let state = Arc::new(AppState {
        project_manager: Arc::new(ProjectManager::new(projects_root)),
        edit_store: Arc::new(EditStore::default()),
        tile_server_runtime: Arc::new(TileServerRuntime::new()),
        shutdown_tx,
    });

    let cog_path = std::path::PathBuf::from("tests/fixtures/tile.cog.tif");
    if !cog_path.exists() {
        eprintln!("Skipping test: fixture file not found");
        return;
    }

    let cog_path_str = cog_path.to_string_lossy().to_string();
    let tile_server_state = rust_backend::tile_server::state::TileServerState::open(&cog_path_str)
        .await
        .expect("Failed to open COG");

    state
        .tile_server_runtime
        .set_active(
            Arc::new(tile_server_state),
            cog_path.to_string_lossy().to_string(),
            "my_project".to_string(),
        )
        .await;

    let app = axum::Router::new()
        .route(
            "/tiles/:z/:x/:y",
            axum::routing::get(rust_backend::tile_server::server::get_tile),
        )
        .with_state(Arc::clone(&state));

    let request = Request::builder()
        .uri("/tiles/0/0/0?p=my_project&v=5")
        .body(Body::empty())
        .unwrap();

    let response = app.clone().oneshot(request).await.unwrap();
    assert_eq!(response.status(), StatusCode::OK);

    // TODO: Re-enable when tile_cache method exists
    // let cache = state.tile_server_runtime.tile_cache();
    // let stats = cache.stats().await;
    // assert!(stats.entry_count >= 1);
}

#[tokio::test]
#[ignore] // TODO: Re-enable after edit-persistence spec implementation
async fn test_tile_cleared_on_active_clear() {
    let tmp_dir = tempfile::tempdir().unwrap();
    let projects_root = tmp_dir.path().join("projects");

    let (shutdown_tx, _) = broadcast::channel(1);

    let state = Arc::new(AppState {
        project_manager: Arc::new(ProjectManager::new(projects_root)),
        edit_store: Arc::new(EditStore::default()),
        tile_server_runtime: Arc::new(TileServerRuntime::new()),
        shutdown_tx,
    });

    let cog_path = std::path::PathBuf::from("tests/fixtures/tile.cog.tif");
    if !cog_path.exists() {
        eprintln!("Skipping test: fixture file not found");
        return;
    }

    let cog_path_str = cog_path.to_string_lossy().to_string();
    let tile_server_state = rust_backend::tile_server::state::TileServerState::open(&cog_path_str)
        .await
        .expect("Failed to open COG");

    state
        .tile_server_runtime
        .set_active(
            Arc::new(tile_server_state),
            cog_path_str,
            "test_project".to_string(),
        )
        .await;

    let app = axum::Router::new()
        .route(
            "/tiles/:z/:x/:y",
            axum::routing::get(rust_backend::tile_server::server::get_tile),
        )
        .with_state(Arc::clone(&state));

    let request = Request::builder()
        .uri("/tiles/0/0/0")
        .body(Body::empty())
        .unwrap();

    let _response = app.clone().oneshot(request).await.unwrap();

    // TODO: Re-enable when tile_cache method exists
    // let cache = state.tile_server_runtime.tile_cache();
    // let stats_before_clear = cache.stats().await;
    // assert!(stats_before_clear.entry_count >= 1);

    state.tile_server_runtime.clear_active().await;

    // let stats_after_clear = cache.stats().await;
    // assert_eq!(stats_after_clear.entry_count, 0);
}

#[tokio::test]
#[ignore] // TODO: Re-enable after edit-persistence spec implementation
async fn test_tile_invalid_zoom() {
    let tmp_dir = tempfile::tempdir().unwrap();
    let projects_root = tmp_dir.path().join("projects");

    let (shutdown_tx, _) = broadcast::channel(1);

    let state = Arc::new(AppState {
        project_manager: Arc::new(ProjectManager::new(projects_root)),
        edit_store: Arc::new(EditStore::default()),
        tile_server_runtime: Arc::new(TileServerRuntime::new()),
        shutdown_tx,
    });

    let cog_path = std::path::PathBuf::from("tests/fixtures/tile.cog.tif");
    if !cog_path.exists() {
        eprintln!("Skipping test: fixture file not found");
        return;
    }

    let cog_path_str = cog_path.to_string_lossy().to_string();
    let tile_server_state = rust_backend::tile_server::state::TileServerState::open(&cog_path_str)
        .await
        .expect("Failed to open COG");

    state
        .tile_server_runtime
        .set_active(
            Arc::new(tile_server_state),
            cog_path_str,
            "test_project".to_string(),
        )
        .await;

    let app = axum::Router::new()
        .route(
            "/tiles/:z/:x/:y",
            axum::routing::get(rust_backend::tile_server::server::get_tile),
        )
        .with_state(state);

    let request = Request::builder()
        .uri("/tiles/999/0/0")
        .body(Body::empty())
        .unwrap();

    let response = app.oneshot(request).await.unwrap();
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
#[ignore] // TODO: Re-enable after edit-persistence spec implementation
async fn test_tile_out_of_bounds() {
    let tmp_dir = tempfile::tempdir().unwrap();
    let projects_root = tmp_dir.path().join("projects");

    let (shutdown_tx, _) = broadcast::channel(1);

    let state = Arc::new(AppState {
        project_manager: Arc::new(ProjectManager::new(projects_root)),
        edit_store: Arc::new(EditStore::default()),
        tile_server_runtime: Arc::new(TileServerRuntime::new()),
        shutdown_tx,
    });

    let cog_path = std::path::PathBuf::from("tests/fixtures/tile.cog.tif");
    if !cog_path.exists() {
        eprintln!("Skipping test: fixture file not found");
        return;
    }

    let cog_path_str = cog_path.to_string_lossy().to_string();
    let tile_server_state = rust_backend::tile_server::state::TileServerState::open(&cog_path_str)
        .await
        .expect("Failed to open COG");

    state
        .tile_server_runtime
        .set_active(
            Arc::new(tile_server_state),
            cog_path_str,
            "test_project".to_string(),
        )
        .await;

    let app = axum::Router::new()
        .route(
            "/tiles/:z/:x/:y",
            axum::routing::get(rust_backend::tile_server::server::get_tile),
        )
        .with_state(state);

    let request = Request::builder()
        .uri("/tiles/0/9999/9999")
        .body(Body::empty())
        .unwrap();

    let response = app.oneshot(request).await.unwrap();
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
#[ignore] // TODO: Re-enable after edit-persistence spec implementation
async fn test_tile_no_active_dtm() {
    let tmp_dir = tempfile::tempdir().unwrap();
    let projects_root = tmp_dir.path().join("projects");

    let (shutdown_tx, _) = broadcast::channel(1);

    let state = Arc::new(AppState {
        project_manager: Arc::new(ProjectManager::new(projects_root)),
        edit_store: Arc::new(EditStore::default()),
        tile_server_runtime: Arc::new(TileServerRuntime::new()),
        shutdown_tx,
    });

    let app = axum::Router::new()
        .route(
            "/tiles/:z/:x/:y",
            axum::routing::get(rust_backend::tile_server::server::get_tile),
        )
        .with_state(state);

    let request = Request::builder()
        .uri("/tiles/0/0/0")
        .body(Body::empty())
        .unwrap();

    let response = app.oneshot(request).await.unwrap();
    assert_eq!(response.status(), StatusCode::CONFLICT);
}
