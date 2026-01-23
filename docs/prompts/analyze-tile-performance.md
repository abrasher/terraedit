# Prompt: Analyze Tile Rendering Performance

## Context

We have implemented a comprehensive benchmark suite for the Rust backend tile rendering pipeline. The benchmarks are located in `rust-backend/benches/tile_rendering.rs` and cover:

- **Baseline operations**: COG fetch/decode, f32 decode, edit application, encoding
- **Edit scaling**: How performance degrades with 1-500 edits (regions, berms, mixed)
- **Spatial filtering**: Benefit of filtering edits by tile bounds (ordered vs relevant)
- **Sequential tiles**: Simulating map panning (10-100 tiles)
- **Berm geometry complexity**: Sensitivity to polyline point counts
- **Function isolation**: Micro-benchmarks for hot paths
- **HTTP overhead**: API layer cost vs direct function calls
- **Concurrency**: Throughput under parallel load (1-16 threads)

## Task

Analyze the tile rendering pipeline for performance improvement opportunities. Focus on:

### 1. Hot Path Analysis

Review these critical files for optimization opportunities:

- `rust-backend/src/tile_server/server.rs` - Tile request handler (`get_tile`)
- `rust-backend/src/editing/tile_patch.rs` - Edit application (`apply_edits_to_tile`)
- `rust-backend/src/editing/berm.rs` - Berm rendering (likely expensive)
- `rust-backend/src/editing/geometry.rs` - Point-in-polygon, polyline projection

### 2. Specific Areas to Investigate

1. **Edit filtering**: Is `relevant_edits()` being used effectively? The disjoint benchmarks should show near-zero cost if filtering works.

2. **Berm rendering**: The berm matrix benchmarks test up to 100 berms x 100 points. Look for:
   - Redundant calculations per pixel
   - Opportunities for early-exit
   - Potential for SIMD or parallel iteration

3. **Region rendering**: Point-in-polygon is O(vertices) per pixel. Consider:
   - Bounding box pre-check
   - Rasterization instead of per-pixel testing

4. **Memory allocation**: Look for allocations inside hot loops that could be hoisted or pooled.

5. **Tile decoding/encoding**: The f32 decode/encode functions are simple but called for every pixel. Any vectorization opportunity?

6. **HTTP overhead**: Compare `http/` benchmarks to `function/` benchmarks to quantify serialization and routing costs.

### 3. Expected Benchmark Patterns

When running `cargo bench --bench tile_rendering`, expect:

- **baseline/fetch_decode**: ~5-10ms (COG I/O bound)
- **baseline/apply_edits_zero**: Should be <1ms (no-op)
- **scaling/intersecting**: Should grow linearly with edit count
- **scaling/disjoint/relevant**: Should be nearly constant (edits filtered out)
- **scaling/disjoint/ordered**: Will grow with count (no filtering benefit)
- **berm_matrix**: Exponential with points × berms
- **http/**: Should add ~1-5ms overhead vs direct calls

### 4. Deliverables

1. **Performance analysis report** identifying:
   - Top 3 bottlenecks based on code review
   - Specific line numbers where improvements are possible
   - Estimated impact (high/medium/low)

2. **Optimization proposals** for each bottleneck:
   - What to change
   - Expected improvement
   - Implementation complexity
   - Any tradeoffs

3. **Quick wins** - Low-effort changes that could help immediately

## Running Benchmarks

```bash
cd rust-backend

# Quick smoke test (one benchmark)
cargo bench --bench tile_rendering -- "baseline/fetch_decode" --noplot

# Specific group
cargo bench --bench tile_rendering -- "scaling/intersecting"

# Full suite (takes 10-20 minutes)
cargo bench --bench tile_rendering
```

## Reference Files

- Benchmark spec: `docs/specs/tile-performance-benchmarking.md`
- Benchmark implementation: `rust-backend/benches/tile_rendering.rs`
- Benchmark helpers: `rust-backend/benches/common/`
- Tile server: `rust-backend/src/tile_server/server.rs`
- Edit application: `rust-backend/src/editing/tile_patch.rs`
- Berm rendering: `rust-backend/src/editing/berm.rs`
- Geometry functions: `rust-backend/src/editing/geometry.rs`
