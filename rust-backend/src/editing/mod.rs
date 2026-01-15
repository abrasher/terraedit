pub mod berm;
pub mod coords;
pub mod geometry;
pub mod model;
pub mod patch;
pub mod sample;
pub mod tile_patch;

use model::CompiledEdit;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use utoipa::ToSchema;

#[allow(unused_imports)]
use crate::editing::coords::NativeBounds;
use crate::storage::edits::{EditFeature, EditProperties};


#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
pub struct ViewportContext {
    pub server_z: u8,
    #[schema(value_type = NativeBounds)]
    pub extent_native: coords::NativeBounds,
}

#[derive(Default)]
pub struct EditSession {
    pub edit_version: u64,
    pub raw_by_id: HashMap<String, EditFeature>,
    pub compiled_by_id: HashMap<String, CompiledEdit>,
    pub layer_order: Vec<String>,
    pub viewport_context: Option<ViewportContext>,
}

impl EditSession {
    pub fn from_features(features: Vec<EditFeature>) -> Result<Self, String> {
        let mut session = EditSession::default();

        for mut feature in features {
            let id = session.ensure_feature_id(&mut feature);

            if session.raw_by_id.contains_key(&id) {
                return Err(format!(
                    "EditSession.from_features: duplicate edit id {}",
                    id
                ));
            }

            let compiled = CompiledEdit::from_feature(&feature)?;
            session.raw_by_id.insert(id.clone(), feature);
            session.compiled_by_id.insert(id.clone(), compiled);
            session.layer_order.push(id);
        }

        session.validate_layer_order()?;
        Ok(session)
    }

    pub fn upsert(
        &mut self,
        feature: EditFeature,
        view_context: Option<ViewportContext>,
    ) -> Result<EditFeature, String> {
        let mut canonical_feature = feature;
        let id = self.ensure_feature_id(&mut canonical_feature);
        let compiled = CompiledEdit::from_feature(&canonical_feature)?;

        let mut did_change = false;

        let raw_is_unchanged = self.raw_by_id.get(&id) == Some(&canonical_feature);
        let compiled_is_present = self.compiled_by_id.contains_key(&id);

        if !raw_is_unchanged || !compiled_is_present {
            did_change = true;
            self.raw_by_id.insert(id.clone(), canonical_feature.clone());
            self.compiled_by_id.insert(id.clone(), compiled);
        }

        if !self.layer_order.iter().any(|existing| existing == &id) {
            self.layer_order.push(id);
            did_change = true;
        }

        if let Some(ctx) = view_context {
            if self.viewport_context.as_ref() != Some(&ctx) {
                self.viewport_context = Some(ctx);
                did_change = true;
            }
        }

        if did_change {
            self.edit_version += 1;
        }

        Ok(canonical_feature)
    }

    pub fn remove(
        &mut self,
        edit_id: &str,
        view_context: Option<ViewportContext>,
    ) -> Result<(), String> {
        let existed_raw = self.raw_by_id.remove(edit_id).is_some();
        let existed_compiled = self.compiled_by_id.remove(edit_id).is_some();

        if existed_raw != existed_compiled {
            return Err(format!(
                "EditSession.remove: invariant violation for edit_id={}: raw={}, compiled={}",
                edit_id, existed_raw, existed_compiled
            ));
        }

        let before_len = self.layer_order.len();
        self.layer_order.retain(|id| id != edit_id);
        let removed_from_order = self.layer_order.len() != before_len;

        let mut did_change = existed_raw || removed_from_order;

        if let Some(ctx) = view_context {
            if self.viewport_context.as_ref() != Some(&ctx) {
                self.viewport_context = Some(ctx);
                did_change = true;
            }
        }

        if did_change {
            self.edit_version += 1;
        }

        Ok(())
    }

    pub fn set_layer_order(
        &mut self,
        layer_ids: Vec<String>,
        view_context: Option<ViewportContext>,
    ) -> Result<(), String> {
        let mut seen = HashSet::new();
        for id in &layer_ids {
            if !seen.insert(id) {
                return Err(format!(
                    "EditSession.set_layer_order: duplicate edit id {}",
                    id
                ));
            }
            if !self.raw_by_id.contains_key(id) {
                return Err(format!(
                    "EditSession.set_layer_order: unknown edit id {}",
                    id
                ));
            }
        }

        let mut final_order = layer_ids;

        // Ensure every known edit appears in the layer order.
        let mut in_final: HashSet<String> = final_order.iter().cloned().collect();
        for id in &self.layer_order {
            if in_final.insert(id.clone()) {
                final_order.push(id.clone());
            }
        }

        // Handle any ids not yet in layer_order (should not happen).
        let mut remaining: Vec<String> = self
            .raw_by_id
            .keys()
            .filter(|id| !in_final.contains(*id))
            .cloned()
            .collect();
        remaining.sort();
        final_order.extend(remaining);

        let mut did_change = false;

        if final_order != self.layer_order {
            self.layer_order = final_order;
            did_change = true;
        }

        if let Some(ctx) = view_context {
            if self.viewport_context.as_ref() != Some(&ctx) {
                self.viewport_context = Some(ctx);
                did_change = true;
            }
        }

        if did_change {
            self.edit_version += 1;
        }

        Ok(())
    }

