# TerraEdit Feature Map

This document is the canonical “what should work vs what’s in progress” map for TerraEdit.

If you’re unsure whether something is expected to work, start here before digging into the code.

## Status Legend

- **Working**: Implemented end-to-end and wired into the UI
- **Working with limitations**: Works, but has known constraints/rough edges
- **Half-implemented**: UI and/or code exists, but it’s not fully wired (often no backend sync)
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
- **Working with limitations**: If the project EPSG isn’t known to OpenLayers, the renderer fetches a proj4 definition from `epsg.io` at runtime (network dependency).

### Visualization

- **Working**: Elevation color styling via WebGL tile style variables.
- **Working**: Dynamic viewport color ramp sampling (updates on map `moveend`).
- **Working**: Color ramp lock + manual min/max range entry + “refresh” from current viewport.
- **Working**: Hillshade mode toggle.
- **Working**: Hillshade parameter controls (sun azimuth/elevation, exaggeration, ambient).

### Drawing / Creating Edits

- **Working**: Draw a berm (LineString) edit.
- **Working**: Draw a region (Polygon) edit.
- **Working**: Newly drawn edits are sent to the backend via `edits/upsert`, and tile version (`editVersion`) is updated so tiles refresh.

### Undo / Redo

- **Working with limitations**: Undo/redo updates the frontend store and then runs a conservative “sync all edits” backend sync.
- **Test-blocked**: E2E coverage for undo/redo behavior is currently skipped.

## What Exists But Is Not Fully Wired (Half-Implemented)

These are important “it looks like it should work” areas where the UI exists but backend/tile state may not update.

- **Half-implemented**: Edit visibility toggle in `EditLayersPanel` updates local store, but does not currently trigger a backend sync (so raster tiles may not change).
- **Half-implemented**: Layer reordering in `EditLayersPanel` updates local store, but does not currently call the backend (`edits/set_layer_order`) or refresh tiles.
- **Half-implemented**: Delete edit in `EditLayersPanel` updates local store, but does not currently call the backend (`edits/remove`) or refresh tiles.
- **Half-implemented**: OpenLayers `Select`/`Modify` interactions exist, but there is no `modifyend` handler to persist geometry edits back to backend/store.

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

### Tiles

- **Working**: Tile rendering endpoint (`/tiles/{z}/{x}/{y}`) applies edits on-the-fly.
- **Working**: Tile metadata endpoint (`/tiles/metadata`) used by the renderer to build the tile grid/resolutions.

## Edit Types & Known Limitations

### Berm (LineString)

- **Working**: Berm edits exist end-to-end (frontend type + backend compiled edit + tile patch application).
- **Working with limitations**: Berm `left_slope`/`right_slope` are stored but rendering is currently a flat buffer (TODO in backend).
- **Planned**: Bounds expansion to account for berm width/slopes (TODO in backend bounds calculation).

### Region (Polygon)

- **Working**: Region edits exist end-to-end (frontend type + backend compiled edit + tile patch application).
- **Working**: Supports `absolute` (set) and `relative` (offset) modes.
- **Planned**: Edge blending via `blend_distance` is present in the model but not applied yet.

### Channel (LineString with cross-sections)

- **Working**: Channel edits exist end-to-end (frontend + backend + tile rendering)
- **Working**: Draw centerline, system samples terrain at start/end perpendiculars
- **Working**: Edit cross-section points via graphical and tabular UI
- **Working**: Interpolate between start/end cross-sections along centerline
- **Working**: Cut mode (excavation) and fill mode (embankment)
- **Planned**: Intermediate cross-sections along centerline
- **Planned**: Asymmetric widths (different left/right extent)
- **Planned**: Edge blending
- **Spec**: `docs/specs/channel-interpolation.md`
- **Plan**: `docs/plans/2026-01-26-channel-interpolation.md`

## Testing Map

### Frontend Unit Tests (Vitest)

- **Working**: Multiple unit tests exist around store behavior and utilities.
- Run: `npm run test:run`

### Rust Unit Tests

- **Working**: Rust unit tests exist.
- Run: `cd rust-backend && cargo test`

### E2E Tests (Playwright)

- **Test-blocked**: Many E2E tests are `test.skip()` today, but the repo has the building blocks to enable them.
- **Test-blocked**: Current E2E tests frequently assume native dialogs (project creation/open) or use stale test IDs.

## Test Mode & Fixtures (Important for E2E)

- **Working**: App supports `--test-mode` (or `TERRAEDIT_TEST_MODE=true`) to register test IPC handlers.
- **Working**: In test mode, the `show-open-dialog` handler can return a mock DTM path (`fixtures/test-dtm.tif`) to bypass native dialogs.
- **Working with limitations**: `test:load-project` copies `test-fixtures/<fixtureName>` into a user-data `test-projects` directory.
- **Working with limitations**: `test-fixtures/sample-project` currently contains JSON metadata but is missing raster files (no `.tif` / `.cog.tif`), so it cannot yet fully drive “real tile” E2E tests.

See `test-fixtures/README.md` for intended fixture structure.

## Planned / Next (Roadmap Buckets)

### Make “edit layer operations” actually affect tiles

- **Planned**: After toggling visibility, deleting, or reordering layers, trigger a backend sync (or call the specific backend endpoints) and bump `editVersion`.

### Make Select/Modify real

- **Planned**: Add `modifyend` handling to convert modified features back into `EditFeature` and upsert to backend.

### Terrain editing fidelity

- **Planned**: Implement berm slope rendering in the backend (currently flat buffer).
- **Planned**: Implement region edge blending using `blend_distance`.

### Edit property editing

- **Planned**: Properties panel for editing selected layer parameters (topWidth, slopes, etc.).
- **Planned**: Feature selection (click layer in panel or feature on map) to edit its properties.
- **Planned**: Drawing defaults editor (edit default parameters for new edits when nothing selected).
- **Planned**: Per-project defaults with persistence.
- **Planned**: "Save as default for new projects" to set global default template.

### E2E enablement

- **Planned**: Run E2E tests in `--test-mode` and rely on fixtures/mock dialogs.
- **Planned**: Create a real `test-fixtures/sample-project` containing a small DTM + prebuilt COG.
- **Planned**: Update E2E selectors to match current `data-testid` values used by the renderer.

## Quick Manual Validation Checklist

1. Run dev app: `npm run dev` (ensure `rust-backend` is built).
2. Confirm splash screen transitions to start screen (backend ready).
3. Create a project from a `.tif` and wait for map to render.
4. Pan/zoom; confirm tiles keep loading.
5. Toggle hillshade; adjust hillshade settings; confirm visual change.
6. Draw a berm and a region; confirm tiles refresh and the new vector overlay appears.
7. Lock the color ramp; pan somewhere else; confirm ramp does not auto-update while locked.
8. Undo/redo after drawing; confirm tiles update accordingly.

## High-Leverage Next Steps (Reduce Ambiguity Fast)

- Implement backend sync triggers for visibility/reorder/delete so “layer operations” affect tiles.
- Enable E2E by running Electron with `--test-mode` and updating tests to current test IDs.
- Generate real raster fixtures in `test-fixtures/sample-project` so E2E can validate tiles without native dialogs.
- Wire Modify/Select interactions to persist edits (or remove them until they’re real).
- Consider reducing debug `console.log` noise in `MapView` and project APIs once stable.
