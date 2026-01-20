//! Tile rendering benchmarks for the rust-backend.
//!
//! Run with: `cargo bench --bench tile_rendering`
//!
//! See docs/specs/tile-performance-benchmarking.md for the full specification.

mod common;

use common::edit_generator::{
    assert_all_intersect, assert_none_intersect, berm_matrix_should_run, generate_berm_matrix_edits,
    generate_edits, EditPlacement, WorkloadProfile, BERM_MATRIX_CAP,
};
use common::fixtures::{
    apply_edits, assert_cog_exists, cog_fixture_path, decode_f32_tile, encode_f32_tile,
    BenchTileServerState,
};
use common::metadata::BenchmarkMetadata;
use common::server::{BenchHttpClient, BenchServer};

use criterion::{
    black_box, criterion_group, criterion_main, BenchmarkId, Criterion, Throughput,
};
use rust_backend::editing::coords::NativeBounds;
use rust_backend::editing::geometry::{point_in_polygon, project_point_onto_polyline};
use std::path::PathBuf;
use std::sync::LazyLock;

// =============================================================================
// Shared Setup
// =============================================================================

/// Shared state initialized once across all benchmarks.
struct BenchState {
    tile_server: BenchTileServerState,
    canonical_tile: (usize, u32, u32),
    tile_bounds: NativeBounds,
    tile_width: usize,
    tile_height: usize,
}

impl BenchState {
    fn setup() -> Self {
        assert_cog_exists();

        let cog_path = cog_fixture_path();
        let tile_server =
            BenchTileServerState::open(&cog_path).expect("Failed to open COG fixture");

        let canonical_tile = tile_server.canonical_tile();
        let tile_bounds = tile_server
            .tile_bounds(canonical_tile.0, canonical_tile.1, canonical_tile.2)
            .expect("Failed to get tile bounds");

        let info = &tile_server.ifd_info[canonical_tile.0];
        let tile_width = info.tile_width as usize;
        let tile_height = info.tile_height as usize;

        let results_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("benches/results");

        // Write metadata
        let metadata = BenchmarkMetadata::collect(canonical_tile);
        if let Err(e) = metadata.write_to_file(&results_dir) {
            eprintln!("Warning: Failed to write metadata: {}", e);
        }

        Self {
            tile_server,
            canonical_tile,
            tile_bounds,
            tile_width,
            tile_height,
        }
    }

    fn fetch_canonical_tile(&self) -> Vec<u8> {
        let (z, x, y) = self.canonical_tile;
        self.tile_server
            .fetch_tile(z, x, y)
            .expect("Failed to fetch canonical tile")
    }

    fn canonical_geotransform(&self) -> rust_backend::editing::coords::GeoTransform {
        let (z, x, y) = self.canonical_tile;
        self.tile_server
            .tile_geotransform(z, x, y)
            .expect("Failed to get geotransform")
    }
}

static BENCH_STATE: LazyLock<BenchState> = LazyLock::new(BenchState::setup);

// =============================================================================
// Group A: Baseline / Decomposition
// =============================================================================

