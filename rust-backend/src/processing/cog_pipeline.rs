use log::{debug, info, warn};
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, serde::Serialize)]
pub struct CogConversionResult {
    pub output_path: String,
    pub method_used: String,
    pub was_already_cog: bool,
    pub processing_time_ms: u128,
}

#[derive(Debug)]
struct TiffInfo {
    is_cog: bool,
    is_tiled: bool,
    has_overviews: bool,
    block_size: Option<(u32, u32)>,
}

fn analyze_geotiff(path: &Path) -> Result<TiffInfo, String> {
    debug!("Analyzing GeoTIFF structure: {:?}", path);
    
    let output = Command::new("gdalinfo")
        .arg(path)
        .output()
        .map_err(|e| format!("Failed to run gdalinfo: {}", e))?;

    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).to_string());
    }

    let info_text = String::from_utf8_lossy(&output.stdout);

    let is_cog = info_text.contains("LAYOUT=COG");
    debug!("  is_cog: {}", is_cog);

    let (is_tiled, block_size) = if let Some(block_line) = info_text.lines().find(|l| l.contains("Block=")) {
        if let Some(block_str) = block_line.split("Block=").nth(1) {
            if let Some(dims) = block_str.split_whitespace().next() {
                // Parsing: "Band 1 Block=512x512 Type=..." -> extract "512x512"
                if let Some((width, height)) = dims.split_once('x') {
                    if let (Ok(w), Ok(h)) = (width.parse::<u32>(), height.parse::<u32>()) {
                        debug!("  block_size: {}x{}", w, h);
                        let tiled = w == h && w > 1;
                        debug!("  is_tiled: {} (square blocks > 1)", tiled);
                        (tiled, Some((w, h)))
                    } else {
                        debug!("  is_tiled: false (failed to parse block dimensions)");
                        (false, None)
                    }
                } else {
                    debug!("  is_tiled: false (no 'x' separator in block size)");
                    (false, None)
                }
            } else {
                debug!("  is_tiled: false (no block dimensions found)");
                (false, None)
            }
        } else {
            debug!("  is_tiled: false (no Block= found)");
            (false, None)
        }
    } else {
        debug!("  is_tiled: false (no Block line in gdalinfo output)");
        (false, None)
    };

    let has_overviews = info_text.contains("Overviews:");
    debug!("  has_overviews: {}", has_overviews);

    Ok(TiffInfo {
        is_cog,
        is_tiled,
        has_overviews,
        block_size,
    })
}

