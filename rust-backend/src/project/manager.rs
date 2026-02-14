use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use super::schema::{ProjectJson, PROJECT_JSON_SCHEMA_VERSION_V1};
use super::validate_project_name;
use crate::storage::edits::EditsFileV1;

#[derive(Debug, Clone)]
pub struct ProjectManager {
    projects_root: PathBuf,
}

impl ProjectManager {
    pub fn new(projects_root: PathBuf) -> Self {
        Self { projects_root }
    }

    pub fn projects_root(&self) -> &Path {
        &self.projects_root
    }

    pub fn project_dir(&self, name: &str) -> PathBuf {
        self.projects_root.join(name)
    }

    pub fn project_json_path(&self, name: &str) -> PathBuf {
        self.project_dir(name).join("project.json")
    }

    pub fn edits_geojson_path(&self, name: &str) -> PathBuf {
        self.project_dir(name).join("edits.geojson")
    }

    pub fn recovery_geojson_path(&self, name: &str) -> PathBuf {
        self.project_dir(name).join("edits.recovery.geojson")
    }

    pub fn buildings_gpkg_path(&self, name: &str) -> PathBuf {
        self.project_dir(name).join("buildings.gpkg")
    }

    pub fn create_project_skeleton(
        &self,
        name: &str,
        project_id: &str,
        source_dtm_path: &str,
    ) -> Result<ProjectJson, String> {
        let name = validate_project_name(name)
            .map_err(|e| format!("create_project_skeleton: invalid project name: {}", e))?;

        let project_dir = self.project_dir(&name);

        fs::create_dir_all(&self.projects_root).map_err(|e| {
            format!(
                "create_project_skeleton: failed to create projects root {}: {}",
                self.projects_root.display(),
                e
            )
        })?;

        if project_dir.exists() {
            return Err(format!(
                "create_project_skeleton: project already exists at {}",
                project_dir.display()
            ));
        }

        fs::create_dir(&project_dir).map_err(|e| {
            format!(
                "create_project_skeleton: failed to create project directory {}: {}",
                project_dir.display(),
                e
            )
        })?;

        let now_ms = now_ms();
        let project = ProjectJson {
            schema_version: PROJECT_JSON_SCHEMA_VERSION_V1,
            project_id: project_id.to_string(),
            name: name.clone(),
            created_at: now_ms,
            updated_at: now_ms,
            source_dtm_path: source_dtm_path.to_string(),
            cog_path: None,
            epsg: None,
            hillshade_enabled: false,
            last_extent: None,
            color_ramp_locked: false,
            locked_elevation_range: None,
            layers: Vec::new(),
        };

        let project_json_path = self.project_json_path(&name);
        write_json_pretty(&project_json_path, &project, "create_project_skeleton")?;

        let edits = EditsFileV1::empty();

        let edits_path = self.edits_geojson_path(&name);
        write_json_pretty(&edits_path, &edits, "create_project_skeleton")?;

        let recovery_path = self.recovery_geojson_path(&name);
        write_json_pretty(&recovery_path, &edits, "create_project_skeleton")?;

        crate::storage::buildings::ensure_buildings_db(&project_dir)
            .map_err(|e| format!("create_project_skeleton: initialize buildings db: {}", e))?;

        Ok(project)
    }

    /// Async version of create_project_skeleton.
    pub async fn create_project_skeleton_async(
        &self,
        name: &str,
        project_id: &str,
        source_dtm_path: &str,
    ) -> Result<ProjectJson, String> {
        let mgr = self.clone();
        let name = name.to_string();
        let project_id = project_id.to_string();
        let source_dtm_path = source_dtm_path.to_string();

        tokio::task::spawn_blocking(move || {
            mgr.create_project_skeleton(&name, &project_id, &source_dtm_path)
        })
        .await
        .map_err(|e| format!("Task join error: {}", e))?
    }

    pub fn read_project(&self, name: &str) -> Result<ProjectJson, String> {
        let name = validate_project_name(name)
            .map_err(|e| format!("read_project: invalid project name: {}", e))?;

        let path = self.project_json_path(&name);
        let data = fs::read_to_string(&path)
            .map_err(|e| format!("read_project: failed to read {}: {}", path.display(), e))?;

        serde_json::from_str(&data)
            .map_err(|e| format!("read_project: failed to parse {}: {}", path.display(), e))
    }

    /// Async version of read_project.
    pub async fn read_project_async(&self, name: &str) -> Result<ProjectJson, String> {
        let mgr = self.clone();
        let name = name.to_string();

        tokio::task::spawn_blocking(move || mgr.read_project(&name))
            .await
            .map_err(|e| format!("Task join error: {}", e))?
    }