fn bench_baseline(c: &mut Criterion) {
    let state = &*BENCH_STATE;
    let mut group = c.benchmark_group("baseline");

    // Pre-fetch tile bytes for reuse
    let tile_bytes = state.fetch_canonical_tile();
    let expected_pixels = state.tile_width * state.tile_height;
    let gt = state.canonical_geotransform();

    // baseline/fetch_decode: fetch + decompress from COG
    group.bench_function("fetch_decode", |b| {
        b.iter(|| {
            let bytes = state.fetch_canonical_tile();
            black_box(bytes)
        })
    });

    // baseline/f32_decode_only: decode bytes to f32 grid
    group.bench_function("f32_decode_only", |b| {
        b.iter(|| {
            let grid = decode_f32_tile(&tile_bytes, expected_pixels).unwrap();
            black_box(grid)
        })
    });

    // baseline/apply_edits_zero: apply empty edit list
    let empty_edits: Vec<&rust_backend::editing::model::CompiledEdit> = vec![];
    group.bench_function("apply_edits_zero", |b| {
        b.iter(|| {
            let mut grid = decode_f32_tile(&tile_bytes, expected_pixels).unwrap();
            apply_edits(
                &mut grid,
                state.tile_width,
                state.tile_height,
                &gt,
                &empty_edits,
            )
            .unwrap();
            black_box(grid)
        })
    });

    // baseline/encode_only: encode f32 grid to bytes
    let grid = decode_f32_tile(&tile_bytes, expected_pixels).unwrap();
    group.bench_function("encode_only", |b| {
        b.iter(|| {
            let bytes = encode_f32_tile(&grid);
            black_box(bytes)
        })
    });

    // baseline/full_pipeline_zero: complete pipeline with no edits
    group.bench_function("full_pipeline_zero", |b| {
        b.iter(|| {
            let bytes = state.fetch_canonical_tile();
            let mut grid = decode_f32_tile(&bytes, expected_pixels).unwrap();
            apply_edits(
                &mut grid,
                state.tile_width,
                state.tile_height,
                &gt,
                &empty_edits,
            )
            .unwrap();
            let out = encode_f32_tile(&grid);
            black_box(out)
        })
    });

    group.finish();
}

// =============================================================================
// Group B: Edit-count Scaling (Intersecting)
// =============================================================================

fn bench_scaling_intersecting(c: &mut Criterion) {
    let state = &*BENCH_STATE;
    let mut group = c.benchmark_group("scaling/intersecting");

    let tile_bytes = state.fetch_canonical_tile();
    let expected_pixels = state.tile_width * state.tile_height;
    let gt = state.canonical_geotransform();

    let counts = [1, 5, 10, 25, 100, 500];
    let profiles = [
        WorkloadProfile::Regions,
        WorkloadProfile::Berms,
        WorkloadProfile::Mixed,
    ];

    for profile in profiles {
        for count in counts {
            let edits = generate_edits(
                count,
                profile,
                EditPlacement::Intersecting,
                &state.tile_bounds,
                Some(42),
            );

            // Verify all edits intersect
            assert_all_intersect(&edits, &state.tile_bounds);

            let edit_refs: Vec<_> = edits.iter().collect();

            group.bench_with_input(
                BenchmarkId::new(profile.to_string(), count),
                &edit_refs,
                |b, edits| {
                    b.iter(|| {
                        let mut grid = decode_f32_tile(&tile_bytes, expected_pixels).unwrap();
                        apply_edits(&mut grid, state.tile_width, state.tile_height, &gt, edits)
                            .unwrap();
                        black_box(grid)
                    })
                },
            );
        }
    }

    group.finish();
}

// =============================================================================
// Group C: Spatial Filtering (Disjoint)
// =============================================================================

fn bench_scaling_disjoint(c: &mut Criterion) {
    let state = &*BENCH_STATE;
    let mut group = c.benchmark_group("scaling/disjoint");

    let tile_bytes = state.fetch_canonical_tile();
    let expected_pixels = state.tile_width * state.tile_height;
    let gt = state.canonical_geotransform();

    let counts = [1, 5, 10, 25, 100, 500];
    let profiles = [
        WorkloadProfile::Regions,
        WorkloadProfile::Berms,
        WorkloadProfile::Mixed,
    ];

    for profile in profiles {
        for count in counts {
            let edits = generate_edits(
                count,
                profile,
                EditPlacement::Disjoint,
                &state.tile_bounds,
                Some(42),
            );

            // Verify no edits intersect
            assert_none_intersect(&edits, &state.tile_bounds);

            let edit_refs: Vec<_> = edits.iter().collect();

            // Ordered: pass all edits (simulates no filtering)
            group.bench_with_input(
                BenchmarkId::new(format!("{}/ordered", profile), count),
                &edit_refs,
                |b, edits| {
                    b.iter(|| {
                        let mut grid = decode_f32_tile(&tile_bytes, expected_pixels).unwrap();
                        apply_edits(&mut grid, state.tile_width, state.tile_height, &gt, edits)
                            .unwrap();
                        black_box(grid)
                    })
                },
            );

            // Relevant: filter edits first (should be empty after filter)
            let relevant: Vec<_> = edits
                .iter()
                .filter(|e| e.native_bounds.intersects(&state.tile_bounds))
                .collect();

            group.bench_with_input(
                BenchmarkId::new(format!("{}/relevant", profile), count),
                &relevant,
                |b, edits| {
                    b.iter(|| {
                        let mut grid = decode_f32_tile(&tile_bytes, expected_pixels).unwrap();
                        apply_edits(&mut grid, state.tile_width, state.tile_height, &gt, edits)
                            .unwrap();
                        black_box(grid)
                    })
                },
            );
        }
    }

    group.finish();
}

