# Subplan E: Async I/O Strategy

## Goal

Eliminate blocking filesystem I/O in async handlers by wrapping sync operations in `spawn_blocking`, preserving existing fsync/durability guarantees.

## Prerequisites

- Subplan D completed (edit store redesign - persistence already moved outside lock)

## Current State

### Blocking I/O in Async Context

**File**: `src/project/manager.rs` (all sync operations)

| Function                  | Lines   | Issue                                                       |
| ------------------------- | ------- | ----------------------------------------------------------- |
| `create_project_skeleton` | 39-102  | `fs::create_dir_all`, `fs::create_dir`, `write_json_pretty` |
| `read_project`            | 104-114 | `fs::read_to_string`                                        |
| `write_project`           | 116-131 | `write_json_pretty`                                         |
| `list_project_dirs`       | 133-159 | `fs::read_dir`                                              |
| `list_projects`           | 161-190 | `fs::read_to_string` for each project                       |
| `write_json_pretty`       | 245-285 | `fs::write`, `fs::rename`                                   |

**File**: `src/storage/edits.rs` (all sync operations)

| Function          | Lines   | Issue                                                                       |
| ----------------- | ------- | --------------------------------------------------------------------------- |
| `save_edits_file` | 115-185 | `fs::create_dir_all`, `File::create`, `write_all`, `sync_all`, `fs::rename` |
| `load_edits_file` | 188-248 | `fs::read_to_string`                                                        |

### Why NOT Switch to tokio::fs

1. **Durability semantics**: Current code uses `file.sync_all()` before `fs::rename()` for atomic durable writes.
2. **tokio::fs pitfalls**: `tokio::fs::write` doesn't fsync by default. We'd need `tokio::fs::File` with explicit `sync_all().await`.
3. **Complexity**: The async file API is more verbose and easier to get wrong.
4. **Minimal gain**: For DTM editing workload, file I/O is infrequent. `spawn_blocking` is sufficient.

## Target State

### Async Wrappers That Preserve Sync Logic

```rust
// project/manager.rs
impl ProjectManager {
    pub async fn create_project_skeleton_async(&self, ...) -> Result<ProjectJson, String> {
        let mgr = self.clone();  // ProjectManager is Clone (just a PathBuf)
        let name = name.to_string();
        let project_id = project_id.to_string();
        let source_dtm_path = source_dtm_path.to_string();

        tokio::task::spawn_blocking(move || {
            mgr.create_project_skeleton(&name, &project_id, &source_dtm_path)
        })
        .await
        .map_err(|e| format!("Task join error: {}", e))?
    }
}
```

## Implementation Steps

### Step 1: Add Async Methods to ProjectManager

**File**: `src/project/manager.rs`

```rust
impl ProjectManager {
    // Existing sync methods stay for testing and internal use

    /// Async version of create_project_skeleton.
    pub async fn create_project_skeleton_async(
        &self,
        name: &str,
        project_id: &str,
        source_dtm_path: &str,
    ) -> Result<ProjectJson, String> {
        let mgr = self.clone();
        let name = name.to_string();
        let project_id = project_id.to_string();
        let source_dtm_path = source_dtm_path.to_string();

        tokio::task::spawn_blocking(move || {
            mgr.create_project_skeleton(&name, &project_id, &source_dtm_path)
        })
        .await
        .map_err(|e| format!("Task join error: {}", e))?
    }

    /// Async version of read_project.
    pub async fn read_project_async(&self, name: &str) -> Result<ProjectJson, String> {
        let mgr = self.clone();
        let name = name.to_string();

        tokio::task::spawn_blocking(move || mgr.read_project(&name))
            .await
            .map_err(|e| format!("Task join error: {}", e))?
    }

    /// Async version of write_project.
    pub async fn write_project_async(&self, project: &ProjectJson) -> Result<(), String> {
        let mgr = self.clone();
        let project = project.clone();

        tokio::task::spawn_blocking(move || mgr.write_project(&project))
            .await
            .map_err(|e| format!("Task join error: {}", e))?
    }

    /// Async version of list_projects.
    pub async fn list_projects_async(&self) -> Vec<ProjectJson> {
        let mgr = self.clone();

        tokio::task::spawn_blocking(move || mgr.list_projects())
            .await
            .unwrap_or_default()
    }

    /// Async version of find_project_by_id.
    pub async fn find_project_by_id_async(&self, project_id: &str) -> Result<ProjectJson, String> {
        let mgr = self.clone();
        let project_id = project_id.to_string();

        tokio::task::spawn_blocking(move || mgr.find_project_by_id(&project_id))
            .await
            .map_err(|e| format!("Task join error: {}", e))?
    }

    /// Async version of write_project_with_cog.
    pub async fn write_project_with_cog_async(
        &self,
        project: &mut ProjectJson,
        cog_path: String,
        epsg: String,
    ) -> Result<(), String> {
        let mgr = self.clone();
        let mut project = project.clone();

        let result = tokio::task::spawn_blocking(move || {
            mgr.write_project_with_cog(&mut project, cog_path, epsg)?;
            Ok::<_, String>(project)
        })
        .await
        .map_err(|e| format!("Task join error: {}", e))??;

        // Update caller's project with new values
        project.cog_path = result.cog_path;
        project.epsg = result.epsg;
        project.updated_at = result.updated_at;

        Ok(())
    }
}
```

### Step 2: Add Async Functions to storage/edits.rs

**File**: `src/storage/edits.rs`