    pub fn write_project(&self, project: &ProjectJson) -> Result<(), String> {
        let name = validate_project_name(&project.name)
            .map_err(|e| format!("write_project: invalid project name: {}", e))?;

        let path = self.project_json_path(&name);

        let project_dir = self.project_dir(&name);
        if !project_dir.exists() {
            return Err(format!(
                "write_project: project directory does not exist at {}",
                project_dir.display()
            ));
        }

        write_json_pretty(&path, project, "write_project")
    }

    /// Async version of write_project.
    pub async fn write_project_async(&self, project: &ProjectJson) -> Result<(), String> {
        let mgr = self.clone();
        let project = project.clone();

        tokio::task::spawn_blocking(move || mgr.write_project(&project))
            .await
            .map_err(|e| format!("Task join error: {}", e))?
    }

    pub fn list_project_dirs(&self) -> Vec<PathBuf> {
        let dir_iter = match fs::read_dir(&self.projects_root) {
            Ok(it) => it,
            Err(e) => {
                if e.kind() == std::io::ErrorKind::NotFound {
                    return Vec::new();
                }
                log::error!(
                    "list_project_dirs: failed to read projects root {}: {}",
                    self.projects_root.display(),
                    e
                );
                return Vec::new();
            }
        };

        let mut dirs = Vec::new();
        for entry in dir_iter.flatten() {
            let path = entry.path();
            if path.is_dir() {
                dirs.push(path);
            }
        }

        dirs.sort();
        dirs
    }

    pub fn list_projects(&self) -> Vec<ProjectJson> {
        let dirs = self.list_project_dirs();

        let mut projects = Vec::new();
        for dir in dirs {
            let path = dir.join("project.json");
            let data = match fs::read_to_string(&path) {
                Ok(d) => d,
                Err(e) => {
                    log::warn!("list_projects: failed to read {}: {}", path.display(), e);
                    continue;
                }
            };

            match serde_json::from_str::<ProjectJson>(&data) {
                Ok(project) => projects.push(project),
                Err(e) => {
                    log::warn!("list_projects: failed to parse {}: {}", path.display(), e);
                }
            }
        }

        projects.sort_by(|a, b| {
            b.updated_at
                .cmp(&a.updated_at)
                .then_with(|| a.name.cmp(&b.name))
        });

        projects
    }

    /// Async version of list_projects.
    pub async fn list_projects_async(&self) -> Vec<ProjectJson> {
        let mgr = self.clone();

        match tokio::task::spawn_blocking(move || mgr.list_projects()).await {
            Ok(projects) => projects,
            Err(e) => {
                log::error!("list_projects_async: task join error: {}", e);
                Vec::new()
            }
        }
    }

    pub fn write_project_with_cog(
        &self,
        project: &mut ProjectJson,
        cog_path: String,
        epsg: String,
    ) -> Result<(), String> {
        project.cog_path = Some(cog_path);
        project.epsg = Some(epsg);
        project.updated_at = now_ms();
        self.write_project(project)
    }

    /// Async version of write_project_with_cog.
    pub async fn write_project_with_cog_async(
        &self,
        project: &mut ProjectJson,
        cog_path: String,
        epsg: String,
    ) -> Result<(), String> {
        let mgr = self.clone();
        let mut project_clone = project.clone();

        let updated = tokio::task::spawn_blocking(move || {
            mgr.write_project_with_cog(&mut project_clone, cog_path, epsg)?;
            Ok::<_, String>(project_clone)
        })
        .await
        .map_err(|e| format!("Task join error: {}", e))??;

        project.cog_path = updated.cog_path;
        project.epsg = updated.epsg;
        project.updated_at = updated.updated_at;
        Ok(())
    }

    pub fn find_project_by_id(&self, project_id: &str) -> Result<ProjectJson, String> {
        self.list_projects()
            .into_iter()
            .find(|p| p.project_id == project_id)
            .ok_or_else(|| format!("find_project_by_id: project_id not found: {}", project_id))
    }

    /// Async version of find_project_by_id.
    pub async fn find_project_by_id_async(&self, project_id: &str) -> Result<ProjectJson, String> {
        let mgr = self.clone();
        let project_id = project_id.to_string();

        tokio::task::spawn_blocking(move || mgr.find_project_by_id(&project_id))
            .await
            .map_err(|e| format!("Task join error: {}", e))?
    }

