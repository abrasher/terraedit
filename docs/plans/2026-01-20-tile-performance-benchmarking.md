# Plan: Tile Performance Benchmarking Implementation

## Goal

Implement the benchmark suite defined in `docs/specs/tile-performance-benchmarking.md` to track tile rendering performance in the Rust backend.

## Non-Goals

- Frontend performance testing
- Automated CI execution (manual-run only)
- Production telemetry integration

## References

- Spec: `docs/specs/tile-performance-benchmarking.md`
- Tile server: `rust-backend/src/tile_server/server.rs`
- Edit application: `rust-backend/src/editing/tile_patch.rs`
- Edit session: `rust-backend/src/editing/mod.rs`

---

## Implementation Checklist

### Step 1: Cargo.toml and project structure

**Files:**

- `rust-backend/Cargo.toml`
- `rust-backend/.gitignore`
- `rust-backend/benches/results/.gitkeep`

**Checklist:**

- [ ] Add `criterion` dev-dependency with `html_reports` feature
- [ ] Add `reqwest` dev-dependency with `blocking` feature (for HTTP benchmarks)
- [ ] Add `[[bench]]` target for `tile_rendering` with `harness = false`
- [ ] Add `benches/results/` to `.gitignore`
- [ ] Create `benches/results/.gitkeep` placeholder

**Acceptance:**

- `cargo bench --bench tile_rendering` compiles (even if no benchmarks yet)

---

### Step 2: Common module structure

**Files:**

- `rust-backend/benches/common/mod.rs`

**Checklist:**

- [ ] Create `benches/common/mod.rs` with submodule declarations:
  - `pub mod fixtures;`
  - `pub mod edit_generator;`
  - `pub mod metadata;`
  - `pub mod server;`

**Acceptance:**

- Module compiles and is importable from `tile_rendering.rs`

---

### Step 3: Fixtures module

**Files:**

- `rust-backend/benches/common/fixtures.rs`

**Checklist:**

- [ ] Add `repo_root()` helper returning project root `PathBuf`
- [ ] Add `cog_fixture_path()` returning `tests/fixtures/projects/sample-project/tile.cog.tif`
- [ ] Add `assert_cog_exists()` that panics with clear message if COG missing
- [ ] Add `BenchTileServerState` struct wrapping async-tiff reader setup
- [ ] Add `BenchTileServerState::open(cog_path)` async constructor
- [ ] Add `BenchTileServerState::fetch_tile(z, x, y)` returning raw bytes
- [ ] Add `BenchTileServerState::canonical_tile()` returning a stable (z, x, y) tuple
- [ ] Add `BenchTileServerState::tile_bounds(z, x, y)` returning `NativeBounds`
- [ ] Add `BenchEditSession` wrapper that holds `EditSession` + convenience methods
- [ ] Add `decode_f32_tile()` and `encode_f32_tile()` wrappers (re-export or copy from server.rs)

**Acceptance:**

- Can open COG fixture, fetch a tile, decode to f32 grid
- `tile_bounds()` returns correct `NativeBounds` for the canonical tile

---

### Step 4: Edit generator module

**Files:**

- `rust-backend/benches/common/edit_generator.rs`

**Checklist:**

- [ ] Define `WorkloadProfile` enum: `Regions`, `Berms`, `Mixed`
- [ ] Define `EditPlacement` enum: `Intersecting`, `Disjoint`
- [ ] Add `MIXED_RATIO` constant (e.g. 70% regions, 30% berms)
- [ ] Add `generate_edits(count, profile, placement, tile_bounds, seed)` returning `Vec<CompiledEdit>`
- [ ] Implement `generate_region_edit(id, bounds, placement)` creating square polygon
- [ ] Implement `generate_berm_edit(id, bounds, placement, num_points)` creating polyline
- [ ] Add `generate_berm_matrix_edits(berm_count, points, placement, tile_bounds)` for Group F
- [ ] Add `BERM_MATRIX_CAP` constant = 10000
- [ ] Add `berm_matrix_should_run(berm_count, points)` predicate checking CAP
- [ ] Add correctness assertion helpers:
  - `assert_all_intersect(edits, bounds)`
  - `assert_none_intersect(edits, bounds)`
