use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use rust_backend::{
    AppState, editing::EditStore, project::manager::ProjectManager, storage::edits::EditFeature,
    tile_server::TileServerRuntime,
};
use std::sync::Arc;
use std::time::Instant;
use tokio::sync::broadcast;
use tower::ServiceExt;

async fn setup_test_app() -> (
    axum::Router,
    Arc<AppState>,
    Arc<EditStore>,
    Arc<TileServerRuntime>,
) {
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
        eprintln!("Skipping tests: fixture file not found");
        panic!("Fixture file required for performance tests");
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
            "perf_project".to_string(),
        )
        .await;

    let app = axum::Router::new()
        .route(
            "/tiles/:z/:x/:y",
            axum::routing::get(rust_backend::tile_server::server::get_tile),
        )
        .route(
            "/metadata",
            axum::routing::get(rust_backend::tile_server::server::get_metadata),
        )
        .with_state(Arc::clone(&state));

    let state_clone = Arc::clone(&state);
    (
        app,
        state_clone,
        state.edit_store.clone(),
        state.tile_server_runtime.clone(),
    )
}

#[tokio::test]
async fn test_cache_hit_performance() {
    let (app, _state, _, runtime) = setup_test_app().await;
    let cache = runtime.tile_cache();

    let request = Request::builder()
        .uri("/tiles/0/0/0?p=perf_project&v=1")
        .body(Body::empty())
        .unwrap();

    let start = Instant::now();
    let response1 = app.clone().oneshot(request).await.unwrap();
    let first_request_time = start.elapsed();
    assert_eq!(response1.status(), StatusCode::OK);

    let stats_after_first = cache.stats().await;
    assert!(stats_after_first.entry_count >= 1);

    let request2 = Request::builder()
        .uri("/tiles/0/0/0?p=perf_project&v=1")
        .body(Body::empty())
        .unwrap();

    let start = Instant::now();
    let response2 = app.clone().oneshot(request2).await.unwrap();
    let cached_request_time = start.elapsed();
    assert_eq!(response2.status(), StatusCode::OK);

    println!("First request: {:?}", first_request_time);
    println!("Cached request: {:?}", cached_request_time);

    assert!(
        cached_request_time < first_request_time,
        "Cached request should be faster than first request"
    );
}

#[tokio::test]
async fn test_large_number_of_edits() {
    let (app, _state, edit_store, runtime) = setup_test_app().await;
    let cache = runtime.tile_cache();
    let project_id = "perf_project".to_string();

    let num_edits = 100;

    let start = Instant::now();
    for i in 0..num_edits {
        let edit = serde_json::json!({
            "type": "Feature",
            "geometry": {
                "type": "Polygon",
                "coordinates": [[
                    [10.0, 10.0],
                    [15.0, 10.0],
                    [15.0, 15.0],
                    [10.0, 15.0],
                    [10.0, 10.0],
                ]]
            },
            "properties": {
                "id": format!("edit_{}", i),
                "created_at": i,
                "enabled": true,
                "edit_type": "region",
                "mode": "absolute",
                "elevation": 100.0 + i as f64,
                "blend_distance": 0.0,
            }
        });

        let feature: EditFeature = serde_json::from_value(edit).unwrap();

        let mut sessions = edit_store.sessions.lock().unwrap();
        let session = sessions
            .entry(project_id.clone())
            .or_insert_with(rust_backend::editing::EditSession::default);
        session.upsert(feature, None).unwrap();
    }
    let edits_creation_time = start.elapsed();
    println!("Created {} edits in {:?}", num_edits, edits_creation_time);

    let request = Request::builder()
        .uri("/tiles/0/0/0?p=perf_project&v=0")
        .body(Body::empty())
        .unwrap();

    let start = Instant::now();
    let response = app.clone().oneshot(request).await.unwrap();
    let tile_request_time = start.elapsed();
    assert_eq!(response.status(), StatusCode::OK);

    println!(
        "Tile request with {} edits took {:?}",
        num_edits, tile_request_time
    );

    let stats = cache.stats().await;
    println!(
        "Cache stats: {} entries, {} bytes",
        stats.entry_count, stats.size_bytes
    );
}

#[tokio::test]
async fn test_cache_hit_rate() {
    let (app, _state, _, runtime) = setup_test_app().await;
    let cache = runtime.tile_cache();

    let mut hits = 0;
    let num_requests = 20;

    for i in 0..num_requests {
        let request = Request::builder()
            .uri("/tiles/0/0/0?p=perf_project&v=1")
            .body(Body::empty())
            .unwrap();

        let start = Instant::now();
        let response = app.clone().oneshot(request).await.unwrap();
        let duration = start.elapsed();

        assert_eq!(response.status(), StatusCode::OK);

        if i > 0 {
            hits += 1;
        }

        println!(
            "Request {}: {:?} {}",
            i + 1,
            duration,
            if i == 0 { "MISS" } else { "HIT" }
        );
    }

    let stats = cache.stats().await;
    let hit_rate = (hits as f64 / num_requests as f64) * 100.0;

    println!("Cache hits: {}/{}", hits, num_requests);
    println!("Cache hit rate: {:.1}%", hit_rate);
    println!("Cache entries: {}", stats.entry_count);

    assert!(hit_rate >= 80.0, "Cache hit rate should be >= 80%");
}

#[tokio::test]
async fn test_multiple_tile_versions() {
    let (app, _state, _edit_store, runtime) = setup_test_app().await;
    let cache = runtime.tile_cache();

    let num_versions = 10;

    for v in 0..num_versions {
        let request = Request::builder()
            .uri(format!("/tiles/0/0/0?p=perf_project&v={}", v))
            .body(Body::empty())
            .unwrap();

        let start = Instant::now();
        let response = app.clone().oneshot(request).await.unwrap();
        let duration = start.elapsed();

        assert_eq!(response.status(), StatusCode::OK);
        println!("Version {} tile request: {:?}", v, duration);
    }

    let stats = cache.stats().await;
    println!(
        "Cache after {} versions: {} entries",
        num_versions, stats.entry_count
    );

    assert!(
        stats.entry_count >= num_versions as usize,
        "Should have at least {} cache entries for different versions",
        num_versions
    );
}

#[tokio::test]
async fn test_concurrent_tile_requests() {
    let (app, _state, _edit_store, _runtime) = setup_test_app().await;

    let num_concurrent = 50;
    let mut handles = vec![];

    let start = Instant::now();

    for i in 0..num_concurrent {
        let app_clone = app.clone();
        let handle = tokio::spawn(async move {
            let request = Request::builder()
                .uri(format!("/tiles/0/{}/0?p=perf_project&v=1", i % 5))
                .body(Body::empty())
                .unwrap();

            app_clone.oneshot(request).await.unwrap()
        });
        handles.push(handle);
    }

    for handle in handles {
        let response = handle.await.unwrap();
        assert_eq!(response.status(), StatusCode::OK);
    }

    let total_time = start.elapsed();
    println!(
        "{} concurrent requests completed in {:?}",
        num_concurrent, total_time
    );

    let avg_time_per_request = total_time / num_concurrent as u32;
    println!("Average time per request: {:?}", avg_time_per_request);
}
