use crate::editing::coords::{GeoTransform, NativeBounds};
use crate::editing::geometry::point_in_polygon;
use crate::editing::sample::ElevationSampler;
use crate::storage::buildings::{
    load_buildings_data, save_buildings_data, StoredBuildingRecord, StoredBuildingsSettings,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};
use tokio::sync::RwLock;
use utoipa::ToSchema;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BuildingProperties {
    pub building_id: String,
    pub enabled: bool,
    pub source_height_m: Option<f64>,
    pub height_m: f64,
    pub height_overridden: bool,
    pub base_ground_m: f64,
    pub roof_elevation_m: f64,
    pub geometry_hash: String,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
    pub source_import_id: Option<String>,
    pub source_feature_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BuildingFeature {
    #[serde(rename = "type")]
    pub feature_type: String,
    pub geometry: serde_json::Value,
    pub properties: BuildingProperties,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BuildingSummary {
    pub building_id: String,
    pub enabled: bool,
    pub height_m: f64,
    pub roof_elevation_m: f64,
    pub height_overridden: bool,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BuildingsSnapshot {
    pub buildings_version: u64,
    pub default_height_m: f64,
    pub layer_locked: bool,
    pub total_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BuildingMutationResponse {
    pub snapshot: BuildingsSnapshot,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub building: Option<BuildingFeature>,
    pub terrain_version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BuildingsImportResult {
    pub imported: usize,
    pub skipped_duplicates: usize,
    pub exploded_parts: usize,
    pub snapshot: BuildingsSnapshot,
    pub terrain_version: String,
}

#[derive(Debug, Clone)]
pub struct CompiledBuilding {
    pub id: String,
    pub enabled: bool,
    pub roof_elevation_m: f64,
    pub native_bounds: NativeBounds,
    pub polygon: Vec<Vec<(f64, f64)>>,
}

#[derive(Debug, Clone)]
pub struct BuildingSession {
    pub raw_by_id: HashMap<String, BuildingFeature>,
    pub compiled_by_id: HashMap<String, CompiledBuilding>,
    pub default_height_m: f64,
    pub layer_locked: bool,
    pub buildings_version: u64,
}

impl Default for BuildingSession {
    fn default() -> Self {
        Self {
            raw_by_id: HashMap::new(),
            compiled_by_id: HashMap::new(),
            default_height_m: crate::storage::buildings::DEFAULT_BUILDING_HEIGHT_M,
            layer_locked: false,
            buildings_version: 0,
        }
    }
}

impl BuildingSession {
    pub fn from_storage(
        settings: StoredBuildingsSettings,
        rows: Vec<StoredBuildingRecord>,
    ) -> Result<Self, String> {
        let mut out = Self {
            raw_by_id: HashMap::new(),
            compiled_by_id: HashMap::new(),
            default_height_m: settings.default_height_m,
            layer_locked: settings.layer_locked,
            buildings_version: settings.buildings_version,
        };

        for row in rows {
            let feature = BuildingFeature {
                feature_type: "Feature".to_string(),
                geometry: row.geometry,
                properties: BuildingProperties {
                    building_id: row.building_id,
                    enabled: row.enabled,
                    source_height_m: row.source_height_m,
                    height_m: row.height_m,
                    height_overridden: row.height_overridden,
                    base_ground_m: row.base_ground_m,
                    roof_elevation_m: row.roof_elevation_m,
                    geometry_hash: row.geometry_hash,
                    created_at_ms: row.created_at_ms,
                    updated_at_ms: row.updated_at_ms,
                    source_import_id: row.source_import_id,
                    source_feature_id: row.source_feature_id,
                },
            };
            out.upsert_feature(feature)?;
        }

        Ok(out)
    }

    pub fn to_storage(&self) -> Result<(StoredBuildingsSettings, Vec<StoredBuildingRecord>), String> {
        let settings = StoredBuildingsSettings {
            schema_version: crate::storage::buildings::BUILDINGS_SCHEMA_VERSION_V1,
            default_height_m: self.default_height_m,
            layer_locked: self.layer_locked,
            buildings_version: self.buildings_version,
        };

        let mut rows = Vec::with_capacity(self.raw_by_id.len());
        for feature in self.raw_by_id.values() {
            let compiled = self
                .compiled_by_id
                .get(&feature.properties.building_id)
                .ok_or_else(|| {
                    format!(
                        "BuildingSession.to_storage: missing compiled building {}",
                        feature.properties.building_id
                    )
                })?;

            rows.push(StoredBuildingRecord {
                building_id: feature.properties.building_id.clone(),
                enabled: feature.properties.enabled,
                source_height_m: feature.properties.source_height_m,
                height_m: feature.properties.height_m,
                height_overridden: feature.properties.height_overridden,
                base_ground_m: feature.properties.base_ground_m,
                roof_elevation_m: feature.properties.roof_elevation_m,
                geometry_hash: feature.properties.geometry_hash.clone(),
                geometry: feature.geometry.clone(),
                min_x: compiled.native_bounds.min_x,
                min_y: compiled.native_bounds.min_y,
                max_x: compiled.native_bounds.max_x,
                max_y: compiled.native_bounds.max_y,
                created_at_ms: feature.properties.created_at_ms,
                updated_at_ms: feature.properties.updated_at_ms,
                source_import_id: feature.properties.source_import_id.clone(),
                source_feature_id: feature.properties.source_feature_id.clone(),
            });
        }

        Ok((settings, rows))
    }

    pub fn snapshot(&self) -> BuildingsSnapshot {
        BuildingsSnapshot {
            buildings_version: self.buildings_version,
            default_height_m: self.default_height_m,
            layer_locked: self.layer_locked,
            total_count: self.raw_by_id.len(),
        }
    }

    pub fn terrain_version(&self, edit_version: u64) -> String {
        format!("{}:{}", edit_version, self.buildings_version)
    }

    pub fn all_features(&self) -> Vec<BuildingFeature> {
        self.raw_by_id.values().cloned().collect()
    }

    pub fn list(&self, offset: usize, limit: usize) -> Vec<BuildingSummary> {
        let mut features: Vec<_> = self.raw_by_id.values().collect();
        features.sort_by_key(|f| f.properties.updated_at_ms);
        features
            .into_iter()
            .skip(offset)
            .take(limit)
            .map(|f| BuildingSummary {
                building_id: f.properties.building_id.clone(),
                enabled: f.properties.enabled,
                height_m: f.properties.height_m,
                roof_elevation_m: f.properties.roof_elevation_m,
                height_overridden: f.properties.height_overridden,
                updated_at_ms: f.properties.updated_at_ms,
            })
            .collect()
    }

    pub fn query_bounds(
        &self,
        bounds: &NativeBounds,
        offset: usize,
        limit: usize,
    ) -> Vec<BuildingFeature> {
        let mut ids: Vec<&String> = self
            .compiled_by_id
            .iter()
            .filter(|(_, c)| c.native_bounds.intersects(bounds))
            .map(|(id, _)| id)
            .collect();
        ids.sort();
        ids.into_iter()
            .skip(offset)
            .take(limit)
            .filter_map(|id| self.raw_by_id.get(id).cloned())
            .collect()
    }

    pub fn relevant_buildings(&self, tile_bounds: &NativeBounds) -> Vec<&CompiledBuilding> {
        self.compiled_by_id
            .values()
            .filter(|building| building.enabled && building.native_bounds.intersects(tile_bounds))
            .collect()
    }

    pub fn set_default_height_m(&mut self, value: f64) -> bool {
        if !value.is_finite() || value <= 0.0 {
            return false;
        }
        if (self.default_height_m - value).abs() < f64::EPSILON {
            return false;
        }
        self.default_height_m = value;
        self.buildings_version += 1;
        true
    }

    pub fn set_layer_locked(&mut self, locked: bool) -> bool {
        if self.layer_locked == locked {
            return false;
        }
        self.layer_locked = locked;
        self.buildings_version += 1;
        true
    }

    pub fn remove(&mut self, building_id: &str) -> bool {
        let existed_raw = self.raw_by_id.remove(building_id).is_some();
        let existed_compiled = self.compiled_by_id.remove(building_id).is_some();
        if existed_raw || existed_compiled {
            self.buildings_version += 1;
            return true;
        }
        false
    }

    pub fn set_enabled(&mut self, building_id: &str, enabled: bool) -> Result<bool, String> {
        let Some(raw) = self.raw_by_id.get_mut(building_id) else {
            return Err(format!("unknown building id {}", building_id));
        };

        if raw.properties.enabled == enabled {
            return Ok(false);
        }

        raw.properties.enabled = enabled;
        raw.properties.updated_at_ms = now_ms();

        if let Some(compiled) = self.compiled_by_id.get_mut(building_id) {
            compiled.enabled = enabled;
        }

        self.buildings_version += 1;
        Ok(true)
    }

    pub fn set_height(&mut self, building_id: &str, height_m: f64) -> Result<bool, String> {
        if !height_m.is_finite() || height_m <= 0.0 {
            return Err("height_m must be positive".to_string());
        }

        let Some(raw) = self.raw_by_id.get_mut(building_id) else {
            return Err(format!("unknown building id {}", building_id));
        };

        if (raw.properties.height_m - height_m).abs() < 1e-9 {
            return Ok(false);
        }

        raw.properties.height_m = height_m;
        raw.properties.height_overridden = true;
        raw.properties.roof_elevation_m = raw.properties.base_ground_m + height_m;
        raw.properties.updated_at_ms = now_ms();

        if let Some(compiled) = self.compiled_by_id.get_mut(building_id) {
            compiled.roof_elevation_m = raw.properties.roof_elevation_m;
        }

        self.buildings_version += 1;
        Ok(true)
    }

    pub fn update_geometry(
        &mut self,
        building_id: &str,
        geometry: serde_json::Value,
        base_ground_m: f64,
    ) -> Result<bool, String> {
        let polygon = parse_polygon_geometry(&geometry)?;
        let new_hash = canonical_geometry_hash(&polygon);

        for (other_id, other) in &self.raw_by_id {
            if other_id != building_id && other.properties.geometry_hash == new_hash {
                return Err(format!(
                    "update_geometry: geometry duplicates existing building {}",
                    other_id
                ));
            }
        }

        let Some(raw) = self.raw_by_id.get_mut(building_id) else {
            return Err(format!("unknown building id {}", building_id));
        };

        let changed = raw.geometry != geometry
            || (raw.properties.base_ground_m - base_ground_m).abs() > 1e-9;
        if !changed {
            return Ok(false);
        }

        raw.geometry = geometry;
        raw.properties.geometry_hash = new_hash;
        raw.properties.base_ground_m = base_ground_m;
        raw.properties.roof_elevation_m = base_ground_m + raw.properties.height_m;
        raw.properties.updated_at_ms = now_ms();

        let compiled = compile_building(raw)?;
        self.compiled_by_id.insert(building_id.to_string(), compiled);
        self.buildings_version += 1;

        Ok(true)
    }

    pub fn upsert_feature(&mut self, feature: BuildingFeature) -> Result<bool, String> {
        validate_feature(&feature)?;
        let id = feature.properties.building_id.clone();

        for (other_id, other) in &self.raw_by_id {
            if other_id != &id && other.properties.geometry_hash == feature.properties.geometry_hash {
                return Err(format!("duplicate geometry hash already used by {}", other_id));
            }
        }

        let compiled = compile_building(&feature)?;
        let changed = self.raw_by_id.get(&id) != Some(&feature);

        self.raw_by_id.insert(id.clone(), feature);
        self.compiled_by_id.insert(id, compiled);

        if changed {
            self.buildings_version += 1;
        }

        Ok(changed)
    }
}

#[derive(Default)]
pub struct BuildingStore {
    sessions: RwLock<HashMap<String, Arc<BuildingSession>>>,
}

impl BuildingStore {
    pub async fn get_session(&self, project_id: &str) -> Option<Arc<BuildingSession>> {
        let sessions = self.sessions.read().await;
        sessions.get(project_id).cloned()
    }

    pub async fn set_session(&self, project_id: String, session: BuildingSession) {
        let mut sessions = self.sessions.write().await;
        sessions.insert(project_id, Arc::new(session));
    }

    pub async fn remove_session(&self, project_id: &str) -> Option<Arc<BuildingSession>> {
        let mut sessions = self.sessions.write().await;
        sessions.remove(project_id)
    }

    pub async fn mutate_session<F, T, E>(
        &self,
        project_id: &str,
        mutate: F,
    ) -> Result<(T, Arc<BuildingSession>), E>
    where
        F: FnOnce(&mut BuildingSession) -> Result<T, E>,
    {
        let mut sessions = self.sessions.write().await;
        let mut session = sessions
            .get(project_id)
            .map(|arc| (**arc).clone())
            .unwrap_or_default();

        let result = mutate(&mut session)?;
        let new_arc = Arc::new(session);
        sessions.insert(project_id.to_string(), new_arc.clone());
        Ok((result, new_arc))
    }
}

pub fn load_building_session(project_dir: impl AsRef<Path>) -> Result<BuildingSession, String> {
    let (settings, rows) = load_buildings_data(project_dir)?;
    BuildingSession::from_storage(settings, rows)
}

pub fn save_building_session(
    project_dir: impl AsRef<Path>,
    session: &BuildingSession,
) -> Result<(), String> {
    let (settings, rows) = session.to_storage()?;
    save_buildings_data(project_dir, &settings, &rows)
}

pub fn save_building_session_async(
    project_dir: impl AsRef<Path>,
    session: &BuildingSession,
) -> impl std::future::Future<Output = Result<(), String>> {
    let project_dir = project_dir.as_ref().to_path_buf();
    let session = session.clone();

    async move {
        tokio::task::spawn_blocking(move || save_building_session(project_dir, &session))
            .await
            .map_err(|e| format!("Task join error: {}", e))?
    }
}

pub fn ensure_buildings_initialized(project_dir: impl AsRef<Path>) -> Result<(), String> {
    crate::storage::buildings::ensure_buildings_db(project_dir).map(|_| ())
}

#[derive(Debug, Clone)]
pub struct NewBuildingInput {
    pub geometry: serde_json::Value,
    pub enabled: bool,
    pub source_height_m: Option<f64>,
    pub height_m: f64,
    pub height_overridden: bool,
    pub base_ground_m: f64,
    pub source_import_id: Option<String>,
    pub source_feature_id: Option<String>,
}

pub fn make_building_feature(input: NewBuildingInput) -> Result<BuildingFeature, String> {
    let polygon = parse_polygon_geometry(&input.geometry)?;
    let geometry_hash = canonical_geometry_hash(&polygon);
    let now = now_ms();

    Ok(BuildingFeature {
        feature_type: "Feature".to_string(),
        geometry: input.geometry,
        properties: BuildingProperties {
            building_id: uuid::Uuid::new_v4().to_string(),
            enabled: input.enabled,
            source_height_m: input.source_height_m,
            height_m: input.height_m,
            height_overridden: input.height_overridden,
            base_ground_m: input.base_ground_m,
            roof_elevation_m: input.base_ground_m + input.height_m,
            geometry_hash,
            created_at_ms: now,
            updated_at_ms: now,
            source_import_id: input.source_import_id,
            source_feature_id: input.source_feature_id,
        },
    })
}

pub fn validate_feature(feature: &BuildingFeature) -> Result<(), String> {
    if feature.feature_type != "Feature" {
        return Err("building feature type must be 'Feature'".to_string());
    }

    if feature.properties.building_id.trim().is_empty() {
        return Err("building_id is required".to_string());
    }

    if !feature.properties.height_m.is_finite() || feature.properties.height_m <= 0.0 {
        return Err("height_m must be positive".to_string());
    }

    if !feature.properties.base_ground_m.is_finite() || !feature.properties.roof_elevation_m.is_finite() {
        return Err("base_ground_m and roof_elevation_m must be finite".to_string());
    }

    if feature.properties.geometry_hash.trim().is_empty() {
        return Err("geometry_hash is required".to_string());
    }

    let _ = parse_polygon_geometry(&feature.geometry)?;
    Ok(())
}

pub fn compile_building(feature: &BuildingFeature) -> Result<CompiledBuilding, String> {
    let polygon = parse_polygon_geometry(&feature.geometry)?;
    let bounds = polygon_bounds(&polygon)?;

    Ok(CompiledBuilding {
        id: feature.properties.building_id.clone(),
        enabled: feature.properties.enabled,
        roof_elevation_m: feature.properties.roof_elevation_m,
        native_bounds: bounds,
        polygon,
    })
}

pub fn parse_polygon_geometry(geometry: &serde_json::Value) -> Result<Vec<Vec<(f64, f64)>>, String> {
    let geometry_type = geometry
        .get("type")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "geometry.type is required".to_string())?;

    if geometry_type != "Polygon" {
        return Err(format!("expected Polygon geometry, got {}", geometry_type));
    }

    let rings = geometry
        .get("coordinates")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "polygon coordinates must be an array".to_string())?;

    if rings.is_empty() {
        return Err("polygon must include at least one ring".to_string());
    }

    let mut out = Vec::with_capacity(rings.len());
    for ring in rings {
        let points = ring
            .as_array()
            .ok_or_else(|| "polygon ring must be an array".to_string())?;

        if points.len() < 4 {
            return Err("polygon ring must contain at least 4 coordinates".to_string());
        }

        let mut coords = Vec::with_capacity(points.len());
        for point in points {
            let pair = point
                .as_array()
                .ok_or_else(|| "polygon coordinate must be [x,y]".to_string())?;
            let x = pair
                .first()
                .and_then(|v| v.as_f64())
                .ok_or_else(|| "polygon x must be numeric".to_string())?;
            let y = pair
                .get(1)
                .and_then(|v| v.as_f64())
                .ok_or_else(|| "polygon y must be numeric".to_string())?;
            if !x.is_finite() || !y.is_finite() {
                return Err("polygon coordinates must be finite".to_string());
            }
            coords.push((x, y));
        }

        if coords.first() != coords.last() {
            if let Some(first) = coords.first().copied() {
                coords.push(first);
            }
        }

        out.push(coords);
    }

    Ok(out)
}

pub fn polygon_bounds(polygon: &[Vec<(f64, f64)>]) -> Result<NativeBounds, String> {
    let mut min_x = f64::INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut max_y = f64::NEG_INFINITY;

    for ring in polygon {
        for &(x, y) in ring {
            min_x = min_x.min(x);
            min_y = min_y.min(y);
            max_x = max_x.max(x);
            max_y = max_y.max(y);
        }
    }

    if !min_x.is_finite() || !min_y.is_finite() || !max_x.is_finite() || !max_y.is_finite() {
        return Err("polygon has invalid bounds".to_string());
    }

    Ok(NativeBounds::new(min_x, min_y, max_x, max_y))
}

fn signed_area(ring: &[(f64, f64)]) -> f64 {
    if ring.len() < 3 {
        return 0.0;
    }

    let mut area = 0.0;
    for w in ring.windows(2) {
        area += w[0].0 * w[1].1 - w[1].0 * w[0].1;
    }
    area * 0.5
}

fn normalize_ring(mut ring: Vec<(f64, f64)>, clockwise: bool) -> Vec<(f64, f64)> {
    if ring.len() <= 1 {
        return ring;
    }

    // Drop closing point for normalization, then restore it.
    if ring.first() == ring.last() {
        ring.pop();
    }

    let area = signed_area(&ring);
    let is_clockwise = area < 0.0;
    if is_clockwise != clockwise {
        ring.reverse();
    }

    let mut min_idx = 0usize;
    for idx in 1..ring.len() {
        let a = ring[idx];
        let b = ring[min_idx];
        let cmp = a
            .0
            .partial_cmp(&b.0)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal));
        if cmp == std::cmp::Ordering::Less {
            min_idx = idx;
        }
    }

    ring.rotate_left(min_idx);
    if let Some(first) = ring.first().copied() {
        ring.push(first);
    }

    ring
}

pub fn canonical_polygon(polygon: &[Vec<(f64, f64)>]) -> Vec<Vec<(f64, f64)>> {
    let mut out = Vec::with_capacity(polygon.len());
    for (idx, ring) in polygon.iter().enumerate() {
        let clockwise = idx != 0;
        out.push(normalize_ring(ring.clone(), clockwise));
    }
    out
}

pub fn canonical_geometry_hash(polygon: &[Vec<(f64, f64)>]) -> String {
    let canonical = canonical_polygon(polygon);
    let mut hasher = Sha256::new();
    for (ridx, ring) in canonical.iter().enumerate() {
        hasher.update(format!("ring:{};", ridx).as_bytes());
        for &(x, y) in ring {
            hasher.update(format!("{:.9},{:.9};", x, y).as_bytes());
        }
    }
    format!("{:x}", hasher.finalize())
}

pub fn sample_max_ground_in_polygon(
    sampler: &ElevationSampler,
    polygon: &[Vec<(f64, f64)>],
) -> Result<f64, String> {
    let bounds = polygon_bounds(polygon)?;
    let (px_w, px_h) = sampler.pixel_size();
    let step = px_w.abs().max(px_h.abs()).max(0.5);

    let mut max_ground = f64::NEG_INFINITY;
    let mut y = bounds.min_y;
    while y <= bounds.max_y {
        let mut x = bounds.min_x;
        while x <= bounds.max_x {
            if point_in_polygon((x, y), polygon) {
                if let Some(v) = sampler.sample_at(x, y) {
                    let vf = v as f64;
                    if vf.is_finite() {
                        max_ground = max_ground.max(vf);
                    }
                }
            }
            x += step;
        }
        y += step;
    }

    if max_ground.is_finite() {
        return Ok(max_ground);
    }

    // Fallback: sample centroid if grid misses due very small footprint.
    let centroid = polygon
        .first()
        .and_then(|ring| {
            if ring.is_empty() {
                return None;
            }
            let mut sx = 0.0;
            let mut sy = 0.0;
            let mut n = 0.0;
            for &(x, y) in ring {
                sx += x;
                sy += y;
                n += 1.0;
            }
            if n > 0.0 {
                Some((sx / n, sy / n))
            } else {
                None
            }
        })
        .ok_or_else(|| "failed to compute polygon centroid".to_string())?;

    if let Some(value) = sampler.sample_at(centroid.0, centroid.1) {
        return Ok(value as f64);
    }

    Err("failed to sample any terrain values for polygon".to_string())
}

pub fn extract_buildings_from_geojson(
    geojson: &serde_json::Value,
    height_field: Option<&str>,
) -> Result<Vec<(serde_json::Value, Option<f64>, Option<String>)>, String> {
    let features = geojson
        .get("features")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "GeoJSON must contain features array".to_string())?;

    let mut out = Vec::new();

    for (idx, feature) in features.iter().enumerate() {
        let Some(geometry) = feature.get("geometry") else {
            continue;
        };

        let source_feature_id = feature
            .get("id")
            .and_then(|v| v.as_str())
            .map(ToString::to_string)
            .or_else(|| Some(format!("feature-{}", idx)));

        let source_height_m = if let Some(field) = height_field {
            feature
                .get("properties")
                .and_then(|p| p.get(field))
                .and_then(json_number_to_f64)
        } else {
            None
        };

        let geometry_type = geometry
            .get("type")
            .and_then(|v| v.as_str())
            .unwrap_or_default();

        match geometry_type {
            "Polygon" => {
                out.push((geometry.clone(), source_height_m, source_feature_id.clone()));
            }
            "MultiPolygon" => {
                let polys = geometry
                    .get("coordinates")
                    .and_then(|v| v.as_array())
                    .ok_or_else(|| "MultiPolygon coordinates must be array".to_string())?;

                for poly_coords in polys {
                    let polygon_geom = serde_json::json!({
                        "type": "Polygon",
                        "coordinates": poly_coords,
                    });
                    out.push((polygon_geom, source_height_m, source_feature_id.clone()));
                }
            }
            _ => {
                // Skip non polygon geometries.
            }
        }
    }

    Ok(out)
}

