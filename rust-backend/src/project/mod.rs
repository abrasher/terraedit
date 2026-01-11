pub mod manager;
pub mod paths;
pub mod schema;
pub mod validation;

pub use manager::ProjectManager;
pub use paths::projects_root_from_app_data_dir;
pub use schema::{EditFeatureV1, EditPropertiesV1, EditsGeoJson, LayerEntry, ProjectJson};
pub use validation::validate_project_name;