```rust
/// Async version of save_edits_file.
pub async fn save_edits_file_async(
    project_dir: impl AsRef<Path>,
    edits: &EditsFileV1,
) -> Result<(), String> {
    let project_dir = project_dir.as_ref().to_path_buf();
    let edits = edits.clone();

    tokio::task::spawn_blocking(move || save_edits_file(&project_dir, &edits))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

/// Async version of load_edits_file.
pub async fn load_edits_file_async(
    project_dir: impl AsRef<Path>,
) -> Result<EditsFileV1, String> {
    let project_dir = project_dir.as_ref().to_path_buf();

    tokio::task::spawn_blocking(move || load_edits_file(&project_dir))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}
```

### Step 3: Update API Handlers to Use Async Methods

**File**: `src/api/projects.rs`

```rust
pub async fn list_projects(
    State(state): State<Arc<AppState>>,
) -> ApiResult<Vec<ProjectSummary>> {
    // Before: state.project_manager.list_projects()
    // After:
    let projects = state.project_manager.list_projects_async().await;

    Ok(Json(
        projects.into_iter().map(|p| ProjectSummary { ... }).collect()
    ))
}

pub async fn create_project(
    State(state): State<Arc<AppState>>,
    Json(payload): Json<CreateProjectRequest>,
) -> ApiResult<ProjectOpenResponse> {
    let mgr = &state.project_manager;
    let project_id = new_project_id();

    // Before: mgr.create_project_skeleton(...)
    // After:
    let mut project = mgr
        .create_project_skeleton_async(&payload.name, &project_id, &payload.dtm_path)
        .await
        .map_err(|e| ApiError::internal(e))?;

    // ... rest of handler ...

    // Before: mgr.write_project_with_cog(...)
    // After:
    mgr.write_project_with_cog_async(&mut project, "terrain.cog.tif".to_string(), cog_metadata.epsg.clone())
        .await
        .map_err(|e| ApiError::internal(e))?;

    // ... rest of handler ...
}

pub async fn open_project(...) -> ApiResult<ProjectOpenResponse> {
    // Before: mgr.find_project_by_id(...)
    // After:
    let project = mgr
        .find_project_by_id_async(&payload.project_id)
        .await
        .map_err(|e| ApiError::project_not_found(e))?;

    // Before: load_edits_file(...)
    // After:
    let edits = load_edits_file_async(&project_dir)
        .await
        .map_err(|e| ApiError::internal(e))?;

    // ... rest of handler ...
}

pub async fn update_project(...) -> ApiResult<UpdateProjectResponse> {
    // Before: mgr.find_project_by_id(...)
    // After:
    let mut project = mgr
        .find_project_by_id_async(&payload.project_id)
        .await
        .map_err(|e| ApiError::project_not_found(e))?;

    // ... mutations ...

    // Before: mgr.write_project(...)
    // After:
    mgr.write_project_async(&project)
        .await
        .map_err(|e| ApiError::internal(e))?;

    // ... rest of handler ...
}
```

### Step 4: Update api/edits.rs (Already Done in Subplan D)

The `persist_edits_async` helper created in Subplan D already uses `spawn_blocking`:

```rust
async fn persist_edits_async(project_dir: &Path, edits: &EditsFileV1) -> Result<(), String> {
    let dir = project_dir.to_path_buf();
    let edits = edits.clone();

    tokio::task::spawn_blocking(move || save_edits_file(&dir, &edits))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}
```

## Files Modified

| File                     | Changes                                              |
| ------------------------ | ---------------------------------------------------- |
| `src/project/manager.rs` | Add `*_async` variants of all public methods         |
| `src/storage/edits.rs`   | Add `save_edits_file_async`, `load_edits_file_async` |
| `src/api/projects.rs`    | Use async variants                                   |
| `src/api/edits.rs`       | (Already updated in Subplan D)                       |

## Verification

```bash
cd rust-backend
cargo build
cargo test

# Verify spawn_blocking is used
rg "spawn_blocking" src/

# Should show usage in manager.rs, edits.rs
```

## Why This Approach

### Alternative Considered: Full tokio::fs Migration

```rust
// What we're NOT doing:
async fn save_edits_file_tokio(path: &Path, edits: &EditsFileV1) -> Result<(), String> {
    let tmp_path = path.with_extension("geojson.tmp");
    let json = serde_json::to_string_pretty(edits)?;

    let mut file = tokio::fs::File::create(&tmp_path).await?;
    file.write_all(json.as_bytes()).await?;
    file.sync_all().await?;  // Must remember this!
    drop(file);

    tokio::fs::rename(&tmp_path, path).await?;
    Ok(())
}
```

Problems:

1. More verbose
2. Easy to forget `sync_all()`
3. `rename` after `sync_all` on file doesn't guarantee directory durability
4. Would need to audit every async file operation for correctness

### Why spawn_blocking is Better Here

1. **Preserves existing tested code**: Sync I/O logic unchanged
2. **Correct by default**: Existing fsync semantics preserved
3. **Minimal refactor**: Just wrap, don't rewrite
4. **Good enough performance**: File I/O is infrequent in this app

## Trade-offs

1. **Thread pool usage**: `spawn_blocking` uses tokio's blocking thread pool. Under heavy file I/O, this could exhaust threads.
   - Mitigation: This app does infrequent file I/O (project create/open, edit persistence). Not a concern.

2. **Clone overhead**: Must clone data to move into `spawn_blocking` closure.
   - Mitigation: Project/Edit data is small. Clone cost negligible vs I/O time.

3. **Not "truly async"**: Still blocking threads, just not the async runtime threads.
   - Trade-off: Acceptable for this workload. Purity isn't the goal, correctness and simplicity are.
