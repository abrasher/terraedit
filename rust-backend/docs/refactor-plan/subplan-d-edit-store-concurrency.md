# Subplan D: Edit Store Concurrency Redesign

## Goal

Redesign the edit store to eliminate lock contention in the tile hot path and fix "lock held during I/O" issues.

## Prerequisites

- Subplan A completed (unified error types)
- Subplan B completed (lock error handling)
- Subplan C completed (clean module structure)

## Current State

### Problem 1: Lock Held During Edit Application (Tile Path)

```rust
// tile_server/server.rs:229
let sessions_for_edits = edit_store.sessions.lock().unwrap();  // LOCK ACQUIRED
if let Some(session) = sessions_for_edits.get(&project_id) {
    match session.relevant_edits(&tile_bounds) {
        Ok(compiled_edits) => {
            apply_edits_to_tile(&mut grid, ...);  // CPU-intensive, lock still held!
        }
    }
}
// Lock released here
```

Impact: All tile requests serialize through this lock. Under load with many edits, throughput tanks.

### Problem 2: Lock Held During Persistence (API Path)

```rust
// api/edits.rs - pattern repeated 5 times
let snap = {
    let mut sessions = state.edit_store.sessions.lock().unwrap();  // LOCK ACQUIRED
    let session = sessions.get_mut(&ctx.project_id)?;

    session.upsert(feature, ...)?;

    persist_session(session, &ctx.project_dir)?;  // BLOCKING I/O, lock still held!

    session_snapshot(session)?
};  // Lock released here
```

Impact: All edit operations block each other AND tile requests during file I/O.

### Current Data Structure

```rust
// editing/mod.rs:471-475
pub struct EditStore {
    pub sessions: Mutex<HashMap<String, EditSession>>,
}
```

## Target State

### Arc-Based Copy-on-Write Pattern

```rust
pub struct EditStore {
    /// Map from project_id to Arc<EditSession>.
    /// Reads clone the Arc and release the lock immediately.
    /// Writes replace the Arc atomically.
    sessions: RwLock<HashMap<String, Arc<EditSession>>>,
}
```

### Tile Path (Zero Lock During Application)

```rust
// Get Arc, release lock immediately
let session_arc = {
    let sessions = edit_store.sessions.read().await;
    sessions.get(&project_id).cloned()
};

// Apply edits with NO lock held
if let Some(session) = session_arc {
    let edits = session.relevant_edits(&tile_bounds)?;
    apply_edits_to_tile(&mut grid, &edits, ...);
}
```

### API Path (Lock Released Before I/O)

```rust
// 1. Mutate and build persistence data while locked
let (new_session_arc, edits_file, snapshot) = {
    let mut sessions = state.edit_store.sessions.write().await;

    // Clone-on-write: clone existing session, mutate the clone
    let mut session = sessions.get(&project_id)
        .map(|arc| (**arc).clone())
        .unwrap_or_default();

    session.upsert(feature, ...)?;

    // Build persistence data from session (no I/O yet)
    let edits_file = build_edits_file(&session)?;
    let snapshot = session.snapshot()?;

    // Replace Arc atomically
    let new_arc = Arc::new(session);
    sessions.insert(project_id.clone(), new_arc.clone());

    (new_arc, edits_file, snapshot)
};  // Lock released!

// 2. Persist outside lock (can use spawn_blocking)
persist_edits_file(&ctx.project_dir, &edits_file).await?;

Ok(Json(snapshot))
```

## Implementation Steps

### Step 1: Update EditStore Definition

**File**: `src/editing/mod.rs`