// =============================================================================
// Group D: Retriever Comparison
// =============================================================================

fn bench_retriever_comparison(c: &mut Criterion) {
    let state = &*BENCH_STATE;
    let mut group = c.benchmark_group("retriever");

    let tile_bytes = state.fetch_canonical_tile();
    let expected_pixels = state.tile_width * state.tile_height;
    let gt = state.canonical_geotransform();

    let count = 100;
    let profile = WorkloadProfile::Mixed;

    // Intersecting edits
    let intersecting_edits = generate_edits(
        count,
        profile,
        EditPlacement::Intersecting,
        &state.tile_bounds,
        Some(42),
    );
    assert_all_intersect(&intersecting_edits, &state.tile_bounds);

    // Disjoint edits
    let disjoint_edits = generate_edits(
        count,
        profile,
        EditPlacement::Disjoint,
        &state.tile_bounds,
        Some(43),
    );
    assert_none_intersect(&disjoint_edits, &state.tile_bounds);

    // intersecting/ordered
    let intersecting_refs: Vec<_> = intersecting_edits.iter().collect();
    group.bench_function("intersecting/100/ordered", |b| {
        b.iter(|| {
            let mut grid = decode_f32_tile(&tile_bytes, expected_pixels).unwrap();
            apply_edits(
                &mut grid,
                state.tile_width,
                state.tile_height,
                &gt,
                &intersecting_refs,
            )
            .unwrap();
            black_box(grid)
        })
    });

    // intersecting/relevant
    let intersecting_relevant: Vec<_> = intersecting_edits
        .iter()
        .filter(|e| e.native_bounds.intersects(&state.tile_bounds))
        .collect();
    group.bench_function("intersecting/100/relevant", |b| {
        b.iter(|| {
            let mut grid = decode_f32_tile(&tile_bytes, expected_pixels).unwrap();
            apply_edits(
                &mut grid,
                state.tile_width,
                state.tile_height,
                &gt,
                &intersecting_relevant,
            )
            .unwrap();
            black_box(grid)
        })
    });

    // disjoint/ordered
    let disjoint_refs: Vec<_> = disjoint_edits.iter().collect();
    group.bench_function("disjoint/100/ordered", |b| {
        b.iter(|| {
            let mut grid = decode_f32_tile(&tile_bytes, expected_pixels).unwrap();
            apply_edits(
                &mut grid,
                state.tile_width,
                state.tile_height,
                &gt,
                &disjoint_refs,
            )
            .unwrap();
            black_box(grid)
        })
    });

    // disjoint/relevant (should be empty)
    let disjoint_relevant: Vec<_> = disjoint_edits
        .iter()
        .filter(|e| e.native_bounds.intersects(&state.tile_bounds))
        .collect();
    group.bench_function("disjoint/100/relevant", |b| {
        b.iter(|| {
            let mut grid = decode_f32_tile(&tile_bytes, expected_pixels).unwrap();
            apply_edits(
                &mut grid,
                state.tile_width,
                state.tile_height,
                &gt,
                &disjoint_relevant,
            )
            .unwrap();
            black_box(grid)
        })
    });

    group.finish();
}

// =============================================================================
// Group E: Sequential Tiles
// =============================================================================

