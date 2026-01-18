# Plan: Align Edit Undo/Redo + Persistence With Spec

## Goal

Bring the implementation back in line with:

- `docs/specs/edit-persistence.md`
- `docs/specs/edit-undo-redo.md`

Key invariant to restore:

- OpenLayers Feature + geometry is the source of truth during editing
- Zustand stores UI-only layer state (order, name, enabled), not full EditFeature geometry/properties
- SyncQueue derives backend payload from OpenLayers at execution time (not from Zustand)

This should eliminate:

1. Delete weirdness / "can't delete layers/features"
2. Backend error: "layer_ids cannot be empty when edits exist"
3. Modified geometry not persisting (vertex move not sent)

## Non-Goals

- No change to Rust backend semantics/endpoints
- No new persistence format
- No attempt to persist undo history

## Current Problem Summary (Root Cause)

Implementation drift:

- `src/renderer/src/lib/undo/SyncQueue.ts` derives upsert payload from Zustand (`getEditById`)
- `docs/specs/*` require deriving from OpenLayers at execution time
- Zustand `editsById` becomes stale on geometry modifications (modifyend does not update store), causing stale payloads to backend
- `setLayerOrder` reads from store and can send empty array while backend has edits, triggering backend validation error

## Approach

1. Remove geometry/properties duplication from Zustand (`editsById`).
2. Ensure OL feature properties carry canonical edit properties (type, enabled, created_at, berm/region params).
3. Make SyncQueue always serialize EditFeature from OL Feature at execution time.
4. Keep Zustand responsible only for layer UI state: `{id, type, name, enabled}`, `editVersion`.

---

## Implementation Checklist

### Step 1: Introduce OL -> EditFeature serialization based purely on OL feature

Add a new conversion helper that reads ALL needed fields from OL feature properties:

- id
- created_at
- enabled
- type
- berm: elevations, top_width, left_slope, right_slope
- region: mode, elevation, blend_distance
- geometry converted to GeoJSON via `ol/format/GeoJSON`

**Files:**

- `src/renderer/src/lib/edits/convert.ts`

**Checklist:**

- [ ] Add function `editFeatureFromOlFeature(olFeature: Feature<Geometry>): EditFeature`
- [ ] Function reads all properties from OL feature (no Zustand dependency)
- [ ] Function throws clear error if required props or geometry missing
- [ ] Add unit tests for `editFeatureFromOlFeature`

**Acceptance:**

- [ ] Given an OL feature with required props set, the function returns a valid EditFeature for backend upsert.

---

### Step 2: Make SyncQueue derive upsert payload from OpenLayers at execution time

**Files:**

- `src/renderer/src/lib/undo/SyncQueue.ts`
- `src/renderer/src/lib/undo/types.ts`

**Checklist:**

- [ ] Re-enable vectorSource in SyncQueue constructor (remove "deprecated" comments)
- [ ] Store vectorSource reference as instance property
- [ ] Update `executeFeatureSync(featureId)`:
  - [ ] Fetch OL feature via `vectorSource.getFeatureById(featureId)`
  - [ ] Serialize payload via `editFeatureFromOlFeature(olFeature)`
  - [ ] Get `layerName` from store (UI-only)
  - [ ] Call `window.api.upsertEdit(payload, layerName)`
- [ ] Add guard: if OL feature missing, log warning and skip
- [ ] Update `executeLayerOrder()`:
  - [ ] Add guard: if layer IDs empty but vectorSource has features, log error and skip
- [ ] Update `UndoStore` type in types.ts to remove `getEditById`/`updateEditGeometry`

**Acceptance:**

- [ ] Moving a vertex updates backend because upsert payload comes from OL geometry

---

### Step 3: Refactor Zustand store to remove `editsById` and geometry duplication

**Files:**

- `src/renderer/src/stores/project.ts`

**Checklist:**

- [ ] Remove state: `editsById`
- [ ] Remove action: `setEditsFromSnapshot` (or replace with layer-only version)
- [ ] Remove action: `upsertEdit`
- [ ] Remove action: `updateEditGeometry`
- [ ] Remove action: `getEditById`
- [ ] Add/update `applyEditsSnapshot(snapshot)` that:
  - [ ] Sets `layers` from `snapshot.layer_order` + `snapshot.layer_names` + feature props
  - [ ] Sets `editVersion`
- [ ] Update type definitions to remove removed actions
- [ ] Update initialState to remove `editsById`

**Acceptance:**

- [ ] Store no longer holds geometry/properties copy
- [ ] TypeScript compiles without errors referencing removed actions

---

### Step 4: Update triggers/operations to avoid Zustand EditFeature reads

**Files to update:**

- `src/renderer/src/lib/undo/triggers/featureTrigger.ts`
- `src/renderer/src/lib/undo/triggers/layerTrigger.ts`
- `src/renderer/src/lib/undo/operations/geometry.ts`
- `src/renderer/src/lib/undo/operations/featureCreate.ts`
- `src/renderer/src/lib/undo/operations/featureDelete.ts`
- `src/renderer/src/lib/undo/operations/toggleEnabled.ts`
- `src/renderer/src/components/MapView.tsx`
- `src/renderer/src/components/EditLayersPanel.tsx`

**Checklist:**

**A) Geometry modifications (`operations/geometry.ts`)**

- [ ] Remove `store.updateEditGeometry` calls from undo/redo methods
- [ ] Geometry operations only mutate OL geometry

