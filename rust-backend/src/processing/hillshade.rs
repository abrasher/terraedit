use std::path::Path;
use std::process::Command;

pub fn generate_hillshade(input_path: &str, output_path: &str) -> Result<(), String> {
    // Run gdaldem hillshade
    let output = Command::new("gdaldem")
        .args([
            "hillshade",
            input_path,
            output_path,
            "-z",
            "2",
            "-alt",
            "45",
            "-az",
            "315",
            "-compute_edges",
        ])
        .output()
        .map_err(|e| format!("Failed to run gdaldem hillshade: {}", e))?;

    if !output.status.success() {
        return Err(format!(
            "gdaldem hillshade failed: {}",
            String::from_utf8_lossy(&output.stderr)
        ));
    }

    Ok(())
}

pub fn generate_color_relief(input_path: &str, output_path: &str) -> Result<(), String> {
    // Create a color ramp file in temp directory
    let temp_dir = std::env::temp_dir();
    let color_file = temp_dir.join("color_ramp.txt");

    // Natural terrain color ramp (inspired by topographic maps)
    // Format: elevation% red green blue
    let color_ramp = "nv 0 0 0 0\n\
                      0% 42 100 70\n\
                      10% 65 155 93\n\
                      20% 110 185 110\n\
                      30% 160 210 140\n\
                      40% 200 225 165\n\
                      50% 230 220 170\n\
                      60% 210 195 140\n\
                      70% 190 175 135\n\
                      80% 180 165 130\n\
                      90% 200 200 200\n\
                      100% 255 255 255";

    std::fs::write(&color_file, color_ramp)
        .map_err(|e| format!("Failed to write color ramp file: {}", e))?;

    // Run gdaldem color-relief
    let color_file_str = color_file
        .to_str()
        .ok_or_else(|| "Invalid UTF-8 in color ramp path".to_string())?;
    let output = Command::new("gdaldem")
        .args([
            "color-relief",
            input_path,
            color_file_str,
            output_path,
            "-alpha",
        ])
        .output()
        .map_err(|e| format!("Failed to run gdaldem color-relief: {}", e))?;

    if !output.status.success() {
        return Err(format!(
            "gdaldem color-relief failed: {}",
            String::from_utf8_lossy(&output.stderr)
        ));
    }

    // Clean up temp file
    let _ = std::fs::remove_file(&color_file);

    Ok(())
}

pub async fn generate_hillshade_geotiff(
    dtm_path: String,
    app_data_dir: &Path,
) -> Result<String, String> {
    let hillshade_dir = app_data_dir.join("hillshades");
    std::fs::create_dir_all(&hillshade_dir)
        .map_err(|e| format!("Failed to create directory: {}", e))?;

    // Generate unique filename
    let dtm_filename = Path::new(&dtm_path)
        .file_stem()
        .and_then(|s| s.to_str())
        .ok_or("Invalid DTM filename")?;

    let hillshade_path = hillshade_dir.join(format!("{}_hillshade.tif", dtm_filename));
    let color_relief_path = hillshade_dir.join(format!("{}_color.tif", dtm_filename));

    // Generate both hillshade and color relief
    let hillshade_path_str = hillshade_path
        .to_str()
        .ok_or_else(|| "Invalid UTF-8 in hillshade path".to_string())?;
    let color_relief_path_str = color_relief_path
        .to_str()
        .ok_or_else(|| "Invalid UTF-8 in color relief path".to_string())?;

    generate_hillshade(&dtm_path, hillshade_path_str)?;
    generate_color_relief(&dtm_path, color_relief_path_str)?;

    // Return hillshade path (we'll handle color relief separately)
    Ok(hillshade_path.to_string_lossy().to_string())
}