    pub fn ordered_compiled_edits(&self) -> Result<Vec<&CompiledEdit>, String> {
        self.validate_layer_order()?;
        let mut out = Vec::with_capacity(self.layer_order.len());
        for id in &self.layer_order {
            let compiled = self.compiled_by_id.get(id).ok_or_else(|| {
                format!(
                    "EditSession.ordered_compiled_edits: missing compiled edit for id {}",
                    id
                )
            })?;
            out.push(compiled);
        }
        Ok(out)
    }

    pub fn ordered_raw_features(&self) -> Result<Vec<EditFeature>, String> {
        self.validate_layer_order()?;
        let mut out = Vec::with_capacity(self.layer_order.len());
        for id in &self.layer_order {
            let raw = self.raw_by_id.get(id).ok_or_else(|| {
                format!(
                    "EditSession.ordered_raw_features: missing raw feature for id {}",
                    id
                )
            })?;
            out.push(raw.clone());
        }
        Ok(out)
    }

    pub fn relevant_edits(
        &self,
        tile_bounds: &coords::NativeBounds,
    ) -> Result<Vec<&CompiledEdit>, String> {
        let ordered = self.ordered_compiled_edits()?;
        Ok(ordered
            .into_iter()
            .filter(|edit| edit.enabled && edit.native_bounds.intersects(tile_bounds))
            .collect())
    }

    pub fn set_project_viewport(&mut self, viewport: ViewportContext) {
        if self.viewport_context.as_ref() != Some(&viewport) {
            self.viewport_context = Some(viewport);
            self.edit_version += 1;
        }
    }

    fn validate_layer_order(&self) -> Result<(), String> {
        let mut seen = HashSet::new();
        for id in &self.layer_order {
            if !seen.insert(id) {
                return Err(format!(
                    "EditSession.validate_layer_order: duplicate edit id {}",
                    id
                ));
            }
            if !self.raw_by_id.contains_key(id) {
                return Err(format!(
                    "EditSession.validate_layer_order: layer_order references missing raw id {}",
                    id
                ));
            }
        }
        Ok(())
    }

    fn ensure_feature_id(&self, feature: &mut EditFeature) -> String {
        let id = match &feature.properties {
            EditProperties::Berm(p) => p.id.as_deref(),
            EditProperties::Region(p) => p.id.as_deref(),
        };

        if let Some(id) = id {
            if !id.is_empty() {
                return id.to_string();
            }
        }

        let mut new_id = generate_edit_id();
        while self.raw_by_id.contains_key(&new_id) {
            new_id = generate_edit_id();
        }

        match &mut feature.properties {
            EditProperties::Berm(p) => p.id = Some(new_id.clone()),
            EditProperties::Region(p) => p.id = Some(new_id.clone()),
        }

        new_id
    }
}

fn generate_edit_id() -> String {
    use rand::RngCore;
    use std::fmt::Write;

    let mut bytes = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut bytes);

    let mut out = String::with_capacity(32);
    for b in bytes {
        write!(&mut out, "{:02x}", b).expect("write to String cannot fail");
    }
    out
}

#[derive(Default)]
pub struct EditStore {
    // Sessions are keyed by project_id.
    pub sessions: Mutex<HashMap<String, EditSession>>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::edits::{BermProperties, EditProperties, RegionProperties};

    #[test]
    fn edit_store_starts_empty() {
        let store = EditStore::default();
        assert_eq!(store.sessions.lock().unwrap().len(), 0);
    }

    #[test]
    fn upsert_injects_id_when_missing() {
        let mut session = EditSession::default();

        let feature = EditFeature {
            feature_type: "Feature".to_string(),
            geometry: serde_json::json!({
                "type": "LineString",
                "coordinates": [[0.0, 0.0], [1.0, 1.0]]
            }),
            properties: EditProperties::Berm(BermProperties {
                id: None,
                created_at: 1,
                enabled: true,
                edit_type: "berm".to_string(),
                elevations: vec![1.0],
                top_width: 3.0,
                left_slope: 4.0,
                right_slope: 5.0,
            }),
        };

        let canonical = session.upsert(feature, None).unwrap();
        let id = match &canonical.properties {
            EditProperties::Berm(p) => p.id.clone().unwrap(),
            _ => unreachable!(),
        };

        assert_eq!(id.len(), 32);
        assert!(
            id.chars()
                .all(|c| ('0'..='9').contains(&c) || ('a'..='f').contains(&c))
        );
        assert_eq!(session.edit_version, 1);
        assert_eq!(session.layer_order, vec![id.clone()]);
        assert!(session.raw_by_id.contains_key(&id));
    }

