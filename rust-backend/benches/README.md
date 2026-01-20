# Tile Rendering Benchmarks

This directory contains performance benchmarks for the rust-backend tile rendering pipeline.

## Purpose

- Track tile rendering performance over time (improvements/regressions)
- Measure function-level costs (COG tile extraction, decode, edit apply, encode)
- Measure end-to-end HTTP overhead
- Use real fixture data from the repo

## Prerequisites

The benchmarks require the COG fixture file at:

```
test-fixtures/sample-project/tile.cog.tif
```

If this file doesn't exist, the benchmarks will fail with a clear error message.

## Running Benchmarks

### Full Suite

```bash
cd rust-backend
cargo bench --bench tile_rendering
```

### Specific Groups

Run benchmarks matching a regex pattern:

```bash
# Only baseline benchmarks
cargo bench --bench tile_rendering -- "baseline/"

# Only scaling benchmarks
cargo bench --bench tile_rendering -- "scaling/"

# Only HTTP overhead benchmarks
cargo bench --bench tile_rendering -- "http/"

# Only function isolation micro-benchmarks
cargo bench --bench tile_rendering -- "function/"
```

### Save Baseline for Comparison

```bash
# Save current results as a baseline
cargo bench --bench tile_rendering -- --save-baseline before

# Make changes, then compare against baseline
cargo bench --bench tile_rendering -- --baseline before
```

## Benchmark Groups

### Group A: Baseline / Decomposition (`baseline/`)

Separates the costs of individual pipeline stages with no edits:

- `fetch_decode` - Fetch tile from COG + decompress
- `f32_decode_only` - Decode bytes to f32 grid
- `apply_edits_zero` - Apply empty edit list
- `encode_only` - Encode f32 grid to bytes
- `full_pipeline_zero` - Complete pipeline

### Group B: Edit-count Scaling - Intersecting (`scaling/intersecting/`)

Measures how tile time scales with edit count (edits that overlap the tile):

- Counts: 1, 5, 10, 25, 100, 500
- Profiles: regions, berms, mixed

### Group C: Spatial Filtering - Disjoint (`scaling/disjoint/`)

Measures the benefit of filtering edits by tile bounds:

- Same counts and profiles as Group B
- Compares `ordered` (no filtering) vs `relevant` (filtered)

### Group D: Retriever Comparison (`retriever/`)

Focused comparison of ordered vs relevant edit retrieval:

- 100 intersecting edits
- 100 disjoint edits

### Group E: Sequential Tiles (`sequential/`)

Simulates panning/viewport movement:

- Tile counts: 10, 100
- Edit counts: 0, 50, 200
- All workload profiles

### Group F: Berm Geometry Matrix (`berm_matrix/`)

Quantifies sensitivity to berm polyline complexity:

- Berm counts: 1, 5, 10, 25, 100
- Points per berm: 5, 20, 50, 100, 500, 1000
- CAP = 10,000 (combinations where `berm_count * (points - 1) > 10000` are skipped)

### Group G: Function Isolation (`function/`)

Micro-benchmarks for hot inner loops:

- `apply_edits_to_tile` with various profiles and counts
- `point_in_polygon` with varying vertex counts (4, 20, 100)
- `project_point_onto_polyline` with varying segment counts (2, 10, 50)
- `bounds_intersects` intersection test

### Group H: HTTP Overhead (`http/`)

Quantifies overhead of going through the HTTP API:

- Single tile with no edits
- Single tile with 50 edits (regions, berms, mixed)

### Group I: Concurrency (`concurrent/`)

Detects mutex contention and measures throughput:

- Thread counts: 1, 4, 8, 16
- Each thread requests 10 tiles
- With and without edits

### Group J: Caching Placeholders (`cache/`)

Baseline for future cache implementation:

- Repeated requests for the same tile
- With and without edits

## Output

### Criterion HTML Report

After running benchmarks, open the HTML report:

```
rust-backend/target/criterion/report/index.html
```

### Run Metadata

Each benchmark run writes metadata to:

```
rust-backend/benches/results/{timestamp}_{git_sha}.json
```

Metadata includes:

- Git commit SHA and dirty flag
- Timestamp
- Host information (OS, CPU cores)
- Fixture paths
- Berm matrix CAP value

The results directory is git-ignored (only `.gitkeep` is tracked).

## Berm Matrix CAP

To prevent excessive benchmark runtime, berm geometry matrix combinations are capped:

- CAP = 10,000
- Only run if `berm_count * (points - 1) <= CAP`
- Skipped combinations are logged to stdout

Examples:

- `100 berms x 100 points` = 100 \* 99 = 9,900 (runs)
- `100 berms x 500 points` = 100 \* 499 = 49,900 (skipped)

## Reference

See the full specification: `docs/specs/tile-performance-benchmarking.md`