- [ ] Use deterministic seed for reproducibility (fixed constant, not random)

**Acceptance:**

- `generate_edits(100, Mixed, Intersecting, bounds, seed)` returns 100 edits, all intersecting bounds
- `generate_edits(100, Mixed, Disjoint, bounds, seed)` returns 100 edits, none intersecting bounds
- Same seed + params always produces identical edits

---

### Step 5: Metadata module

**Files:**

- `rust-backend/benches/common/metadata.rs`

**Checklist:**

- [ ] Define `BenchmarkMetadata` struct with fields:
  - `run_id: String`
  - `timestamp: String` (ISO 8601 UTC)
  - `git_commit: String`
  - `git_short: String`
  - `git_dirty: bool`
  - `git_branch: Option<String>`
  - `hostname: String`
  - `os: String`
  - `cpu_cores: usize`
  - `rust_version: String`
  - `cog_path: String`
  - `canonical_tile: (u32, u32, u32)`
  - `berm_matrix_cap: u32`
- [ ] Add `BenchmarkMetadata::collect()` that gathers all fields
- [ ] Add `BenchmarkMetadata::write_to_file(results_dir)` that writes JSON
- [ ] Use `std::process::Command` to get git info (`git rev-parse HEAD`, `git status --porcelain`, `git branch --show-current`)
- [ ] Use `std::env::consts` for OS, `num_cpus` crate or fallback for CPU cores

**Acceptance:**

- `BenchmarkMetadata::collect()` returns populated struct
- JSON file written to `benches/results/{timestamp}_{short_sha}.json`

---

### Step 6: Server module (for HTTP benchmarks)

**Files:**

- `rust-backend/benches/common/server.rs`

**Checklist:**

- [ ] Add `BenchServer` struct that can start an in-process Axum server
- [ ] Add `BenchServer::start(cog_path, edit_session)` returning `(BenchServer, base_url)`
- [ ] Add `BenchServer::stop()` for cleanup
- [ ] Add `BenchHttpClient` wrapping `reqwest::blocking::Client` with connection reuse
- [ ] Add `BenchHttpClient::get_tile(base_url, z, x, y, project_id)` returning bytes

**Acceptance:**

- Can start server, request tile via HTTP, stop server
- Server setup/teardown is outside timed region in benchmarks

---

### Step 7: Main benchmark file - scaffolding

**Files:**

- `rust-backend/benches/tile_rendering.rs`

**Checklist:**

- [ ] Add `mod common;` import
- [ ] Add Criterion setup with `criterion_group!` and `criterion_main!`
- [ ] Add `setup_once()` function that:
  - Asserts COG exists
  - Opens tile server state (blocking on async)
  - Collects and writes metadata JSON
  - Returns shared state for benchmarks
- [ ] Use `LazyLock` or similar for one-time setup across all benchmark groups

**Acceptance:**

- `cargo bench --bench tile_rendering` runs, writes metadata JSON, even with empty benchmark groups

---

### Step 8: Group A - Baseline benchmarks

**Files:**

- `rust-backend/benches/tile_rendering.rs`

**Checklist:**

- [ ] Add `bench_baseline` function registered in criterion group
- [ ] Implement `baseline/fetch_decode`: fetch tile + decompress
- [ ] Implement `baseline/f32_decode_only`: decode bytes to f32 grid
- [ ] Implement `baseline/apply_edits_zero`: apply empty edit list
- [ ] Implement `baseline/encode_only`: encode f32 grid to bytes
- [ ] Implement `baseline/full_pipeline_zero`: complete pipeline with no edits

**Acceptance:**

- All 5 baseline benchmarks run and produce timing data
- Criterion HTML report shows baseline group

---

### Step 9: Group B - Edit-count scaling (intersecting)

**Files:**

- `rust-backend/benches/tile_rendering.rs`