**B) Toggle enabled (`operations/toggleEnabled.ts`, `triggers/layerTrigger.ts`)**

- [ ] Read prior `enabled` state from OL feature prop instead of `store.getEditById`
- [ ] Update store layer `enabled` for UI display

**C) Delete feature (`triggers/featureTrigger.ts`)**

- [ ] Capture EditFeature snapshot from OL feature: `editFeatureFromOlFeature(olFeature)`
- [ ] Remove `store.getEditById` call
- [ ] Store layerName/index from store (still UI truth)

**D) Create feature (`triggers/featureTrigger.ts`)**

- [ ] Ensure OL feature has ALL required properties populated:
  - [ ] `id`, `type`, `enabled`, `created_at`
  - [ ] Type-specific defaults (elevations, slopes, mode, etc.)
- [ ] Remove `store.upsertEdit` call (replace with `store.addLayer`)

**E) Project open snapshot (`MapView.tsx`)**

- [ ] Populate vectorSource with OL features from snapshot via `editFeatureToOlFeature`
- [ ] Ensure `olFeature.setId(id)` is called (not just `set('id', ...)`)
- [ ] Call store's new `applyEditsSnapshot` for layer UI state
- [ ] Remove call to old `setEditsFromSnapshot`

**F) EditLayersPanel / other UI components**

- [ ] Audit for `editsById` usage and replace with layer state or OL feature reads

**Acceptance:**

- [ ] No codepath depends on Zustand to retrieve geometry/properties
- [ ] All TypeScript errors resolved

---

### Step 5: Fix/strengthen `setLayerOrder` local behavior

**Files:**

- `src/renderer/src/stores/project.ts`

**Checklist:**

- [ ] Make `setLayerOrder(layerIds)` strict:
  - [ ] If any ID missing from current layers, log error
  - [ ] Do NOT silently filter out missing IDs
  - [ ] Option: reject the reorder entirely, or preserve unknown entries
- [ ] Add unit test for strict behavior

**Acceptance:**

- [ ] UI cannot produce an invalid/empty permutation without loud logging

---

### Step 6: Tests

**Files:**

- `src/renderer/src/lib/undo/SyncQueue.test.ts`
- `src/renderer/src/lib/undo/operations/operations.test.ts`
- `src/renderer/src/lib/undo/integration.test.ts`
- `src/renderer/src/lib/edits/convert.test.ts` (new or existing)

**Checklist:**

- [ ] Update mocks to remove `getEditById`/`updateEditGeometry` expectations
- [ ] Add test: "feature_sync uses OL geometry at execution time"
  - [ ] Create OL feature, enqueueFeatureSync, mutate geometry before flush, flush
  - [ ] Assert upsert payload matches updated geometry
- [ ] Add test: geometryTrigger -> enqueueFeatureSync sends updated geometry
- [ ] Add test: setLayerOrder strict behavior doesn't collapse array
- [ ] Add test: `editFeatureFromOlFeature` with valid props
- [ ] Add test: `editFeatureFromOlFeature` throws on missing props
- [ ] All existing tests pass or are updated

**Acceptance:**

- [ ] `npm test` passes
- [ ] Tests fail if SyncQueue reverts to Zustand-based payloads

---

### Step 7: Cleanup / Migration Notes

**Checklist:**

- [ ] Remove or deprecate `src/renderer/src/lib/edits/sync.ts` (if no longer referenced)
- [ ] Update comments in SyncQueue that said "derived from store"
- [ ] Update comments in project.ts that said "copy for backend persistence"
- [ ] Remove `extractEditFeatureFromOl` if no longer used (or keep if useful)
- [ ] Grep for any remaining `getEditById` / `editsById` references

**Acceptance:**

- [ ] No stale comments contradicting specs
- [ ] No dead code referencing removed store actions

---

## Rollout / Verification

Manual verification checklist:

- [ ] Create berm, move vertex, confirm backend `edits.geojson` updates geometry
- [ ] Delete feature, restart app, confirm feature stays deleted
- [ ] Add feature, no "layer_ids cannot be empty..." errors in console/backend logs
- [ ] Reorder layers, restart, confirm order persisted
- [ ] Undo/redo works and syncs for:
  - [ ] create
  - [ ] delete
  - [ ] vertex move
  - [ ] reorder
  - [ ] rename
  - [ ] toggle enabled

---

## Risks

- Any place where OL feature properties are incomplete will now break serialization. Mitigate via:
  - strict serializer with clear error messages
  - ensure create + snapshot load paths always populate properties
- Some UI components may have been relying on `editsById` for display; must switch to reading from layers UI state or directly from selected OL feature.

---

## Files Likely Touched

- `src/renderer/src/lib/edits/convert.ts`
- `src/renderer/src/lib/undo/SyncQueue.ts`
- `src/renderer/src/lib/undo/types.ts`
- `src/renderer/src/stores/project.ts`
- `src/renderer/src/lib/undo/triggers/featureTrigger.ts`
- `src/renderer/src/lib/undo/triggers/layerTrigger.ts`
- `src/renderer/src/lib/undo/operations/geometry.ts`
- `src/renderer/src/lib/undo/operations/featureCreate.ts`
- `src/renderer/src/lib/undo/operations/featureDelete.ts`
- `src/renderer/src/lib/undo/operations/toggleEnabled.ts`
- `src/renderer/src/components/MapView.tsx`
- `src/renderer/src/components/EditLayersPanel.tsx`
- tests under `src/renderer/src/lib/undo/*.test.ts`
