use log::{debug, info};
use regex::Regex;
use std::path::Path;
use std::process::Command;
use utoipa::ToSchema;

#[derive(Debug, serde::Serialize, serde::Deserialize, Clone, PartialEq)]
pub struct CogConversionResult {
    pub output_path: String,
    pub method_used: String,
    pub was_already_cog: bool,
    pub processing_time_ms: u128,
    pub epsg: String,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CogMetadata {
    pub path: String,
    pub epsg: String,              // e.g., "EPSG:26917"
    pub bounds: [f64; 4],          // [min_x, min_y, max_x, max_y]
    pub resolution: [f64; 2],      // [x_res, y_res]
    pub size: [u32; 2],            // [width, height]
    pub elevation_range: [f64; 2], // [min_elevation, max_elevation]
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

pub fn get_cog_metadata(cog_path: &str) -> Result<CogMetadata, String> {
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

    let bands = info["bands"]
        .as_array()
        .ok_or_else(|| "No bands found in GeoTIFF".to_string())?;

    let band_1 = bands
        .first()
        .ok_or_else(|| "Band 1 not found".to_string())?;

    let (min_elev, max_elev) = if let (Some(min), Some(max)) = (
        band_1["min"]
            .as_f64()
            .or(band_1["minimum"].as_f64())
            .or(band_1["computedMin"].as_f64())
            .or(band_1["statistics"]["minimum"].as_f64()),
        band_1["max"]
            .as_f64()
            .or(band_1["maximum"].as_f64())
            .or(band_1["computedMax"].as_f64())
            .or(band_1["statistics"]["maximum"].as_f64()),
    ) {
        (min, max)
    } else {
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
        (
            stats_band["minimum"]
                .as_f64()
                .or(stats_band["min"].as_f64())
                .or(stats_band["statistics"]["minimum"].as_f64())
                .unwrap_or(0.0),
            stats_band["maximum"]
                .as_f64()
                .or(stats_band["max"].as_f64())
                .or(stats_band["statistics"]["maximum"].as_f64())
                .unwrap_or(0.0),
        )
    };

    let wkt = info["coordinateSystem"]["wkt"]
        .as_str()
        .ok_or_else(|| "No coordinate system found in GeoTIFF".to_string())?;

    let epsg_regex =
        Regex::new(r#"ID\["EPSG",(\d+)\]"#).map_err(|e| format!("Regex error: {}", e))?;

    let epsg = epsg_regex
        .captures_iter(wkt)
        .last()
        .and_then(|caps| caps.get(1))
        .map(|m| format!("EPSG:{}", m.as_str()))
        .unwrap_or_else(|| "EPSG:3857".to_string());

    let corner_coords = &info["cornerCoordinates"];
    let bounds = [
        corner_coords["lowerLeft"][0].as_f64().unwrap_or(0.0),
        corner_coords["lowerLeft"][1].as_f64().unwrap_or(0.0),
        corner_coords["upperRight"][0].as_f64().unwrap_or(0.0),
        corner_coords["upperRight"][1].as_f64().unwrap_or(0.0),
    ];

    let geo_transform = &info["geoTransform"];
    let resolution = [
        geo_transform[1].as_f64().unwrap_or(1.0).abs(),
        geo_transform[5].as_f64().unwrap_or(1.0).abs(),
    ];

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

pub fn convert_to_cog(input_path: &str, output_path: &str) -> Result<CogConversionResult, String> {
    info!("COG Pipeline: Starting conversion for {}", input_path);
    let start = std::time::Instant::now();
    let input = Path::new(input_path);
    let output = Path::new(output_path);

    if !input.exists() {
        return Err(format!("Input file not found: {}", input_path));
    }

    if output.exists() {
        let output_len = std::fs::metadata(output).map(|m| m.len()).unwrap_or(0);
        if output_len > 0 {
            let metadata = get_cog_metadata(output_path)?;
            return Ok(CogConversionResult {
                output_path: output_path.to_string(),
                method_used: "cached_output".to_string(),
                was_already_cog: false,
                processing_time_ms: start.elapsed().as_millis(),
                epsg: metadata.epsg,
            });
        }
    }

    let info = analyze_geotiff(input)?;

    if info.is_cog {
        if input != output {
            std::fs::copy(input, output).map_err(|e| format!("Failed to copy COG: {}", e))?;
        }
        let metadata = get_cog_metadata(output_path)?;
        return Ok(CogConversionResult {
            output_path: output_path.to_string(),
            method_used: "already_cog".to_string(),
            was_already_cog: true,
            processing_time_ms: start.elapsed().as_millis(),
            epsg: metadata.epsg,
        });
    }

    // Default to full GDAL COG conversion for reliability in standalone mode
    run_gdal_cog_conversion(input, output)?;

    let metadata = get_cog_metadata(output_path)?;
    Ok(CogConversionResult {
        output_path: output_path.to_string(),
        method_used: "gdal_cog_full".to_string(),
        was_already_cog: false,
        processing_time_ms: start.elapsed().as_millis(),
        epsg: metadata.epsg,
    })
}

#[cfg(test)]
mod tests {
    use super::CogMetadata;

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
        return Err(format!("gdal_translate COG failed: {}", stderr));
    }

    Ok(())
}