```rust
use std::sync::Arc;
use tokio::sync::RwLock;

#[derive(Default)]
pub struct EditStore {
    sessions: RwLock<HashMap<String, Arc<EditSession>>>,
}

impl EditStore {
    pub fn new() -> Self {
        Self {
            sessions: RwLock::new(HashMap::new()),
        }
    }

    /// Get a read-only reference to a session.
    /// Returns Arc that can be used without holding the lock.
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

    /// Mutate a session with a closure, returning the mutation result.
    /// The closure receives a mutable clone of the session.
    /// On success, the new session replaces the old one atomically.
    pub async fn mutate_session<F, T, E>(
        &self,
        project_id: &str,
        mutate: F,
    ) -> Result<(T, Arc<EditSession>), E>
    where
        F: FnOnce(&mut EditSession) -> Result<T, E>,
    {
        let mut sessions = self.sessions.write().await;

        // Clone existing session or create default
        let mut session = sessions
            .get(project_id)
            .map(|arc| (**arc).clone())
            .unwrap_or_default();

        // Apply mutation
        let result = mutate(&mut session)?;

        // Replace with new Arc
        let new_arc = Arc::new(session);
        sessions.insert(project_id.to_string(), new_arc.clone());

        Ok((result, new_arc))
    }
}
```

### Step 2: Update Tile Server

**File**: `src/tile_server/server.rs`

```rust
pub async fn get_tile(
    Path((z, x, y)): Path<(u32, u32, u32)>,
    Query(params): Query<TileQueryParams>,
    State(state): State<Arc<AppState>>,
) -> impl IntoResponse {
    // ... existing tile fetch code ...

    // Get session Arc WITHOUT holding lock during edit application
    let session_opt = state.edit_store.get_session(&project_id).await;

    if let (Ok(mut grid), Some(tile_gt)) = (
        decode_f32_tile(&out_bytes, expected_pixels),
        tile_geotransform_for_request(info, x, y),
    ) {
        let tile_bounds = NativeBounds::new(/* ... */);

        // Apply edits with NO lock held
        if let Some(session) = session_opt {
            match session.relevant_edits(&tile_bounds) {
                Ok(compiled_edits) => {
                    if let Err(e) = apply_edits_to_tile(
                        &mut grid,
                        info.tile_width as usize,
                        info.tile_height as usize,
                        &tile_gt,
                        &compiled_edits,
                        Some(HARDCODED_NODATA_F32),
                    ) {
                        log::warn!("Failed to apply edits: {}", e);
                    }
                }
                Err(e) => {
                    log::warn!("Failed to get compiled edits: {}", e);
                }
            }
        }
        out_bytes = encode_f32_tile(&grid);
    }

    // ... return response ...
}
```

### Step 3: Update API Handlers

**File**: `src/api/edits.rs`

Create a helper for the common pattern:

```rust
use crate::storage::edits::{EditsFileV1, save_edits_file};

/// Build EditsFileV1 from session (no I/O, can hold lock).
fn build_edits_file(session: &EditSession) -> Result<EditsFileV1, String> {
    Ok(EditsFileV1 {
        schema_version: crate::project::schema::EDITS_GEOJSON_SCHEMA_VERSION_V1,
        collection_type: "FeatureCollection".to_string(),
        crs: None,
        edit_version: session.edit_version,
        layer_order: session.layer_order.clone(),
        layer_names: session.layer_names.clone(),
        features: session.ordered_raw_features()?,
    })
}

/// Persist edits file asynchronously (outside lock).
async fn persist_edits_async(project_dir: &Path, edits: &EditsFileV1) -> Result<(), String> {
    let dir = project_dir.to_path_buf();
    let edits = edits.clone();

    tokio::task::spawn_blocking(move || {
        save_edits_file(&dir, &edits)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}
```

Update `upsert_edit`:

