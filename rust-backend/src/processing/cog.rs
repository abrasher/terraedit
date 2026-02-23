use gdal::Dataset;
use log::{debug, info, warn};
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;
use utoipa::ToSchema;

/// Metadata about a Cloud-Optimized GeoTIFF.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CogMetadata {
    pub path: String,
    pub epsg: String,
    pub bounds: [f64; 4],
    pub resolution: [f64; 2],
    pub size: [u32; 2],
    pub elevation_range: [f64; 2],
}

/// Result of a COG conversion operation.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CogConversionResult {
    pub output_path: String,
    pub method_used: String,
    pub was_already_cog: bool,
    pub processing_time_ms: u128,
    pub epsg: String,
}

/// Read metadata from a COG file.
///
/// Strict: returns error if no EPSG code is found.
#[must_use = "If you ignore the returned metadata, you will drop required EPSG/bounds info"]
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

    let (min_elev, max_elev) = extract_elevation_range(&info, cog_path)?;
    let epsg = extract_epsg(&info)?;
    let bounds = extract_bounds(&info)?;
    let resolution = extract_resolution(&info)?;
    let size = extract_size(&info)?;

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

    let epsg_regex =
        Regex::new(r#"ID\["EPSG",(\d+)\]"#).map_err(|e| format!("Regex error: {}", e))?;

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
    // Some datasets (including our fixtures) omit band stats unless -stats is requested.
    // Keep the JSON-key approach first, then fall back to a separate gdalinfo -stats call.
    if let Some((min, max)) = extract_elevation_range_from_info(info) {
        return Ok((min, max));
    }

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

    if let Some((min, max)) = extract_elevation_range_from_info(&stats_info) {
        return Ok((min, max));
    }

    Err("No minimum/maximum elevation found".to_string())
}

fn extract_elevation_range_from_info(info: &serde_json::Value) -> Option<(f64, f64)> {
    // Standard gdalinfo JSON structure: info["bands"][0]
    let band = info.get("bands")?.as_array()?.first()?;

    let min = band
        .get("min")
        .and_then(|v| v.as_f64())
        .or_else(|| band.get("minimum").and_then(|v| v.as_f64()))
        .or_else(|| band.get("computedMin").and_then(|v| v.as_f64()))
        .or_else(|| {
            band.get("statistics")
                .and_then(|s| s.get("minimum"))
                .and_then(|v| v.as_f64())
        })
        .or_else(|| {
            band.get("metadata")
                .and_then(|m| m.get(""))
                .and_then(|m| m.get("STATISTICS_MINIMUM"))
                .and_then(|v| v.as_str())
                .and_then(|s| s.parse::<f64>().ok())
        })
        .or_else(|| {
            band.get("stats")
                .and_then(|s| s.get("minimum"))
                .and_then(|v| v.as_f64())
        });

    let max = band
        .get("max")
        .and_then(|v| v.as_f64())
        .or_else(|| band.get("maximum").and_then(|v| v.as_f64()))
        .or_else(|| band.get("computedMax").and_then(|v| v.as_f64()))
        .or_else(|| {
            band.get("statistics")
                .and_then(|s| s.get("maximum"))
                .and_then(|v| v.as_f64())
        })
        .or_else(|| {
            band.get("metadata")
                .and_then(|m| m.get(""))
                .and_then(|m| m.get("STATISTICS_MAXIMUM"))
                .and_then(|v| v.as_str())
                .and_then(|s| s.parse::<f64>().ok())
        })
        .or_else(|| {
            band.get("stats")
                .and_then(|s| s.get("maximum"))
                .and_then(|v| v.as_f64())
        });

    match (min, max) {
        (Some(min), Some(max)) => Some((min, max)),
        _ => None,
    }
}

