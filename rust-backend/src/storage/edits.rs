use serde::{Deserialize, Serialize};
use std::fs;
use utoipa::ToSchema;
use std::path::{Path, PathBuf};

use crate::project::schema::EDITS_GEOJSON_SCHEMA_VERSION_V1;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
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
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(untagged)]
pub enum EditProperties {
    Berm(BermProperties),
    Region(RegionProperties),
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct EditFeature {
    #[serde(rename = "type")]
    pub feature_type: String, // "Feature"
    pub geometry: serde_json::Value,
    pub properties: EditProperties,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct EditsFileV1 {
    #[serde(rename = "type")]
    pub collection_type: String, // "FeatureCollection"
    #[serde(rename = "schema_version")]
    pub schema_version: u32, // 1
    #[serde(rename = "crs")]
    pub crs: Option<serde_json::Value>,
    #[serde(rename = "features")]
    pub features: Vec<EditFeature>,
}

impl EditsFileV1 {
    pub fn empty() -> Self {
        Self {
            collection_type: "FeatureCollection".to_string(),
            schema_version: EDITS_GEOJSON_SCHEMA_VERSION_V1,
            crs: None,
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

    fs::write(&path, json)
        .map_err(|e| format!("save_edits_file: failed to write {}: {}", path.display(), e))?;

    Ok(())
}

pub fn load_edits_file(project_dir: impl AsRef<Path>) -> Result<EditsFileV1, String> {
    let project_dir = project_dir.as_ref();
    let path = edits_path(project_dir);

    if !path.exists() {
        return Ok(EditsFileV1::empty());
    }

    let data = fs::read_to_string(&path)
        .map_err(|e| format!("load_edits_file: failed to read {}: {}", path.display(), e))?;

    let edits: EditsFileV1 = serde_json::from_str(&data)
        .map_err(|e| format!("load_edits_file: failed to parse {}: {}", path.display(), e))?;

    if edits.schema_version != EDITS_GEOJSON_SCHEMA_VERSION_V1 {
        return Err(format!(
            "load_edits_file: unsupported schema_version {} in {}",
            edits.schema_version,
            path.display()
        ));
    }

    if edits.collection_type != "FeatureCollection" {
        return Err(format!(
            "load_edits_file: invalid type {} in {}",
            edits.collection_type,
            path.display()
        ));
    }

    Ok(edits)
}
