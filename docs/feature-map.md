# TerraEdit Feature Map

This document is the canonical "what should work vs what's in progress" map for TerraEdit.

If you're unsure whether something is expected to work, start here before digging into the code.

**Last updated**: 2026-02-13

## Status Legend

- **Working**: Implemented end-to-end and wired into the UI
- **Working with limitations**: Works, but has known constraints/rough edges
- **Planned**: Intended behavior is documented or implied, but not implemented
- **Test-blocked**: Likely works, but automated verification is currently skipped/blocked

## What Should Work Today (User Workflows)

### Startup

- **Working**: Electron main process spawns the Rust backend on a dynamic port.
- **Working**: Renderer shows `SplashScreen` until backend URL is available.

### Project Management

- **Working**: List recent projects on the start screen.
- **Working**: Create a new project (select DTM GeoTIFF, create project, convert to COG).
- **Working**: Open an existing project from the recent list.

### Map Rendering & Navigation

- **Working**: Map renders raster tiles from the Rust tile server.
- **Working**: Pan/zoom within the dataset bounds.
- **Working**: Synthetic zoom levels extend native COG resolutions up to max zoom 26.
- **Working with limitations**: If the project EPSG isn't known to OpenLayers, the renderer fetches a proj4 definition from `epsg.io` at runtime (network dependency).
- **Working**: Tile refresh on edit changes is double-buffered (crossfade swap) to avoid raster tile flashing.

### Visualization

- **Working**: Elevation color styling via WebGL tile style variables.
- **Working**: Dynamic viewport color ramp sampling (updates on map `moveend`).
- **Working**: Color ramp lock + manual min/max range entry + "refresh" from current viewport.
- **Working**: Hillshade mode toggle.
- **Working**: Hillshade parameter controls (sun azimuth/elevation, exaggeration, ambient).

### Drawing / Creating Edits

- **Working**: Draw a berm (LineString) edit.
- **Working**: Draw a region (Polygon) edit.
- **Working**: Draw a channel (LineString with cross-sections) edit.
- **Working**: Newly drawn edits are sent to the backend via `edits/upsert`, and tile version (`editVersion`) is updated so tiles refresh.

### Edit Layer Operations

- **Working**: Toggle edit visibility in `EditLayersPanel` - updates backend and refreshes tiles.
- **Working**: Reorder layers in `EditLayersPanel` - calls backend `set_layer_order` and refreshes tiles.
- **Working**: Delete edit in `EditLayersPanel` - calls backend `edits/remove` and refreshes tiles.
- **Working**: Rename layer in `EditLayersPanel` - persists to backend.
- **Working**: Select layer (click in panel or on map) - highlights in panel, shows properties.

### Buildings Subsystem

- **Working**: Buildings are stored in project-local `buildings.gpkg` and burned into terrain separately from `EditFeature` edits.
- **Working**: Import building footprints from shapefile (`.shp`) through the Buildings panel.
- **Working**: Exact geometry duplicates are skipped on re-import.
- **Working**: Building polygons are burned as flat roofs (`max(cell, roofElevationM)`), and applied before edit layers.
- **Working**: Draw building polygons from map draw mode.
- **Working**: Move a selected building polygon as a whole.
- **Working**: Toggle building enabled/disabled, remove buildings, and override building height from the Buildings panel.
- **Working**: Buildings layer lock hides footprint vectors/interactions while terrain burn remains active.
- **Working with limitations**: Undo/redo support for building operations is API-replay based and currently lighter-weight than edit sync queue coalescing.
- **Working with limitations**: Undo restore for remove relies on geometry currently loaded in the viewport query cache.
- **Working with limitations**: Default buildings height is persisted and displayed, but direct UI editing of the default value is not yet exposed.

### Geometry Modification

- **Working**: Select and modify feature geometry on the map via `ModifyFeature` interaction.
- **Working**: Geometry changes are persisted to backend via `modifyend` handler.
- **Working**: Full undo/redo support for geometry modifications.

### Edit Property Editing

- **Working**: Properties panel shows when a layer is selected.
- **Working**: Berm property editing (topWidth, leftSlope, rightSlope) with undo support.
- **Working**: Channel property editing (mode, cross-sections) with undo support.
- **Working**: Linked slope editing (change both slopes together, or unlink for independent control).
- **Working**: Defaults editor for new berms/channels when nothing is selected.
- **Working with limitations**: Defaults are session-only (not persisted per-project).

### Undo / Redo

- **Working**: Full undo/redo support for all edit operations:
  - Feature create/delete
  - Geometry modification
  - Property changes (topWidth, slopes, cross-sections)
  - Layer visibility toggle
  - Layer reordering
  - Layer rename
- **Working**: Backend sync via `SyncQueue` with operation coalescing.

## Backend Capabilities (Rust)

### Projects

- **Working**: Create project (`/api/projects/create`) and open project (`/api/projects/open`).
- **Working**: List projects (`/api/projects/list`).
- **Working**: Update project metadata (`/api/projects/update`) used for color ramp lock persistence.

### DTM / COG

- **Working**: Read DTM metadata (`/api/dtm/metadata`).
- **Working**: Convert DTM to COG (`/api/dtm/convert`).

### Edits

- **Working**: List edits (`/api/edits/list`).
- **Working**: Upsert edit (`/api/edits/upsert`).
- **Working**: Remove edit (`/api/edits/remove`).
- **Working**: Clear all edits (`/api/edits/clear`) (used by sync).
- **Working**: Set layer order (`/api/edits/set_layer_order`).
- **Working**: Rename layer (`/api/edits/rename`).
- **Working**: Sample cross-section (`/api/edits/sample_cross_section`) for channel creation.

