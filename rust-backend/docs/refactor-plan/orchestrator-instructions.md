# Orchestrator Instructions

## Overview

This document provides instructions for an orchestrator agent to execute the Rust backend refactor plan. The orchestrator spawns subagents serially, one subplan at a time.

## Execution Protocol

For each subplan A through F:

1. **Spawn subagent** with the subplan document as context
2. **Wait for completion**
3. **Verify success criteria**:
   ```bash
   cd rust-backend
   cargo build
   cargo test
   cargo clippy -- -D warnings
   ```
4. **If verification fails**: Spawn debugging subagent to fix issues
5. **If verification passes**: Proceed to next subplan
6. **Commit changes** after each successful subplan (optional, recommended)

## Subplan Execution Order

```
1. subplan-a-error-boundary.md
2. subplan-b-eliminate-unwrap.md
3. subplan-c-cog-consolidation.md
4. subplan-d-edit-store-concurrency.md
5. subplan-e-async-io.md
6. subplan-f-tile-hot-path.md
```

## Subagent Prompts

### Subplan A Prompt

```
Execute the Rust backend refactor Subplan A: Error Boundary + API Response Unification.

Context:
- Working directory: /Users/amber/Code/terrain-editor/rust-backend
- Read the full plan: docs/refactor-plan/subplan-a-error-boundary.md

Tasks:
1. Add thiserror = "1" to Cargo.toml
2. Create src/error.rs with the unified error types (ApiErrorKind, ApiError, etc.)
3. Update src/lib.rs to export the error module
4. Migrate src/api/edits.rs to use the new error types
5. Migrate src/api/projects.rs to use the new error types
6. Migrate src/api/dtm.rs to use the new error types
7. Run cargo build, cargo test, cargo clippy -- -D warnings

Report back:
- List of files modified
- Any issues encountered
- Final verification results
```

### Subplan B Prompt

```
Execute the Rust backend refactor Subplan B: Eliminate unwrap()/expect() in Production Code.

Context:
- Working directory: /Users/amber/Code/terrain-editor/rust-backend
- Subplan A is complete (unified error types available)
- Read the full plan: docs/refactor-plan/subplan-b-eliminate-unwrap.md

Tasks:
1. Replace .lock().unwrap() with proper error handling in api/edits.rs, api/projects.rs, tile_server/server.rs
2. Replace .to_str().unwrap() with fallible path handling in api/projects.rs, api/dtm.rs
3. Fix NaN sorting in api/edits.rs, editing/berm.rs
4. Fix collection access in editing/model.rs, editing/channel.rs, editing/geometry.rs
5. Add sessions_lock() helper to EditStore
6. Run cargo build, cargo test, cargo clippy -- -D warnings

Report back:
- Count of unwrap()/expect() replaced
- List of files modified
- Any issues encountered
- Final verification results
```

### Subplan C Prompt

```
Execute the Rust backend refactor Subplan C: COG Code Consolidation.

Context:
- Working directory: /Users/amber/Code/terrain-editor/rust-backend
- Subplans A and B are complete
- Read the full plan: docs/refactor-plan/subplan-c-cog-consolidation.md

Tasks:
1. Consolidate CogMetadata and CogConversionResult structs in src/processing/cog.rs
2. Consolidate metadata reading functions (use strict EPSG mode)
3. Consolidate conversion logic (multi-path strategy)
4. Update imports in src/api/dtm.rs, src/api/projects.rs
5. Update src/lib.rs to remove cog_pipeline module
6. Delete src/cog_pipeline.rs
7. Update src/processing/mod.rs to remove cog_pipeline module
8. Delete src/processing/cog_pipeline.rs
9. Run cargo build, cargo test, cargo clippy -- -D warnings

Report back:
- Files deleted
- Files modified
- Any issues encountered (especially with imports)
- Final verification results
```

### Subplan D Prompt

```
Execute the Rust backend refactor Subplan D: Edit Store Concurrency Redesign.

Context:
- Working directory: /Users/amber/Code/terrain-editor/rust-backend
- Subplans A, B, C are complete
- Read the full plan: docs/refactor-plan/subplan-d-edit-store-concurrency.md

Tasks:
1. Rewrite EditStore in src/editing/mod.rs to use Arc + tokio::sync::RwLock
2. Add helper methods: get_session(), set_session(), remove_session(), mutate_session()
3. Update src/tile_server/server.rs to use get_session() (no lock during edit application)
4. Update src/api/edits.rs to use mutate_session() and persist outside lock
5. Update src/api/projects.rs to use set_session()
6. Run cargo build, cargo test, cargo clippy -- -D warnings

Report back:
- New EditStore API surface
- List of files modified
- Any async/await issues encountered
- Final verification results
```