fn bench_sequential_tiles(c: &mut Criterion) {
    let state = &*BENCH_STATE;
    let mut group = c.benchmark_group("sequential");

    let tile_counts = [10, 100];
    let edit_counts = [0, 50, 200];
    let profiles = [
        WorkloadProfile::Regions,
        WorkloadProfile::Berms,
        WorkloadProfile::Mixed,
    ];

    // Generate list of tiles (use adjacent tiles from z=0)
    let info = &state.tile_server.ifd_info[0];
    let max_tiles = (info.tile_cols * info.tile_rows).min(100);

    let mut tile_list: Vec<(usize, u32, u32)> = Vec::with_capacity(max_tiles);
    'outer: for y in 0..info.tile_rows {
        for x in 0..info.tile_cols {
            tile_list.push((0, x as u32, y as u32));
            if tile_list.len() >= max_tiles {
                break 'outer;
            }
        }
    }

    for profile in profiles {
        for edit_count in edit_counts {
            let edits = if edit_count > 0 {
                generate_edits(
                    edit_count,
                    profile,
                    EditPlacement::Intersecting,
                    &state.tile_bounds,
                    Some(42),
                )
            } else {
                vec![]
            };
            let edit_refs: Vec<_> = edits.iter().collect();

            for tile_count in tile_counts {
                let tiles = &tile_list[..tile_count.min(tile_list.len())];

                group.throughput(Throughput::Elements(tiles.len() as u64));
                group.bench_with_input(
                    BenchmarkId::new(
                        format!("{}/{}_tiles", profile, tile_count),
                        edit_count,
                    ),
                    &(tiles, &edit_refs),
                    |b, (tiles, edits)| {
                        b.iter(|| {
                            let mut total_pixels = 0usize;
                            for &(z, x, y) in *tiles {
                                let bytes = state.tile_server.fetch_tile(z, x, y).unwrap();
                                let info = &state.tile_server.ifd_info[z];
                                let expected = (info.tile_width * info.tile_height) as usize;
                                let mut grid = decode_f32_tile(&bytes, expected).unwrap();
                                if let Some(gt) = state.tile_server.tile_geotransform(z, x, y) {
                                    let _ = apply_edits(
                                        &mut grid,
                                        info.tile_width as usize,
                                        info.tile_height as usize,
                                        &gt,
                                        edits,
                                    );
                                }
                                total_pixels += grid.len();
                            }
                            black_box(total_pixels)
                        })
                    },
                );
            }
        }
    }

    group.finish();
}

// =============================================================================
// Group F: Berm Geometry Matrix
// =============================================================================

fn bench_berm_matrix(c: &mut Criterion) {
    let state = &*BENCH_STATE;
    let mut group = c.benchmark_group("berm_matrix");

    let tile_bytes = state.fetch_canonical_tile();
    let expected_pixels = state.tile_width * state.tile_height;
    let gt = state.canonical_geotransform();

    let berm_counts = [1, 5, 10, 25, 100];
    let point_counts = [5, 20, 50, 100, 500, 1000];

    for berm_count in berm_counts {
        for points in point_counts {
            if !berm_matrix_should_run(berm_count, points) {
                println!(
                    "Skipping berm_matrix {}x{} (exceeds CAP={})",
                    berm_count, points, BERM_MATRIX_CAP
                );
                continue;
            }

            // Intersecting
            let intersecting_edits = generate_berm_matrix_edits(
                berm_count,
                points,
                EditPlacement::Intersecting,
                &state.tile_bounds,
                Some(42),
            );
            let intersecting_refs: Vec<_> = intersecting_edits.iter().collect();

            group.bench_with_input(
                BenchmarkId::new("intersecting", format!("{}x{}", berm_count, points)),
                &intersecting_refs,
                |b, edits| {
                    b.iter(|| {
                        let mut grid = decode_f32_tile(&tile_bytes, expected_pixels).unwrap();
                        apply_edits(&mut grid, state.tile_width, state.tile_height, &gt, edits)
                            .unwrap();
                        black_box(grid)
                    })
                },
            );

            // Disjoint
            let disjoint_edits = generate_berm_matrix_edits(
                berm_count,
                points,
                EditPlacement::Disjoint,
                &state.tile_bounds,
                Some(43),
            );
            let disjoint_refs: Vec<_> = disjoint_edits.iter().collect();

            group.bench_with_input(
                BenchmarkId::new("disjoint", format!("{}x{}", berm_count, points)),
                &disjoint_refs,
                |b, edits| {
                    b.iter(|| {
                        let mut grid = decode_f32_tile(&tile_bytes, expected_pixels).unwrap();
                        apply_edits(&mut grid, state.tile_width, state.tile_height, &gt, edits)
                            .unwrap();
                        black_box(grid)
                    })
                },
            );
        }
    }

    group.finish();
}