    pub fn resolve_project_cog_path(&self, project: &ProjectJson) -> Result<PathBuf, String> {
        let name = validate_project_name(&project.name)
            .map_err(|e| format!("resolve_project_cog_path: invalid project name: {}", e))?;

        let stored = project
            .cog_path
            .as_ref()
            .ok_or_else(|| "resolve_project_cog_path: project has no COG path".to_string())?;

        let stored_path = PathBuf::from(stored);
        let resolved = if stored_path.is_absolute() {
            stored_path
        } else {
            self.project_dir(&name).join(stored_path)
        };

        if !resolved.exists() {
            return Err(format!(
                "resolve_project_cog_path: COG file does not exist at {}",
                resolved.display()
            ));
        }

        Ok(resolved)
    }
}

fn now_ms() -> u64 {
    let dur = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    dur.as_millis() as u64
}

fn write_json_pretty<T: serde::Serialize>(
    path: &Path,
    value: &T,
    context: &str,
) -> Result<(), String> {
    let json = serde_json::to_string_pretty(value)
        .map_err(|e| format!("{}: failed to serialize {}: {}", context, path.display(), e))?;

    // Atomic write: write to temp file then rename
    // Use .tmp extension on the same file name to keep it in the same directory
    // ensuring atomic rename is possible (same filesystem)
    let mut tmp_path = path.to_path_buf();
    if let Some(ext) = tmp_path.extension() {
        let mut ext = ext.to_os_string();
        ext.push(".tmp");
        tmp_path.set_extension(ext);
    } else {
        tmp_path.set_extension("tmp");
    }

    fs::write(&tmp_path, json).map_err(|e| {
        format!(
            "{}: failed to write temp file {}: {}",
            context,
            tmp_path.display(),
            e
        )
    })?;

    fs::rename(&tmp_path, path).map_err(|e| {
        // Try to clean up temp file if rename fails, but don't fail operation based on cleanup
        let _ = fs::remove_file(&tmp_path);
        format!(
            "{}: failed to rename {} to {}: {}",
            context,
            tmp_path.display(),
            path.display(),
            e
        )
    })
}

#[cfg(test)]
mod tests {
    use super::ProjectManager;

    #[test]
    fn create_skeleton_creates_expected_files() {
        let tmp = tempfile::tempdir().unwrap();
        let projects_root = tmp.path().join("projects");
        let mgr = ProjectManager::new(projects_root);

        assert!(mgr.projects_root().ends_with("projects"));

        let project = mgr
            .create_project_skeleton("My Project 1", "pid1", "/tmp/source.tif")
            .unwrap();

        let project_dir = mgr.project_dir(&project.name);
        assert!(project_dir.exists());
        assert!(mgr.project_json_path(&project.name).exists());
        assert!(mgr.edits_geojson_path(&project.name).exists());
        assert!(mgr.recovery_geojson_path(&project.name).exists());
        assert!(mgr.buildings_gpkg_path(&project.name).exists());

        let edits_path = mgr.edits_geojson_path(&project.name);
        let edits_json = std::fs::read_to_string(&edits_path).unwrap();
        let edits: crate::storage::edits::EditsFileV1 = serde_json::from_str(&edits_json).unwrap();
        assert_eq!(
            edits.schema_version,
            crate::project::schema::EDITS_GEOJSON_SCHEMA_VERSION_V1
        );
        assert_eq!(edits.collection_type, "FeatureCollection");
        assert_eq!(edits.edit_version, 0);
        assert!(edits.layer_order.is_empty());
        assert!(edits.layer_names.is_empty());
        assert!(edits.features.is_empty());
    }

    #[test]
    fn duplicate_create_fails_with_actionable_message() {
        let tmp = tempfile::tempdir().unwrap();
        let mgr = ProjectManager::new(tmp.path().join("projects"));

        let _ = mgr
            .create_project_skeleton("My Project 1", "pid1", "/tmp/source.tif")
            .unwrap();

        let err = mgr
            .create_project_skeleton("My Project 1", "pid1", "/tmp/source.tif")
            .unwrap_err();

        assert!(err.contains("already exists"), "{err}");
        assert!(err.contains("My Project 1"), "{err}");
    }

    #[test]
    fn read_write_roundtrip_works() {
        let tmp = tempfile::tempdir().unwrap();
        let mgr = ProjectManager::new(tmp.path().join("projects"));

        let mut project = mgr
            .create_project_skeleton("My Project 1", "pid1", "/tmp/source.tif")
            .unwrap();

        project.hillshade_enabled = true;
        project.epsg = Some("EPSG:26917".to_string());
        project.layers = vec![crate::project::LayerEntry {
            id: "layer_1".to_string(),
            layer_type: "dtm".to_string(),
            name: "DTM".to_string(),
            enabled: true,
        }];

        mgr.write_project(&project).unwrap();
        let loaded = mgr.read_project(&project.name).unwrap();
        assert_eq!(loaded, project);
    }

