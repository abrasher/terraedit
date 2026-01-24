use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

pub const PROJECT_JSON_SCHEMA_VERSION_V1: u32 = 1;
pub const EDITS_GEOJSON_SCHEMA_VERSION_V1: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct LayerEntry {
    pub id: String,
    pub layer_type: String,
    pub name: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ProjectJson {
    pub schema_version: u32,
    pub project_id: String,
    pub name: String,
    pub created_at: u64,
    pub updated_at: u64,
    pub source_dtm_path: String,
    pub cog_path: Option<String>,
    pub epsg: Option<String>,
    pub hillshade_enabled: bool,
    pub last_extent: Option<[f64; 4]>,
    #[serde(default = "default_color_ramp_locked")]
    pub color_ramp_locked: bool,
    #[serde(default = "default_locked_elevation_range")]
    pub locked_elevation_range: Option<[f64; 2]>,
    pub layers: Vec<LayerEntry>,
}

fn default_color_ramp_locked() -> bool {
    false
}

fn default_locked_elevation_range() -> Option<[f64; 2]> {
    None
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct EditPropertiesV1 {
    pub id: String,
    pub created_at: u64,
    pub enabled: bool,
    #[serde(rename = "type")]
    pub edit_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct EditFeatureV1 {
    #[serde(rename = "type")]
    pub feature_type: String,
    pub geometry: serde_json::Value,
    pub properties: EditPropertiesV1,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct EditsGeoJson {
    pub schema_version: u32,
    #[serde(rename = "type")]
    pub collection_type: String,
    pub crs: Option<serde_json::Value>,
    pub features: Vec<EditFeatureV1>,
}

#[cfg(test)]
mod tests {
    use super::{
        EditFeatureV1, EditPropertiesV1, EditsGeoJson, LayerEntry, ProjectJson,
        EDITS_GEOJSON_SCHEMA_VERSION_V1, PROJECT_JSON_SCHEMA_VERSION_V1,
    };

    #[test]
    fn project_json_roundtrip() {
        let project = ProjectJson {
            schema_version: PROJECT_JSON_SCHEMA_VERSION_V1,
            project_id: "proj_123".to_string(),
            name: "My Project".to_string(),
            created_at: 1_700_000_000_000,
            updated_at: 1_700_000_000_001,
            source_dtm_path: "/tmp/source.tif".to_string(),
            cog_path: Some("/tmp/source.cog.tif".to_string()),
            epsg: Some("EPSG:26917".to_string()),
            hillshade_enabled: true,
            last_extent: Some([1.0, 2.0, 3.0, 4.0]),
            color_ramp_locked: false,
            locked_elevation_range: None,
            layers: vec![LayerEntry {
                id: "layer_1".to_string(),
                layer_type: "dtm".to_string(),
                name: "DTM".to_string(),
                enabled: true,
            }],
        };

        let json = serde_json::to_string(&project).unwrap();
        let parsed: ProjectJson = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed, project);
    }

    #[test]
    fn edits_geojson_roundtrip_empty() {
        let edits = EditsGeoJson {
            schema_version: EDITS_GEOJSON_SCHEMA_VERSION_V1,
            collection_type: "FeatureCollection".to_string(),
            crs: None,
            features: Vec::new(),
        };

        let json = serde_json::to_string(&edits).unwrap();
        let parsed: EditsGeoJson = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed, edits);
    }

    #[test]
    fn edits_geojson_roundtrip_single_feature() {
        let edits = EditsGeoJson {
            schema_version: EDITS_GEOJSON_SCHEMA_VERSION_V1,
            collection_type: "FeatureCollection".to_string(),
            crs: None,
            features: vec![EditFeatureV1 {
                feature_type: "Feature".to_string(),
                geometry: serde_json::json!({
                    "type": "Point",
                    "coordinates": [1.0, 2.0]
                }),
                properties: EditPropertiesV1 {
                    id: "e1".to_string(),
                    created_at: 1,
                    enabled: true,
                    edit_type: "region".to_string(),
                },
            }],
        };

        let json = serde_json::to_string(&edits).unwrap();
        let parsed: EditsGeoJson = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed, edits);
    }

    #[test]
    fn project_json_serializes_camel_case_fields() {
        let project = ProjectJson {
            schema_version: PROJECT_JSON_SCHEMA_VERSION_V1,
            project_id: "proj_123".to_string(),
            name: "My Project".to_string(),
            created_at: 1_700_000_000_000,
            updated_at: 1_700_000_000_001,
            source_dtm_path: "/tmp/source.tif".to_string(),
            cog_path: Some("/tmp/source.cog.tif".to_string()),
            epsg: Some("EPSG:26917".to_string()),
            hillshade_enabled: true,
            last_extent: Some([1.0, 2.0, 3.0, 4.0]),
            color_ramp_locked: false,
            locked_elevation_range: None,
            layers: vec![LayerEntry {
                id: "layer_1".to_string(),
                layer_type: "dtm".to_string(),
                name: "DTM".to_string(),
                enabled: true,
            }],
        };

        let value = serde_json::to_value(project).unwrap();

        assert!(value.get("projectId").is_some());
        assert!(value.get("createdAt").is_some());
        assert!(value.get("updatedAt").is_some());
        assert!(value.get("sourceDtmPath").is_some());
        assert!(value.get("project_id").is_none());
        assert!(value.get("created_at").is_none());
        assert!(value.get("updated_at").is_none());
        assert!(value.get("source_dtm_path").is_none());
    }
}