pub fn apply_buildings_to_tile(
    grid: &mut [f32],
    width: usize,
    height: usize,
    tile_geotransform: &GeoTransform,
    buildings: &[&CompiledBuilding],
    nodata: Option<f32>,
) -> Result<(), String> {
    if grid.len() != width * height {
        return Err(format!(
            "Grid size mismatch: expected {} ({} x {}), got {}",
            width * height,
            width,
            height,
            grid.len()
        ));
    }

    for building in buildings {
        if !building.enabled {
            continue;
        }

        let (px_min_temp, py_min_temp) = tile_geotransform
            .native_to_pixel(building.native_bounds.min_x, building.native_bounds.max_y);
        let (px_max_temp, py_max_temp) = tile_geotransform
            .native_to_pixel(building.native_bounds.max_x, building.native_bounds.min_y);

        let px_min_f = px_min_temp.min(px_max_temp);
        let px_max_f = px_min_temp.max(px_max_temp);
        let py_min_f = py_min_temp.min(py_max_temp);
        let py_max_f = py_min_temp.max(py_max_temp);

        let py_start = (py_min_f.floor() as isize).max(0).min(height as isize - 1) as usize;
        let py_end = (py_max_f.ceil() as isize + 1).max(0).min(height as isize) as usize;
        let px_start = (px_min_f.floor() as isize).max(0).min(width as isize - 1) as usize;
        let px_end = (px_max_f.ceil() as isize + 1).max(0).min(width as isize) as usize;

        for py in py_start..py_end {
            for px in px_start..px_end {
                let idx = py * width + px;

                if let Some(nd) = nodata {
                    if (grid[idx] - nd).abs() < 1e-6 {
                        continue;
                    }
                }

                let native_x = tile_geotransform.origin_x + (px as f64 + 0.5) * tile_geotransform.pixel_width;
                let native_y = tile_geotransform.origin_y + (py as f64 + 0.5) * tile_geotransform.pixel_height;
                let point = (native_x, native_y);

                if point_in_polygon(point, &building.polygon) {
                    grid[idx] = grid[idx].max(building.roof_elevation_m as f32);
                }
            }
        }
    }

    Ok(())
}

