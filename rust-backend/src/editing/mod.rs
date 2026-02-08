pub mod berm;
pub mod channel;
pub mod coords;
pub mod geometry;
pub mod model;
pub mod patch;
pub mod sample;
pub mod tile_patch;

pub use channel::{ChannelMode, CrossSection, CrossSectionPoint};

use model::CompiledEdit;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use tokio::sync::RwLock;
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

/// Snapshot of all edit state, returned from all edit mutation endpoints.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct EditsSnapshot {
    /// Monotonically increasing version number that changes on any edit mutation.
    pub edit_version: u64,
    /// Canonical ordering of edits for UI display and edit application priority.
    pub layer_order: Vec<String>,
    /// User-visible names for each edit id.
    pub layer_names: HashMap<String, String>,
    /// All edit features in the current session.
    pub features: Vec<EditFeature>,
}

#[cfg(test)]
mod camel_case_tests {
    use super::EditsSnapshot;
    use std::collections::HashMap;

    #[test]
    fn edits_snapshot_serializes_camel_case_fields() {
        let snapshot = EditsSnapshot {
            edit_version: 7,
            layer_order: vec!["e1".to_string()],
            layer_names: HashMap::from([("e1".to_string(), "Berm 1".to_string())]),
            features: Vec::new(),
        };

        let value = serde_json::to_value(snapshot).expect("serialize EditsSnapshot");

        assert!(value.get("editVersion").is_some());
        assert!(value.get("layerOrder").is_some());
        assert!(value.get("layerNames").is_some());
        assert!(value.get("edit_version").is_none());
        assert!(value.get("layer_order").is_none());
        assert!(value.get("layer_names").is_none());
    }
}

#[derive(Default, Clone)]
pub struct EditSession {
    pub raw_by_id: HashMap<String, EditFeature>,
    pub compiled_by_id: HashMap<String, CompiledEdit>,
    pub layer_order: Vec<String>,
    /// User-visible names for each edit id.
    pub layer_names: HashMap<String, String>,
    /// Monotonically increasing version number.
    pub edit_version: u64,
    pub viewport_context: Option<ViewportContext>,
}

impl EditSession {
    /// Create an EditSession from features with optional layer order/names from file.
    ///
    /// - If `file_layer_order` is provided, it is used as the layer order (features not in order are appended).
    /// - If `file_layer_names` is provided, it is used for layer names.
    /// - If `file_edit_version` is provided, it is used as the starting edit_version.
    pub fn from_features_with_metadata(
        features: Vec<EditFeature>,
        file_layer_order: Option<Vec<String>>,
        file_layer_names: Option<HashMap<String, String>>,
        file_edit_version: Option<u64>,
    ) -> Result<Self, String> {
        let mut session = EditSession {
            edit_version: file_edit_version.unwrap_or(0),
            layer_names: file_layer_names.unwrap_or_default(),
            ..Default::default()
        };

        // Build raw_by_id and compiled_by_id first
        let mut feature_ids: Vec<String> = Vec::with_capacity(features.len());
        for mut feature in features {
            let id = session.ensure_feature_id(&mut feature);

            if session.raw_by_id.contains_key(&id) {
                return Err(format!(
                    "EditSession.from_features_with_metadata: duplicate edit id {}",
                    id
                ));
            }

            let compiled = CompiledEdit::from_feature(&feature)?;
            session.raw_by_id.insert(id.clone(), feature);
            session.compiled_by_id.insert(id.clone(), compiled);
            feature_ids.push(id);
        }

        // Build layer_order: use file order if provided, then append any missing features
        if let Some(file_order) = file_layer_order {
            let mut seen = HashSet::new();
            for id in file_order {
                if session.raw_by_id.contains_key(&id) && seen.insert(id.clone()) {
                    session.layer_order.push(id);
                }
            }
            // Append any features not in the file order
            for id in feature_ids {
                if !seen.contains(&id) {
                    session.layer_order.push(id);
                }
            }
        } else {
            // Use feature order as layer order
            session.layer_order = feature_ids;
        }

        // Generate default names for any edits missing from layer_names
        for id in &session.layer_order {
            if !session.layer_names.contains_key(id) {
                let default_name = session.generate_default_layer_name(id);
                session.layer_names.insert(id.clone(), default_name);
            }
        }

        session.validate_layer_order()?;
        Ok(session)
    }

