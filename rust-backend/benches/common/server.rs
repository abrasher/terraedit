//! HTTP server utilities for benchmark testing.

use rust_backend::editing::model::CompiledEdit;
use rust_backend::editing::EditStore;
use rust_backend::project::manager::ProjectManager;
use rust_backend::tile_server::state::TileServerState;
use rust_backend::tile_server::TileServerRuntime;
use rust_backend::AppState;
use std::net::SocketAddr;
use std::path::Path;
use std::sync::Arc;
use tokio::runtime::Runtime;
use tokio::sync::broadcast;

/// A benchmark server that wraps the actual Axum server.
pub struct BenchServer {
    runtime: Runtime,
    base_url: String,
    shutdown_tx: broadcast::Sender<()>,
}

impl BenchServer {
    /// Start an in-process HTTP server for benchmarking.
    ///
    /// The server is started on a random available port.
    /// `cog_path` must be the path to the COG fixture.
    /// `edits` are loaded into the edit session for the "bench" project.
    pub fn start(cog_path: &Path, edits: Vec<CompiledEdit>) -> Result<Self, String> {
        let runtime = Runtime::new().map_err(|e| format!("Failed to create runtime: {}", e))?;

        let (shutdown_tx, base_url) = runtime.block_on(async {
            // Create app state
            let (shutdown_tx, _) = broadcast::channel(1);

            // Use temp directory for project manager
            let temp_dir = std::env::temp_dir().join("bench_projects");
            let project_manager = Arc::new(ProjectManager::new(temp_dir));

            let edit_store = Arc::new(EditStore::default());
            let tile_server_runtime = Arc::new(TileServerRuntime::new());

            // Open the COG in the tile server
            let cog_path_str = cog_path.to_string_lossy().to_string();
            let tiff_state = TileServerState::open(&cog_path_str)
                .await
                .map_err(|e| format!("Failed to open COG: {}", e))?;

            tile_server_runtime
                .set_active(
                    Arc::new(tiff_state),
                    cog_path_str,
                    "bench".to_string(),
                )
                .await;

            // Load edits into session
            {
                let mut sessions = edit_store.sessions.lock().unwrap();
                let session = sessions.entry("bench".to_string()).or_default();
                for edit in edits {
                    session.compiled_by_id.insert(edit.id.clone(), edit.clone());
                    session.layer_order.push(edit.id.clone());
                }
            }

            let state = Arc::new(AppState {
                project_manager,
                edit_store,
                tile_server_runtime,
                shutdown_tx: shutdown_tx.clone(),
            });

            // Build router (same as main.rs)
            let app = axum::Router::new()
                .route("/api/health", axum::routing::get(health_handler))
                .nest(
                    "/tiles",
                    rust_backend::tile_server::create_router(
                        state.tile_server_runtime.clone(),
                        state.edit_store.clone(),
                    ),
                )
                .layer(tower_http::cors::CorsLayer::permissive())
                .with_state(state);

            // Bind to random port
            let addr = SocketAddr::from(([127, 0, 0, 1], 0));
            let listener = tokio::net::TcpListener::bind(addr)
                .await
                .map_err(|e| format!("Failed to bind: {}", e))?;

            let actual_addr = listener
                .local_addr()
                .map_err(|e| format!("Failed to get addr: {}", e))?;

            let base_url = format!("http://{}", actual_addr);

            // Spawn server in background
            let mut shutdown_rx = shutdown_tx.subscribe();
            tokio::spawn(async move {
                axum::serve(listener, app)
                    .with_graceful_shutdown(async move {
                        shutdown_rx.recv().await.ok();
                    })
                    .await
                    .ok();
            });

            // Give server a moment to start
            tokio::time::sleep(tokio::time::Duration::from_millis(10)).await;

            Ok::<_, String>((shutdown_tx, base_url))
        })?;

        Ok(Self {
            runtime,
            base_url,
            shutdown_tx,
        })
    }

    /// Get the base URL for HTTP requests.
    pub fn base_url(&self) -> &str {
        &self.base_url
    }

    /// Stop the server gracefully.
    pub fn stop(self) {
        let _ = self.shutdown_tx.send(());
        // Give server time to shut down
        self.runtime.block_on(async {
            tokio::time::sleep(tokio::time::Duration::from_millis(50)).await;
        });
    }
}

async fn health_handler() -> axum::response::Response {
    axum::Json(serde_json::json!({ "ok": true })).into_response()
}

use axum::response::IntoResponse;

/// HTTP client wrapper for benchmark requests.
pub struct BenchHttpClient {
    client: reqwest::blocking::Client,
}

impl BenchHttpClient {
    pub fn new() -> Self {
        Self {
            client: reqwest::blocking::Client::builder()
                .pool_max_idle_per_host(10)
                .build()
                .expect("Failed to create HTTP client"),
        }
    }

    /// Fetch a tile via HTTP and return the raw bytes.
    pub fn get_tile(
        &self,
        base_url: &str,
        z: usize,
        x: u32,
        y: u32,
        project_id: &str,
    ) -> Result<Vec<u8>, String> {
        let url = format!("{}/tiles/{}/{}/{}?p={}", base_url, z, x, y, project_id);

        let response = self
            .client
            .get(&url)
            .send()
            .map_err(|e| format!("Request failed: {}", e))?;

        if !response.status().is_success() {
            return Err(format!(
                "Request failed with status: {}",
                response.status()
            ));
        }

        response
            .bytes()
            .map(|b| b.to_vec())
            .map_err(|e| format!("Failed to read body: {}", e))
    }

    /// Check server health.
    #[allow(dead_code)]
    pub fn health_check(&self, base_url: &str) -> Result<(), String> {
        let url = format!("{}/api/health", base_url);

        let response = self
            .client
            .get(&url)
            .send()
            .map_err(|e| format!("Health check failed: {}", e))?;

        if response.status().is_success() {
            Ok(())
        } else {
            Err(format!("Health check returned: {}", response.status()))
        }
    }
}

impl Default for BenchHttpClient {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::{BenchHttpClient, BenchServer};
    use crate::common::fixtures::cog_fixture_path;

    #[test]
    fn test_bench_server_lifecycle() {
        let cog_path = cog_fixture_path();
        if !cog_path.exists() {
            eprintln!("Skipping test: COG fixture not found");
            return;
        }

        let server = BenchServer::start(&cog_path, vec![]).unwrap();
        let client = BenchHttpClient::new();

        // Health check should work
        client.health_check(server.base_url()).unwrap();

        // Stop server
        server.stop();
    }

    #[test]
    fn test_tile_request() {
        let cog_path = cog_fixture_path();
        if !cog_path.exists() {
            eprintln!("Skipping test: COG fixture not found");
            return;
        }

        let server = BenchServer::start(&cog_path, vec![]).unwrap();
        let client = BenchHttpClient::new();

        // Request tile
        let bytes = client.get_tile(server.base_url(), 0, 0, 0, "bench").unwrap();

        // Should get non-empty response
        assert!(!bytes.is_empty());

        server.stop();
    }
}