    #[test]
    fn list_project_dirs_finds_created_projects() {
        let tmp = tempfile::tempdir().unwrap();
        let mgr = ProjectManager::new(tmp.path().join("projects"));

        let p1 = mgr
            .create_project_skeleton("Project A", "pid1", "/tmp/a.tif")
            .unwrap();
        let p2 = mgr
            .create_project_skeleton("Project B", "pid2", "/tmp/b.tif")
            .unwrap();

        let dirs = mgr.list_project_dirs();
        assert_eq!(dirs.len(), 2);
        assert!(dirs.iter().any(|d| d.ends_with(&p1.name)));
        assert!(dirs.iter().any(|d| d.ends_with(&p2.name)));
    }

    #[test]
    fn list_projects_sorts_by_updated_at_desc() {
        let tmp = tempfile::tempdir().unwrap();
        let mgr = ProjectManager::new(tmp.path().join("projects"));

        let mut p1 = mgr
            .create_project_skeleton("Project A", "pid1", "/tmp/a.tif")
            .unwrap();
        let mut p2 = mgr
            .create_project_skeleton("Project B", "pid2", "/tmp/b.tif")
            .unwrap();

        p1.updated_at = 100;
        p2.updated_at = 200;
        mgr.write_project(&p1).unwrap();
        mgr.write_project(&p2).unwrap();

        let projects = mgr.list_projects();
        assert_eq!(projects.len(), 2);
        assert_eq!(projects[0].project_id, "pid2");
        assert_eq!(projects[1].project_id, "pid1");
    }

    #[test]
    fn list_projects_skips_corrupt_or_missing_entries() {
        let tmp = tempfile::tempdir().unwrap();
        let projects_root = tmp.path().join("projects");
        let mgr = ProjectManager::new(projects_root.clone());

        let p1 = mgr
            .create_project_skeleton("Project A", "pid1", "/tmp/a.tif")
            .unwrap();

        let corrupt_dir = projects_root.join("Corrupt");
        std::fs::create_dir_all(&corrupt_dir).unwrap();
        std::fs::write(corrupt_dir.join("project.json"), "{not valid json").unwrap();

        let missing_dir = projects_root.join("MissingJson");
        std::fs::create_dir_all(&missing_dir).unwrap();

        let projects = mgr.list_projects();
        assert_eq!(projects.len(), 1);
        assert_eq!(projects[0].project_id, p1.project_id);
    }

    #[test]
    fn write_project_with_cog_updates_metadata_and_timestamp() {
        let tmp = tempfile::tempdir().unwrap();
        let mgr = ProjectManager::new(tmp.path().join("projects"));

        let mut project = mgr
            .create_project_skeleton("Project A", "pid1", "/tmp/a.tif")
            .unwrap();

        project.updated_at = 0;
        mgr.write_project_with_cog(
            &mut project,
            "terrain.cog.tif".to_string(),
            "EPSG:26917".to_string(),
        )
        .unwrap();

        let loaded = mgr.read_project(&project.name).unwrap();
        assert_eq!(loaded.cog_path, Some("terrain.cog.tif".to_string()));
        assert_eq!(loaded.epsg, Some("EPSG:26917".to_string()));
        assert!(loaded.updated_at > 0);
    }

    #[test]
    fn find_project_by_id_not_found_is_actionable() {
        let tmp = tempfile::tempdir().unwrap();
        let mgr = ProjectManager::new(tmp.path().join("projects"));

        let _ = mgr
            .create_project_skeleton("Project A", "pid1", "/tmp/a.tif")
            .unwrap();

        let err = mgr.find_project_by_id("missing").unwrap_err();
        assert!(err.contains("not found"), "{err}");
        assert!(err.contains("missing"), "{err}");
    }

    #[test]
    fn resolve_project_cog_path_errors_when_missing_file() {
        let tmp = tempfile::tempdir().unwrap();
        let mgr = ProjectManager::new(tmp.path().join("projects"));

        let mut project = mgr
            .create_project_skeleton("Project A", "pid1", "/tmp/a.tif")
            .unwrap();

        project.cog_path = Some("terrain.cog.tif".to_string());
        mgr.write_project(&project).unwrap();

        let err = mgr.resolve_project_cog_path(&project).unwrap_err();
        assert!(err.contains("does not exist"), "{err}");
    }
}