**Checklist:**

- [ ] Add `bench_scaling_intersecting` function
- [ ] Loop over counts: `[1, 5, 10, 25, 100, 500]`
- [ ] Loop over profiles: `[Regions, Berms, Mixed]`
- [ ] For each (count, profile):
  - Generate edits with `Intersecting` placement
  - Assert all intersect tile bounds
  - Benchmark `apply_edits_to_tile` with generated edits
- [ ] Use `BenchmarkGroup` with `BenchmarkId::new(profile, count)` for naming

**Acceptance:**

- 18 benchmarks (6 counts x 3 profiles) run successfully
- Criterion report shows scaling curves per profile

---

### Step 10: Group C - Spatial filtering (disjoint)

**Files:**

- `rust-backend/benches/tile_rendering.rs`

**Checklist:**

- [ ] Add `bench_scaling_disjoint` function
- [ ] Same counts and profiles as Group B
- [ ] Generate edits with `Disjoint` placement
- [ ] Assert none intersect tile bounds
- [ ] For each scenario, run two variants:
  - `ordered`: pass all edits to `apply_edits_to_tile` (simulates no filtering)
  - `relevant`: filter edits first via `NativeBounds::intersects`, then apply (should be empty)
- [ ] Use nested `BenchmarkGroup` or compound `BenchmarkId`

**Acceptance:**

- 36 benchmarks (6 counts x 3 profiles x 2 variants)
- `relevant` variant should be near-zero cost (empty edit list after filter)

---

### Step 11: Group D - Retriever comparison

**Files:**

- `rust-backend/benches/tile_rendering.rs`

**Checklist:**

- [ ] Add `bench_retriever_comparison` function
- [ ] Fixed count = 100
- [ ] Scenarios: (intersecting, ordered), (intersecting, relevant), (disjoint, ordered), (disjoint, relevant)
- [ ] Use Mixed profile for representative workload

**Acceptance:**

- 4 benchmarks providing headline comparison numbers
- Clear demonstration of `relevant_edits` benefit on disjoint case

---

### Step 12: Group E - Sequential tiles

**Files:**

- `rust-backend/benches/tile_rendering.rs`

**Checklist:**

- [ ] Add `bench_sequential_tiles` function
- [ ] Define deterministic tile list (e.g. 100 tiles in a grid pattern)
- [ ] Tile counts: `[10, 100]`
- [ ] Edit counts: `[0, 50, 200]`
- [ ] Profiles: `[Regions, Berms, Mixed]`
- [ ] For each combination, benchmark fetching and rendering N tiles in sequence
- [ ] Use `iter_custom` or `iter_batched` to measure total time for N tiles

**Acceptance:**

- 18 benchmarks (2 tile counts x 3 edit counts x 3 profiles)
- Measures realistic "pan across map" workload

---

### Step 13: Group F - Berm geometry matrix

**Files:**

- `rust-backend/benches/tile_rendering.rs`

**Checklist:**

- [ ] Add `bench_berm_matrix` function
- [ ] Berm counts: `[1, 5, 10, 25, 100]`
- [ ] Points: `[5, 20, 50, 100, 500, 1000]`
- [ ] For each (berm_count, points):
  - Check `berm_matrix_should_run(berm_count, points)` (CAP = 10000)
  - If should run:
    - Generate berms with specified point count
    - Run intersecting and disjoint variants
  - If skipped: log which combo was skipped
- [ ] Use `BenchmarkId::new(format!("{}x{}", berm_count, points), placement)`

**Acceptance:**

- Sparse matrix runs (combos under CAP)
- Expensive combos (e.g. 100x500, 100x1000) are skipped
- Skipped combos logged to stdout

---

### Step 14: Group G - Function isolation

**Files:**

- `rust-backend/benches/tile_rendering.rs`

**Checklist:**

- [ ] Add `bench_function_isolation` function
- [ ] `function/apply_edits_to_tile/{profile}/{count}`:
  - Pre-allocate grid, reset between iterations
  - Counts: 10, 50, 100
  - Profiles: Regions, Berms, Mixed
