use axum::{
    Json, Router,
    extract::State,
    response::IntoResponse,
    routing::{get, post},
};
use portpicker::pick_unused_port;
use std::net::SocketAddr;
use std::sync::Arc;
use tokio::sync::broadcast;
use tower_http::cors::CorsLayer;

use rust_backend::AppState;
use rust_backend::api;
use rust_backend::editing::EditStore;
use rust_backend::project::manager::ProjectManager;
use rust_backend::tile_server::{TileServerRuntime, create_router};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    env_logger::init_from_env(env_logger::Env::default().default_filter_or("info"));

    let port = pick_unused_port().expect("No available port");
    let addr = SocketAddr::from(([127, 0, 0, 1], port));

    let (shutdown_tx, _) = broadcast::channel(1);

    let projects_root = std::env::var("TERRAEDIT_PROJECTS_ROOT")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|_| {
            dirs::data_dir()
                .expect("Failed to get data directory")
                .join("terraedit")
                .join("projects")
        });

    let state = Arc::new(AppState {
        project_manager: Arc::new(ProjectManager::new(projects_root)),
        edit_store: Arc::new(EditStore::default()),
        tile_server_runtime: Arc::new(TileServerRuntime::new()),
        shutdown_tx: shutdown_tx.clone(),
    });

    let app = Router::new()
        // DTM API
        .route("/api/dtm/metadata", get(api::dtm::dtm_metadata))
        .route("/api/dtm/convert", post(api::dtm::dtm_to_cog))
        // Projects API
        .route("/api/projects/list", get(api::projects::list_projects))
        .route("/api/projects/create", post(api::projects::create_project))
        .route("/api/projects/open", post(api::projects::open_project))
        .route("/api/projects/update", post(api::projects::update_project))
        // Edits API
        .route("/api/edits/list", get(api::edits::list_edits))
        .route("/api/edits/upsert", post(api::edits::upsert_edit))
        .route("/api/edits/remove", post(api::edits::remove_edit))
        .route("/api/edits/clear", post(api::edits::clear_project_edits))
        .route(
            "/api/edits/set_layer_order",
            post(api::edits::set_layer_order),
        )
        // Shutdown
        .route("/api/shutdown", post(shutdown_handler))
        // Tile Server
        .nest(
            "/tiles",
            create_router(state.tile_server_runtime.clone(), state.edit_store.clone()),
        )
        .layer(CorsLayer::permissive())
        .with_state(state);

    log::info!("Rust backend listening on http://{}", addr);
    println!("PORT={}", port);

    let listener = tokio::net::TcpListener::bind(addr).await?;

    let mut shutdown_rx = shutdown_tx.subscribe();
    axum::serve(listener, app)
        .with_graceful_shutdown(async move {
            shutdown_rx.recv().await.ok();
            log::info!("Shutting down server");
        })
        .await?;

    Ok(())
}

async fn shutdown_handler(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let _ = state.shutdown_tx.send(());
    Json(serde_json::json!({ "status": "shutting_down" }))
}
