use axum::{
    extract::State,
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use std::net::SocketAddr;
use std::sync::Arc;
use tokio::sync::broadcast;
use tower_http::cors::CorsLayer;

use rust_backend::api;
use rust_backend::buildings::BuildingStore;
use rust_backend::editing::EditStore;
use rust_backend::openapi;
use rust_backend::project::manager::ProjectManager;
use rust_backend::tile_server::{create_router, TileServerRuntime};
use rust_backend::AppState;

fn parse_requested_port(port: Option<String>) -> u16 {
    port.and_then(|p| p.parse::<u16>().ok()).unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_requested_port_parses_valid_port() {
        assert_eq!(parse_requested_port(Some("1234".to_string())), 1234);
    }

    #[test]
    fn parse_requested_port_defaults_to_0_on_invalid() {
        assert_eq!(parse_requested_port(Some("nope".to_string())), 0);
    }

    #[test]
    fn parse_requested_port_defaults_to_0_on_none() {
        assert_eq!(parse_requested_port(None), 0);
    }
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info"))
        .format(|buf, record| {
            use std::io::Write;
            writeln!(
                buf,
                "[{}] {}",
                match record.level() {
                    log::Level::Error => "ERROR",
                    log::Level::Warn => "WARN",
                    log::Level::Info => "INFO",
                    log::Level::Debug => "DEBUG",
                    log::Level::Trace => "TRACE",
                },
                record.args()
            )
        })
        .target(env_logger::Target::Stdout)
        .init();

    #[cfg(debug_assertions)]
    if let Err(error) = openapi::write_openapi_json(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("openapi.json"),
    ) {
        log::warn!("Failed to write OpenAPI schema: {}", error);
    }

    let requested_port: u16 = parse_requested_port(std::env::var("PORT").ok());
    let addr = SocketAddr::from(([127, 0, 0, 1], requested_port));

    let (shutdown_tx, _) = broadcast::channel(1);

    let projects_root = match std::env::var("TERRAEDIT_PROJECTS_ROOT") {
        Ok(root) => std::path::PathBuf::from(root),
        Err(_) => {
            let data_dir =
                dirs::data_dir().ok_or_else(|| anyhow::anyhow!("Failed to get data directory"))?;
            data_dir.join("terraedit").join("projects")
        }
    };

    let state = Arc::new(AppState {
        project_manager: Arc::new(ProjectManager::new(projects_root)),
        edit_store: Arc::new(EditStore::default()),
        building_store: Arc::new(BuildingStore::default()),
        tile_server_runtime: Arc::new(TileServerRuntime::new()),
        shutdown_tx: shutdown_tx.clone(),
    });

    let app = Router::new()
        // Health
        .route("/api/health", get(health_handler))
        // DTM API
        .route("/api/dtm/metadata", get(api::dtm::dtm_metadata))
        .route("/api/dtm/convert", post(api::dtm::dtm_to_cog))
        // Projects API
        .route("/api/projects/list", get(api::projects::list_projects))
        .route("/api/projects/create", post(api::projects::create_project))
        .route("/api/projects/open", post(api::projects::open_project))
        .route("/api/projects/update", post(api::projects::update_project))
        .route("/api/projects/root", get(api::projects::get_projects_root))
        // Edits API (all operate on active project)
        .route("/api/edits/snapshot", get(api::edits::snapshot))
        .route("/api/edits/upsert", post(api::edits::upsert_edit))
        .route("/api/edits/remove", post(api::edits::remove_edit))
        .route("/api/edits/clear", post(api::edits::clear_edits))
        .route(
            "/api/edits/set_layer_order",
            post(api::edits::set_layer_order),
        )
        .route("/api/edits/rename_layer", post(api::edits::rename_layer))
        .route(
            "/api/edits/sample_cross_section",
            post(api::edits::sample_cross_section),
        )
        .route(
            "/api/edits/sample_elevation",
            post(api::edits::sample_elevation),
        )
        // Buildings API (all operate on active project)
        .route(
            "/api/buildings/snapshot",
            get(api::buildings::buildings_snapshot),
        )
        .route("/api/buildings/import_shapefile", post(api::buildings::import_shapefile))
        .route("/api/buildings/query", post(api::buildings::query_buildings))
        .route("/api/buildings/groups", post(api::buildings::list_building_groups))
        .route("/api/buildings/create", post(api::buildings::create_building))
        .route(
            "/api/buildings/update_geometry",
            post(api::buildings::update_building_geometry),
        )
        .route("/api/buildings/remove", post(api::buildings::remove_building))
        .route(
            "/api/buildings/set_enabled",
            post(api::buildings::set_building_enabled),
        )
        .route("/api/buildings/set_height", post(api::buildings::set_building_height))
        .route(
            "/api/buildings/clear_height_override",
            post(api::buildings::clear_building_height_override),
        )
        .route(
            "/api/buildings/set_group_height_override",
            post(api::buildings::set_group_height_override),
        )
        .route("/api/buildings/set_layer_lock", post(api::buildings::set_layer_lock))
        .route("/api/buildings/list", post(api::buildings::list_buildings))
        // Shutdown
        .route("/api/shutdown", post(shutdown_handler))
        // Tile Server
        .nest("/tiles", create_router())
        .layer(CorsLayer::permissive())
        .with_state(state);

    let listener = tokio::net::TcpListener::bind(addr).await?;
    let actual_addr = listener.local_addr()?;

    log::info!("Rust backend listening on http://{}", actual_addr);
    println!("PORT={}", actual_addr.port());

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

async fn health_handler() -> impl IntoResponse {
    Json(serde_json::json!({ "ok": true }))
}
