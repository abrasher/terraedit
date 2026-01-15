pub mod api;
pub mod cog_pipeline;
pub mod editing;
pub mod openapi;
pub mod processing;
pub mod project;
pub mod storage;
pub mod tile_server;

use crate::editing::EditStore;
use crate::project::manager::ProjectManager;
use crate::tile_server::TileServerRuntime;
use std::sync::Arc;
use tokio::sync::broadcast;

pub struct AppState {
    pub project_manager: Arc<ProjectManager>,
    pub edit_store: Arc<EditStore>,
    pub tile_server_runtime: Arc<TileServerRuntime>,
    pub shutdown_tx: broadcast::Sender<()>,
}
