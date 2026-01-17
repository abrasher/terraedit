# Edit System Data Flow Specification

## Overview

TerraEdit is a desktop application with an Electron renderer (React) and a Rust backend (Axum). Terrain edits are non-destructive vector features that are applied on-the-fly during tile rendering.

This specification defines the final intended data flow for edit creation, storage, retrieval, undo/redo, and rendering.

## Key Decisions

- The backend is the single source of truth for committed edit state.
- The backend is stateful for the currently open (active) project.
- Edit application priority follows `layer_order` (not `created_at`).
- Edit endpoints operate on the active project and do not accept `project_id`.
- All edit endpoints use JSON request bodies.
- Undo/redo is implemented in the backend using reversible delta operations (inverse ops) recorded at interaction boundaries.
- Continuous interactions (e.g., dragging vertices) are previewed locally in the renderer and committed to the backend only when the interaction ends.

## Glossary / Definitions

- **Backend**: Rust HTTP server (Axum) responsible for projects, edit persistence, undo/redo, and tile rendering.
- **Renderer**: React UI running in Electron's renderer process.
- **Active Project**: The single project currently opened in the backend. All `/api/edits/*` endpoints operate on it.
- **Edit**: A GeoJSON Feature describing a terrain modification (e.g., berm LineString or region Polygon).
- **EditFeature**: The typed representation of an edit feature exchanged between frontend and backend.
- **Layer**: A UI representation of an edit with ordering and a display name. One layer corresponds to one edit id.
- **Layer Order**: The canonical ordering of edits for both UI display and edit application priority.
- **Layer Name**: A user-facing display name for a layer/edit.
- **Enabled Flag**: Boolean `enabled` property on an edit that determines whether it is applied during tile rendering.
- **Snapshot**: An authoritative, complete representation of all committed edit state returned by the backend.
- **Authoritative State**: The single source of truth for committed edit state (the backend).
- **Read-Model Cache**: Renderer-held mirror of backend committed state used for vector rendering and layer controls.
- **Draft Edit State**: Renderer-only transient geometry used during continuous interactions; not persisted and not part of undo/redo until committed.
- **edit_version**: Monotonically increasing integer representing the current version of committed edit state.
- **Tile Cache Busting**: Changing tile request URLs when `edit_version` changes, forcing the client to fetch fresh tiles.
- **Operation (Delta)**: A reversible mutation that stores enough before/after data to apply and invert.
- **History Item**: A batch of operations representing a single user interaction boundary (one undo step).

## Goals

- **Durability**: Edits, layer names, enabled state, ordering, and undo/redo history survive application restarts.
- **Single Source of Truth**: The backend owns the authoritative committed edit state.
- **Determinism**: Tile rendering depends only on backend state + input raster.
- **Type Safety**: API types are generated from OpenAPI and used by the frontend via Orval.
- **Simple Client State**: The renderer maintains UI-local draft state plus a mirror of backend committed state.

## Non-Goals

- Collaborative editing / multi-client synchronization.
- Offline editing when backend is unavailable.
- Network deployment (the backend is local to the Electron app).

## Assumptions / Constraints

- **Local-only backend**: The HTTP server binds to loopback (e.g., `127.0.0.1`) and is not exposed externally.
- **Single-user, single-writer**: Only one renderer instance is expected to mutate a project at a time.
- **Single active project**: The backend maintains exactly one active project at a time.
- **File system durability**: Project directories are writable and support atomic rename (required for safe writes).
- **CRS**: Edit geometries are in project native CRS (not Web Mercator).
- **Edit identity**: An edit id is stable across saves/loads. The backend may assign ids.

## High-Level Architecture

### Processes

- **Renderer (React)**: UI and user interactions.
- **Main process (Electron)**: Starts/stops backend and exposes the backend base URL to the renderer.
- **Backend (Rust / Axum)**: Project management, edit persistence, undo/redo, and tile rendering.

### Source of Truth

- **Authoritative committed edit state** lives in the backend.
- The renderer maintains a **read-model cache** to render vectors and layer controls.
- During continuous interactions the renderer may keep **draft edit state**, but only committed state is authoritative.

The renderer never needs to "sync" edits by replaying its own committed store back to the backend. Instead, it sends explicit edit mutations and applies the returned snapshot.

## Transport and API Style

### HTTP + OpenAPI

- Backend exposes an HTTP API (Axum).
- OpenAPI schema is generated from Rust (`utoipa`).
- Frontend uses Orval generated **schemas and request functions**.

### Orval Usage (No React Query)

