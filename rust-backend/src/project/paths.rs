use std::path::{Path, PathBuf};

pub fn projects_root_from_app_data_dir(app_data_dir: impl AsRef<Path>) -> PathBuf {
    app_data_dir.as_ref().join("projects")
}

#[cfg(test)]
mod tests {
    use super::projects_root_from_app_data_dir;

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn app_data_dir_maps_to_projects_subdir() {
        let base = std::path::PathBuf::from("appdata");
        let root = projects_root_from_app_data_dir(&base);
        assert_eq!(root, base.join("projects"));
    }
}