// =============================================================================
// Group G: Function Isolation
// =============================================================================

fn bench_function_isolation(c: &mut Criterion) {
    let state = &*BENCH_STATE;
    let mut group = c.benchmark_group("function");

    let tile_bytes = state.fetch_canonical_tile();
    let expected_pixels = state.tile_width * state.tile_height;
    let gt = state.canonical_geotransform();

    // apply_edits_to_tile with different profiles and counts
    let counts = [10, 50, 100];
    let profiles = [
        WorkloadProfile::Regions,
        WorkloadProfile::Berms,
        WorkloadProfile::Mixed,
    ];

    for profile in profiles {
        for count in counts {
            let edits = generate_edits(
                count,
                profile,
                EditPlacement::Intersecting,
                &state.tile_bounds,
                Some(42),
            );
            let edit_refs: Vec<_> = edits.iter().collect();

            // Pre-allocate grid and reset between iterations
            group.bench_with_input(
                BenchmarkId::new(format!("apply_edits_to_tile/{}", profile), count),
                &edit_refs,
                |b, edits| {
                    let original = decode_f32_tile(&tile_bytes, expected_pixels).unwrap();
                    b.iter(|| {
                        let mut grid = original.clone();
                        apply_edits(&mut grid, state.tile_width, state.tile_height, &gt, edits)
                            .unwrap();
                        black_box(grid)
                    })
                },
            );
        }
    }

    // point_in_polygon with different vertex counts
    let vertex_counts = [4, 20, 100];
    for vertices in vertex_counts {
        // Generate a polygon with the specified number of vertices
        let polygon = generate_test_polygon(vertices, &state.tile_bounds);
        let test_point = (
            (state.tile_bounds.min_x + state.tile_bounds.max_x) / 2.0,
            (state.tile_bounds.min_y + state.tile_bounds.max_y) / 2.0,
        );

        group.bench_with_input(
            BenchmarkId::new("point_in_polygon", vertices),
            &(&polygon, test_point),
            |b, (polygon, point)| {
                b.iter(|| {
                    let result = point_in_polygon(*point, polygon);
                    black_box(result)
                })
            },
        );
    }

    // project_point_onto_polyline with different segment counts
    let segment_counts = [2, 10, 50];
    for segments in segment_counts {
        let polyline = generate_test_polyline(segments + 1, &state.tile_bounds);
        let test_point = (
            (state.tile_bounds.min_x + state.tile_bounds.max_x) / 2.0,
            (state.tile_bounds.min_y + state.tile_bounds.max_y) / 2.0,
        );

        group.bench_with_input(
            BenchmarkId::new("project_point_onto_polyline", segments),
            &(&polyline, test_point),
            |b, (polyline, point)| {
                b.iter(|| {
                    let result = project_point_onto_polyline(*point, polyline);
                    black_box(result)
                })
            },
        );
    }

    // bounds_intersects
    let bounds_a = state.tile_bounds;
    let bounds_b = NativeBounds::new(
        bounds_a.min_x + bounds_a.width() * 0.5,
        bounds_a.min_y + bounds_a.height() * 0.5,
        bounds_a.max_x + bounds_a.width() * 0.5,
        bounds_a.max_y + bounds_a.height() * 0.5,
    );

    group.bench_function("bounds_intersects", |b| {
        b.iter(|| {
            let result = bounds_a.intersects(&bounds_b);
            black_box(result)
        })
    });

    group.finish();
}

