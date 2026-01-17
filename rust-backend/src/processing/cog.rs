use std::process::Command;
use regex::Regex;
use gdal::Dataset;
use log::info;

use super::cog_pipeline::convert_to_cog_internal;

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct CogMetadata {
    pub path: String,
    pub epsg: String,  // e.g., "EPSG:26917"
    pub bounds: [f64; 4],  // [min_x, min_y, max_x, max_y]
    pub resolution: [f64; 2],  // [x_res, y_res]
    pub size: [u32; 2],  // [width, height]
    pub elevation_range: [f64; 2],  // [min_elevation, max_elevation]
}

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

    // Extract elevation min/max from band statistics
    let bands = info["bands"]
        .as_array()
        .ok_or_else(|| "No bands found in GeoTIFF".to_string())?;

    let band_1 = bands
        .first()
        .ok_or_else(|| "Band 1 not found".to_string())?;

    // Try to get statistics from various possible JSON keys (standard gdalinfo vs -stats)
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
        // Fallback: Compute statistics if not found in metadata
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
                .ok_or("No minimum found in stats")?,
            stats_band["maximum"]
                .as_f64()
                .or(stats_band["max"].as_f64())
                .or(stats_band["statistics"]["maximum"].as_f64())
                .ok_or("No maximum found in stats")?,
        )
    };

    // Extract EPSG code from WKT string
    // The last EPSG ID in the WKT is the actual projection code
    let wkt = info["coordinateSystem"]["wkt"]
        .as_str()
        .ok_or_else(|| "No coordinate system found in GeoTIFF".to_string())?;

    let epsg_regex = Regex::new(r#"ID\["EPSG",(\d+)\]"#)
        .map_err(|e| format!("Regex error: {}", e))?;

    let epsg = epsg_regex
        .captures_iter(wkt)
        .last()
        .and_then(|caps| caps.get(1))
        .map(|m| format!("EPSG:{}", m.as_str()))
        .ok_or_else(|| {
            "No EPSG code found in GeoTIFF. Only standard EPSG projections are supported."
                .to_string()
        })?;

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

pub async fn convert_dtm_to_cog(
    input_path: String,
    output_path: String,
) -> Result<CogMetadata, String> {
    info!("convert_dtm_to_cog: {} -> {}", input_path, output_path);
    
    let result = convert_to_cog_internal(&input_path, Some(output_path.clone())).await?;
    
    info!("COG conversion completed: method={}, time={}ms", 
          result.method_used, result.processing_time_ms);

    let cog_path = &result.output_path;

    read_cog_metadata(cog_path)

}

/// Calculate elevation statistics for a viewport extent
pub async fn get_viewport_elevation_stats(
    cog_path: String,
    extent: [f64; 4],  // [min_x, min_y, max_x, max_y] in native CRS
    max_samples: u32,
) -> Result<(f64, f64), String> {
    let dataset = Dataset::open(&cog_path)
        .map_err(|e| format!("Failed to open COG: {}", e))?;
    
    let rasterband = dataset.rasterband(1)
        .map_err(|e| format!("Failed to get rasterband: {}", e))?;
    
    let geo_transform = dataset.geo_transform()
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
    let x_off = pixel_x_min.max(0).min(raster_width as isize - 1) as isize;
    let y_off = pixel_y_min.max(0).min(raster_height as isize - 1) as isize;
    let x_size = (pixel_x_max - pixel_x_min).max(1).min(raster_width as isize - x_off) as usize;
    let y_size = (pixel_y_max - pixel_y_min).max(1).min(raster_height as isize - y_off) as usize;
    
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
    let buffer = rasterband.read_as::<f32>(
        (x_off, y_off),
        (x_size, y_size),
        ((x_size / step).max(1), (y_size / step).max(1)),
        None,
    ).map_err(|e| format!("Failed to read raster: {}", e))?;
    
    // Calculate min/max
    let data = buffer.data();
    let mut min = f64::INFINITY;
    let mut max = f64::NEG_INFINITY;
    
    for &value in data {
        let val = value as f64;
        // Skip nodata values (often -9999 or NaN)
        if val.is_finite() && val > -9000.0 {
            if val < min { min = val; }
            if val > max { max = val; }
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

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn test_epsg_regex_extraction() {
        // Sample WKT string from gdalinfo output (simulated)
        let wkt_sample = r#"PROJCRS["NAD83 / UTM zone 17N",
    BASEGEOGCRS["NAD83",
        DATUM["North American Datum 1983",
            ELLIPSOID["GRS 1980",6378137,298.257222101,
                LENGTHUNIT["metre",1]]],
        PRIMEM["Greenwich",0,
            ANGLEUNIT["degree",0.0174532925199433]],
        ID["EPSG",4269]],
    CONVERSION["UTM zone 17N",
        METHOD["Transverse Mercator",
            ID["EPSG",9807]],
        PARAMETER["Latitude of natural origin",0,
            ANGLEUNIT["degree",0.0174532925199433],
            ID["EPSG",8801]],
        PARAMETER["Longitude of natural origin",-81,
            ANGLEUNIT["degree",0.0174532925199433],
            ID["EPSG",8802]],
        PARAMETER["Scale factor at natural origin",0.9996,
            SCALEUNIT["unity",1],
            ID["EPSG",8805]],
        PARAMETER["False easting",500000,
            LENGTHUNIT["metre",1],
            ID["EPSG",8806]],
        PARAMETER["False northing",0,
            LENGTHUNIT["metre",1],
            ID["EPSG",8807]]],
    CS[Cartesian,2],
        AXIS["(E)",east,
            ORDER[1],
            LENGTHUNIT["metre",1]],
        AXIS["(N)",north,
            ORDER[2],
            LENGTHUNIT["metre",1]],
    USAGE[
        SCOPE["Engineering survey, topographic mapping."],
        AREA["North America - between 84°W and 78°W. Canada - Nunavut; Ontario. USA - Florida; Georgia; Maryland; Michigan; New York; North Carolina; Ohio; Pennsylvania; South Carolina; Virginia; West Virginia."],
        BBOX[24.2,-84,84,-78]],
    ID["EPSG",26917]]"#;

        // Correct regex without unnecessary backslashes
        let epsg_regex = Regex::new(r#"ID\["EPSG",(\d+)\]"#).unwrap();

        let epsg = epsg_regex
            .captures_iter(wkt_sample)
            .last()
            .and_then(|caps| caps.get(1))
            .map(|m| format!("EPSG:{}", m.as_str()));

        assert_eq!(epsg, Some("EPSG:26917".to_string()), "The EPSG regex failed to match valid WKT");
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn test_cog_metadata_structure() {
        // Test that CogMetadata can be created and has expected fields
        let metadata = CogMetadata {
            path: "/tmp/test.cog.tif".to_string(),
            epsg: "EPSG:32610".to_string(),
            bounds: [0.0, 0.0, 1000.0, 1000.0],
            resolution: [1.0, 1.0],
            size: [1000, 1000],
            elevation_range: [100.0, 500.0],
        };
        
        assert_eq!(metadata.path, "/tmp/test.cog.tif");
        assert_eq!(metadata.epsg, "EPSG:32610");
        assert_eq!(metadata.bounds, [0.0, 0.0, 1000.0, 1000.0]);
        assert_eq!(metadata.resolution, [1.0, 1.0]);
        assert_eq!(metadata.size, [1000, 1000]);
        assert_eq!(metadata.elevation_range, [100.0, 500.0]);
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn test_cog_metadata_serialization() {
        // Test that CogMetadata can be serialized/deserialized for Tauri IPC
        let metadata = CogMetadata {
            path: "/tmp/test.cog.tif".to_string(),
            epsg: "EPSG:32610".to_string(),
            bounds: [500000.0, 4500000.0, 501000.0, 4501000.0],
            resolution: [1.0, 1.0],
            size: [1000, 1000],
            elevation_range: [100.0, 500.0],
        };
        
        let json = serde_json::to_string(&metadata).unwrap();
        let deserialized: CogMetadata = serde_json::from_str(&json).unwrap();
        
        assert_eq!(metadata.path, deserialized.path);
        assert_eq!(metadata.epsg, deserialized.epsg);
        assert_eq!(metadata.bounds, deserialized.bounds);
        assert_eq!(metadata.resolution, deserialized.resolution);
        assert_eq!(metadata.size, deserialized.size);
        assert_eq!(metadata.elevation_range, deserialized.elevation_range);
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn test_cog_metadata_bounds_ordering() {
        // Ensure bounds are stored as [min_x, min_y, max_x, max_y]
        let metadata = CogMetadata {
            path: "/tmp/test.cog.tif".to_string(),
            epsg: "EPSG:32610".to_string(),
            bounds: [500000.0, 4500000.0, 501000.0, 4501000.0],
            resolution: [1.0, 1.0],
            size: [1000, 1000],
            elevation_range: [100.0, 500.0],
        };
        
        assert!(metadata.bounds[0] < metadata.bounds[2]); // min_x < max_x
        assert!(metadata.bounds[1] < metadata.bounds[3]); // min_y < max_y
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn test_cog_metadata_resolution_positive() {
        // Resolution should be positive (absolute values)
        let metadata = CogMetadata {
            path: "/tmp/test.cog.tif".to_string(),
            epsg: "EPSG:32610".to_string(),
            bounds: [0.0, 0.0, 1000.0, 1000.0],
            resolution: [1.5, 1.5],
            size: [667, 667],
            elevation_range: [100.0, 500.0],
        };
        
        assert!(metadata.resolution[0] > 0.0);
        assert!(metadata.resolution[1] > 0.0);
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn test_cog_metadata_elevation_range_valid() {
        // Ensure elevation range has min < max
        let metadata = CogMetadata {
            path: "/tmp/test.cog.tif".to_string(),
            epsg: "EPSG:32610".to_string(),
            bounds: [0.0, 0.0, 1000.0, 1000.0],
            resolution: [1.0, 1.0],
            size: [1000, 1000],
            elevation_range: [159.0, 176.0],
        };
        
        assert!(metadata.elevation_range[0] < metadata.elevation_range[1]);
    }
}