pub async fn convert_to_cog_internal(
    input_path: &str,
    output_path: Option<String>,
) -> Result<CogConversionResult, String> {
    info!("COG Pipeline: Starting conversion for {}", input_path);
    let start = std::time::Instant::now();
    let input = Path::new(input_path);

    if !input.exists() {
        warn!("COG Pipeline: Input file not found: {}", input_path);
        return Err(format!("Input file not found: {}", input_path));
    }

    let output = if let Some(out) = output_path {
        debug!("Using custom output path: {}", out);
        PathBuf::from(out)
    } else {
        let stem = input.file_stem().unwrap().to_string_lossy();
        let default_out = input.with_file_name(format!("{}.cog.tif", stem));
        debug!("Using default output path: {:?}", default_out);
        default_out
    };

    if output.exists() {
        let output_len = std::fs::metadata(&output)
            .map(|m| m.len())
            .unwrap_or(0);

        if output_len > 0 {
            let elapsed = start.elapsed().as_millis();
            info!(
                "COG Pipeline: Output already exists, skipping conversion: {:?}",
                output
            );

            return Ok(CogConversionResult {
                output_path: output.to_string_lossy().to_string(),
                method_used: "cached_output".to_string(),
                was_already_cog: false,
                processing_time_ms: elapsed,
            });
        }

        warn!(
            "COG Pipeline: Output exists but is empty, regenerating: {:?}",
            output
        );
    }

    let info = analyze_geotiff(input)?;
    debug!("Analysis complete: {:?}", info);

    if info.is_cog {
        info!("COG Pipeline: File is already a COG, using as-is");
        if input != output {
            debug!("Copying {} -> {:?}", input_path, output);
            std::fs::copy(input, &output)
                .map_err(|e| format!("Failed to copy COG: {}", e))?;
        }
        let elapsed = start.elapsed().as_millis();
        info!("COG Pipeline: Completed in {}ms (method: already_cog)", elapsed);
        return Ok(CogConversionResult {
            output_path: output.to_string_lossy().to_string(),
            method_used: "already_cog".to_string(),
            was_already_cog: true,
            processing_time_ms: elapsed,
        });
    }

    if info.is_tiled && info.has_overviews {
        info!("COG Pipeline: File is tiled ({:?}) and has overviews - using cogger_direct (fastest path)", info.block_size);
        debug!("Running cogger byte-reshuffling on existing tiles+overviews");
        run_cogger(input, &output)?;
        let elapsed = start.elapsed().as_millis();
        info!("COG Pipeline: Completed in {}ms (method: cogger_direct)", elapsed);
        return Ok(CogConversionResult {
            output_path: output.to_string_lossy().to_string(),
            method_used: "cogger_direct".to_string(),
            was_already_cog: false,
            processing_time_ms: elapsed,
        });
    }

    if info.is_tiled && !info.has_overviews {
        info!("COG Pipeline: File is tiled but missing overviews - adding overviews then using cogger");
        debug!("Step 1: Adding overviews to tiled file");
        let temp_with_overviews = add_overviews(input)?;
        debug!("Step 2: Running cogger on tiled+overview file");
        run_cogger(&temp_with_overviews, &output)?;
        std::fs::remove_file(&temp_with_overviews).ok();
        debug!("Cleaned up temp file: {:?}", temp_with_overviews);
        let elapsed = start.elapsed().as_millis();
        info!("COG Pipeline: Completed in {}ms (method: add_overviews_then_cogger)", elapsed);
        return Ok(CogConversionResult {
            output_path: output.to_string_lossy().to_string(),
            method_used: "add_overviews_then_cogger".to_string(),
            was_already_cog: false,
            processing_time_ms: elapsed,
        });
    }

    if !info.is_tiled && info.has_overviews {
        info!("COG Pipeline: File has overviews but not tiled - adding tiling then using cogger");
        debug!("Step 1: Adding tiling to file with overviews");
        let temp_tiled = add_tiling(input)?;
        debug!("Step 2: Running cogger on tiled+overview file");
        run_cogger(&temp_tiled, &output)?;
        std::fs::remove_file(&temp_tiled).ok();
        debug!("Cleaned up temp file: {:?}", temp_tiled);
        let elapsed = start.elapsed().as_millis();
        info!("COG Pipeline: Completed in {}ms (method: add_tiling_then_cogger)", elapsed);
        return Ok(CogConversionResult {
            output_path: output.to_string_lossy().to_string(),
            method_used: "add_tiling_then_cogger".to_string(),
            was_already_cog: false,
            processing_time_ms: elapsed,
        });
    }

    info!("COG Pipeline: File missing both tiles and overviews - using full GDAL COG conversion");
    debug!("Running GDAL COG conversion (DEFLATE, predictor=3)");
    run_gdal_cog_conversion(input, &output)?;
    let elapsed = start.elapsed().as_millis();
    info!("COG Pipeline: Completed in {}ms (method: gdal_cog_full)", elapsed);
    Ok(CogConversionResult {
        output_path: output.to_string_lossy().to_string(),
        method_used: "gdal_cog_full".to_string(),
        was_already_cog: false,
        processing_time_ms: elapsed,
    })
}

fn run_cogger(input: &Path, output: &Path) -> Result<(), String> {
    debug!("Running cogger: {:?} -> {:?}", input, output);
    let cogger_path = std::env::var("HOME")
        .map(|h| format!("{}/go/bin/cogger", h))
        .unwrap_or_else(|_| "cogger".to_string());

    debug!("Cogger path: {}", cogger_path);

    let result = Command::new(&cogger_path)
        .arg("-output")
        .arg(output)
        .arg(input)
        .output()
        .map_err(|e| format!("Failed to run cogger: {}", e))?;

    if !result.status.success() {
        let stderr = String::from_utf8_lossy(&result.stderr);
        warn!("Cogger failed: {}", stderr);
        return Err(format!("cogger failed: {}", stderr));
    }

    debug!("Cogger completed successfully");
    Ok(())
}