/// Generate a test polygon with the specified number of vertices.
fn generate_test_polygon(vertices: usize, bounds: &NativeBounds) -> Vec<Vec<(f64, f64)>> {
    let center_x = (bounds.min_x + bounds.max_x) / 2.0;
    let center_y = (bounds.min_y + bounds.max_y) / 2.0;
    let radius = bounds.width().min(bounds.height()) / 4.0;

    let mut ring = Vec::with_capacity(vertices + 1);
    for i in 0..vertices {
        let angle = 2.0 * std::f64::consts::PI * (i as f64) / (vertices as f64);
        let x = center_x + radius * angle.cos();
        let y = center_y + radius * angle.sin();
        ring.push((x, y));
    }
    // Close the ring
    ring.push(ring[0]);

    vec![ring]
}

/// Generate a test polyline with the specified number of points.
fn generate_test_polyline(points: usize, bounds: &NativeBounds) -> Vec<(f64, f64)> {
    let mut line = Vec::with_capacity(points);
    for i in 0..points {
        let t = i as f64 / (points - 1).max(1) as f64;
        let x = bounds.min_x + t * bounds.width();
        let y = bounds.min_y + bounds.height() / 2.0;
        line.push((x, y));
    }
    line
}

// =============================================================================
// Group H: HTTP Overhead
// =============================================================================

fn bench_http_overhead(c: &mut Criterion) {
    let state = &*BENCH_STATE;
    let mut group = c.benchmark_group("http");

    let (z, x, y) = state.canonical_tile;

    // No edits
    {
        let server = BenchServer::start(&cog_fixture_path(), vec![])
            .expect("Failed to start server");
        let client = BenchHttpClient::new();
        let base_url = server.base_url().to_string();

        group.bench_function("single_tile/no_edits", |b| {
            b.iter(|| {
                let bytes = client.get_tile(&base_url, z, x, y, "bench").unwrap();
                black_box(bytes)
            })
        });

        server.stop();
    }

    // With 50 edits (different profiles)
    let profiles = [
        WorkloadProfile::Regions,
        WorkloadProfile::Berms,
        WorkloadProfile::Mixed,
    ];

    for profile in profiles {
        let edits = generate_edits(
            50,
            profile,
            EditPlacement::Intersecting,
            &state.tile_bounds,
            Some(42),
        );

        let server = BenchServer::start(&cog_fixture_path(), edits)
            .expect("Failed to start server");
        let client = BenchHttpClient::new();
        let base_url = server.base_url().to_string();

        group.bench_function(format!("single_tile/{}/50_edits", profile), |b| {
            b.iter(|| {
                let bytes = client.get_tile(&base_url, z, x, y, "bench").unwrap();
                black_box(bytes)
            })
        });

        server.stop();
    }

    group.finish();
}

// =============================================================================
// Group I: Concurrency
// =============================================================================

