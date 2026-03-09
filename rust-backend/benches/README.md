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
tests/fixtures/projects/sample-project/tile.cog.tif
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

## Adding New Benchmarks

This section explains how to add new benchmarks to the suite.

### Quick Start: Adding a Simple Benchmark

1. **Add a new benchmark function** in `tile_rendering.rs`:

```rust
fn bench_my_feature(c: &mut Criterion) {
    let state = &*BENCH_STATE;  // Access shared state (COG, tile bounds, etc.)
    let mut group = c.benchmark_group("my_feature");

    // Your benchmark logic
    group.bench_function("operation_name", |b| {
        b.iter(|| {
            // Code to benchmark - use black_box() to prevent optimization
            let result = my_operation();
            black_box(result)
        })
    });

    group.finish();
}
```

2. **Register the function** in the `criterion_group!` macro at the bottom of the file:

```rust
criterion_group!(
    benches,
    bench_baseline,
    bench_scaling_intersecting,
    // ... existing benchmarks ...
    bench_my_feature,  // Add your new function here
);
```

3. **Run your benchmark**:

```bash
cargo bench --bench tile_rendering -- "my_feature/"
```

### Using Shared State

The `BENCH_STATE` lazy static provides pre-initialized resources:

```rust
let state = &*BENCH_STATE;

// Available fields:
state.tile_server          // BenchTileServerState - COG reader
state.canonical_tile       // (z, x, y) tuple for consistent testing
state.tile_bounds          // NativeBounds of the canonical tile
state.tile_width           // Tile width in pixels
state.tile_height          // Tile height in pixels

// Fetch a tile:
let bytes = state.fetch_canonical_tile();

// Get geotransform for coordinate conversion:
let gt = state.canonical_geotransform();

// Fetch any tile:
let bytes = state.tile_server.fetch_tile(z, x, y).unwrap();
```

### Generating Test Edits

Use the `edit_generator` module for deterministic edit creation:

```rust
use common::edit_generator::{
    generate_edits, EditPlacement, WorkloadProfile,
};

// Generate 50 region edits that intersect the tile
let edits = generate_edits(
    50,                              // count
    WorkloadProfile::Regions,        // Regions, Berms, or Mixed
    EditPlacement::Intersecting,     // Intersecting or Disjoint
    &state.tile_bounds,              // reference bounds
    Some(42),                        // seed for reproducibility
);

// Convert to reference slice for apply_edits
let edit_refs: Vec<_> = edits.iter().collect();
```

### Parameterized Benchmarks

Use `BenchmarkId` for benchmarks with varying parameters:

```rust
fn bench_parameterized(c: &mut Criterion) {
    let state = &*BENCH_STATE;
    let mut group = c.benchmark_group("parameterized");

    let sizes = [10, 100, 1000];

    for size in sizes {
        group.bench_with_input(
            BenchmarkId::new("operation", size),
            &size,
            |b, &size| {
                b.iter(|| {
                    let result = operation_with_size(size);
                    black_box(result)
                })
            },
        );
    }

    group.finish();
}
```

### HTTP Benchmarks

For benchmarks that need the HTTP server:

```rust
use common::server::{BenchHttpClient, BenchServer};

fn bench_http_feature(c: &mut Criterion) {
    let state = &*BENCH_STATE;
    let mut group = c.benchmark_group("http_feature");

    // Start server with edits loaded
    let edits = generate_edits(50, WorkloadProfile::Mixed,
                               EditPlacement::Intersecting,
                               &state.tile_bounds, Some(42));
    let server = BenchServer::start(&cog_fixture_path(), edits)
        .expect("Failed to start server");
    let client = BenchHttpClient::new();
    let base_url = server.base_url().to_string();

    let (z, x, y) = state.canonical_tile;

    group.bench_function("my_http_test", |b| {
        b.iter(|| {
            let bytes = client.get_tile(&base_url, z, x, y, "bench").unwrap();
            black_box(bytes)
        })
    });

    server.stop();  // Clean up
    group.finish();
}
```

### Throughput Benchmarks

Report throughput for batch operations:

```rust
group.throughput(Throughput::Elements(100));  // 100 items per iteration
group.bench_function("batch_operation", |b| {
    b.iter(|| {
        for _ in 0..100 {
            // process item
        }
    })
});
```

### Best Practices

1. **Use `black_box()`** to prevent the compiler from optimizing away results:

   ```rust
   let result = expensive_operation();
   black_box(result)  // Ensures result is "used"
   ```

2. **Keep setup outside the timed region**:

   ```rust
   // Setup (not timed)
   let data = prepare_data();

   b.iter(|| {
       // Only this is timed
       process(&data)
   })
   ```

3. **Use consistent seeds** for deterministic results:

   ```rust
   generate_edits(..., Some(42))  // Always produces same edits
   ```

4. **Group related benchmarks** with `benchmark_group`:

   ```rust
   let mut group = c.benchmark_group("feature_name");
   // All benchmarks in this group share the name prefix
   ```

5. **Verify correctness assertions** when testing filtering:

   ```rust
   use common::edit_generator::{assert_all_intersect, assert_none_intersect};

   assert_all_intersect(&edits, &state.tile_bounds);  // For intersecting tests
   assert_none_intersect(&edits, &state.tile_bounds); // For disjoint tests
   ```

### Example: Complete New Benchmark

Here's a complete example adding a benchmark for a hypothetical new feature:

```rust
// In tile_rendering.rs

fn bench_tile_caching(c: &mut Criterion) {
    let state = &*BENCH_STATE;
    let mut group = c.benchmark_group("tile_cache");

    let tile_bytes = state.fetch_canonical_tile();
    let expected_pixels = state.tile_width * state.tile_height;

    // Test cache miss (first access)
    group.bench_function("cold_access", |b| {
        b.iter(|| {
            let bytes = state.fetch_canonical_tile();
            let grid = decode_f32_tile(&bytes, expected_pixels).unwrap();
            black_box(grid)
        })
    });

    // Test cache hit simulation (repeated access)
    let cached_grid = decode_f32_tile(&tile_bytes, expected_pixels).unwrap();
    group.bench_function("warm_access", |b| {
        b.iter(|| {
            let grid = cached_grid.clone();
            black_box(grid)
        })
    });

    // Parameterized: different cache sizes
    for cache_size in [10, 100, 1000] {
        group.bench_with_input(
            BenchmarkId::new("eviction_pressure", cache_size),
            &cache_size,
            |b, &size| {
                b.iter(|| {
                    // Simulate cache with given size
                    simulate_cache_operations(size)
                })
            },
        );
    }

    group.finish();
}

// Don't forget to add to criterion_group!
criterion_group!(
    benches,
    // ... existing ...
    bench_tile_caching,
);
```

## Reference

See the full specification: `docs/specs/tile-performance-benchmarking.md`