```rust
pub async fn upsert_edit(
    State(state): State<Arc<AppState>>,
    Json(input): Json<UpsertEditInput>,
) -> ApiResult<EditsSnapshot> {
    let ctx = get_active_project(&state).await?;
    let mut feature = input.feature;

    // Sample berm elevations if needed (outside lock)
    if berm_needs_sampling(&feature) {
        if let Some(cog_path) = &ctx.cog_path {
            let cog_str = cog_path.to_string_lossy();
            let sampler = ElevationSampler::new(&cog_str)
                .map_err(|e| ApiError::internal(e))?;
            maybe_sample_berm_elevations(&mut feature, |x, y| sampler.sample_at(x, y))
                .map_err(|e| ApiError::bad_request(e))?;
        }
    }

    // Mutate session, build persistence data, release lock
    let ((snapshot, edits_file), _new_arc) = state
        .edit_store
        .mutate_session(&ctx.project_id, |session| {
            session.upsert(feature, input.layer_name, None)?;
            let edits_file = build_edits_file(session)?;
            let snapshot = session.snapshot()?;
            Ok((snapshot, edits_file))
        })
        .await
        .map_err(|e: String| ApiError::bad_request(e))?;

    // Persist OUTSIDE lock
    persist_edits_async(&ctx.project_dir, &edits_file)
        .await
        .map_err(|e| ApiError::internal(e))?;

    log::info!(
        "upsert: project={}, edit_version={}, features={}",
        ctx.project_name,
        snapshot.edit_version,
        snapshot.features.len()
    );

    Ok(Json(snapshot))
}
```

Apply same pattern to: `remove_edit`, `set_layer_order`, `rename_layer`, `clear_edits`.

### Step 4: Update Project Open/Create

**File**: `src/api/projects.rs`

```rust
// In create_project:
let session = EditSession::default();
state.edit_store.set_session(project.project_id.clone(), session).await;

// In open_project:
let session = EditSession::from_features_with_metadata(...)?;
state.edit_store.set_session(project.project_id.clone(), session).await;
```

### Step 5: Update snapshot Handler

```rust
pub async fn snapshot(
    State(state): State<Arc<AppState>>,
) -> ApiResult<EditsSnapshot> {
    let ctx = get_active_project(&state).await?;

    let session = state.edit_store.get_session(&ctx.project_id)
        .await
        .ok_or_else(|| ApiError::no_active_project())?;

    let snap = session.snapshot()
        .map_err(|e| ApiError::internal(e))?;

    log::info!(
        "snapshot: project={}, edit_version={}, features={}",
        ctx.project_name,
        snap.edit_version,
        snap.features.len()
    );

    Ok(Json(snap))
}
```

## Files Modified

| File                        | Changes                                                |
| --------------------------- | ------------------------------------------------------ |
| `src/editing/mod.rs`        | Rewrite `EditStore` with Arc + RwLock + helper methods |
| `src/tile_server/server.rs` | Use `get_session()`, no lock during edit application   |
| `src/api/edits.rs`          | Use `mutate_session()`, persist outside lock           |
| `src/api/projects.rs`       | Use `set_session()`                                    |

## Verification

```bash
cd rust-backend
cargo build
cargo test

# Verify no std::sync::Mutex on EditStore
rg "Mutex<HashMap<String, EditSession>>" src/

# Should find tokio::sync::RwLock instead
rg "RwLock<HashMap<String, Arc<EditSession>>>" src/
```

## Performance Expectations

| Scenario                   | Before           | After                    |
| -------------------------- | ---------------- | ------------------------ |
| Tile request during edit   | Blocked by mutex | Zero contention          |
| Concurrent tile requests   | Serialized       | Parallel reads           |
| Edit during tile rendering | Blocks all tiles | Only blocks other edits  |
| Persist during edit        | Holds lock       | Lock released before I/O |

## Trade-offs

1. **Memory**: Each mutation clones the session. For large sessions with many edits, this could use more memory temporarily.
   - Mitigation: Sessions are typically small (dozens of edits, not thousands).

2. **Clone cost**: Cloning EditSession on every mutation.
   - Mitigation: Clone is O(n) where n = number of edits. Acceptable for expected workload.

3. **Async complexity**: `tokio::sync::RwLock` requires `.await` everywhere.
   - Trade-off: Worth it for the concurrency improvement.

## Rollback Strategy

If issues arise:

1. Revert `EditStore` to use `std::sync::Mutex<HashMap<String, EditSession>>`
2. Revert API handlers to synchronous lock pattern
3. Accept the performance regression temporarily
