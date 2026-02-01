# Subplan C: COG Code Consolidation

## Goal

Consolidate three overlapping COG modules into a single canonical implementation, eliminating duplicate structs and inconsistent behavior.

## Prerequisites

- Subplan A completed (unified error types)
- Subplan B completed (no unwrap in production)

## Current State

### Three Overlapping Modules

| Module                           | Contents                                                                                            | Issues                                                                             |
| -------------------------------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `src/cog_pipeline.rs`            | `CogMetadata`, `CogConversionResult`, `get_cog_metadata()`, `convert_to_cog()`, `analyze_geotiff()` | Has `ToSchema` derive, EPSG defaults to "EPSG:3857"                                |
| `src/processing/cog.rs`          | `CogMetadata`, `read_cog_metadata()`, `convert_dtm_to_cog()`                                        | No `ToSchema`, EPSG errors on missing, calls `crate::cog_pipeline::convert_to_cog` |
| `src/processing/cog_pipeline.rs` | `CogConversionResult` (no epsg), `TiffInfo`, `analyze_geotiff()`, `convert_to_cog_internal()`       | Async, more sophisticated multi-path conversion                                    |

### Dependency Graph

```
api/dtm.rs ─────────────────┐
api/projects.rs ────────────┼──> cog_pipeline.rs (root)
                            │         │
processing/cog.rs ──────────┘         │
      │                               │
      └───────── calls ───────────────┘

processing/cog_pipeline.rs (orphaned - not used by main code?)
```

### Inconsistencies