fn add_overviews(input: &Path) -> Result<PathBuf, String> {
    debug!("Adding overviews to: {:?}", input);
    let temp = input.with_extension("temp_with_overviews.tif");
    debug!("Creating temp file: {:?}", temp);
    
    std::fs::copy(input, &temp)
        .map_err(|e| format!("Failed to create temp file: {}", e))?;

    debug!("Running gdaladdo with levels: 2, 4, 8, 16");
    let result = Command::new("gdaladdo")
        .arg("-r")
        .arg("cubic")
        .arg(&temp)
        .args(["2", "4", "8", "16"])
        .output()
        .map_err(|e| format!("Failed to run gdaladdo: {}", e))?;

    if !result.status.success() {
        std::fs::remove_file(&temp).ok();
        let stderr = String::from_utf8_lossy(&result.stderr);
        warn!("gdaladdo failed: {}", stderr);
        return Err(format!("gdaladdo failed: {}", stderr));
    }

    debug!("Overviews added successfully");
    Ok(temp)
}

fn add_tiling(input: &Path) -> Result<PathBuf, String> {
    debug!("Adding tiling to: {:?}", input);
    let temp = input.with_extension("temp_tiled.tif");
    debug!("Creating tiled temp file: {:?}", temp);

    debug!("Running gdal_translate with TILED=YES, BLOCKXSIZE=512, BLOCKYSIZE=512");
    let result = Command::new("gdal_translate")
        .arg("-of")
        .arg("GTiff")
        .arg("-co")
        .arg("TILED=YES")
        .arg("-co")
        .arg("BLOCKXSIZE=512")
        .arg("-co")
        .arg("BLOCKYSIZE=512")
        .arg("-co")
        .arg("COMPRESS=DEFLATE")
        .arg(input)
        .arg(&temp)
        .output()
        .map_err(|e| format!("Failed to run gdal_translate: {}", e))?;

    if !result.status.success() {
        std::fs::remove_file(&temp).ok();
        let stderr = String::from_utf8_lossy(&result.stderr);
        warn!("gdal_translate failed: {}", stderr);
        return Err(format!("gdal_translate failed: {}", stderr));
    }

    debug!("Tiling added successfully");
    Ok(temp)
}

/// DEFLATE compression with predictor=3 (floating point) for compatibility
fn run_gdal_cog_conversion(input: &Path, output: &Path) -> Result<(), String> {
    debug!("Running full GDAL COG conversion: {:?} -> {:?}", input, output);
    debug!("Settings: DEFLATE compression, predictor=3 (float), 512 blocks, ALL_CPUS, CUBIC overviews");
    
    let result = Command::new("gdal_translate")
        .args([
            "-of", "COG",
            "-co", "COMPRESS=DEFLATE",
            "-co", "BLOCKSIZE=512",
            "-co", "NUM_THREADS=ALL_CPUS",
            "-co", "OVERVIEW_RESAMPLING=CUBIC",
            "-co", "OVERVIEWS=AUTO",
        ])
        .arg(input)
        .arg(output)
        .output()
        .map_err(|e| format!("Failed to run gdal_translate: {}", e))?;

    if !result.status.success() {
        let stderr = String::from_utf8_lossy(&result.stderr);
        warn!("gdal_translate COG failed: {}", stderr);
        return Err(format!("gdal_translate COG failed: {}", stderr));
    }

    debug!("GDAL COG conversion completed successfully");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cog_pipeline::convert_to_cog;
    use tempfile::tempdir;

    #[test]
    fn test_convert_to_cog_uses_cached_output() {
        let dir = tempdir().unwrap();
        let output = dir.path().join("Terrain.cog.tif");

        let input = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests")
            .join("fixtures")
            .join("tile.cog.tif");
        if !input.exists() {
            eprintln!("Skipping test: {} not found", input.display());
            return;
        }

        std::fs::copy(&input, &output).unwrap();

        let result = convert_to_cog(
            input.to_str().unwrap(),
            output.to_str().unwrap(),
        )
        .unwrap();

        assert_eq!(result.output_path, output.to_string_lossy().to_string());
        assert_eq!(result.method_used, "cached_output");
    }

    #[test]
    fn test_analyze_cog() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests")
            .join("fixtures")
            .join("tile.cog.tif");
        if !path.exists() {
            eprintln!("Skipping test: {} not found", path.display());
            return;
        }
        let info = analyze_geotiff(&path).unwrap();
        assert!(info.is_cog);
        assert!(info.is_tiled);
        assert!(info.has_overviews);
    }

    #[test]
    fn test_analyze_non_cog() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("test-fixtures")
            .join("sample-project")
            .join("tile.tif");
        if !path.exists() {
            eprintln!("Skipping test: {} not found", path.display());
            return;
        }
        let info = analyze_geotiff(&path).unwrap();
        assert!(!info.is_cog);
        assert!(!info.is_tiled);
        assert!(info.has_overviews);
    }
}