- [ ] `function/point_in_polygon/{vertex_count}`:
  - Vertex counts: 4, 20, 100
  - Benchmark single point test
- [ ] `function/project_point_onto_polyline/{segment_count}`:
  - Segment counts: 2, 10, 50
  - Benchmark single point projection
- [ ] `function/bounds_intersects`:
  - Benchmark `NativeBounds::intersects` with representative inputs

**Acceptance:**

- Micro-benchmarks isolate individual function costs
- No IO or allocation in timed region (except what's being measured)

---

### Step 15: Group H - HTTP overhead

**Files:**

- `rust-backend/benches/tile_rendering.rs`

**Checklist:**

- [ ] Add `bench_http_overhead` function
- [ ] Start `BenchServer` once for the group (outside timed region)
- [ ] Benchmarks:
  - `http/single_tile/no_edits`
  - `http/single_tile/regions/50_edits`
  - `http/single_tile/berms/50_edits`
  - `http/single_tile/mixed/50_edits`
- [ ] Reuse HTTP client across iterations
- [ ] Stop server after group completes

**Acceptance:**

- HTTP benchmarks show overhead vs direct function calls
- Server lifecycle managed correctly

---

### Step 16: Group I - Concurrency

**Files:**

- `rust-backend/benches/tile_rendering.rs`

**Checklist:**

- [ ] Add `bench_concurrency` function
- [ ] Thread counts: `[1, 4, 8, 16]`
- [ ] Each thread requests 10 tiles
- [ ] Edit scenarios: 0 edits, 50 edits (mixed profile)
- [ ] Use `iter_custom` to:
  - Spawn N threads
  - Each thread fetches 10 tiles via HTTP
  - Measure wall-clock time until all threads complete
  - Report throughput (tiles/sec) in addition to latency
- [ ] Use `std::thread` or `rayon` for parallelism

**Acceptance:**

- Concurrency benchmarks detect mutex contention
- Throughput numbers reported alongside latency

---

### Step 17: Group J - Caching placeholders

**Files:**

- `rust-backend/benches/tile_rendering.rs`

**Checklist:**

- [ ] Add `bench_cache_placeholders` function
- [ ] `cache/repeat_same_tile/no_edits`:
  - Request same tile 100 times in sequence
  - Measures steady-state (no cache currently)
- [ ] `cache/repeat_same_tile/mixed/50_edits`:
  - Same with edits loaded
- [ ] Document that these establish baseline for future cache implementation

**Acceptance:**

- Placeholder benchmarks run and provide "no cache" baseline
- Ready for comparison once caching is added

---

### Step 18: Documentation and README

**Files:**

- `rust-backend/benches/README.md`

**Checklist:**

- [ ] Document purpose of benchmark suite
- [ ] List all benchmark groups with brief descriptions
- [ ] Document how to run:
  - Full suite: `cargo bench --bench tile_rendering`
  - Specific group: `cargo bench -- "scaling/"`
  - Save baseline: `cargo bench -- --save-baseline name`
  - Compare: `cargo bench -- --baseline name`
- [ ] Document output locations:
  - Criterion HTML: `target/criterion/`
  - Metadata JSON: `benches/results/`
- [ ] Document the berm matrix CAP and which combos are skipped
- [ ] Reference the spec document

**Acceptance:**

- README provides clear instructions for running and interpreting benchmarks

---

## Verification

After implementation:

1. Run full suite: `cargo bench --bench tile_rendering`
2. Verify all groups execute without error
3. Verify metadata JSON written to `benches/results/`
4. Verify Criterion HTML report generated
5. Verify skipped berm matrix combos are logged
6. Verify correctness assertions pass (intersecting/disjoint placement)

## Estimated Effort

- Steps 1-2: ~30 min (scaffolding)
- Steps 3-6: ~2 hours (common modules)
- Steps 7-17: ~3-4 hours (benchmark implementations)
- Step 18: ~30 min (documentation)

Total: ~6-7 hours