fn extract_bounds(info: &serde_json::Value) -> Result<[f64; 4], String> {
    let corner = &info["cornerCoordinates"];
    let lower_left = corner["lowerLeft"]
        .as_array()
        .ok_or_else(|| "Missing cornerCoordinates.lowerLeft".to_string())?;
    let upper_right = corner["upperRight"]
        .as_array()
        .ok_or_else(|| "Missing cornerCoordinates.upperRight".to_string())?;

    let llx = lower_left
        .first()
        .and_then(|v| v.as_f64())
        .ok_or_else(|| "Missing cornerCoordinates.lowerLeft[0]".to_string())?;
    let lly = lower_left
        .get(1)
        .and_then(|v| v.as_f64())
        .ok_or_else(|| "Missing cornerCoordinates.lowerLeft[1]".to_string())?;
    let urx = upper_right
        .first()
        .and_then(|v| v.as_f64())
        .ok_or_else(|| "Missing cornerCoordinates.upperRight[0]".to_string())?;
    let ury = upper_right
        .get(1)
        .and_then(|v| v.as_f64())
        .ok_or_else(|| "Missing cornerCoordinates.upperRight[1]".to_string())?;

    Ok([llx, lly, urx, ury])
}

fn extract_resolution(info: &serde_json::Value) -> Result<[f64; 2], String> {
    let geo = info["geoTransform"]
        .as_array()
        .ok_or_else(|| "Missing geoTransform".to_string())?;
    let x_res = geo
        .get(1)
        .and_then(|v| v.as_f64())
        .ok_or_else(|| "Missing geoTransform[1]".to_string())?
        .abs();
    let y_res = geo
        .get(5)
        .and_then(|v| v.as_f64())
        .ok_or_else(|| "Missing geoTransform[5]".to_string())?
        .abs();
    Ok([x_res, y_res])
}

