# Rust Backend Major Refactor Plan

## Overview

This refactor addresses critical technical debt in the Rust backend across 6 subplans executed serially. Each subplan produces a working, tested codebase.

**Execution Model**: Orchestrator spawns subagents serially, one subplan at a time.

## Goals

1. Eliminate panic-prone code (`unwrap()`, `expect()` in production paths)
2. Unify error handling across all API modules
3. Consolidate duplicate COG code into single canonical module
4. Fix blocking I/O in async handlers
5. Eliminate lock contention in tile hot path
6. Reduce allocations in tile rendering

## Subplan Dependency Graph

```
Subplan A: Error Boundary + API Unification
    ↓
Subplan B: Eliminate unwrap()/expect()
    ↓
Subplan C: COG Code Consolidation
    ↓
Subplan D: Edit Store Concurrency Redesign
    ↓
Subplan E: Async I/O Strategy
    ↓
Subplan F: Tile Hot Path Optimization
```

## Key Design Decisions

### Error Handling Strategy (Hybrid thiserror + anyhow)

- `thiserror` for public API error types (stable codes, HTTP status mapping)
- `anyhow` for internal error chaining (`.context()`)
- All API endpoints return same `ApiError` JSON shape

### I/O Strategy

- Keep synchronous fsync-based atomic writes (durability guarantee)
- Wrap in `spawn_blocking` to avoid blocking async runtime
- Do NOT migrate to `tokio::fs` (loses fsync semantics without extra work)

### Edit Store Concurrency

- Arc-based copy-on-write pattern for EditSession
- Tile requests clone Arc once, no locking during edit application
- Mutations replace Arc atomically, persist outside lock

### COG Consolidation

- Winner: `processing/cog.rs` (metadata + conversion orchestration)
- Delete: `cog_pipeline.rs` (root module) and `processing/cog_pipeline.rs`
- EPSG policy: Error when missing (strict mode), no silent defaults

## Success Criteria (Per Subplan)

1. `cargo build` succeeds
2. `cargo test` passes
3. `cargo clippy -- -D warnings` passes
4. No regressions in frontend (verified by E2E test if available)

## Estimated Effort

| Subplan   | Complexity | Estimated Time |
| --------- | ---------- | -------------- |
| A         | Medium     | 1-2 hours      |
| B         | Medium     | 1-2 hours      |
| C         | High       | 2-3 hours      |
| D         | High       | 2-3 hours      |
| E         | Low        | 1 hour         |
| F         | Medium     | 1-2 hours      |
| **Total** |            | **8-13 hours** |
