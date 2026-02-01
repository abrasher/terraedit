# Subplan F: Tile Hot Path Optimization

## Goal

Reduce allocations and improve performance in the tile rendering hot path.

## Prerequisites

- Subplan D completed (lock contention eliminated)
- Subplan E completed (blocking I/O moved to spawn_blocking)

## Current State

### Allocation Analysis in get_tile()

**File**: `src/tile_server/server.rs`

```rust
// Line 214: ALLOCATION #1 - always copies decoded bytes
let mut out_bytes = bytes.to_vec();

// Line 218: decode_f32_tile copies again
if let (Ok(mut grid), Some(tile_gt)) = (
    decode_f32_tile(&out_bytes, expected_pixels),  // ALLOCATION #2
    ...
) {
    // Apply edits to grid

    // Line 259: ALLOCATION #3 - encode back to bytes
    out_bytes = encode_f32_tile(&grid);
}
```

**File**: `src/tile_server/server.rs` - `decode_f32_tile`

```rust
// Line 110: Copies slice to new Vec
Ok(bytemuck::cast_slice(bytes).to_vec())
```

**File**: `src/tile_server/server.rs` - `encode_f32_tile`

```rust
// Line 114: Copies slice to new Vec
bytemuck::cast_slice(values).to_vec()
```

### Current Flow (3 allocations)

```
Raw tile bytes (from TIFF)
    ↓ bytes.to_vec()         [ALLOCATION 1: 256KB for 256x256 tile]
out_bytes: Vec<u8>
    ↓ bytemuck::cast_slice().to_vec()  [ALLOCATION 2: 256KB]
grid: Vec<f32>
    ↓ apply_edits_to_tile()
grid: Vec<f32> (modified)
    ↓ bytemuck::cast_slice().to_vec()  [ALLOCATION 3: 256KB]
out_bytes: Vec<u8>
```

Total: **768KB allocated per tile** (for 256x256 f32 tiles)

### Other Issues

1. **Edit ID generation**: Uses `write!` macro in a loop (slow)
2. **Snapshot cloning**: `ordered_raw_features()` clones all features

## Target State

### Optimized Flow (1-2 allocations)

**Case 1: No edits apply**

```
Raw tile bytes (from TIFF)
    ↓ (zero-copy, return directly)
Response bytes
```

**Case 2: Edits apply**

```
Raw tile bytes (from TIFF)
    ↓ bytemuck::cast_slice (zero-copy view)
&[f32] slice
    ↓ .to_vec() only if edits exist  [ALLOCATION 1: 256KB]
grid: Vec<f32>
    ↓ apply_edits_to_tile()
grid: Vec<f32> (modified)
    ↓ bytemuck::pod_collect_to_vec()  [ALLOCATION 2: 256KB]
out_bytes: Vec<u8>
```

Total: **512KB allocated per tile with edits, 0 without**

## Implementation Steps

### Step 1: Optimize decode_f32_tile

**File**: `src/tile_server/server.rs`

```rust
/// Validate and cast tile bytes to f32 slice (zero-copy).
fn validate_tile_bytes(bytes: &[u8], expected_pixels: usize) -> Result<&[f32], String> {
    let expected_bytes = expected_pixels
        .checked_mul(4)
        .ok_or_else(|| "tile byte length overflow".to_string())?;

    if bytes.len() != expected_bytes {
        return Err(format!(
            "unexpected tile byte length: got {}, expected {}",
            bytes.len(),
            expected_bytes
        ));
    }

    // Zero-copy cast - just reinterpret the bytes as f32 slice
    // Safe because:
    // 1. Length is validated above
    // 2. f32 alignment (4) divides u8 alignment (1)
    // 3. bytemuck validates Pod safety
    Ok(bytemuck::cast_slice(bytes))
}

/// Decode tile bytes to owned Vec<f32> (copies).
fn decode_f32_tile_owned(bytes: &[u8], expected_pixels: usize) -> Result<Vec<f32>, String> {
    validate_tile_bytes(bytes, expected_pixels).map(|slice| slice.to_vec())
}
```