### Subplan E Prompt

```
Execute the Rust backend refactor Subplan E: Async I/O Strategy.

Context:
- Working directory: /Users/amber/Code/terrain-editor/rust-backend
- Subplans A, B, C, D are complete
- Read the full plan: docs/refactor-plan/subplan-e-async-io.md

Tasks:
1. Add async wrapper methods to ProjectManager in src/project/manager.rs
2. Add async functions to src/storage/edits.rs (save_edits_file_async, load_edits_file_async)
3. Update src/api/projects.rs to use async variants
4. Verify src/api/edits.rs uses async persistence (should be done in Subplan D)
5. Run cargo build, cargo test, cargo clippy -- -D warnings

Report back:
- New async methods added
- List of files modified
- Any spawn_blocking issues encountered
- Final verification results
```

### Subplan F Prompt

```
Execute the Rust backend refactor Subplan F: Tile Hot Path Optimization.

Context:
- Working directory: /Users/amber/Code/terrain-editor/rust-backend
- Subplans A, B, C, D, E are complete
- Read the full plan: docs/refactor-plan/subplan-f-tile-hot-path.md

Tasks:
1. Optimize decode_f32_tile in src/tile_server/server.rs (zero-copy validation + owned decode)
2. Optimize get_tile() with fast path for no edits
3. Optimize generate_edit_id() in src/editing/mod.rs (lookup table instead of write!)
4. Add #[must_use] attributes to Result-returning functions
5. Run cargo build, cargo test, cargo clippy -- -D warnings

Report back:
- Optimization changes made
- Expected allocation reduction
- List of files modified
- Final verification results
```

## Debugging Subagent Prompt

If verification fails after a subplan:

```
Debug and fix Rust backend refactor issues.

Context:
- Working directory: /Users/amber/Code/terrain-editor/rust-backend
- Just completed Subplan [X]
- Verification failed with:
  [PASTE ERROR OUTPUT]

Tasks:
1. Analyze the error
2. Identify root cause
3. Fix the issue
4. Re-run verification: cargo build, cargo test, cargo clippy -- -D warnings

Report back:
- Root cause analysis
- Fix applied
- Final verification results
```

## Commit Messages (Recommended)

After each successful subplan, commit with:

```
Subplan A: git commit -m "refactor(rust): unified error types across API modules"
Subplan B: git commit -m "refactor(rust): eliminate unwrap/expect in production code"
Subplan C: git commit -m "refactor(rust): consolidate COG modules into processing/cog.rs"
Subplan D: git commit -m "refactor(rust): Arc-based EditStore for lock-free tile serving"
Subplan E: git commit -m "refactor(rust): async I/O wrappers with spawn_blocking"
Subplan F: git commit -m "perf(rust): optimize tile hot path allocations"
```

## Estimated Total Time

| Subplan   | Estimated      | Notes                                         |
| --------- | -------------- | --------------------------------------------- |
| A         | 1-2 hours      | Mostly boilerplate, many call sites to update |
| B         | 1-2 hours      | Mechanical replacements                       |
| C         | 2-3 hours      | Complex merging, potential import conflicts   |
| D         | 2-3 hours      | Async conversion, lifetime considerations     |
| E         | 1 hour         | Simple wrappers                               |
| F         | 1-2 hours      | Performance tuning, testing                   |
| **Total** | **8-13 hours** |                                               |

## Success Criteria (Final)

After all subplans complete:

1. `cargo build` - No errors
2. `cargo test` - All tests pass
3. `cargo clippy -- -D warnings` - No warnings
4. `rg '\.unwrap\(\)' src/ --glob '!*test*' -l` - No production unwrap (ideally)
5. `rg 'cog_pipeline' src/` - No references to old module
6. Frontend E2E tests pass (if available)

## Rollback Strategy

If the refactor causes unforeseen issues:

1. Each subplan can be reverted independently (if committed separately)
2. Full rollback: `git revert` all refactor commits
3. The codebase should remain functional between subplans