- Orval generates:
  - `schemas/*` types
  - request functions (e.g. `upsertEdit({ ... })`)
- The application does **not** use Orval's React Query hooks.

Rationale:

- The backend is local and requests are user-driven.
- The application does not need cache invalidation, retries, or background refetch.
- Request lifecycle is handled with explicit `async/await` and UI loading states.

## Functional Requirements

### Persistence

- The system MUST persist:
  - all edit features
  - layer ordering
  - layer names
  - enabled/disabled state
  - undo/redo history
- The system MUST restore the persisted state (including undo/redo history) when a project is reopened.

### Editing Semantics

- Creating or updating an edit MUST return a canonical snapshot.
- Toggling enabled MUST be expressed as updating the `enabled` field on the feature properties and persisted.
- Reordering layers MUST be persisted and used for edit application order.
- Renaming layers MUST be persisted without requiring a feature rewrite.

### Undo/Redo

- Undo/redo MUST be implemented and managed by the backend.
- Undo/redo MUST affect:
  - features
  - enabled flags
  - layer order
  - layer names
- Undo/redo MUST return a canonical snapshot.

### Rendering

- Disabled edits MUST not be applied during tile rendering.
- Edits MUST be applied in `layer_order` order.
- Tile cache busting MUST change whenever edit state changes.

## Interaction Boundaries (Draft vs Committed)

Edits are recorded in history at interaction boundaries, not during continuous input.

Example: vertex dragging

- While dragging: renderer updates draft geometry locally for immediate vector feedback.
- On drag end: renderer sends a single `upsert` containing the final geometry.
- Backend records a single undo history item (before vs after) and persists.
- Renderer replaces its committed mirror with the returned snapshot.

Tiles are expected to update only when the committed snapshot changes (e.g., on drag end), not on every intermediate drag event.

## Concurrency Model

- Backend serializes all edit mutations for the active project.
  - At most one mutation is applied at a time.
- Tile rendering reads a consistent `EditSession` view.
  - Use `RwLock` on `EditSession`: readers do not block each other; writers get exclusive access.
  - This ensures tile renders see a consistent snapshot while mutations are serialized.
- Linearization point for a mutation is the successful persistence of `edits.geojson`.
  - Once a response is returned, the change is durable.

## Backend Model

### In-Memory Runtime State

For the active project, backend maintains an in-memory `EditSession`:

- `raw_by_id: HashMap<id, EditFeature>`
- `compiled_by_id: HashMap<id, CompiledEdit>` (used for rendering)
- `layer_order: Vec<id>`
- `layer_names: HashMap<id, String>`
- `edit_version: u64`
- `undo_stack: Vec<HistoryItem>`
- `redo_stack: Vec<HistoryItem>`

### Persistent Storage

Edits are persisted to disk as a single file:

- `<project_dir>/edits.geojson`

The backend persists the full committed edit state **after every successful mutation** (including undo/redo).

Undo/redo history is persisted alongside edit state and restored when the project is reopened. This allows users to undo edits from previous sessions.

## Persistent File Format: `edits.geojson`

### Schema

```json
{
  "schema_version": 1,
  "type": "FeatureCollection",
  "crs": null,
  "edit_version": 42,
  "layer_order": ["edit-id-1", "edit-id-2"],
  "layer_names": {
    "edit-id-1": "Berm 1",
    "edit-id-2": "Region 1"
  },
  "features": [
    {
      "type": "Feature",
      "geometry": {
        "type": "LineString",
        "coordinates": [
          [0, 0],
          [1, 1]
        ]
      },
      "properties": {
        "id": "edit-id-1",
        "created_at": 1705000000000,
        "enabled": true,
        "type": "berm",
        "elevations": [100.0, 105.0],
        "top_width": 5.0,
        "left_slope": 2.0,
        "right_slope": 2.0
      }
    }
  ]
}
```

### Semantics

- `layer_order` is the canonical ordering for:
  - UI layer list order
  - edit application order in tile rendering
- `layer_names` persists user-visible names for each edit id.
- `enabled` is persisted for every edit. Disabled edits remain present.
- `created_at` is assigned by the backend on feature creation and is immutable thereafter. It MUST NOT be used for application order; it exists only as metadata.
- `edit_version` changes whenever:
  - any feature is added/updated/removed
  - layer order changes
  - layer name changes

### History Persistence

Undo/redo history is persisted in a separate file:

- `<project_dir>/edit_history.json`

Schema:

```json
{
  "schema_version": 1,
  "undo_stack": [
    /* serialized HistoryItems */
  ],
  "redo_stack": [
    /* serialized HistoryItems */
  ]
}
```