fn bench_concurrency(c: &mut Criterion) {
    let state = &*BENCH_STATE;
    let mut group = c.benchmark_group("concurrent");

    let thread_counts = [1, 4, 8, 16];
    let tiles_per_thread = 10;

    // Generate tile list
    let info = &state.tile_server.ifd_info[0];
    let mut tile_list: Vec<(usize, u32, u32)> = Vec::new();
    'outer: for y in 0..info.tile_rows {
        for x in 0..info.tile_cols {
            tile_list.push((0, x as u32, y as u32));
            if tile_list.len() >= tiles_per_thread * 16 {
                break 'outer;
            }
        }
    }

    // No edits scenario
    {
        let server = BenchServer::start(&cog_fixture_path(), vec![])
            .expect("Failed to start server");
        let base_url = server.base_url().to_string();

        for thread_count in thread_counts {
            let tiles = tile_list.clone();
            let url = base_url.clone();

            group.throughput(Throughput::Elements(
                (thread_count * tiles_per_thread) as u64,
            ));
            group.bench_with_input(
                BenchmarkId::new("no_edits", format!("{}t", thread_count)),
                &(thread_count, tiles_per_thread),
                |b, &(threads, per_thread)| {
                    b.iter(|| {
                        let handles: Vec<_> = (0..threads)
                            .map(|t| {
                                let url = url.clone();
                                let tiles = tiles.clone();
                                std::thread::spawn(move || {
                                    let client = BenchHttpClient::new();
                                    for i in 0..per_thread {
                                        let idx = (t * per_thread + i) % tiles.len();
                                        let (z, x, y) = tiles[idx];
                                        let _ = client.get_tile(&url, z, x, y, "bench");
                                    }
                                })
                            })
                            .collect();

                        for h in handles {
                            h.join().ok();
                        }
                    })
                },
            );
        }

        server.stop();
    }

    // 50 edits scenario (mixed)
    {
        let edits = generate_edits(
            50,
            WorkloadProfile::Mixed,
            EditPlacement::Intersecting,
            &state.tile_bounds,
            Some(42),
        );

        let server = BenchServer::start(&cog_fixture_path(), edits)
            .expect("Failed to start server");
        let base_url = server.base_url().to_string();

        for thread_count in thread_counts {
            let tiles = tile_list.clone();
            let url = base_url.clone();

            group.throughput(Throughput::Elements(
                (thread_count * tiles_per_thread) as u64,
            ));
            group.bench_with_input(
                BenchmarkId::new("mixed/50_edits", format!("{}t", thread_count)),
                &(thread_count, tiles_per_thread),
                |b, &(threads, per_thread)| {
                    b.iter(|| {
                        let handles: Vec<_> = (0..threads)
                            .map(|t| {
                                let url = url.clone();
                                let tiles = tiles.clone();
                                std::thread::spawn(move || {
                                    let client = BenchHttpClient::new();
                                    for i in 0..per_thread {
                                        let idx = (t * per_thread + i) % tiles.len();
                                        let (z, x, y) = tiles[idx];
                                        let _ = client.get_tile(&url, z, x, y, "bench");
                                    }
                                })
                            })
                            .collect();

                        for h in handles {
                            h.join().ok();
                        }
                    })
                },
            );
        }

        server.stop();
    }

    group.finish();
}

// =============================================================================
// Group J: Caching Placeholders
// =============================================================================

fn bench_cache_placeholders(c: &mut Criterion) {
    let state = &*BENCH_STATE;
    let mut group = c.benchmark_group("cache");

    let (z, x, y) = state.canonical_tile;
    let iterations = 100;

    // No edits - repeat same tile
    {
        let server = BenchServer::start(&cog_fixture_path(), vec![])
            .expect("Failed to start server");
        let client = BenchHttpClient::new();
        let base_url = server.base_url().to_string();

        group.throughput(Throughput::Elements(iterations as u64));
        group.bench_function("repeat_same_tile/no_edits", |b| {
            b.iter(|| {
                for _ in 0..iterations {
                    let bytes = client.get_tile(&base_url, z, x, y, "bench").unwrap();
                    black_box(&bytes);
                }
            })
        });

        server.stop();
    }

    // With 50 edits (mixed)
    {
        let edits = generate_edits(
            50,
            WorkloadProfile::Mixed,
            EditPlacement::Intersecting,
            &state.tile_bounds,
            Some(42),
        );

        let server = BenchServer::start(&cog_fixture_path(), edits)
            .expect("Failed to start server");
        let client = BenchHttpClient::new();
        let base_url = server.base_url().to_string();

        group.throughput(Throughput::Elements(iterations as u64));
        group.bench_function("repeat_same_tile/mixed/50_edits", |b| {
            b.iter(|| {
                for _ in 0..iterations {
                    let bytes = client.get_tile(&base_url, z, x, y, "bench").unwrap();
                    black_box(&bytes);
                }
            })
        });

        server.stop();
    }

    group.finish();
}

// =============================================================================
// Criterion Setup
// =============================================================================

criterion_group!(
    benches,
    bench_baseline,
    bench_scaling_intersecting,
    bench_scaling_disjoint,
    bench_retriever_comparison,
    bench_sequential_tiles,
    bench_berm_matrix,
    bench_function_isolation,
    bench_http_overhead,
    bench_concurrency,
    bench_cache_placeholders,
);

criterion_main!(benches);
