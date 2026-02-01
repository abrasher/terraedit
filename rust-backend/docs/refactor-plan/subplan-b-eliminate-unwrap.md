# Subplan B: Eliminate unwrap()/expect() in Production Code

## Goal

Replace all panic-prone `unwrap()` and `expect()` calls in production paths with proper error handling using the unified error types from Subplan A.

## Prerequisites

- Subplan A completed (unified error types available)

## Current State

### Production `unwrap()` Locations (33 total)

| Category          | Count | Risk     | Files                                                           |
| ----------------- | ----- | -------- | --------------------------------------------------------------- |
| Mutex locks       | 8     | CRITICAL | `api/edits.rs`, `api/projects.rs`, `tile_server/server.rs`      |
| Path conversions  | 6     | CRITICAL | `api/projects.rs`, `api/dtm.rs`, `processing/hillshade.rs`      |
| NaN sorting       | 3     | HIGH     | `api/edits.rs`, `editing/berm.rs`                               |
| Collection access | 10+   | MEDIUM   | `editing/model.rs`, `editing/channel.rs`, `editing/geometry.rs` |

### Production `expect()` Locations (15+ in non-test code)

| Category            | Count | Risk   | Notes                      |
| ------------------- | ----- | ------ | -------------------------- |
| Serde serialization | 7     | LOW    | Infallible for known types |
| GDAL operations     | 9     | HIGH   | Can fail on corrupt data   |
| System operations   | 2     | MEDIUM | Directory creation, etc.   |

## Implementation Steps

### Step 1: Mutex Lock Safety

**Files**: `api/edits.rs`, `api/projects.rs`, `tile_server/server.rs`

Replace:

```rust
let sessions = state.edit_store.sessions.lock().unwrap();
```

With:

```rust
let sessions = state.edit_store.sessions.lock()
    .map_err(|_| ApiError::new(ApiErrorKind::LockPoisoned))?;
```

**Locations to update**:

- `api/edits.rs:429, 478, 524, 569, 613, 737`
- `api/projects.rs:167, 251`
- `tile_server/server.rs:229`

For tile server (returns `impl IntoResponse`, not `ApiResult`):

```rust
// tile_server/server.rs:229
let sessions_for_edits = match edit_store.sessions.lock() {
    Ok(guard) => guard,
    Err(_) => {
        log::error!("Edit store mutex poisoned");
        return (StatusCode::INTERNAL_SERVER_ERROR, "Internal error").into_response();
    }
};
```

### Step 2: Path Conversion Safety

**Files**: `api/projects.rs`, `api/dtm.rs`

Replace:

```rust
cog_abs_path.to_str().unwrap()
```

With:

```rust
cog_abs_path.to_str()
    .ok_or_else(|| ApiError::new(ApiErrorKind::InvalidUtf8Path))?
```

**Locations**:

- `api/projects.rs:132` - `cog_abs_path.to_str().unwrap()`
- `api/dtm.rs:72, 76` - `output_path.to_str().unwrap()`

### Step 3: NaN Sorting Safety

**Files**: `api/edits.rs`, `editing/berm.rs`

Replace:

```rust
terrain_points.sort_by(|a, b| a.offset_m.partial_cmp(&b.offset_m).unwrap());
```

With:

```rust
terrain_points.sort_by(|a, b| {
    a.offset_m.partial_cmp(&b.offset_m).unwrap_or(std::cmp::Ordering::Equal)
});
```

**Locations**:

- `api/edits.rs:304, 330`
- `editing/berm.rs:38`

### Step 4: Collection Access Safety

**Files**: `editing/model.rs`, `editing/channel.rs`, `editing/geometry.rs`

Replace patterns like:

```rust
polygon.first().unwrap()
```

With:

```rust
polygon.first()
    .ok_or_else(|| "Polygon must have at least one ring".to_string())?
```

**Key locations**:

- `editing/model.rs:116` - `r.first().unwrap()`
- `editing/channel.rs:79, 92, 110, 111, 187` - array/vector access
- `editing/geometry.rs:408` - `polyline.last().unwrap()`

For internal functions returning `Result<_, String>`, convert string errors. In a follow-up, these could use `ApiErrorKind::InvalidGeometry`.

### Step 5: Replace expect() in Production Paths

**Serde serialization (keep as-is or use ?)**:

```rust
// These are actually infallible for known types, but let's be explicit:
// Before:
serde_json::to_string(&value).expect("serialization failed")

// After (if in Result-returning function):
serde_json::to_string(&value)?

// Or if truly infallible (e.g., writing to String):
// Keep as-is, these cannot fail
```

**System operations**:

```rust
// Before (main.rs:80):
dirs::data_dir().expect("Failed to get data directory")

// After:
dirs::data_dir().ok_or_else(|| anyhow::anyhow!("Failed to get data directory"))?
```

**GDAL operations in berm.rs** (test/demo code):

- Most `expect()` in `editing/berm.rs` are in test functions or the debug PNG writer
- Leave test code `expect()` as-is (tests should panic on failure)
- Mark the debug PNG functions as `#[cfg(test)]` or move to test module

### Step 6: Add Helper for Lock Access

Create a helper in `editing/mod.rs` to standardize lock access:

```rust
impl EditStore {
    /// Get a read lock on sessions, handling poison.
    pub fn sessions_lock(&self) -> Result<std::sync::MutexGuard<'_, HashMap<String, EditSession>>, ApiErrorKind> {
        self.sessions.lock().map_err(|_| ApiErrorKind::LockPoisoned)
    }
}
```

Then usage becomes:

```rust
let sessions = state.edit_store.sessions_lock()?;
```

## Files Modified

| File                        | Changes                                                   |
| --------------------------- | --------------------------------------------------------- |
| `src/api/edits.rs`          | Replace 6 `.lock().unwrap()`, 2 `.partial_cmp().unwrap()` |
| `src/api/projects.rs`       | Replace 2 `.lock().unwrap()`, 1 `.to_str().unwrap()`      |
| `src/api/dtm.rs`            | Replace 2 `.to_str().unwrap()`                            |
| `src/tile_server/server.rs` | Replace 1 `.lock().unwrap()`                              |
| `src/editing/mod.rs`        | Add `sessions_lock()` helper                              |
| `src/editing/model.rs`      | Replace collection `.unwrap()`                            |
| `src/editing/channel.rs`    | Replace collection `.unwrap()`                            |
| `src/editing/geometry.rs`   | Replace collection `.unwrap()`                            |
| `src/editing/berm.rs`       | Replace `.partial_cmp().unwrap()`, move test helpers      |
| `src/main.rs`               | Handle `dirs::data_dir()` failure                         |

## Verification

```bash
cd rust-backend

# Check for remaining unwrap in production code (excluding tests)
rg '\.unwrap\(\)' src/ --glob '!*test*' -l

# Check for remaining expect in production code
rg '\.expect\(' src/ --glob '!*test*' -l

# Build and test
cargo build
cargo test
cargo clippy -- -D warnings
```

## Expected Outcome

After this subplan:

- Zero `unwrap()` in production code paths
- Zero `expect()` in production code paths (except truly infallible cases documented)
- All panics converted to proper error returns
- Mutex poisoning returns 500 error instead of crashing server

## Notes

- Test code (`#[cfg(test)]` modules) can keep `unwrap()`/`expect()` - tests should panic on assertion failures
- `bin/channel_demo.rs` is a demo binary, not production - lower priority
- Some `expect()` on `write!` to String are genuinely infallible - document with comment why