pub fn now_ms() -> u64 {
    let dur = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    dur.as_millis() as u64
}

pub fn json_number_to_f64(value: &serde_json::Value) -> Option<f64> {
    if let Some(v) = value.as_f64() {
        return if v.is_finite() { Some(v) } else { None };
    }
    if let Some(v) = value.as_i64() {
        return Some(v as f64);
    }
    if let Some(v) = value.as_u64() {
        return Some(v as f64);
    }
    if let Some(v) = value.as_str() {
        let parsed = v.parse::<f64>().ok()?;
        return if parsed.is_finite() { Some(parsed) } else { None };
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn canonical_hash_matches_for_ring_rotation() {
        let p1 = vec![vec![(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 0.0)]];
        let p2 = vec![vec![(1.0, 0.0), (1.0, 1.0), (0.0, 0.0), (1.0, 0.0)]];

        assert_eq!(canonical_geometry_hash(&p1), canonical_geometry_hash(&p2));
    }

    #[test]
    fn extract_buildings_splits_multipolygon() {
        let geojson = serde_json::json!({
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "id": "a",
                    "properties": {"h": 12},
                    "geometry": {
                        "type": "MultiPolygon",
                        "coordinates": [
                            [[[0,0],[1,0],[1,1],[0,0]]],
                            [[[2,2],[3,2],[3,3],[2,2]]]
                        ]
                    }
                }
            ]
        });

        let out = extract_buildings_from_geojson(&geojson, Some("h")).expect("extract");
        assert_eq!(out.len(), 2);
        assert_eq!(out[0].1, Some(12.0));
    }
}