History is saved after every mutation and loaded when the project is opened.

## Undo/Redo System

### Architecture Decision

Use an inverse operations / delta pattern.

This was chosen over alternatives because:

- Full state snapshots are too memory-intensive for GIS data.
- A command pattern with separate undo logic adds indirection.
- Automatic diffing is a poor fit for Rust and loses semantic meaning of operations.

### Structure

Define a reversible operation enum where each variant stores enough information to both apply and invert the operation (typically old and new values).

History consists of two stacks:

- `undo_stack` (HistoryItems)
- `redo_stack` (HistoryItems)

A **HistoryItem** batches multiple primitive operations so a single user interaction boundary can update multiple structures (e.g., feature + layer name + layer order) and still undo as one step.

### Operation Granularity

Operations are logged at interaction boundaries, not during continuous input.

Example: dragging a vertex logs a single history item when the drag ends, capturing the original and final geometry. Intermediate drag states are not recorded.

### Pseudocode

```rust
// One reversible delta.
enum Op {
    SetEdit { id: String, before: Option<EditFeature>, after: Option<EditFeature> },
    SetLayerOrder { before: Vec<String>, after: Vec<String> },
    SetLayerName { id: String, before: Option<String>, after: Option<String> },
}

struct HistoryItem {
    ops: Vec<Op>,
}

impl HistoryItem {
    fn apply(&self, state: &mut EditSession) {
        // apply ops in order
    }

    fn invert(&self) -> HistoryItem {
        // invert each op and reverse order
        unimplemented!("swap before/after in each op, reverse ops order")
    }
}

struct History {
    undo_stack: Vec<HistoryItem>,
    redo_stack: Vec<HistoryItem>,
}

impl History {
    fn apply(&mut self, item: HistoryItem, state: &mut EditSession) {
        item.apply(state);
        self.undo_stack.push(item);
        self.redo_stack.clear();
    }

    fn undo(&mut self, state: &mut EditSession) {
        let Some(item) = self.undo_stack.pop() else { return; };
        let inverse = item.invert();
        inverse.apply(state);
        self.redo_stack.push(item);
    }

    fn redo(&mut self, state: &mut EditSession) {
        let Some(item) = self.redo_stack.pop() else { return; };
        item.apply(state);
        self.undo_stack.push(item);
    }
}
```

### Implementation Guidance

- Route all edit mutations through a central "apply history item" function so that:
  - the delta is recorded
  - `edit_version` increments
  - persistence happens exactly once
- For large geometry edits, evaluate whether storing full old/new geometries in history is acceptable or if finer-grained deltas are needed.

## Backend API

### API Contract

#### General Rules

- Every mutation endpoint:
  1. validates input
  2. mutates `EditSession` (via history item application)
  3. persists `edits.geojson`
  4. returns an authoritative snapshot

#### Status Codes

- `200 OK`: Successful request returning a snapshot.
- `400 Bad Request`: Input validation errors (unknown ids, duplicates, invalid geometry).
- `409 Conflict`: No active project is open.
- `500 Internal Server Error`: Persistence failure or unexpected error.

#### Error Schema

All non-2xx responses should return:

```json
{
  "error": {
    "code": "string",
    "message": "string",
    "details": null
  }
}
```

#### Snapshot Schema

All edit mutation responses and snapshot queries return:

```typescript
interface EditsSnapshot {
  edit_version: number
  can_undo: boolean
  can_redo: boolean
  layer_order: string[]
  layer_names: Record<string, string>
  features: EditFeature[]
}
```

### Endpoints

All endpoints operate on the active project.

#### `GET /api/edits/snapshot`

Returns the current snapshot for the active project. This is a read-only endpoint with no request body.

Response: `EditsSnapshot`

#### `POST /api/edits/upsert`

Request:

```typescript
{
  feature: EditFeature
  layer_name?: string | null
}
```

Behavior:

- If `feature.properties.id` is missing or empty, backend generates a stable id.
- If the edit is new:
  - append id to `layer_order`
  - set `layer_names[id]` to `layer_name` if provided, otherwise to a backend-generated default
- If the edit exists:
  - update the feature
  - if `layer_name` is provided, update `layer_names[id]`

Response: `EditsSnapshot`

#### `POST /api/edits/remove`

Request:

```typescript
{
  edit_id: string
}
```

Response: `EditsSnapshot`

#### `POST /api/edits/set_layer_order`

Request:

```typescript
{
  layer_ids: string[]
}
```

Behavior:

