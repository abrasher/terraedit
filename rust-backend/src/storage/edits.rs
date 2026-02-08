use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use utoipa::ToSchema;

use crate::editing::channel::{ChannelMode, CrossSection};
use crate::project::schema::EDITS_GEOJSON_SCHEMA_VERSION_V1;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BermProperties {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub created_at: u64,
    pub enabled: bool,
    #[serde(rename = "type")]
    pub edit_type: String, // "berm"
    pub elevations: Vec<f64>,
    pub top_width: f64,
    pub left_slope: f64,
    pub right_slope: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct RegionControlPoint {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub elevation: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct RegionProperties {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub created_at: u64,
    pub enabled: bool,
    #[serde(rename = "type")]
    pub edit_type: String, // "region"
    pub mode: String, // "absolute" or "relative"
    pub elevation: f64,
    pub blend_distance: f64,
    #[serde(default)]
    pub control_points: Vec<RegionControlPoint>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ChannelProperties {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub created_at: u64,
    pub enabled: bool,
    #[serde(rename = "type")]
    pub edit_type: String, // "channel"
    pub mode: ChannelMode,
    pub start_cross_section: CrossSection,
    pub end_cross_section: CrossSection,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(untagged)]
pub enum EditProperties {
    Berm(BermProperties),
    Region(RegionProperties),
    Channel(ChannelProperties),
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct EditFeature {
    #[serde(rename = "type")]
    pub feature_type: String, // "Feature"
    pub geometry: serde_json::Value,
    pub properties: EditProperties,
}

/// The `edits.geojson` file format per the edit-persistence spec.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct EditsFileV1 {
    /// Schema version for forward compatibility.
    pub schema_version: u32,
    /// GeoJSON type, always "FeatureCollection".
    #[serde(rename = "type")]
    pub collection_type: String,
    /// CRS (not used, always null per spec).
    pub crs: Option<serde_json::Value>,
    /// Monotonically increasing version number.
    pub edit_version: u64,
    /// Canonical ordering of edits for UI display and edit application.
    pub layer_order: Vec<String>,
    /// User-visible names for each edit id.
    pub layer_names: HashMap<String, String>,
    /// The edit features.
    pub features: Vec<EditFeature>,
}

impl EditsFileV1 {
    pub fn empty() -> Self {
        Self {
            schema_version: EDITS_GEOJSON_SCHEMA_VERSION_V1,
            collection_type: "FeatureCollection".to_string(),
            crs: None,
            edit_version: 0,
            layer_order: Vec::new(),
            layer_names: HashMap::new(),
            features: Vec::new(),
        }
    }
}

pub fn edits_path(project_dir: impl AsRef<Path>) -> PathBuf {
    project_dir.as_ref().join("edits.geojson")
}

pub fn recovery_path(project_dir: impl AsRef<Path>) -> PathBuf {
    project_dir.as_ref().join("edits.recovery.geojson")
}

/// Save edits file using atomic write (write to temp, fsync, rename).
pub fn save_edits_file(project_dir: impl AsRef<Path>, edits: &EditsFileV1) -> Result<(), String> {
    let project_dir = project_dir.as_ref();

    fs::create_dir_all(project_dir).map_err(|e| {
        format!(
            "save_edits_file: failed to create project directory {}: {}",
            project_dir.display(),
            e
        )
    })?;

    let path = edits_path(project_dir);
    let json = serde_json::to_string_pretty(edits).map_err(|e| {
        format!(
            "save_edits_file: failed to serialize {}: {}",
            path.display(),
            e
        )
    })?;

    // Atomic write: write to temp file, fsync, then rename
    let tmp_path = path.with_extension("geojson.tmp");

    // Write to temp file
    let mut file = fs::File::create(&tmp_path).map_err(|e| {
        format!(
            "save_edits_file: failed to create temp file {}: {}",
            tmp_path.display(),
            e
        )
    })?;

    file.write_all(json.as_bytes()).map_err(|e| {
        let _ = fs::remove_file(&tmp_path);
        format!(
            "save_edits_file: failed to write temp file {}: {}",
            tmp_path.display(),
            e
        )
    })?;

    // Flush to disk (fsync)
    file.sync_all().map_err(|e| {
        let _ = fs::remove_file(&tmp_path);
        format!(
            "save_edits_file: failed to sync temp file {}: {}",
            tmp_path.display(),
            e
        )
    })?;

    // Atomic rename
    fs::rename(&tmp_path, &path).map_err(|e| {
        let _ = fs::remove_file(&tmp_path);
        format!(
            "save_edits_file: failed to rename {} to {}: {}",
            tmp_path.display(),
            path.display(),
            e
        )
    })?;

    log::info!(
        "save_edits_file: persisted {} edits, edit_version={} to {}",
        edits.features.len(),
        edits.edit_version,
        path.display()
    );

    Ok(())
}

/// Async version of save_edits_file.
pub async fn save_edits_file_async(
    project_dir: impl AsRef<Path>,
    edits: &EditsFileV1,
) -> Result<(), String> {
    let project_dir = project_dir.as_ref().to_path_buf();
    let edits = edits.clone();

    tokio::task::spawn_blocking(move || save_edits_file(&project_dir, &edits))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

/// Load edits file with automatic fallback to recovery file on error.
pub fn load_edits_file(project_dir: impl AsRef<Path>) -> Result<EditsFileV1, String> {
    let project_dir = project_dir.as_ref();
    let path = edits_path(project_dir);

    if !path.exists() {
        log::info!(
            "load_edits_file: {} does not exist, returning empty",
            path.display()
        );
        return Ok(EditsFileV1::empty());
    }

    // Try to load the main file
    match load_edits_file_from_path(&path) {
        Ok(edits) => {
            log::info!(
                "load_edits_file: loaded {} edits, edit_version={} from {}",
                edits.features.len(),
                edits.edit_version,
                path.display()
            );
            Ok(edits)
        }
        Err(main_err) => {
            // Try recovery file
            let recovery = recovery_path(project_dir);
            if recovery.exists() {
                log::warn!(
                    "load_edits_file: main file failed ({}), trying recovery file {}",
                    main_err,
                    recovery.display()
                );
                match load_edits_file_from_path(&recovery) {
                    Ok(edits) => {
                        log::warn!(
                            "load_edits_file: recovered {} edits from {}",
                            edits.features.len(),
                            recovery.display()
                        );
                        Ok(edits)
                    }
                    Err(recovery_err) => {
                        log::error!(
                            "load_edits_file: both main ({}) and recovery ({}) failed",
                            main_err,
                            recovery_err
                        );
                        Err(format!(
                            "load_edits_file: failed to load {} ({}), recovery also failed ({})",
                            path.display(),
                            main_err,
                            recovery_err
                        ))
                    }
                }
            } else {
                Err(main_err)
            }
        }
    }
}

/// Async version of load_edits_file.
pub async fn load_edits_file_async(project_dir: impl AsRef<Path>) -> Result<EditsFileV1, String> {
    let project_dir = project_dir.as_ref().to_path_buf();

    tokio::task::spawn_blocking(move || load_edits_file(&project_dir))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

fn load_edits_file_from_path(path: &Path) -> Result<EditsFileV1, String> {
    let data = fs::read_to_string(path)
        .map_err(|e| format!("failed to read {}: {}", path.display(), e))?;

    let edits: EditsFileV1 = serde_json::from_str(&data)
        .map_err(|e| format!("failed to parse {}: {}", path.display(), e))?;

    if edits.schema_version != EDITS_GEOJSON_SCHEMA_VERSION_V1 {
        return Err(format!(
            "unsupported schema_version {} in {}",
            edits.schema_version,
            path.display()
        ));
    }

    if edits.collection_type != "FeatureCollection" {
        return Err(format!(
            "invalid type {} in {}",
            edits.collection_type,
            path.display()
        ));
    }

    Ok(edits)
}

/// Save recovery file (copy of current state before mutation).
pub fn save_recovery_file(
    project_dir: impl AsRef<Path>,
    edits: &EditsFileV1,
) -> Result<(), String> {
    let project_dir = project_dir.as_ref();
    let path = recovery_path(project_dir);

    let json = serde_json::to_string_pretty(edits).map_err(|e| {
        format!(
            "save_recovery_file: failed to serialize {}: {}",
            path.display(),
            e
        )
    })?;

    fs::write(&path, json).map_err(|e| {
        format!(
            "save_recovery_file: failed to write {}: {}",
            path.display(),
            e
        )
    })?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{BermProperties, EditsFileV1};
    use std::collections::HashMap;

    #[test]
    fn berm_properties_serializes_camel_case_fields() {
        let props = BermProperties {
            id: Some("e1".to_string()),
            created_at: 123,
            enabled: true,
            edit_type: "berm".to_string(),
            elevations: vec![1.0, 2.0],
            top_width: 5.0,
            left_slope: 2.0,
            right_slope: 2.0,
        };

        let value = serde_json::to_value(props).expect("serialize BermProperties");

        assert!(value.get("createdAt").is_some());
        assert!(value.get("topWidth").is_some());
        assert!(value.get("leftSlope").is_some());
        assert!(value.get("rightSlope").is_some());
        assert!(value.get("created_at").is_none());
        assert!(value.get("top_width").is_none());
        assert!(value.get("left_slope").is_none());
        assert!(value.get("right_slope").is_none());
    }

    #[test]
    fn edits_file_serializes_camel_case_fields() {
        let edits = EditsFileV1 {
            schema_version: 1,
            collection_type: "FeatureCollection".to_string(),
            crs: None,
            edit_version: 2,
            layer_order: vec!["e1".to_string()],
            layer_names: HashMap::from([("e1".to_string(), "Berm 1".to_string())]),
            features: Vec::new(),
        };

        let value = serde_json::to_value(edits).expect("serialize EditsFileV1");

        assert!(value.get("schemaVersion").is_some());
        assert!(value.get("type").is_some());
        assert!(value.get("editVersion").is_some());
        assert!(value.get("layerOrder").is_some());
        assert!(value.get("layerNames").is_some());
        assert!(value.get("schema_version").is_none());
        assert!(value.get("collection_type").is_none());
        assert!(value.get("collectionType").is_none());
        assert!(value.get("edit_version").is_none());
        assert!(value.get("layer_order").is_none());
        assert!(value.get("layer_names").is_none());
    }
}