    /// Create an EditSession from features, using feature order as layer order.
    /// Layer names are auto-generated.
    pub fn from_features(features: Vec<EditFeature>) -> Result<Self, String> {
        Self::from_features_with_metadata(features, None, None, None)
    }

    /// Generate a default layer name based on edit type.
    fn generate_default_layer_name(&self, id: &str) -> String {
        let edit_type = self
            .raw_by_id
            .get(id)
            .map(|f| match &f.properties {
                EditProperties::Berm(_) => "Berm",
                EditProperties::Region(_) => "Region",
                EditProperties::Channel(_) => "Channel",
            })
            .unwrap_or("Edit");

        // Count existing edits of same type to generate numbered name
        let count = self
            .layer_names
            .values()
            .filter(|name| name.starts_with(edit_type))
            .count()
            + 1;

        format!("{} {}", edit_type, count)
    }

    /// Get a snapshot of the current edit state.
    #[must_use = "If you ignore this snapshot, your UI/backend sync may go stale"]
    pub fn snapshot(&self) -> Result<EditsSnapshot, String> {
        Ok(EditsSnapshot {
            edit_version: self.edit_version,
            layer_order: self.layer_order.clone(),
            layer_names: self.layer_names.clone(),
            features: self.ordered_raw_features()?,
        })
    }

    /// Upsert an edit feature. If `layer_name` is provided, it will be set/updated.
    #[must_use = "If you ignore the returned canonical feature, you may drop the injected edit id"]
    pub fn upsert(
        &mut self,
        feature: EditFeature,
        layer_name: Option<String>,
        view_context: Option<ViewportContext>,
    ) -> Result<EditFeature, String> {
        let mut canonical_feature = feature;
        let id = self.ensure_feature_id(&mut canonical_feature);
        let compiled = CompiledEdit::from_feature(&canonical_feature)?;

        let is_new = !self.raw_by_id.contains_key(&id);
        let raw_is_unchanged = self.raw_by_id.get(&id) == Some(&canonical_feature);
        let compiled_is_present = self.compiled_by_id.contains_key(&id);

        let mut changed = false;

        if !raw_is_unchanged || !compiled_is_present {
            self.raw_by_id.insert(id.clone(), canonical_feature.clone());
            self.compiled_by_id.insert(id.clone(), compiled);
            changed = true;
        }

        if !self.layer_order.iter().any(|existing| existing == &id) {
            self.layer_order.push(id.clone());
            changed = true;
        }

        // Handle layer name
        if let Some(name) = layer_name {
            if self.layer_names.get(&id) != Some(&name) {
                self.layer_names.insert(id.clone(), name);
                changed = true;
            }
        } else if is_new {
            // New edit without explicit name - generate default
            let default_name = self.generate_default_layer_name(&id);
            self.layer_names.insert(id.clone(), default_name);
            changed = true;
        }

        if changed {
            self.edit_version += 1;
        }

        if let Some(ctx) = view_context {
            if self.viewport_context.as_ref() != Some(&ctx) {
                self.viewport_context = Some(ctx);
            }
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

        let had_layer = self.layer_order.iter().any(|id| id == edit_id);
        self.layer_order.retain(|id| id != edit_id);
        self.layer_names.remove(edit_id);

        if existed_raw || had_layer {
            self.edit_version += 1;
        }

        if let Some(ctx) = view_context {
            if self.viewport_context.as_ref() != Some(&ctx) {
                self.viewport_context = Some(ctx);
            }
        }

        Ok(())
    }

    /// Set layer order. Per spec: input must be an exact permutation of current edit ids.
    #[must_use = "If you ignore this result, layer ordering errors will be silently dropped"]
    pub fn set_layer_order(
        &mut self,
        layer_ids: Vec<String>,
        view_context: Option<ViewportContext>,
    ) -> Result<(), String> {
        // Per spec: If the project has edits but layer_ids is empty, return error
        if !self.raw_by_id.is_empty() && layer_ids.is_empty() {
            return Err(
                "EditSession.set_layer_order: layer_ids cannot be empty when edits exist"
                    .to_string(),
            );
        }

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

        // Per spec: Input must be an exact permutation - no missing ids
        if layer_ids.len() != self.raw_by_id.len() {
            let missing: Vec<_> = self
                .raw_by_id
                .keys()
                .filter(|id| !seen.contains(*id))
                .collect();
            return Err(format!(
                "EditSession.set_layer_order: missing edit ids: {:?}",
                missing
            ));
        }

        if layer_ids != self.layer_order {
            self.layer_order = layer_ids;
            self.edit_version += 1;
        }

        if let Some(ctx) = view_context {
            if self.viewport_context.as_ref() != Some(&ctx) {
                self.viewport_context = Some(ctx);
            }
        }

        Ok(())
    }

    /// Rename a layer. Per spec: name must be non-empty after trimming.
    #[must_use = "If you ignore this result, rename validation errors will be silently dropped"]
    pub fn rename_layer(&mut self, edit_id: &str, name: &str) -> Result<(), String> {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err("EditSession.rename_layer: name cannot be empty".to_string());
        }

        if !self.raw_by_id.contains_key(edit_id) {
            return Err(format!(
                "EditSession.rename_layer: unknown edit id {}",
                edit_id
            ));
        }

        let new_name = trimmed.to_string();
        if self.layer_names.get(edit_id) != Some(&new_name) {
            self.layer_names.insert(edit_id.to_string(), new_name);
            self.edit_version += 1;
        }

        Ok(())
    }

