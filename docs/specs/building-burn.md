# Building Burn Subsystem Specification

**Status**: In progress  
**Date**: 2026-02-13

## Overview

This spec defines a dedicated buildings subsystem that is separate from the existing edit (`berm`/`region`/`channel`) pipeline. Building footprints are imported from shapefiles into project-local GeoPackage storage, editable through dedicated APIs/UI, and burned into terrain as flat roofs during tile rendering.

## Scope

The subsystem must support:

1. Importing building footprints from shapefile (`.shp`) and copying data into project storage.
2. Duplicate prevention for exact geometry matches.
3. Interactive building operations:
   - Draw a building polygon.
   - Remove a building.
   - Move an entire polygon.
   - Toggle building enabled/disabled (skip/apply burn).
   - Override building height.
4. Persistent layer lock:
   - Hide/disable building polygon rendering/interactions in UI.
   - Keep terrain burn active even when locked.
5. Efficient storage and query path suitable for stable/less-frequent building changes.

## Non-Goals (v1)

1. Additional import formats beyond shapefile.
2. Building-specific hole editing UX.
3. Variable roof surfaces (non-flat roofs).

## Architecture Decision

Buildings are implemented as a **separate subsystem** from existing edits:

1. Separate backend storage/session management.
2. Separate API namespace (`/api/buildings/*`).
3. Separate vector source/layer in renderer.
4. Single unified terrain output: tiles are burned with buildings first, then existing edits.

## Backend API

All endpoints operate on the active project.

1. `GET /api/buildings/snapshot`
2. `POST /api/buildings/import_shapefile`
3. `POST /api/buildings/query`
4. `POST /api/buildings/create`
5. `POST /api/buildings/update_geometry`
6. `POST /api/buildings/remove`
7. `POST /api/buildings/set_enabled`
8. `POST /api/buildings/set_height`
9. `POST /api/buildings/set_layer_lock`
10. `POST /api/buildings/list`

### API Schema Types

1. `BuildingFeature`
2. `BuildingProperties`
3. `BuildingsSnapshot`
4. `BuildingsImportInput`
5. `BuildingsImportResult`
6. `BuildingQueryInput`
7. `BuildingMutationResponse`
8. `SetBuildingEnabledInput`
9. `SetBuildingHeightInput`
10. `SetBuildingsLayerLockInput`

Mutation responses carry `snapshot` and `terrainVersion` so renderer can refresh tiles coherently.

## Storage Model

### Canonical persisted artifact

`<project>/buildings.gpkg`

No source `.shp/.dbf/.shx/.prj` artifacts are retained after import.

### GeoPackage schema

Spatial table `buildings`:

- `building_id`
- `enabled`
- `source_height_m`
- `height_m`
- `height_overridden`
- `base_ground_m`
- `roof_elevation_m`
- `geometry_hash`
- `created_at_ms`
- `updated_at_ms`
- `source_import_id`
- `source_feature_id`
- polygon geometry

Settings table `buildings_settings`:

- `schema_version`
- `default_height_m`
- `layer_locked`
- `buildings_version`

Indexes:

1. Spatial bounds index for query.
2. Unique geometry hash index for exact dedupe.

## Import Pipeline

1. Validate input is `.shp`.
2. Reproject to project CRS.
3. Explode `MultiPolygon` into polygons.
4. Canonicalize geometry and hash (ring normalization + deterministic encoding).
5. Skip exact duplicate hashes.
6. Determine height:
   - Optional attribute field value when available.
   - Fallback to default `5.0 m`.
7. Sample `base_ground_m` from **original DEM** (pre-edits, pre-buildings) using max elevation in footprint.
8. Compute `roof_elevation_m = base_ground_m + height_m`.
9. Increment `buildings_version` only on effective mutations.

## Terrain Application Rules

### Render order

1. Base tile decoded from COG.
2. Enabled buildings applied first.
3. Existing edit layers (berm/region/channel) applied second.

### Burn operator

For each raster cell inside polygon:

`cell = max(cell, roof_elevation_m)`

Disabled buildings are skipped. Layer lock never changes backend burn behavior.

## Performance Model

1. Maintain in-memory compiled building session per active project.
2. Fast relevant-building filter by tile/native bounds.
3. Project-open hydration of persisted building rows into session state must be **O(n)** over row count (single pass, no per-row full-session scans).
4. Hydration must preserve persisted `buildings_version` exactly; loading state must not perform mutation semantics that increment version.
5. Hydration must validate storage integrity at load time and fail fast on duplicate `building_id` or duplicate `geometry_hash`.
6. Building tile patch cache keyed by:
   - `(project_id, buildings_version, z, x, y)`
7. Invalidate building patch cache whenever building mutations change effective state.
8. Keep existing edit hot path unchanged for frequent edit operations.

## Frontend Behavior

### State

1. `useBuildingsStore` owns buildings snapshot/list/query UI state.
2. Composite tile cache token:
   - `terrainVersion = ${editVersion}:${buildingsVersion}`

### Map

1. Dedicated building vector source/layer separate from edits layer.
2. Unlocked mode:
   - Query visible footprints via `/api/buildings/query`.
   - Render and allow interactions.
3. Locked mode:
   - Clear/hide building vectors.
   - Disable building interactions.
   - Keep terrain burn active.

### Editing flows

1. Draw mode `'building'` -> `/api/buildings/create`.
2. Move polygon -> `/api/buildings/update_geometry`.
3. Remove -> `/api/buildings/remove`.
4. Toggle enabled -> `/api/buildings/set_enabled`.
5. Height override -> `/api/buildings/set_height`.
6. Lock toggle -> `/api/buildings/set_layer_lock`.

## Undo/Redo Semantics

Building operations participate in the global undo/redo stack (single stack with existing edits). Building mutations are replayed through backend API endpoints and update `buildings_version`, which drives tile reload through `terrainVersion`.

## Defaults and Assumptions

1. Buildings are separate from existing edit subsystem.
2. Import scope is `.shp` only (v1).
3. Persisted import artifact is `buildings.gpkg`.
4. Duplicate rule is exact canonical geometry hash.
5. Imported `MultiPolygon` geometries are exploded.
6. Fallback height is `5.0 m`.
7. Base sampling source is original DEM, using max-in-footprint.
8. Burn operator is raise-only (`max(current, roof)`).
9. Buildings burn before berm/region/channel edits.
10. Layer lock is project-persisted and undoable; lock only affects vector display/interactions.

## Acceptance Criteria

1. Importing the same shapefile twice does not double-insert exact matches.
2. Drawing, moving, removing, toggling, and height override persist and affect terrain.
3. Disabled buildings do not burn terrain.
4. Locked layer hides polygons and disables building interactions, but terrain remains burned.
5. Tile output changes after any effective building mutation using composite `terrainVersion`.
6. Building burn is applied before edit-layer modifications in overlap scenarios.