1. **CogMetadata** defined twice with same fields but different derives
2. **CogConversionResult** defined twice with different fields (one has `epsg`, one doesn't)
3. **EPSG handling**: One defaults to "EPSG:3857", one returns error
4. **analyze_geotiff()** duplicated with minor logging differences
5. **Conversion logic**: Root has simple GDAL-only, processing/ has multi-path (cogger, etc.)

## Target State

### Single Canonical Module: `src/processing/cog.rs`

```
src/processing/cog.rs
├── CogMetadata (with ToSchema)
├── CogConversionResult (with epsg field)
├── read_cog_metadata() - strict, errors on missing EPSG
├── convert_to_cog() - sync wrapper for API use
├── convert_to_cog_async() - async with multi-path strategy
└── (internal) TiffInfo, analyze_geotiff()
```

### Remove

- `src/cog_pipeline.rs` - DELETE entirely
- `src/processing/cog_pipeline.rs` - MERGE into `processing/cog.rs`, then DELETE

## Implementation Steps

### Step 1: Audit Current Usage

Find all imports of COG-related items:

```bash
rg "use crate::cog_pipeline" src/
rg "use crate::processing::cog" src/
rg "use crate::processing::cog_pipeline" src/
```

Expected:

- `api/dtm.rs:2` - `use crate::cog_pipeline::{CogMetadata, get_cog_metadata}`
- `api/projects.rs:13` - `use crate::cog_pipeline::{CogMetadata, get_cog_metadata}`
- `processing/cog.rs:6` - `use crate::cog_pipeline::convert_to_cog`

### Step 2: Consolidate Structs in `processing/cog.rs`

Merge the best of both versions:

```rust
// src/processing/cog.rs

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

/// Metadata about a Cloud-Optimized GeoTIFF.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CogMetadata {
    pub path: String,
    pub epsg: String,              // e.g., "EPSG:26917"
    pub bounds: [f64; 4],          // [min_x, min_y, max_x, max_y]
    pub resolution: [f64; 2],      // [x_res, y_res]
    pub size: [u32; 2],            // [width, height]
    pub elevation_range: [f64; 2], // [min_elevation, max_elevation]
}

/// Result of COG conversion operation.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CogConversionResult {
    pub output_path: String,
    pub method_used: String,
    pub was_already_cog: bool,
    pub processing_time_ms: u128,
    pub epsg: String,
}
```

### Step 3: Consolidate Metadata Reading

Use the strict version (errors on missing EPSG):

```rust
use regex::Regex;
use std::process::Command;

/// Read metadata from a COG file.
///
/// # Errors
/// Returns error if:
/// - gdalinfo fails
/// - No EPSG code found in coordinate system
/// - Required metadata fields missing
pub fn read_cog_metadata(cog_path: &str) -> Result<CogMetadata, String> {
    let info_output = Command::new("gdalinfo")
        .args(["-json", cog_path])
        .output()
        .map_err(|e| format!("gdalinfo failed: {}", e))?;

    if !info_output.status.success() {
        return Err(format!(
            "gdalinfo failed: {}",
            String::from_utf8_lossy(&info_output.stderr)
        ));
    }

    let info: serde_json::Value = serde_json::from_slice(&info_output.stdout)
        .map_err(|e| format!("Failed to parse gdalinfo output: {}", e))?;

    // Extract elevation stats (with fallback to -stats)
    let (min_elev, max_elev) = extract_elevation_range(&info, cog_path)?;

    // Extract EPSG - STRICT: error if not found
    let epsg = extract_epsg(&info)?;

    // Extract bounds
    let corner_coords = &info["cornerCoordinates"];
    let bounds = [
        corner_coords["lowerLeft"][0].as_f64().unwrap_or(0.0),
        corner_coords["lowerLeft"][1].as_f64().unwrap_or(0.0),
        corner_coords["upperRight"][0].as_f64().unwrap_or(0.0),
        corner_coords["upperRight"][1].as_f64().unwrap_or(0.0),
    ];

    // Extract resolution
    let geo_transform = &info["geoTransform"];
    let resolution = [
        geo_transform[1].as_f64().unwrap_or(1.0).abs(),
        geo_transform[5].as_f64().unwrap_or(1.0).abs(),
    ];

    // Extract size
    let size = [
        info["size"][0].as_u64().unwrap_or(0) as u32,
        info["size"][1].as_u64().unwrap_or(0) as u32,
    ];

    Ok(CogMetadata {
        path: cog_path.to_string(),
        epsg,
        bounds,
        resolution,
        size,
        elevation_range: [min_elev, max_elev],
    })
}

fn extract_epsg(info: &serde_json::Value) -> Result<String, String> {
    let wkt = info["coordinateSystem"]["wkt"]
        .as_str()
        .ok_or_else(|| "No coordinate system found in GeoTIFF".to_string())?;

    let epsg_regex = Regex::new(r#"ID\["EPSG",(\d+)\]"#)
        .map_err(|e| format!("Regex error: {}", e))?;

    epsg_regex
        .captures_iter(wkt)
        .last()
        .and_then(|caps| caps.get(1))
        .map(|m| format!("EPSG:{}", m.as_str()))
        .ok_or_else(|| {
            "No EPSG code found in GeoTIFF. Only standard EPSG projections are supported."
                .to_string()
        })
}

fn extract_elevation_range(info: &serde_json::Value, cog_path: &str) -> Result<(f64, f64), String> {
    let bands = info["bands"]
        .as_array()
        .ok_or_else(|| "No bands found in GeoTIFF".to_string())?;

    let band_1 = bands
        .first()
        .ok_or_else(|| "Band 1 not found".to_string())?;

    // Try multiple possible JSON keys
    if let (Some(min), Some(max)) = (
        band_1["min"].as_f64()
            .or(band_1["minimum"].as_f64())
            .or(band_1["computedMin"].as_f64())
            .or(band_1["statistics"]["minimum"].as_f64()),
        band_1["max"].as_f64()
            .or(band_1["maximum"].as_f64())
            .or(band_1["computedMax"].as_f64())
            .or(band_1["statistics"]["maximum"].as_f64()),
    ) {
        return Ok((min, max));
    }

    // Fallback: compute stats
    let stats_output = Command::new("gdalinfo")
        .args(["-json", "-stats", cog_path])
        .output()
        .map_err(|e| format!("gdalinfo -stats failed: {}", e))?;

    if !stats_output.status.success() {
        return Err(format!(
            "gdalinfo -stats failed: {}",
            String::from_utf8_lossy(&stats_output.stderr)
        ));
    }

    let stats_info: serde_json::Value = serde_json::from_slice(&stats_output.stdout)
        .map_err(|e| format!("Failed to parse gdalinfo stats: {}", e))?;

    let stats_band = &stats_info["bands"][0];
    let min = stats_band["minimum"].as_f64()
        .or(stats_band["min"].as_f64())
        .or(stats_band["statistics"]["minimum"].as_f64())
        .ok_or("No minimum elevation found")?;
    let max = stats_band["maximum"].as_f64()
        .or(stats_band["max"].as_f64())
        .or(stats_band["statistics"]["maximum"].as_f64())
        .ok_or("No maximum elevation found")?;

    Ok((min, max))
}
```

### Step 4: Consolidate Conversion Logic

Merge the multi-path strategy from `processing/cog_pipeline.rs`:

```rust
use log::{debug, info, warn};
use std::path::{Path, PathBuf};

#[derive(Debug)]
struct TiffInfo {
    is_cog: bool,
    is_tiled: bool,
    has_overviews: bool,
    block_size: Option<(u32, u32)>,
}

fn analyze_geotiff(path: &Path) -> Result<TiffInfo, String> {
    // ... (use version from processing/cog_pipeline.rs)
}

/// Convert a GeoTIFF to Cloud-Optimized GeoTIFF format.
///
/// This is the main synchronous entry point for API handlers.
pub fn convert_to_cog(input_path: &str, output_path: &str) -> Result<CogConversionResult, String> {
    // ... implementation with multi-path strategy
}

/// Async version for use in async contexts.
pub async fn convert_to_cog_async(
    input_path: &str,
    output_path: Option<String>,
) -> Result<CogConversionResult, String> {
    // Wrap sync version in spawn_blocking for now
    let input = input_path.to_string();
    let output = output_path;

    tokio::task::spawn_blocking(move || {
        let out_path = output.unwrap_or_else(|| {
            let input = Path::new(&input);
            let stem = input.file_stem().unwrap().to_string_lossy();
            input.with_file_name(format!("{}.cog.tif", stem))
                .to_string_lossy()
                .to_string()
        });
        convert_to_cog(&input, &out_path)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

// Keep internal helpers: run_cogger, add_overviews, add_tiling, run_gdal_cog_conversion
```

### Step 5: Update Imports Across Codebase

**api/dtm.rs**:

```rust
// Before:
use crate::cog_pipeline::{CogMetadata, get_cog_metadata};

// After:
use crate::processing::cog::{CogMetadata, read_cog_metadata};

// Update call sites:
// get_cog_metadata(&path) -> read_cog_metadata(&path)
```

**api/projects.rs**:

```rust
// Before:
use crate::cog_pipeline::{CogMetadata, get_cog_metadata};

// After:
use crate::processing::cog::{CogMetadata, read_cog_metadata, convert_to_cog};

// Update call sites:
// crate::cog_pipeline::convert_to_cog(...) -> convert_to_cog(...)
// get_cog_metadata(...) -> read_cog_metadata(...)
```

### Step 6: Update `src/lib.rs`

```rust
pub mod api;
// pub mod cog_pipeline;  // REMOVE
pub mod editing;
pub mod error;
pub mod openapi;
pub mod processing;
pub mod project;
pub mod storage;
pub mod tile_server;
```

### Step 7: Delete Redundant Files

```bash
rm src/cog_pipeline.rs
rm src/processing/cog_pipeline.rs
```

### Step 8: Update `processing/mod.rs`

```rust
// Before:
pub mod cog;
pub mod cog_pipeline;
pub mod hillshade;

// After:
pub mod cog;
pub mod hillshade;
```

### Step 9: Update Tests

Move any useful tests from deleted modules to `processing/cog.rs`:

- `test_epsg_regex_extraction` - keep
- `test_cog_metadata_structure` - keep
- `test_convert_to_cog_uses_cached_output` - update path, keep
- `test_analyze_cog` - keep
- `test_analyze_non_cog` - keep

## Files Modified

| File                             | Action                                  |
| -------------------------------- | --------------------------------------- |
| `src/cog_pipeline.rs`            | DELETE                                  |
| `src/processing/cog_pipeline.rs` | DELETE                                  |
| `src/processing/cog.rs`          | MAJOR REWRITE - merge all functionality |
| `src/processing/mod.rs`          | Remove `cog_pipeline` module            |
| `src/lib.rs`                     | Remove `cog_pipeline` module            |
| `src/api/dtm.rs`                 | Update imports and function calls       |
| `src/api/projects.rs`            | Update imports and function calls       |

## Verification

```bash
cd rust-backend

# Verify deleted files don't exist
test ! -f src/cog_pipeline.rs
test ! -f src/processing/cog_pipeline.rs

# Check no remaining imports of old modules
rg "cog_pipeline" src/

# Build and test
cargo build
cargo test
cargo clippy -- -D warnings
```

## EPSG Policy Decision

**Chosen: Strict mode - error on missing EPSG**

Rationale:

- Silent defaults (EPSG:3857) can cause subtle projection bugs
- Better to fail fast and require valid input data
- Users can fix source data rather than wonder why coordinates are wrong

If a lenient mode is needed later, add an optional parameter:

```rust
pub fn read_cog_metadata_lenient(cog_path: &str, default_epsg: &str) -> Result<CogMetadata, String>
```
