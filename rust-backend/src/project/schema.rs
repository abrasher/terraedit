use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

pub const PROJECT_JSON_SCHEMA_VERSION_V1: u32 = 1;
pub const EDITS_GEOJSON_SCHEMA_VERSION_V1: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct LayerEntry {
    #[serde(rename = "id")]
    pub id: String,
    #[serde(rename = "type")]
    pub layer_type: String,
    #[serde(rename = "name")]
    pub name: String,
    #[serde(rename = "enabled")]
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct ProjectJson {
    #[serde(rename = "schema_version")]
    pub schema_version: u32,
    #[serde(rename = "project_id")]
    pub project_id: String,
    #[serde(rename = "name")]
    pub name: String,
    #[serde(rename = "created_at")]
    pub created_at: u64,
    #[serde(rename = "updated_at")]
    pub updated_at: u64,
    #[serde(rename = "source_dtm_path")]
    pub source_dtm_path: String,
    #[serde(rename = "cog_path")]
    pub cog_path: Option<String>,
    #[serde(rename = "epsg")]
    pub epsg: Option<String>,
    #[serde(rename = "hillshade_enabled")]
    pub hillshade_enabled: bool,
    #[serde(rename = "last_extent")]
    pub last_extent: Option<[f64; 4]>,
    #[serde(rename = "color_ramp_locked")]
    #[serde(default = "default_color_ramp_locked")]
    pub color_ramp_locked: bool,
    #[serde(rename = "locked_elevation_range")]
    #[serde(default = "default_locked_elevation_range")]
    pub locked_elevation_range: Option<[f64; 2]>,
    #[serde(rename = "layers")]
    pub layers: Vec<LayerEntry>,
}

fn default_color_ramp_locked() -> bool {
    false
}

fn default_locked_elevation_range() -> Option<[f64; 2]> {
    None
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct EditPropertiesV1 {
    #[serde(rename = "id")]
    pub id: String,
    #[serde(rename = "created_at")]
    pub created_at: u64,
    #[serde(rename = "enabled")]
    pub enabled: bool,
    #[serde(rename = "type")]
    pub edit_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct EditFeatureV1 {
    #[serde(rename = "type")]
    pub feature_type: String,
    #[serde(rename = "geometry")]
    pub geometry: serde_json::Value,
    #[serde(rename = "properties")]
    pub properties: EditPropertiesV1,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct EditsGeoJson {
    #[serde(rename = "schema_version")]
    pub schema_version: u32,
    #[serde(rename = "type")]
    pub collection_type: String,
    #[serde(rename = "crs")]
    pub crs: Option<serde_json::Value>,
    #[serde(rename = "features")]
    pub features: Vec<EditFeatureV1>,
}

#[cfg(test)]
mod tests {
    use super::{
        EDITS_GEOJSON_SCHEMA_VERSION_V1, EditFeatureV1, EditPropertiesV1, EditsGeoJson, LayerEntry,
        PROJECT_JSON_SCHEMA_VERSION_V1, ProjectJson,
    };

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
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
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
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
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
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
}