### Step 2: Optimize encode_f32_tile

```rust
/// Encode f32 grid to bytes (copies).
fn encode_f32_tile(values: &[f32]) -> Vec<u8> {
    // Use bytemuck's allocation-aware function
    bytemuck::allocation::pod_collect_to_vec(values)
}
```

### Step 3: Optimize get_tile() Main Logic

```rust
pub async fn get_tile(
    Path((z, x, y)): Path<(u32, u32, u32)>,
    Query(params): Query<TileQueryParams>,
    State(state): State<Arc<AppState>>,
) -> impl IntoResponse {
    // ... existing setup code ...

    let tile = match ifd.fetch_tile(x as usize, y as usize, &tiff_state.reader).await {
        Ok(t) => t,
        Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, format!("Fetch error: {}", e)).into_response(),
    };

    let bytes = match tile.decode(&tiff_state.decoder_registry) {
        Ok(b) => b,
        Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, format!("Decode error: {}", e)).into_response(),
    };

    let expected_pixels = (info.tile_width as usize) * (info.tile_height as usize);

    // Get session BEFORE checking if we need to apply edits
    let session_opt = state.edit_store.get_session(&project_id).await;

    // Check if we have any relevant edits
    let tile_gt = match tile_geotransform_for_request(info, x, y) {
        Some(gt) => gt,
        None => {
            // No valid geotransform - return raw bytes
            return (
                StatusCode::OK,
                [(header::CONTENT_TYPE, "application/octet-stream")],
                bytes.to_vec(),
            ).into_response();
        }
    };

    let tile_bounds = NativeBounds::new(
        tile_gt.origin_x.min(tile_gt.origin_x + (info.tile_width as f64) * tile_gt.pixel_width),
        (tile_gt.origin_y + (info.tile_height as f64) * tile_gt.pixel_height).min(tile_gt.origin_y),
        tile_gt.origin_x.max(tile_gt.origin_x + (info.tile_width as f64) * tile_gt.pixel_width),
        (tile_gt.origin_y + (info.tile_height as f64) * tile_gt.pixel_height).max(tile_gt.origin_y),
    );

    // Check if any edits are relevant to this tile
    let relevant_edits = session_opt.as_ref().and_then(|session| {
        session.relevant_edits(&tile_bounds).ok()
    });

    let has_relevant_edits = relevant_edits
        .as_ref()
        .map(|edits| !edits.is_empty())
        .unwrap_or(false);

    if !has_relevant_edits {
        // FAST PATH: No edits - return raw bytes directly (zero allocations in this path)
        return (
            StatusCode::OK,
            [
                (header::CONTENT_TYPE, "application/octet-stream"),
                (header::ACCESS_CONTROL_ALLOW_ORIGIN, "*"),
            ],
            bytes.to_vec(),  // Only allocation: convert Bytes to Vec for response
        ).into_response();
    }

    // SLOW PATH: Apply edits
    let f32_slice = match validate_tile_bytes(&bytes, expected_pixels) {
        Ok(slice) => slice,
        Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, e).into_response(),
    };

    // Copy to mutable grid (ALLOCATION 1)
    let mut grid: Vec<f32> = f32_slice.to_vec();

    // Apply edits
    if let Some(edits) = relevant_edits {
        if let Err(e) = apply_edits_to_tile(
            &mut grid,
            info.tile_width as usize,
            info.tile_height as usize,
            &tile_gt,
            &edits,
            Some(HARDCODED_NODATA_F32),
        ) {
            log::warn!("Failed to apply edits to tile z={}/x={}/y={}: {}", z, x, y, e);
        }
    }

    // Encode back to bytes (ALLOCATION 2)
    let out_bytes = encode_f32_tile(&grid);

    (
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "application/octet-stream"),
            (header::ACCESS_CONTROL_ALLOW_ORIGIN, "*"),
        ],
        out_bytes,
    ).into_response()
}
```

