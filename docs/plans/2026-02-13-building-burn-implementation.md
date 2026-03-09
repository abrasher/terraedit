# Building Burn Implementation Plan

**Date**: 2026-02-13  
**Spec**: `/Users/amber/.codex/worktrees/6743/terrain-editor/docs/specs/building-burn.md`

## Summary

Implement a dedicated buildings subsystem that stores footprints in project-local `buildings.gpkg`, burns flat roofs into terrain before existing edits, and provides import/edit/lock UX with unified undo/redo participation.

## Deliverables

1. Backend routes and schema updates for `/api/buildings/*`.
2. GeoPackage lifecycle and migration-safe bootstrap.
3. Shapefile import + dedupe + sampling + versioning.
4. Tile server buildings pass + cache.
5. Frontend API integration + buildings store + terrain version composition.
6. Buildings UI panel and map interactions.
7. Building operations integrated into global undo/redo behavior.
8. Tests (backend/frontend/e2e) and fixture coverage.
9. Documentation and feature map updates.

## Phase Plan

### Phase 1: Spec and API Contracts

1. Finalize subsystem specification.
2. Define endpoint request/response contracts and schema types.
3. Regenerate OpenAPI/Orval output and verify stable operation IDs.

### Phase 2: Backend Foundation

1. Add `rust-backend/src/storage/buildings.rs` for `buildings.gpkg` schema bootstrap.
2. Add `rust-backend/src/buildings/mod.rs` for session model, canonical hashing, sampling helpers, and burn logic.
3. Add `rust-backend/src/api/buildings.rs` for endpoint handlers.
4. Wire routes in `/Users/amber/.codex/worktrees/6743/terrain-editor/rust-backend/src/main.rs`.
5. Register OpenAPI schema/path entries in `/Users/amber/.codex/worktrees/6743/terrain-editor/rust-backend/src/openapi.rs`.

### Phase 3: Project Lifecycle Integration

1. Initialize `buildings.gpkg` on project create/open.
2. Load building sessions into runtime store for active project.
3. Keep backward compatibility for existing projects without buildings data.

### Phase 4: Import and Mutations

1. Implement shapefile import endpoint with:
   - Reprojection to project CRS.
   - Multipolygon explode.
   - Canonical hash dedupe.
   - Height-field/fallback handling.
   - Base sampling from original DEM.
2. Implement create/update/remove/enable/height/lock endpoints.
3. Return `terrainVersion` and updated `BuildingsSnapshot` from mutations.

### Phase 5: Tile Rendering and Performance

1. Apply buildings in tile path before existing edit pipeline.
2. Burn rule: `max(cell, roof_elevation_m)` per in-footprint cell.
3. Add in-memory building patch cache keyed by `(project_id, buildings_version, z, x, y)`.
4. Invalidate cache on effective building mutations.

### Phase 6: Frontend State + Tile Versioning

1. Add `useBuildingsStore` and renderer building models.
2. Add composite terrain version token:
   - `terrainVersion = ${editVersion}:${buildingsVersion}`
3. Migrate tile loader and tile-layer manager from `editVersion` to `terrainVersion`.

### Phase 7: Frontend UX and Map Tools

1. Add `Buildings` tab to `/Users/amber/.codex/worktrees/6743/terrain-editor/src/renderer/src/components/SettingsSidebar.tsx`.
2. Add buildings panel with:
   - Import shapefile
   - Draw building mode
   - Layer lock toggle
   - Paged list and per-item actions
3. Add separate buildings vector layer/source map lifecycle:
   - query viewport when unlocked
   - clear/hide when locked
4. Add map interactions:
   - draw polygon -> create
   - select + translate polygon -> update geometry
   - remove/toggle/height actions from panel

### Phase 8: Undo/Sync Integration

1. Keep single undo stack semantics for edits + buildings.
2. Add building-aware undoable operations for draw/move/remove/toggle/height/lock.
3. Ensure undo/redo actions replay backend building mutations and update snapshots.

### Phase 9: Tests and Fixtures

Backend:

1. Import polygon+multipolygon explode behavior.
2. Duplicate import skip behavior.
3. Height fallback behavior.
4. Base sampling source + aggregation correctness.
5. Geometry move recomputes base/roof.
6. Enabled/disabled burn behavior.
7. Lock does not alter burn output.
8. Buildings-before-edits overlap ordering.
9. Cache invalidation on version change.

Frontend:

1. Buildings store transitions (`snapshot`, lock, selection, lists).
2. Panel action wiring for import/draw/remove/toggle/height.
3. Lock hides/clears building vectors and disables interactions.
4. `terrainVersion` updates trigger tile reload.

Undo/Sync:

1. Create/move/remove/toggle/height/lock undo/redo correctness.
2. Mixed edit+building sequence remains LIFO-correct.
3. Correct endpoint dispatch per operation type.

E2E:

1. Import shapefile -> footprint visibility + terrain elevation.
2. Re-import same file -> duplicate summary and stable count.
3. Draw/move/override -> terrain updates.
4. Toggle off/on -> terrain changes accordingly.
5. Lock -> polygons hidden, terrain still burned.
6. Undo/redo across building + berm operations.

### Phase 10: Project Open Hydration Performance Fix

1. Refactor `BuildingSession` hydration path to build raw/compiled/hash-index structures in one pass without calling mutation APIs.
2. Add in-memory geometry-hash ownership index for O(1) duplicate checks during upsert/update paths.
3. Preserve persisted `buildings_version` during hydration (no version increments on open).
4. Validate persisted rows during hydration and fail fast on duplicate `building_id` and duplicate `geometry_hash`.
5. Add open-project timing instrumentation for branch timing and component durations (metadata, tile state, edits load, buildings load, total).
6. Add targeted unit tests for hydration version preservation, duplicate-hash load rejection, and hash-index consistency after upsert/update/remove.

## Execution Notes

1. Preserve existing edit subsystem behavior/performance.
2. Avoid manual edits in generated API output files.
3. Regenerate API output whenever backend schema/routes change.
4. Keep layer lock behavior strictly UI/display-only for buildings vectors.

## Completion Checklist

1. `cargo check` passes.
2. `npm run typecheck` passes.
3. Targeted tests for changed areas pass.
4. Spec + plan docs exist at required paths.
5. `/Users/amber/.codex/worktrees/6743/terrain-editor/docs/feature-map.md` updated with building subsystem status and limits.

## Acceptance Criteria For This Performance Fix

1. Opening projects with large building counts hydrates building sessions in linear time relative to row count.
2. Opening a project does not mutate `buildings_version`.
3. Duplicate `geometry_hash` persisted rows are rejected at load with explicit error.
4. Upsert/update duplicate detection uses O(1) hash-index lookups and preserves current semantics for same-building/no-op updates.
5. `open_project` logs include branch context plus metadata/tile/edits/buildings/total durations.