### Buildings

- **Working**: Snapshot (`/api/buildings/snapshot`).
- **Working**: Import shapefile (`/api/buildings/import_shapefile`).
- **Working**: Viewport query (`/api/buildings/query`).
- **Working**: Create (`/api/buildings/create`).
- **Working**: Update geometry (`/api/buildings/update_geometry`).
- **Working**: Remove (`/api/buildings/remove`).
- **Working**: Set enabled (`/api/buildings/set_enabled`).
- **Working**: Set height (`/api/buildings/set_height`).
- **Working**: Set layer lock (`/api/buildings/set_layer_lock`).
- **Working**: Paged list (`/api/buildings/list`).

### Tiles

- **Working**: Tile rendering endpoint (`/tiles/{z}/{x}/{y}`) applies edits on-the-fly.
- **Working**: Tile metadata endpoint (`/tiles/metadata`) used by the renderer to build the tile grid/resolutions.

## Edit Types & Known Limitations

### Berm (LineString)

- **Working**: Berm edits exist end-to-end (frontend type + backend compiled edit + tile patch application).
- **Working**: Berm `left_slope`/`right_slope` are rendered correctly (not a flat buffer).
- **Working**: Berm bounds calculation accounts for width and slopes.
- **Working**: Property editing via `BermPropertiesEditor`.

### Region (Polygon)

- **Working**: Region edits exist end-to-end (frontend type + backend compiled edit + tile patch application).
- **Working**: Supports `absolute` (set) and `relative` (offset) modes.
- **Planned**: Edge blending via `blend_distance` is present in the model but not applied yet.

### Channel (LineString with cross-sections)

- **Working**: Channel edits exist end-to-end (frontend + backend + tile rendering).
- **Working**: Draw centerline, system samples terrain at start/end perpendiculars.
- **Working**: Edit cross-section points via graphical (`CrossSectionGraph`) and tabular (`CrossSectionTable`) UI.
- **Working**: Interpolate between start/end cross-sections along centerline.
- **Working**: Cut mode (excavation) and fill mode (embankment).
- **Working**: Resample cross-section from current terrain.
- **Working**: Width adjustment with terrain resampling.
- **Planned**: Intermediate cross-sections along centerline.
- **Planned**: Asymmetric widths (different left/right extent).
- **Planned**: Edge blending.
- **Spec**: `docs/specs/channel-interpolation.md`

## Testing Map

### Frontend Unit Tests (Vitest)

- **Working**: Comprehensive unit tests for undo operations, triggers, and sync queue.
- **Working**: Tests for property hooks (`useBermProperties`, `useChannelProperties`).
- **Working**: Tests for UI components (`CrossSectionGraph`, `CrossSectionTable`, etc.).
- Run: `npm run test:run`

### Rust Unit Tests

- **Working**: Rust unit tests exist for editing, tile patching, and API endpoints.
- Run: `cd rust-backend && cargo test`

### E2E Tests (Playwright)

- **Working**: Core E2E tests run with real raster fixtures.
- **Working**: Test fixtures include `tile.tif` and `tile.cog.tif` for real tile rendering.
- **Test-blocked**: Error handling E2E tests skipped (require complex test infrastructure for mocking Electron APIs).

## Test Mode & Fixtures

- **Working**: App supports `--test-mode` (or `TERRAEDIT_TEST_MODE=true`) to register test IPC handlers.
- **Working**: In test mode, the `show-open-dialog` handler can return a mock DTM path to bypass native dialogs.
- **Working**: `test:load-project` copies `tests/fixtures/projects/<fixtureName>` into a user-data `test-projects` directory.
- **Working**: `tests/fixtures/projects/sample-project` contains complete project with `tile.tif`, `tile.cog.tif`, `project.json`, and `edits.geojson`.

See `tests/fixtures/README.md` for fixture structure.

## Planned / Next (Roadmap)

### Terrain Editing Fidelity

- **Planned**: Implement region edge blending using `blend_distance`.

### Channel Extensions

- **Planned**: Intermediate cross-sections along centerline.
- **Planned**: Asymmetric widths (different left/right extent).
- **Planned**: Channel edge blending.

### Defaults Persistence

- **Planned**: Per-project defaults with persistence.
- **Planned**: "Save as default for new projects" to set global default template.

### Code Quality (Refactoring)

- **Working**: MapView decomposed into focused hooks (`useTileLayers`, `useColorRamp`, etc.) with MapContext for map instance distribution.
- **Working**: Duplicate color ramp logic consolidated into `useColorRamp` hook.
- **Planned**: Replace Rust `unwrap()` calls with proper error handling.
- **Planned**: Reduce console logging, use structured logger.

## Quick Manual Validation Checklist

1. Run dev app: `npm run dev` (ensure `rust-backend` is built).
2. Confirm splash screen transitions to start screen (backend ready).
3. Create a project from a `.tif` and wait for map to render.
4. Pan/zoom; confirm tiles keep loading.
5. Toggle hillshade; adjust hillshade settings; confirm visual change.
6. Draw a berm and a region; confirm tiles refresh and the new vector overlay appears.
7. Select an edit layer; modify properties in the Properties panel; confirm tiles update.
8. Toggle layer visibility; confirm tiles update.
9. Reorder layers; confirm rendering order changes.
10. Delete a layer; confirm it's removed and tiles update.
11. Lock the color ramp; pan somewhere else; confirm ramp does not auto-update while locked.
12. Undo/redo after drawing and property changes; confirm tiles update accordingly.
13. Draw a channel; edit cross-sections; confirm terrain modification.