### Step 4: Optimize Edit ID Generation

**File**: `src/editing/mod.rs`

```rust
// Before (slow - uses write! macro in loop):
fn generate_edit_id() -> String {
    use rand::RngCore;
    use std::fmt::Write;

    let mut bytes = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut bytes);

    let mut out = String::with_capacity(32);
    for b in bytes {
        write!(&mut out, "{:02x}", b).expect("write to String cannot fail");
    }
    out
}

// After (fast - use hex crate or lookup table):
fn generate_edit_id() -> String {
    use rand::RngCore;

    const HEX_CHARS: &[u8; 16] = b"0123456789abcdef";

    let mut bytes = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut bytes);

    let mut out = String::with_capacity(32);
    for b in bytes {
        out.push(HEX_CHARS[(b >> 4) as usize] as char);
        out.push(HEX_CHARS[(b & 0x0f) as usize] as char);
    }
    out
}
```

Or add `hex` crate:

```rust
fn generate_edit_id() -> String {
    use rand::RngCore;
    let mut bytes = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut bytes);
    hex::encode(bytes)
}
```

### Step 5: Add #[must_use] Attributes

**File**: `src/editing/mod.rs`

```rust
impl EditSession {
    #[must_use]
    pub fn snapshot(&self) -> Result<EditsSnapshot, String> { ... }

    #[must_use]
    pub fn upsert(&mut self, ...) -> Result<EditFeature, String> { ... }

    #[must_use]
    pub fn remove(&mut self, ...) -> Result<(), String> { ... }

    #[must_use]
    pub fn set_layer_order(&mut self, ...) -> Result<(), String> { ... }

    // ... other Result-returning methods
}
```

**File**: `src/processing/cog.rs`

```rust
#[must_use]
pub fn read_cog_metadata(cog_path: &str) -> Result<CogMetadata, String> { ... }

#[must_use]
pub fn convert_to_cog(input_path: &str, output_path: &str) -> Result<CogConversionResult, String> { ... }
```

## Files Modified

| File                        | Changes                                             |
| --------------------------- | --------------------------------------------------- |
| `src/tile_server/server.rs` | Optimize tile decode/encode, fast path for no edits |
| `src/editing/mod.rs`        | Optimize `generate_edit_id()`, add `#[must_use]`    |
| `src/processing/cog.rs`     | Add `#[must_use]`                                   |
| `Cargo.toml`                | (Optional) Add `hex = "0.4"`                        |

## Verification

```bash
cd rust-backend
cargo build
cargo test
cargo clippy -- -D warnings

# Optional: Run benchmarks if available
cargo bench --bench tile_rendering
```

## Performance Expectations

| Metric                            | Before             | After                      |
| --------------------------------- | ------------------ | -------------------------- |
| Allocations per tile (no edits)   | 768KB              | ~256KB (just response Vec) |
| Allocations per tile (with edits) | 768KB              | 512KB                      |
| Edit ID generation                | ~1us (write! loop) | ~100ns (lookup table)      |

## Future Optimizations (Not In Scope)

1. **Tile caching**: Cache rendered tiles with edit version key
2. **Spatial index for edits**: R-tree instead of linear scan in `relevant_edits()`
3. **SIMD for edit application**: Use packed SIMD for elevation calculations
4. **Zero-copy response**: Return `Bytes` directly instead of `Vec<u8>`

These are deferred as they require more significant changes and profiling to validate benefit.

## Trade-offs

1. **Code complexity**: Fast path adds branching logic
   - Acceptable: The performance benefit is significant

2. **Potential for divergence**: Two code paths (with/without edits)
   - Mitigation: Both paths produce identical output, just different allocation patterns

3. **hex crate dependency**: Optional, only for cleaner ID generation
   - Trade-off: Minimal dependency, can use lookup table instead
