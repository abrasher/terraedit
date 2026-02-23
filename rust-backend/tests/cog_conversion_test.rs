use rust_backend::processing::cog::convert_to_cog;
use rust_backend::tile_server::TileServerState;
use std::path::{Path, PathBuf};
use std::process::Command;

fn repo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("CARGO_MANIFEST_DIR should have a parent")
        .to_path_buf()
}

fn fixture(path: &str) -> PathBuf {
    repo_root().join(path)
}

fn read_f32_le(bytes: &[u8], index: usize) -> f32 {
    let start = index * 4;
    let b: [u8; 4] = bytes[start..start + 4]
        .try_into()
        .expect("slice should be 4 bytes");
    f32::from_le_bytes(b)
}

async fn decode_tile_f32(
    state: &TileServerState,
    z: usize,
    tile_x: usize,
    tile_y: usize,
) -> Vec<f32> {
    let ifds = state.tiff.ifds();
    let ifd = ifds
        .as_ref()
        .get(z)
        .unwrap_or_else(|| panic!("missing IFD z={}", z));
    let info = state
        .ifd_info
        .get(z)
        .unwrap_or_else(|| panic!("missing IfdInfo z={}", z));

    let tile = ifd
        .fetch_tile(tile_x, tile_y, &state.reader)
        .await
        .unwrap_or_else(|e| panic!("fetch_tile failed: {}", e));
    let bytes = tile
        .decode(&state.decoder_registry)
        .unwrap_or_else(|e| panic!("decode failed: {}", e));

    let expected_pixels = (info.tile_width as usize) * (info.tile_height as usize);
    assert_eq!(bytes.len(), expected_pixels * 4);

    let mut out = Vec::with_capacity(expected_pixels);
    for i in 0..expected_pixels {
        out.push(read_f32_le(&bytes, i));
    }
    out
}

async fn read_pixel_f32(state: &TileServerState, z: usize, px: u32, py: u32) -> f32 {
    let info = state
        .ifd_info
        .get(z)
        .unwrap_or_else(|| panic!("missing IfdInfo z={}", z));
    let tw = info.tile_width;
    let th = info.tile_height;
    let tx = (px / tw) as usize;
    let ty = (py / th) as usize;
    let ox = (px % tw) as usize;
    let oy = (py % th) as usize;

    let tile = decode_tile_f32(state, z, tx, ty).await;
    let idx = oy * (tw as usize) + ox;
    tile[idx]
}

fn gdalinfo_text(path: &Path) -> String {
    let output = Command::new("gdalinfo")
        .arg(path)
        .output()
        .unwrap_or_else(|e| panic!("failed to run gdalinfo: {}", e));
    assert!(
        output.status.success(),
        "gdalinfo failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8_lossy(&output.stdout).to_string()
}

#[tokio::test]
async fn cog_pipeline_output_decodes_to_sane_f32_tiles() {
    let input = fixture("tests/fixtures/projects/sample-project/tile.tif");
    assert!(input.exists(), "missing fixture: {}", input.display());

    let dir = tempfile::tempdir().unwrap();
    let out = dir.path().join("tile.cog.tif");
    convert_to_cog(input.to_str().unwrap(), out.to_str().unwrap()).unwrap();

    let state = TileServerState::open(out.to_str().unwrap()).await.unwrap();
    let tile = decode_tile_f32(&state, 0, 0, 0).await;

    // Regression guard: with TIFF predictors (e.g. PREDICTOR=3), we observed mostly 0/garbage.
    // Here we just assert we get a healthy distribution of finite elevation values.
    let finite: Vec<f32> = tile.into_iter().filter(|v| v.is_finite()).collect();
    assert!(finite.len() > 1000, "expected many finite values");

    let min = finite.iter().copied().fold(f32::INFINITY, |a, b| a.min(b));
    let max = finite
        .iter()
        .copied()
        .fold(f32::NEG_INFINITY, |a, b| a.max(b));

    assert!(min > 0.0 && min < 10_000.0, "unexpected min: {}", min);
    assert!(max > 0.0 && max < 10_000.0, "unexpected max: {}", max);
    assert!(
        max - min > 0.001,
        "unexpectedly flat tile: {}..{}",
        min,
        max
    );
}

#[tokio::test]
async fn cog_pipeline_output_matches_reference_fixture_sampled_pixels() {
    let input = fixture("tests/fixtures/projects/sample-project/tile.tif");
    let expected_cog = fixture("tests/fixtures/projects/sample-project/tile.cog.tif");
    assert!(
        expected_cog.exists(),
        "missing fixture: {}",
        expected_cog.display()
    );

    let dir = tempfile::tempdir().unwrap();
    let out = dir.path().join("tile.cog.tif");
    convert_to_cog(input.to_str().unwrap(), out.to_str().unwrap()).unwrap();

    let expected_state = TileServerState::open(expected_cog.to_str().unwrap())
        .await
        .unwrap();
    let actual_state = TileServerState::open(out.to_str().unwrap()).await.unwrap();

    let samples: &[(u32, u32)] = &[(0, 0), (100, 100), (500, 500), (1999, 1999)];
    for (px, py) in samples {
        let e = read_pixel_f32(&expected_state, 0, *px, *py).await;
        let a = read_pixel_f32(&actual_state, 0, *px, *py).await;
        assert!(
            e.is_finite(),
            "expected value not finite at ({},{})",
            px,
            py
        );
        assert!(a.is_finite(), "actual value not finite at ({},{})", px, py);
        assert_eq!(
            e.to_bits(),
            a.to_bits(),
            "pixel mismatch at ({},{}): expected {}, got {}",
            px,
            py,
            e,
            a
        );
    }
}

#[test]
fn cog_pipeline_output_has_no_predictor_tag() {
    let input = fixture("tests/fixtures/projects/sample-project/tile.tif");
    let dir = tempfile::tempdir().unwrap();
    let out = dir.path().join("tile.cog.tif");
    convert_to_cog(input.to_str().unwrap(), out.to_str().unwrap()).unwrap();

    let info = gdalinfo_text(&out);
    assert!(
        !info.contains("PREDICTOR="),
        "expected no TIFF predictor; gdalinfo contained PREDICTOR=\n{}",
        info
    );
}