    /// Clear all edits from the session.
    pub fn clear(&mut self) {
        if !self.raw_by_id.is_empty() || !self.layer_order.is_empty() {
            self.raw_by_id.clear();
            self.compiled_by_id.clear();
            self.layer_order.clear();
            self.layer_names.clear();
            self.edit_version += 1;
        }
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
            EditProperties::Channel(p) => p.id.as_deref(),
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
            EditProperties::Channel(p) => p.id = Some(new_id.clone()),
        }

        new_id
    }
}

fn generate_edit_id() -> String {
    use rand::RngCore;
    const HEX: &[u8; 16] = b"0123456789abcdef";

    let mut bytes = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut bytes);

    let mut out = String::with_capacity(32);
    for b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

#[derive(Default)]
pub struct EditStore {
    /// Sessions are keyed by project_id.
    ///
    /// Concurrency model:
    /// - Reads clone an `Arc<EditSession>` and release the lock immediately.
    /// - Writes clone the session, mutate the clone, and atomically replace the Arc.
    sessions: RwLock<HashMap<String, Arc<EditSession>>>,
}

impl EditStore {
    pub fn new() -> Self {
        Self::default()
    }

    /// Get a read-only reference to a session.
    /// Returns an `Arc` that can be used without holding the lock.
    pub async fn get_session(&self, project_id: &str) -> Option<Arc<EditSession>> {
        let sessions = self.sessions.read().await;
        sessions.get(project_id).cloned()
    }

    /// Insert or replace a session.
    pub async fn set_session(&self, project_id: String, session: EditSession) {
        let mut sessions = self.sessions.write().await;
        sessions.insert(project_id, Arc::new(session));
    }

    /// Remove a session.
    pub async fn remove_session(&self, project_id: &str) -> Option<Arc<EditSession>> {
        let mut sessions = self.sessions.write().await;
        sessions.remove(project_id)
    }

    /// Mutate a session with copy-on-write semantics.
    ///
    /// The closure receives a mutable clone of the session. On success, the new session
    /// replaces the old one atomically.
    pub async fn mutate_session<F, T, E>(
        &self,
        project_id: &str,
        mutate: F,
    ) -> Result<(T, Arc<EditSession>), E>
    where
        F: FnOnce(&mut EditSession) -> Result<T, E>,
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::edits::{BermProperties, EditProperties, RegionProperties};

    fn make_region(id: &str, elevation: f64) -> EditFeature {
        EditFeature {
            feature_type: "Feature".to_string(),
            geometry: serde_json::json!({
                "type": "Polygon",
                "coordinates": [[[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 0.0]]]
            }),
            properties: EditProperties::Region(RegionProperties {
                id: Some(id.to_string()),
                created_at: 1,
                enabled: true,
                edit_type: "region".to_string(),
                mode: "absolute".to_string(),
                elevation,
                blend_distance: 0.0,
                control_points: vec![],
            }),
        }
    }