- Input must contain no duplicates.
- Every referenced id must exist.
- Input must be an exact permutation of the current edit ids (no missing ids, no extra ids).
- If the project has edits but `layer_ids` is empty, return `400 Bad Request`.

Response: `EditsSnapshot`

#### `POST /api/edits/rename_layer`

Request:

```typescript
{
  edit_id: string
  name: string
}
```

Behavior:

- `name` must be a non-empty string (after trimming whitespace).
- If `name` is empty or whitespace-only, return `400 Bad Request`.
- The UI should also prevent submission of empty names.

Response: `EditsSnapshot`

#### `POST /api/edits/clear`

Request:

```typescript
{
}
```

Behavior:

- Removes all edits from the project.
- Records a single history item containing all removed edits, so one undo restores everything.

Response: `EditsSnapshot`

#### `POST /api/edits/undo` and `POST /api/edits/redo`

Request:

```typescript
{
}
```

Behavior:

- If undo/redo is not available (`can_undo`/`can_redo` is false), the endpoint returns the current snapshot unchanged.

Response: `EditsSnapshot`

## Failure Modes / Recovery

### Failure Modes

- **Crash during persistence**: process terminates while writing `edits.geojson`.
- **Partial write / corruption**: disk write yields truncated/invalid JSON.
- **Out of disk space / permissions**: cannot write project directory.
- **Backend unavailable**: renderer cannot reach backend URL.

### Recovery Strategy

- Persistence must be implemented as an atomic write:
  - write to a temporary file in the same directory
  - fsync (if available/appropriate)
  - atomic rename to `edits.geojson`
- Optionally maintain `edits.recovery.geojson` as a last-known-good snapshot.
- On load:
  - if `edits.geojson` is unreadable, attempt to load `edits.recovery.geojson`
  - if both are unreadable, treat as empty edits and surface an error to the UI

## Diagnostics

### Backend Logging

Log at INFO for:

- project open
- edit mutation type (upsert/remove/reorder/rename/undo/redo)
- edit_version changes
- persistence path and success/failure

Log at WARN/ERROR for:

- JSON parse errors
- persistence failures
- recovery file usage

### Renderer Logging

- Log request failures with endpoint + error code.
- Log snapshot application with edit_version + counts (layers, features).

## UX Expectations

- All committed edit actions are backend-first:
  - UI shows loading indication for the specific action.
  - On success, the UI updates to reflect the returned snapshot.
  - On failure, the UI remains unchanged and surfaces an error.
- Continuous interactions use local draft state for responsiveness.
  - Draft state is committed via a single backend request on interaction end.
- Undo/redo buttons are driven by snapshot `can_undo` / `can_redo`.
- Renaming a layer updates immediately after snapshot return.

## Acceptance Criteria

- Creating an edit, quitting the app, reopening the project restores:
  - geometry
  - enabled state
  - layer order
  - layer name
- Toggling an edit to disabled persists; reopened project shows it disabled.
- Reordering layers persists; reopened project preserves order.
- Renaming a layer persists; reopened project preserves name.
- Undo/redo works across create/update/delete/reorder/rename/toggle.
- Undo/redo history survives application restart.
- Tile requests change when edit_version changes (cache busting works).
- Tile rendering applies edits in `layer_order` order.
- Backend never returns success for a mutation that is not persisted.

## Open Questions / TBD

- Should endpoints accept an `expected_edit_version` for optimistic concurrency and conflict detection (e.g., guarding against stale UI during project switches)?
- What is the target upper bound on edit count / file size before moving away from `edits.geojson`?
- How should invalid/corrupt edits be handled on load (skip invalid entries vs fail whole load)?
- Should the tile server also incorporate project-level state changes (e.g., hillshade) into cache keys?

## Testing Requirements

### Backend (Rust)

- Snapshot correctness after each mutation.
- `edits.geojson` round-trip: mutate -> persist -> reopen project -> snapshot matches.
- Undo/redo correctness across all edit operations.
- Undo/redo history persistence: close project -> reopen -> undo still works.
- Layer name and order persistence.
- `edit_version` monotonicity and change detection.
- `set_layer_order` strict validation (exact permutation required, empty rejected if edits exist).
- `rename_layer` validation (empty/whitespace names rejected).
- `clear` creates single history item (one undo restores all).
- `can_undo` / `can_redo` correctness.

### Frontend (TypeScript)

- Applying snapshots rebuilds store deterministically.
- UI actions call the correct endpoints and apply returned snapshots.
- Continuous interactions use local draft state; commit happens at interaction end.
- Tile URL includes `edit_version` parameter.
