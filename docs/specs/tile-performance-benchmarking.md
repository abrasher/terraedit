# Tile Performance Benchmarking (rust-backend)

Last updated: 2026-01-20

## Goals

- Track tile rendering performance over time (improvements/regressions) as optimizations land.
- Measure both:
  - Function-level costs (COG tile extraction, decode, edit apply, encode)
  - End-to-end HTTP overhead (Axum handler + loopback request/response)
- Use real fixture data from the repo (no synthetic rasters).
- Be manual-run only (not executed automatically during `cargo test`).

## Non-goals

- Frontend performance.
- Production telemetry.
- Micro-optimizing unrelated subsystems.

## Scope

Benchmarks cover the Rust backend tile request path implemented in:

- `rust-backend/src/tile_server/server.rs` (`get_tile`, decode helpers)
- `rust-backend/src/editing/tile_patch.rs` (`apply_edits_to_tile`)
- `rust-backend/src/editing/mod.rs` (`ordered_compiled_edits`, `relevant_edits`)

## Data and Fixtures

### Raster fixture

Benchmarks MUST use the repository fixture raster:

- Source GeoTIFF: `tests/fixtures/projects/sample-project/tile.tif`
- COG used for tile serving: `tests/fixtures/projects/sample-project/tile.cog.tif`

Notes:

- The tile server reads tiles from the COG. The benchmark suite treats `tile.tif` as the canonical source fixture and uses `tile.cog.tif` as the actual input artifact.
- Benchmarks fail fast if `tile.cog.tif` is missing.

### Edit fixture inputs

Edits are generated deterministically for reproducibility.

We support 3 workload profiles:

- Regions-only
- Berms-only
- Mixed (fixed ratio)

Mixed ratio:

- Fixed constant (e.g. 70% regions / 30% berms)
- Hard-coded (do not randomize per run)

### Tile selection

Pick one canonical tile for most measurements and use it consistently across runs.

- The benchmark harness chooses a stable (z, x, y) that is in-bounds for the fixture.
- Sequential tile tests use a deterministic list of tiles around the canonical tile.

## Benchmark Harness

### Location

- `rust-backend/benches/tile_rendering.rs`
- Shared helpers under `rust-backend/benches/common/`

### Framework

- Use Criterion (`criterion = 0.5`) for statistical measurement and reporting.
- Benchmarks are not run by default; they are run via `cargo bench`.

### Output

Criterion:

- HTML report under `rust-backend/target/criterion/`.

Custom run metadata JSON:

- Write one file per benchmark run under `rust-backend/benches/results/`.
- Filename format: `{utc_timestamp}_{git_short_sha}.json`
- The `results/` directory is git-ignored.

Metadata MUST include:

- UTC timestamp
- Git commit SHA, short SHA
- Dirty flag (working tree modified or not)
- Branch name (best-effort)
- Hostname
- OS, CPU core count (best-effort), Rust version
- Fixture paths used
- Canonical tile z/x/y
- Berm matrix CAP value

## Measurement Modes

### Warm vs first-hit

IO-heavy components are sensitive to OS page cache.

For benchmarks that include tile reads, report both:

- First-hit time: first invocation on a fresh harness process
- Steady-state time: after a warm-up loop (N repeats) inside the harness

The harness MUST ensure setup (opening readers, building sessions) is not included in the timed region unless explicitly benchmarking it.

## Benchmarks

### Terminology

- Intersecting edits: edits whose `native_bounds` intersects the tile bounds.
- Disjoint edits: edits whose `native_bounds` does not intersect the tile bounds.

The harness MUST compute the tile `NativeBounds` from the per-tile geotransform and dimensions.

Correctness guards:

- For intersecting scenarios: assert that the generated edit set intersects the tile bounds (at least one, or all depending on scenario intent).
- For disjoint scenarios: assert that zero edits intersect tile bounds.

### Group A: Baseline / decomposition (no edits)

Purpose: separate the costs of tile IO+decode, f32 decode, apply, and encode.

Benchmarks:

- `baseline/fetch_decode`:
  - Fetch tile from COG + decompress to bytes.
- `baseline/f32_decode_only`:
  - `decode_f32_tile(bytes)` only.
- `baseline/apply_edits_zero`:
  - `apply_edits_to_tile(grid, edits=[])` only.
- `baseline/encode_only`:
  - `encode_f32_tile(grid)` only.
- `baseline/full_pipeline_zero`:
  - Fetch + decode + f32 decode + apply(0) + encode.

### Group B: Edit-count scaling (intersecting)

Purpose: understand how tile time scales with number of edits affecting the tile.

Edit counts:

- 1, 5, 10, 25, 100, 500

Profiles:

- regions
- berms
- mixed

Benchmark naming:

- `scaling/intersecting/{profile}/{count}`

Geometry defaults:

- Regions: simple polygons (e.g. squares) unless overridden by the complexity benchmarks.
- Berms: typical berm polyline with a small fixed number of points (e.g. 20) unless overridden by the berm matrix.

### Group C: Spatial filtering (disjoint)

Purpose: measure the benefit of filtering edits by tile bounds.

Edit counts:

- 1, 5, 10, 25, 100, 500

Profiles:

- regions
- berms
- mixed

This group runs each scenario twice:

- `.../ordered`:
  - Apply as-if `ordered_compiled_edits()` were used (no filtering).
- `.../relevant`:
  - Apply after filtering (as-if `relevant_edits(tile_bounds)` were used).