fn extract_size(info: &serde_json::Value) -> Result<[u32; 2], String> {
    let size = info["size"]
        .as_array()
        .ok_or_else(|| "Missing size".to_string())?;
    let width = size
        .first()
        .and_then(|v| v.as_u64())
        .ok_or_else(|| "Missing size[0]".to_string())?;
    let height = size
        .get(1)
        .and_then(|v| v.as_u64())
        .ok_or_else(|| "Missing size[1]".to_string())?;

    let width: u32 = width
        .try_into()
        .map_err(|_| format!("Width out of range: {}", width))?;
    let height: u32 = height
        .try_into()
        .map_err(|_| format!("Height out of range: {}", height))?;

    Ok([width, height])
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

    let (is_tiled, block_size) =
        if let Some(block_line) = info_text.lines().find(|l| l.contains("Block=")) {
            if let Some(block_str) = block_line.split("Block=").nth(1) {
                if let Some(dims) = block_str.split_whitespace().next() {
                    if let Some((width, height)) = dims.split_once('x') {
                        if let (Ok(w), Ok(h)) = (width.parse::<u32>(), height.parse::<u32>()) {
                            debug!("  block_size: {}x{}", w, h);
                            let tiled = w == h && w > 1;
                            debug!("  is_tiled: {} (square blocks > 1)", tiled);
                            (tiled, Some((w, h)))
                        } else {
                            (false, None)
                        }
                    } else {
                        (false, None)
                    }
                } else {
                    (false, None)
                }
            } else {
                (false, None)
            }
        } else {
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

/// Convert a GeoTIFF to Cloud-Optimized GeoTIFF format.
///
/// This is the main synchronous entry point for API handlers.
#[must_use = "If you ignore the conversion result, you will drop output path/EPSG/method info"]
pub fn convert_to_cog(input_path: &str, output_path: &str) -> Result<CogConversionResult, String> {
    info!("COG conversion: {} -> {}", input_path, output_path);
    let start = std::time::Instant::now();
    let input = Path::new(input_path);
    let output = Path::new(output_path);

    if !input.exists() {
        return Err(format!("Input file not found: {}", input_path));
    }

    if output.exists() {
        let output_len = std::fs::metadata(output).map(|m| m.len()).unwrap_or(0);
        if output_len > 0 {
            let metadata = read_cog_metadata(output_path)?;
            return Ok(CogConversionResult {
                output_path: output_path.to_string(),
                method_used: "cached_output".to_string(),
                was_already_cog: false,
                processing_time_ms: start.elapsed().as_millis(),
                epsg: metadata.epsg,
            });
        }

        warn!("COG conversion: output exists but empty, regenerating");
        let _ = std::fs::remove_file(output);
    }

    let info = analyze_geotiff(input)?;
    debug!("COG conversion: analysis={:?}", info);

    if info.is_cog {
        if input != output {
            std::fs::copy(input, output).map_err(|e| format!("Failed to copy COG: {}", e))?;
        }
        let metadata = read_cog_metadata(output_path)?;
        return Ok(CogConversionResult {
            output_path: output_path.to_string(),
            method_used: "already_cog".to_string(),
            was_already_cog: true,
            processing_time_ms: start.elapsed().as_millis(),
            epsg: metadata.epsg,
        });
    }

    let temp_dir = output
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(std::env::temp_dir);

    let method_used = if info.is_tiled && info.has_overviews {
        info!(
            "COG conversion: tiled ({:?}) + overviews -> cogger_direct",
            info.block_size
        );
        run_cogger(input, output)?;
        "cogger_direct"
    } else if info.is_tiled && !info.has_overviews {
        info!("COG conversion: tiled + no overviews -> add_overviews_then_cogger");
        let temp = add_overviews(input, &temp_dir)?;
        let res = run_cogger(&temp, output);
        let _ = std::fs::remove_file(&temp);
        res?;
        "add_overviews_then_cogger"
    } else if !info.is_tiled && info.has_overviews {
        info!("COG conversion: overviews + not tiled -> add_tiling_then_cogger");
        let temp = add_tiling(input, &temp_dir)?;
        let res = run_cogger(&temp, output);
        let _ = std::fs::remove_file(&temp);
        res?;
        "add_tiling_then_cogger"
    } else {
        info!("COG conversion: missing tiles + overviews -> gdal_cog_full");
        run_gdal_cog_conversion(input, output)?;
        "gdal_cog_full"
    };

    let metadata = read_cog_metadata(output_path)?;
    Ok(CogConversionResult {
        output_path: output_path.to_string(),
        method_used: method_used.to_string(),
        was_already_cog: false,
        processing_time_ms: start.elapsed().as_millis(),
        epsg: metadata.epsg,
    })
}

/// Async conversion wrapper.
pub async fn convert_to_cog_async(
    input_path: &str,
    output_path: Option<String>,
) -> Result<CogConversionResult, String> {
    let input = input_path.to_string();
    let output = output_path;

    tokio::task::spawn_blocking(move || {
        let out_path = if let Some(out) = output {
            out
        } else {
            let input = Path::new(&input);
            let stem = input
                .file_stem()
                .ok_or_else(|| "input path has no file stem".to_string())?
                .to_string_lossy();
            input
                .with_file_name(format!("{}.cog.tif", stem))
                .to_string_lossy()
                .to_string()
        };
        convert_to_cog(&input, &out_path)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

pub async fn convert_dtm_to_cog(
    input_path: String,
    output_path: String,
) -> Result<CogMetadata, String> {
    info!("convert_dtm_to_cog: {} -> {}", input_path, output_path);

    let result = convert_to_cog(&input_path, &output_path)?;
    info!(
        "COG conversion completed: method={}, time={}ms",
        result.method_used, result.processing_time_ms
    );

    read_cog_metadata(&result.output_path)
}

/// Calculate elevation statistics for a viewport extent.
pub async fn get_viewport_elevation_stats(
    cog_path: String,
    extent: [f64; 4],
    max_samples: u32,
) -> Result<(f64, f64), String> {
    let dataset = Dataset::open(&cog_path).map_err(|e| format!("Failed to open COG: {}", e))?;

    let rasterband = dataset
        .rasterband(1)
        .map_err(|e| format!("Failed to get rasterband: {}", e))?;

    let geo_transform = dataset
        .geo_transform()
        .map_err(|e| format!("Failed to get geotransform: {}", e))?;

    // Convert geographic extent to pixel coordinates
    let (x_res, y_res) = (geo_transform[1], geo_transform[5]);
    let (x_origin, y_origin) = (geo_transform[0], geo_transform[3]);

    let pixel_x_min = ((extent[0] - x_origin) / x_res).floor() as isize;
    let pixel_y_max = ((extent[1] - y_origin) / y_res).floor() as isize; // Note: y_res is negative
    let pixel_x_max = ((extent[2] - x_origin) / x_res).ceil() as isize;
    let pixel_y_min = ((extent[3] - y_origin) / y_res).ceil() as isize;

    // Clamp to raster bounds
    let (raster_width, raster_height) = dataset.raster_size();
    let x_off = pixel_x_min.max(0).min(raster_width as isize - 1);
    let y_off = pixel_y_min.max(0).min(raster_height as isize - 1);
    let x_size = (pixel_x_max - pixel_x_min)
        .max(1)
        .min(raster_width as isize - x_off) as usize;
    let y_size = (pixel_y_max - pixel_y_min)
        .max(1)
        .min(raster_height as isize - y_off) as usize;

    if x_size == 0 || y_size == 0 {
        return Err("Extent does not intersect raster".to_string());
    }

    // Calculate step size for downsampling
    let total_pixels = x_size * y_size;
    let step = if total_pixels > max_samples as usize {
        ((total_pixels as f64 / max_samples as f64).sqrt().ceil() as usize).max(1)
    } else {
        1
    };

    // Read raster data with downsampling
    let buffer = rasterband
        .read_as::<f32>(
            (x_off, y_off),
            (x_size, y_size),
            ((x_size / step).max(1), (y_size / step).max(1)),
            None,
        )
        .map_err(|e| format!("Failed to read raster: {}", e))?;

    // Calculate min/max
    let data = buffer.data();
    let mut min = f64::INFINITY;
    let mut max = f64::NEG_INFINITY;

    for &value in data {
        let val = value as f64;
        // Skip nodata values (often -9999 or NaN)
        if val.is_finite() && val > -9000.0 {
            if val < min {
                min = val;
            }
            if val > max {
                max = val;
            }
        }
    }

    if min.is_infinite() || max.is_infinite() {
        return Err("No valid data found in extent".to_string());
    }

    Ok((min, max))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn test_epsg_regex_extraction_uses_last_id() {
        let wkt_sample = r#"PROJCRS["Example",
    BASEGEOGCRS["NAD83", ID["EPSG",4269]],
    CONVERSION["UTM zone", METHOD["Transverse Mercator", ID["EPSG",9807]]],
    ID["EPSG",26917]]"#;

        let info = serde_json::json!({
            "coordinateSystem": { "wkt": wkt_sample }
        });

        let epsg = extract_epsg(&info).expect("extract epsg");
        assert_eq!(epsg, "EPSG:26917");
    }

    #[test]
    fn cog_metadata_serializes_camel_case_fields() {
        let metadata = CogMetadata {
            path: "/tmp/terrain.cog.tif".to_string(),
            epsg: "EPSG:3857".to_string(),
            bounds: [0.0, 0.0, 1.0, 1.0],
            resolution: [1.0, 1.0],
            size: [256, 256],
            elevation_range: [10.0, 20.0],
        };

        let value = serde_json::to_value(metadata).expect("serialize CogMetadata");

        assert!(value.get("elevationRange").is_some());
        assert!(value.get("elevation_range").is_none());
    }

    #[test]
    fn test_convert_to_cog_uses_cached_output() {
        let dir = tempdir().expect("tempdir");
        let output = dir.path().join("Terrain.cog.tif");

        let input = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests")
            .join("fixtures")
            .join("tile.cog.tif");
        assert!(input.exists(), "Missing test fixture: {}", input.display());

        std::fs::copy(&input, &output).expect("copy fixture");

        let result = convert_to_cog(
            input.to_str().expect("utf-8 input fixture path"),
            output.to_str().expect("utf-8 output path"),
        )
        .expect("convert to cog");

        assert_eq!(result.output_path, output.to_string_lossy().to_string());
        assert_eq!(result.method_used, "cached_output");
    }

    #[test]
    fn test_analyze_cog() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests")
            .join("fixtures")
            .join("tile.cog.tif");
        assert!(path.exists(), "Missing test fixture: {}", path.display());
        let info = analyze_geotiff(&path).expect("analyze geotiff");
        assert!(info.is_cog);
        assert!(info.is_tiled);
        assert!(info.has_overviews);
    }

    #[test]
    fn test_analyze_non_cog() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("tests")
            .join("fixtures")
            .join("projects")
            .join("sample-project")
            .join("tile.tif");
        assert!(path.exists(), "Missing test fixture: {}", path.display());
        let info = analyze_geotiff(&path).expect("analyze geotiff");
        assert!(!info.is_cog);
        assert!(!info.is_tiled);
        assert!(info.has_overviews);
    }
}

fn run_cogger(input: &Path, output: &Path) -> Result<(), String> {
    debug!("Running cogger: {:?} -> {:?}", input, output);
    let cogger_path = std::env::var("HOME")
        .map(|h| format!("{}/go/bin/cogger", h))
        .unwrap_or_else(|_| "cogger".to_string());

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

    Ok(())
}

fn add_overviews(input: &Path, temp_dir: &Path) -> Result<PathBuf, String> {
    let temp = temp_path_in_dir(temp_dir, "temp_with_overviews", "tif");

    std::fs::copy(input, &temp).map_err(|e| format!("Failed to create temp file: {}", e))?;

    let result = Command::new("gdaladdo")
        .arg("-r")
        .arg("cubic")
        .arg(&temp)
        .args(["2", "4", "8", "16"])
        .output()
        .map_err(|e| format!("Failed to run gdaladdo: {}", e))?;

    if !result.status.success() {
        let _ = std::fs::remove_file(&temp);
        let stderr = String::from_utf8_lossy(&result.stderr);
        warn!("gdaladdo failed: {}", stderr);
        return Err(format!("gdaladdo failed: {}", stderr));
    }

    Ok(temp)
}

fn add_tiling(input: &Path, temp_dir: &Path) -> Result<PathBuf, String> {
    let temp = temp_path_in_dir(temp_dir, "temp_tiled", "tif");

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
        let _ = std::fs::remove_file(&temp);
        let stderr = String::from_utf8_lossy(&result.stderr);
        warn!("gdal_translate failed: {}", stderr);
        return Err(format!("gdal_translate failed: {}", stderr));
    }

    Ok(temp)
}

fn run_gdal_cog_conversion(input: &Path, output: &Path) -> Result<(), String> {
    let result = Command::new("gdal_translate")
        .args([
            "-of",
            "COG",
            "-co",
            "COMPRESS=DEFLATE",
            "-co",
            "BLOCKSIZE=512",
            "-co",
            "NUM_THREADS=ALL_CPUS",
            "-co",
            "OVERVIEW_RESAMPLING=CUBIC",
            "-co",
            "OVERVIEWS=AUTO",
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

    Ok(())
}

fn temp_path_in_dir(dir: &Path, prefix: &str, extension: &str) -> PathBuf {
    let id = uuid::Uuid::new_v4();
    dir.join(format!("{}_{}.{}", prefix, id, extension))
}