    #[test]
    fn upsert_same_feature_does_not_bump_version() {
        let mut session = EditSession::default();

        let feature = EditFeature {
            feature_type: "Feature".to_string(),
            geometry: serde_json::json!({
                "type": "Polygon",
                "coordinates": [[[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 0.0]]]
            }),
            properties: EditProperties::Region(RegionProperties {
                id: Some("r1".to_string()),
                created_at: 1,
                enabled: true,
                edit_type: "region".to_string(),
                mode: "absolute".to_string(),
                elevation: 10.0,
                blend_distance: 0.0,
            }),
        };

        session.upsert(feature.clone(), None).unwrap();
        let version_after_first = session.edit_version;
        session.upsert(feature, None).unwrap();
        assert_eq!(session.edit_version, version_after_first);
    }

    #[test]
    fn ordered_compiled_edits_follow_layer_order() {
        let mut session = EditSession::default();

        let r1 = EditFeature {
            feature_type: "Feature".to_string(),
            geometry: serde_json::json!({
                "type": "Polygon",
                "coordinates": [[[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 0.0]]]
            }),
            properties: EditProperties::Region(RegionProperties {
                id: Some("r1".to_string()),
                created_at: 1,
                enabled: true,
                edit_type: "region".to_string(),
                mode: "absolute".to_string(),
                elevation: 10.0,
                blend_distance: 0.0,
            }),
        };

        let r2 = EditFeature {
            feature_type: "Feature".to_string(),
            geometry: serde_json::json!({
                "type": "Polygon",
                "coordinates": [[[10.0, 10.0], [11.0, 10.0], [11.0, 11.0], [10.0, 10.0]]]
            }),
            properties: EditProperties::Region(RegionProperties {
                id: Some("r2".to_string()),
                created_at: 2,
                enabled: true,
                edit_type: "region".to_string(),
                mode: "absolute".to_string(),
                elevation: 20.0,
                blend_distance: 0.0,
            }),
        };

        session.upsert(r1, None).unwrap();
        session.upsert(r2, None).unwrap();

        session
            .set_layer_order(vec!["r2".to_string(), "r1".to_string()], None)
            .unwrap();

        let ordered = session.ordered_compiled_edits().unwrap();
        let ids: Vec<String> = ordered.iter().map(|e| e.id.clone()).collect();
        assert_eq!(ids, vec!["r2".to_string(), "r1".to_string()]);
    }

    #[test]
    fn duplicate_layer_order_is_an_error() {
        let mut session = EditSession::default();

        session.raw_by_id.insert(
            "a".to_string(),
            EditFeature {
                feature_type: "Feature".to_string(),
                geometry: serde_json::json!({
                    "type": "Polygon",
                    "coordinates": [[[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 0.0]]]
                }),
                properties: EditProperties::Region(RegionProperties {
                    id: Some("a".to_string()),
                    created_at: 1,
                    enabled: true,
                    edit_type: "region".to_string(),
                    mode: "absolute".to_string(),
                    elevation: 1.0,
                    blend_distance: 0.0,
                }),
            },
        );
        session.compiled_by_id.insert(
            "a".to_string(),
            CompiledEdit::from_feature(session.raw_by_id.get("a").unwrap()).unwrap(),
        );

        session.layer_order = vec!["a".to_string(), "a".to_string()];
        assert!(session.ordered_raw_features().is_err());
    }

    #[test]
    fn view_context_updates_bump_version_once_per_call() {
        let mut session = EditSession::default();

        let feature = EditFeature {
            feature_type: "Feature".to_string(),
            geometry: serde_json::json!({
                "type": "Polygon",
                "coordinates": [[[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 0.0]]]
            }),
            properties: EditProperties::Region(RegionProperties {
                id: Some("r1".to_string()),
                created_at: 1,
                enabled: true,
                edit_type: "region".to_string(),
                mode: "absolute".to_string(),
                elevation: 10.0,
                blend_distance: 0.0,
            }),
        };

        let ctx = ViewportContext {
            server_z: 12,
            extent_native: coords::NativeBounds::new(0.0, 0.0, 1.0, 1.0),
        };

        session.upsert(feature.clone(), Some(ctx.clone())).unwrap();
        assert_eq!(session.edit_version, 1);

        session.upsert(feature.clone(), Some(ctx.clone())).unwrap();
        assert_eq!(session.edit_version, 1);

        let ctx2 = ViewportContext {
            server_z: 13,
            extent_native: coords::NativeBounds::new(0.0, 0.0, 2.0, 2.0),
        };

        session.upsert(feature, Some(ctx2)).unwrap();
        assert_eq!(session.edit_version, 2);
    }
}