Benchmark naming:

- `scaling/disjoint/{profile}/{count}/ordered`
- `scaling/disjoint/{profile}/{count}/relevant`

### Group D: Retriever comparison (focused)

Purpose: quick apples-to-apples comparison of `ordered_compiled_edits` vs `relevant_edits` on representative sizes.

Representative scenarios:

- 100 intersecting edits
- 100 disjoint edits

Benchmark naming:

- `retriever/intersecting/100/ordered`
- `retriever/intersecting/100/relevant`
- `retriever/disjoint/100/ordered`
- `retriever/disjoint/100/relevant`

Note: This overlaps with Group C but is kept as a dedicated "headline" comparison.

### Group E: Sequential tiles

Purpose: simulate panning/viewport movement (tiles in a row).

Tile counts:

- 10 tiles
- 100 tiles

Representative edit counts:

- 0
- 50
- 200

Profiles:

- regions
- berms
- mixed

Benchmark naming:

- `sequential/{profile}/10_tiles/{edit_count}`
- `sequential/{profile}/100_tiles/{edit_count}`

### Group F: Berm geometry matrix

Purpose: quantify sensitivity to berm polyline complexity (points/segments) and berm count.

Axes:

- Berm count: 1, 5, 10, 25, 100
- Berm points (LineString coordinates count): 5, 20, 50, 100, 500, 1000

CAP (to bound runtime):

- Only run combinations where `berm_count * (points - 1) <= 10000`.
- Skipped combinations are not errors; the harness should log/record which were skipped.

Placements:

- intersecting
- disjoint

Benchmark naming:

- `berm_matrix/intersecting/{berm_count}x{points}`
- `berm_matrix/disjoint/{berm_count}x{points}`

### Group G: Function isolation micro-benchmarks

Purpose: isolate hot inner loops and geometry math independent of IO.

Benchmarks:

- `function/apply_edits_to_tile/{profile}/{count}`:
  - Direct call to `apply_edits_to_tile` with pre-built grid and edits.
  - Representative counts: 10, 50, 100.
- `function/point_in_polygon/{vertex_count}`:
  - Single point test against polygon with varying vertex counts: 4, 20, 100.
- `function/project_point_onto_polyline/{segment_count}`:
  - Single point projection onto polyline with varying segment counts: 2, 10, 50.
- `function/bounds_intersects`:
  - `NativeBounds::intersects` with representative bounds.

Notes:

- Keep inputs deterministic and representative (not random).
- These micro-benches should not allocate in the timed region.
- For `apply_edits_to_tile`, the grid is pre-allocated and reset between iterations.

### Group H: HTTP overhead (subset)

Purpose: quantify overhead of going through the HTTP API vs direct function calls.

Scenarios:

- single tile, no edits
- single tile, 50 edits (regions / berms / mixed)

Benchmark naming:

- `http/single_tile/no_edits`
- `http/single_tile/{profile}/50_edits`

Requirements:

- Build server/router outside the timed region.
- Reuse a single HTTP client instance.
- Prefer loopback HTTP on localhost; optionally add an Axum router `.oneshot` path to separate network stack overhead from routing.

### Group I: Concurrency / throughput

Purpose: detect mutex contention and quantify throughput under parallel requests.

This group measures fixed workloads using wall-clock time and reports throughput (tiles/sec).

Threads:

- 1, 4, 8, 16

Workload:

- Each thread requests 10 tiles (deterministic tile list), then joins.

Scenarios:

- 0 edits
- 50 edits (regions / berms / mixed)

Benchmark naming:

- `concurrent/{threads}t/no_edits`
- `concurrent/{threads}t/{profile}/50_edits`

## Running

From `rust-backend/`:

```bash
cargo bench --bench tile_rendering
```

Useful options:

- Run a subset by regex:

```bash
cargo bench --bench tile_rendering -- "scaling/intersecting"
```

- Save a baseline:

```bash
cargo bench --bench tile_rendering -- --save-baseline before
```

- Compare against a baseline:

```bash
cargo bench --bench tile_rendering -- --baseline before
```

## Acceptance Criteria

- The suite runs entirely within `rust-backend`.
- Uses the fixture raster (no synthetic raster generation).
- Records commit SHA + timestamp per run in a machine-readable artifact.
- Provides the requested sets:
  - A: Baseline / decomposition (no edits)
  - B: Edit-count scaling (intersecting, 1/5/10/25/100/500 edits)
  - C: Spatial filtering (disjoint edits, ordered vs relevant comparison)
  - D: Retriever comparison (focused 100-edit comparison)
  - E: Sequential tiles (10/100 tiles)
  - F: Berm geometry matrix with CAP=10000
  - G: Function isolation micro-benchmarks
  - H: HTTP overhead
  - I: Concurrency / throughput
  - J: Caching placeholders (for future cache implementation)
- Includes correctness guards (assert intersecting/disjoint placement).

### Group J: Caching placeholders

Purpose: establish baseline for future tile cache implementation.

As of this spec, the backend has no tile cache. These benchmarks measure steady-state behavior and will show cache hit improvements once caching is implemented.

Benchmarks:

- `cache/repeat_same_tile/no_edits`:
  - Request the same tile N times (e.g. 100 iterations).
- `cache/repeat_same_tile/{profile}/50_edits`:
  - Same tile repeated with 50 edits loaded.

Notes:

- Currently measures "no cache" baseline.
- After cache implementation, compare against this baseline to quantify hit rate improvements.