    fn make_berm_no_id() -> EditFeature {
        EditFeature {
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
                elevations: vec![1.0, 2.0],
                top_width: 3.0,
                left_slope: 4.0,
                right_slope: 5.0,
            }),
        }
    }

    #[test]
    fn edit_store_starts_empty() {
        let rt = tokio::runtime::Runtime::new().expect("tokio runtime");
        rt.block_on(async {
            let store = EditStore::default();
            assert!(store.get_session("missing").await.is_none());
        });
    }

    #[test]
    fn edit_store_set_get_remove_round_trip() {
        let rt = tokio::runtime::Runtime::new().expect("tokio runtime");
        rt.block_on(async {
            let store = EditStore::default();
            let project_id = "p1".to_string();

            let mut session = EditSession::default();
            session.edit_version = 42;

            store.set_session(project_id.clone(), session).await;

            let arc = store
                .get_session(&project_id)
                .await
                .expect("session present");
            assert_eq!(arc.edit_version, 42);

            let removed = store.remove_session(&project_id).await.expect("removed");
            assert_eq!(removed.edit_version, 42);
            assert!(store.get_session(&project_id).await.is_none());
        });
    }

    #[test]
    fn edit_store_mutate_session_is_copy_on_write() {
        let rt = tokio::runtime::Runtime::new().expect("tokio runtime");
        rt.block_on(async {
            let store = EditStore::default();
            let project_id = "p1".to_string();

            let mut session = EditSession::default();
            session.edit_version = 0;
            store.set_session(project_id.clone(), session).await;

            let old_arc = store.get_session(&project_id).await.expect("old session");
            assert_eq!(old_arc.edit_version, 0);

            let (_result, _new_arc) = store
                .mutate_session(&project_id, |s| {
                    s.edit_version = 1;
                    Ok::<(), ()>(())
                })
                .await
                .expect("mutate_session");

            assert_eq!(old_arc.edit_version, 0);
            let current = store
                .get_session(&project_id)
                .await
                .expect("current session");
            assert_eq!(current.edit_version, 1);
        });
    }

    #[test]
    fn upsert_injects_id_when_missing() {
        let mut session = EditSession::default();
        let feature = make_berm_no_id();

        let canonical = session.upsert(feature, None, None).unwrap();
        let id = match &canonical.properties {
            EditProperties::Berm(p) => p.id.clone().unwrap(),
            _ => unreachable!(),
        };

        assert_eq!(id.len(), 32);
        assert!(id.chars().all(|c| c.is_ascii_hexdigit()));
        assert_eq!(session.edit_version, 1);
        assert_eq!(session.layer_order, vec![id.clone()]);
        assert!(session.raw_by_id.contains_key(&id));
        // Default layer name should be generated
        assert!(session.layer_names.contains_key(&id));
    }

    #[test]
    fn upsert_same_feature_does_not_bump_version() {
        let mut session = EditSession::default();
        let feature = make_region("r1", 10.0);

        session.upsert(feature.clone(), None, None).unwrap();
        let version_after_first = session.edit_version;

        session.upsert(feature, None, None).unwrap();
        assert_eq!(session.edit_version, version_after_first);
    }

    #[test]
    fn upsert_with_layer_name() {
        let mut session = EditSession::default();
        let feature = make_region("r1", 10.0);

        session
            .upsert(feature, Some("My Region".to_string()), None)
            .unwrap();
        assert_eq!(
            session.layer_names.get("r1"),
            Some(&"My Region".to_string())
        );
    }

    #[test]
    fn ordered_compiled_edits_follow_layer_order() {
        let mut session = EditSession::default();
        let r1 = make_region("r1", 10.0);
        let r2 = make_region("r2", 20.0);

        session.upsert(r1, None, None).unwrap();
        session.upsert(r2, None, None).unwrap();

        session
            .set_layer_order(vec!["r2".to_string(), "r1".to_string()], None)
            .unwrap();

        let ordered = session.ordered_compiled_edits().unwrap();
        let ids: Vec<String> = ordered.iter().map(|e| e.id.clone()).collect();
        assert_eq!(ids, vec!["r2".to_string(), "r1".to_string()]);
    }

    #[test]
    fn set_layer_order_requires_exact_permutation() {
        let mut session = EditSession::default();
        let r1 = make_region("r1", 10.0);
        let r2 = make_region("r2", 20.0);

        session.upsert(r1, None, None).unwrap();
        session.upsert(r2, None, None).unwrap();

        // Missing an id should fail
        let result = session.set_layer_order(vec!["r1".to_string()], None);
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("missing edit ids"));

        // Unknown id should fail
        let result = session.set_layer_order(
            vec!["r1".to_string(), "r2".to_string(), "r3".to_string()],
            None,
        );
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("unknown edit id"));

        // Empty when edits exist should fail
        let result = session.set_layer_order(vec![], None);
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("cannot be empty"));
    }

    #[test]
    fn duplicate_layer_order_is_an_error() {
        let mut session = EditSession::default();
        let r1 = make_region("a", 10.0);
        session.upsert(r1, None, None).unwrap();

        let result = session.set_layer_order(vec!["a".to_string(), "a".to_string()], None);
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("duplicate"));
    }

    #[test]
    fn rename_layer_validates_name() {
        let mut session = EditSession::default();
        let r1 = make_region("r1", 10.0);
        session.upsert(r1, None, None).unwrap();

        // Empty name should fail
        let result = session.rename_layer("r1", "");
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("cannot be empty"));

        // Whitespace-only name should fail
        let result = session.rename_layer("r1", "   ");
        assert!(result.is_err());

        // Unknown id should fail
        let result = session.rename_layer("unknown", "Name");
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("unknown edit id"));

        // Valid rename should work
        session.rename_layer("r1", "New Name").unwrap();
        assert_eq!(session.layer_names.get("r1"), Some(&"New Name".to_string()));
    }

    #[test]
    fn rename_layer_increments_version() {
        let mut session = EditSession::default();
        let r1 = make_region("r1", 10.0);
        session.upsert(r1, None, None).unwrap();
        let version_before = session.edit_version;

        session.rename_layer("r1", "New Name").unwrap();
        assert_eq!(session.edit_version, version_before + 1);

        // Renaming to same name should not increment
        session.rename_layer("r1", "New Name").unwrap();
        assert_eq!(session.edit_version, version_before + 1);
    }

    #[test]
    fn clear_removes_all_edits() {
        let mut session = EditSession::default();
        session.upsert(make_region("r1", 10.0), None, None).unwrap();
        session.upsert(make_region("r2", 20.0), None, None).unwrap();
        let version_before = session.edit_version;

        session.clear();

        assert!(session.raw_by_id.is_empty());
        assert!(session.compiled_by_id.is_empty());
        assert!(session.layer_order.is_empty());
        assert!(session.layer_names.is_empty());
        assert_eq!(session.edit_version, version_before + 1);
    }

    #[test]
    fn clear_on_empty_does_not_increment_version() {
        let mut session = EditSession::default();
        let version_before = session.edit_version;

        session.clear();

        assert_eq!(session.edit_version, version_before);
    }

    #[test]
    fn remove_increments_version() {
        let mut session = EditSession::default();
        session.upsert(make_region("r1", 10.0), None, None).unwrap();
        let version_before = session.edit_version;

        session.remove("r1", None).unwrap();

        assert_eq!(session.edit_version, version_before + 1);
        assert!(!session.raw_by_id.contains_key("r1"));
        assert!(!session.layer_names.contains_key("r1"));
    }

    #[test]
    fn snapshot_returns_correct_data() {
        let mut session = EditSession::default();
        session
            .upsert(make_region("r1", 10.0), Some("Region 1".to_string()), None)
            .unwrap();
        session
            .upsert(make_region("r2", 20.0), Some("Region 2".to_string()), None)
            .unwrap();

        let snap = session.snapshot().unwrap();

        assert_eq!(snap.edit_version, session.edit_version);
        assert_eq!(snap.layer_order, vec!["r1".to_string(), "r2".to_string()]);
        assert_eq!(snap.layer_names.get("r1"), Some(&"Region 1".to_string()));
        assert_eq!(snap.layer_names.get("r2"), Some(&"Region 2".to_string()));
        assert_eq!(snap.features.len(), 2);
    }

    #[test]
    fn from_features_with_metadata_restores_state() {
        let features = vec![make_region("r1", 10.0), make_region("r2", 20.0)];
        let layer_order = vec!["r2".to_string(), "r1".to_string()];
        let mut layer_names = HashMap::new();
        layer_names.insert("r1".to_string(), "First".to_string());
        layer_names.insert("r2".to_string(), "Second".to_string());

        let session = EditSession::from_features_with_metadata(
            features,
            Some(layer_order.clone()),
            Some(layer_names.clone()),
            Some(42),
        )
        .unwrap();

        assert_eq!(session.edit_version, 42);
        assert_eq!(session.layer_order, layer_order);
        assert_eq!(session.layer_names, layer_names);
        assert_eq!(session.raw_by_id.len(), 2);
    }
}
