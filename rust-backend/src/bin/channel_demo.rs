use rust_backend::editing::channel::{
    apply_channel_to_tile, ChannelMode, ChannelSpec, ChannelTileContext, CrossSection,
    CrossSectionPoint,
};
use rust_backend::editing::coords::GeoTransform;

use gdal::raster::Buffer;
use gdal::{spatial_ref::SpatialRef, DriverManager};
use image::{ImageBuffer, Luma, Rgb, RgbImage};
use std::path::{Path, PathBuf};

fn main() {
    let out_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("target")
        .join("channel_demo");
    std::fs::create_dir_all(&out_dir).expect("create output dir");

    let grid_size: usize = 512;
    let pixel_size: f64 = 1.0;
    let gt = GeoTransform {
        origin_x: 0.0,
        pixel_width: pixel_size,
        origin_y: grid_size as f64 * pixel_size,
        pixel_height: -pixel_size,
    };

    // Synthetic terrain: flat plane
    let mut terrain: Vec<f32> = Vec::with_capacity(grid_size * grid_size);
    for row in 0..grid_size {
        for col in 0..grid_size {
            let base = 100.0_f32;
            let _ = (row, col);
            terrain.push(base);
        }
    }

    // Define cross-sections (organic/asymmetric).
    // Left side: 30m, right side: 20m.
    let start_xs = CrossSection {
        points: vec![
            CrossSectionPoint {
                offset_m: -30.0,
                elevation_m: 100.0,
            },
            CrossSectionPoint {
                offset_m: -22.0,
                elevation_m: 99.2,
            },
            CrossSectionPoint {
                offset_m: -15.0,
                elevation_m: 98.0,
            },
            CrossSectionPoint {
                offset_m: -8.0,
                elevation_m: 96.2,
            },
            CrossSectionPoint {
                offset_m: 0.0,
                elevation_m: 97.0,
            },
            CrossSectionPoint {
                offset_m: 6.0,
                elevation_m: 96.4,
            },
            CrossSectionPoint {
                offset_m: 12.0,
                elevation_m: 97.8,
            },
            CrossSectionPoint {
                offset_m: 16.0,
                elevation_m: 99.0,
            },
            CrossSectionPoint {
                offset_m: 20.0,
                elevation_m: 100.0,
            },
        ],
    };

    let end_xs = CrossSection {
        points: vec![
            CrossSectionPoint {
                offset_m: -30.0,
                elevation_m: 100.0,
            },
            CrossSectionPoint {
                offset_m: -24.0,
                elevation_m: 99.4,
            },
            CrossSectionPoint {
                offset_m: -16.0,
                elevation_m: 98.4,
            },
            CrossSectionPoint {
                offset_m: -8.0,
                elevation_m: 96.8,
            },
            CrossSectionPoint {
                offset_m: 0.0,
                elevation_m: 96.0,
            },
            CrossSectionPoint {
                offset_m: 5.0,
                elevation_m: 96.4,
            },
            CrossSectionPoint {
                offset_m: 10.0,
                elevation_m: 97.6,
            },
            CrossSectionPoint {
                offset_m: 15.0,
                elevation_m: 99.0,
            },
            CrossSectionPoint {
                offset_m: 20.0,
                elevation_m: 100.0,
            },
        ],
    };

    // Curving centerline across the tile (world coordinates)
    let mut centerline = Vec::new();
    let start = (60.0_f64, 90.0_f64);
    let end = (452.0_f64, 430.0_f64);
    let ctrl1 = (180.0_f64, 20.0_f64);
    let ctrl2 = (330.0_f64, 500.0_f64);
    let steps = 64;
    for i in 0..=steps {
        let t = (i as f64) / (steps as f64);
        let u = 1.0 - t;
        // Cubic Bezier
        let x = u * u * u * start.0
            + 3.0 * u * u * t * ctrl1.0
            + 3.0 * u * t * t * ctrl2.0
            + t * t * t * end.0;
        let y = u * u * u * start.1
            + 3.0 * u * u * t * ctrl1.1
            + 3.0 * u * t * t * ctrl2.1
            + t * t * t * end.1;
        centerline.push((x, y));
    }

    let base_tif = out_dir.join("base_terrain.tif");
    let cut_tif = out_dir.join("after_cut.tif");
    let fill_tif = out_dir.join("after_fill.tif");

    write_float32_geotiff(&base_tif, &terrain, grid_size, grid_size, &gt);

    // Cut
    let mut cut_terrain = terrain.clone();
    let channel_cut = ChannelSpec::new(
        centerline.clone(),
        ChannelMode::Cut,
        start_xs.clone(),
        end_xs.clone(),
    )
    .expect("build cut ChannelSpec");
    apply_channel_to_tile(
        &mut cut_terrain,
        grid_size,
        grid_size,
        &gt,
        &channel_cut,
        None,
    )
    .expect("apply cut");
    write_float32_geotiff(&cut_tif, &cut_terrain, grid_size, grid_size, &gt);

    // Fill output is kept for convenience but matches cut output in this demo.
    write_float32_geotiff(&fill_tif, &cut_terrain, grid_size, grid_size, &gt);

    // PNGs
    let before_png = out_dir.join("before.png");
    let after_cut_png = out_dir.join("after_cut.png");
    let after_fill_png = out_dir.join("after_fill.png");
    let diff_cut_png = out_dir.join("diff_cut.png");
    let demo_png = out_dir.join("demo.png");
    let xs_start_png = out_dir.join("xs_start.png");
    let xs_mid_png = out_dir.join("xs_mid.png");
    let xs_end_png = out_dir.join("xs_end.png");

    write_grid_png(&before_png, &terrain, grid_size, grid_size);
    write_grid_png(&after_cut_png, &cut_terrain, grid_size, grid_size);
    write_grid_png(&after_fill_png, &cut_terrain, grid_size, grid_size);
    write_diff_png(&diff_cut_png, &terrain, &cut_terrain, grid_size, grid_size);

    // Hillshade for easier visual inspection.
    // We generate hillshade from the cut GeoTIFF using gdaldem, then write demo.png.
    if let Err(e) = write_hillshade_png(&cut_tif, &demo_png) {
        eprintln!("Failed to write hillshade demo.png: {}", e);
    }

    // Cross-section reference plots.
    // Show original terrain (flat) and channel surface at start/mid/end stations.
    let ctx_plot = ChannelTileContext::from_spec(&channel_cut, 0.25);
    write_cross_section_reference_pngs(
        &ctx_plot,
        100.0,
        -30.0,
        20.0,
        0.25,
        &xs_start_png,
        &xs_mid_png,
        &xs_end_png,
    );

    println!("Demo outputs written to {}", out_dir.display());
    println!("  GeoTIFFs: base_terrain.tif, after_cut.tif, after_fill.tif");
    println!(
        "  PNGs: before.png, after_cut.png, after_fill.png, diff_cut.png, demo.png, xs_start.png, xs_mid.png, xs_end.png"
    );
}

#[allow(clippy::too_many_arguments)]
fn write_cross_section_reference_pngs(
    ctx: &ChannelTileContext,
    base_elev: f32,
    offset_min: f64,
    offset_max: f64,
    step: f64,
    start_out: &Path,
    mid_out: &Path,
    end_out: &Path,
) {
    let (offs, orig, start_new) =
        sample_cross_section(ctx, 0.0, base_elev, offset_min, offset_max, step);
    let (_, _, mid_new) = sample_cross_section(ctx, 0.5, base_elev, offset_min, offset_max, step);
    let (_, _, end_new) = sample_cross_section(ctx, 1.0, base_elev, offset_min, offset_max, step);

    if let Err(e) = write_cross_section_plot_png(start_out, &offs, &orig, &start_new) {
        eprintln!("Failed to write xs_start.png: {}", e);
    }
    if let Err(e) = write_cross_section_plot_png(mid_out, &offs, &orig, &mid_new) {
        eprintln!("Failed to write xs_mid.png: {}", e);
    }
    if let Err(e) = write_cross_section_plot_png(end_out, &offs, &orig, &end_new) {
        eprintln!("Failed to write xs_end.png: {}", e);
    }
}

fn sample_cross_section(
    ctx: &ChannelTileContext,
    station_frac: f64,
    base_elev: f32,
    offset_min: f64,
    offset_max: f64,
    step: f64,
) -> (Vec<f64>, Vec<f32>, Vec<f32>) {
    let mut offsets = Vec::new();
    let mut original = Vec::new();
    let mut updated = Vec::new();

    let mut o = offset_min;
    while o <= offset_max + 1e-9 {
        offsets.push(o);
        original.push(base_elev);

        let new_e = match ctx.elevation_at(station_frac, o) {
            Some(surface) => base_elev.min(surface),
            None => base_elev,
        };
        updated.push(new_e);

        o += step;
    }

    (offsets, original, updated)
}

fn write_cross_section_plot_png(
    path: &Path,
    offsets: &[f64],
    original: &[f32],
    updated: &[f32],
) -> Result<(), String> {
    if offsets.len() != original.len() || offsets.len() != updated.len() || offsets.len() < 2 {
        return Err("cross-section arrays must have same length >= 2".into());
    }

    let width: u32 = 900;
    let height: u32 = 300;
    let margin: i32 = 42;

    let min_off = *offsets.first().unwrap();
    let max_off = *offsets.last().unwrap();
    if min_off.partial_cmp(&max_off) != Some(std::cmp::Ordering::Less) {
        return Err("offset range must be non-empty".into());
    }

    let mut min_e = f32::INFINITY;
    let mut max_e = f32::NEG_INFINITY;
    for &v in original.iter().chain(updated.iter()) {
        if v.is_finite() {
            min_e = min_e.min(v);
            max_e = max_e.max(v);
        }
    }
    if !min_e.is_finite() || !max_e.is_finite() {
        return Err("non-finite elevations".into());
    }

    // Add a bit of padding for readability.
    let pad = 0.5_f32;
    min_e -= pad;
    max_e += pad;
    if min_e >= max_e {
        max_e = min_e + 1.0;
    }

    let mut img: RgbImage = RgbImage::from_pixel(width, height, Rgb([255, 255, 255]));

    // Border
    draw_rect(
        &mut img,
        0,
        0,
        width as i32 - 1,
        height as i32 - 1,
        Rgb([0, 0, 0]),
    );

    let plot_left = margin;
    let plot_right = width as i32 - margin;
    let plot_top = margin;
    let plot_bottom = height as i32 - margin;

    // Axes
    draw_line(
        &mut img,
        plot_left,
        plot_bottom,
        plot_right,
        plot_bottom,
        Rgb([0, 0, 0]),
    );
    draw_line(
        &mut img,
        plot_left,
        plot_top,
        plot_left,
        plot_bottom,
        Rgb([0, 0, 0]),
    );

    // Helper lines: offset=0 and base elevation.
    if min_off <= 0.0 && max_off >= 0.0 {
        let x0 = map_x(0.0, min_off, max_off, plot_left, plot_right);
        draw_line(
            &mut img,
            x0,
            plot_top,
            x0,
            plot_bottom,
            Rgb([220, 220, 220]),
        );
    }
    let base_elev = original[0];
    if base_elev >= min_e && base_elev <= max_e {
        let y0 = map_y(base_elev, min_e, max_e, plot_top, plot_bottom);
        draw_line(
            &mut img,
            plot_left,
            y0,
            plot_right,
            y0,
            Rgb([220, 220, 220]),
        );
    }

    // Plot original (light gray) and updated (blue).
    let orig_pts = to_plot_points(
        offsets,
        original,
        min_off,
        max_off,
        min_e,
        max_e,
        plot_left,
        plot_right,
        plot_top,
        plot_bottom,
    );
    let new_pts = to_plot_points(
        offsets,
        updated,
        min_off,
        max_off,
        min_e,
        max_e,
        plot_left,
        plot_right,
        plot_top,
        plot_bottom,
    );

    draw_polyline(&mut img, &orig_pts, Rgb([140, 140, 140]));
    draw_polyline(&mut img, &new_pts, Rgb([30, 120, 220]));

    img.save(path).map_err(|e| format!("save png: {}", e))?;
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn to_plot_points(
    offsets: &[f64],
    elevs: &[f32],
    min_off: f64,
    max_off: f64,
    min_e: f32,
    max_e: f32,
    plot_left: i32,
    plot_right: i32,
    plot_top: i32,
    plot_bottom: i32,
) -> Vec<(i32, i32)> {
    offsets
        .iter()
        .zip(elevs.iter())
        .map(|(o, e)| {
            let x = map_x(*o, min_off, max_off, plot_left, plot_right);
            let y = map_y(*e, min_e, max_e, plot_top, plot_bottom);
            (x, y)
        })
        .collect()
}

fn map_x(off: f64, min_off: f64, max_off: f64, left: i32, right: i32) -> i32 {
    let t = ((off - min_off) / (max_off - min_off)).clamp(0.0, 1.0);
    left + (t * (right - left) as f64).round() as i32
}

fn map_y(elev: f32, min_e: f32, max_e: f32, top: i32, bottom: i32) -> i32 {
    let t = ((elev - min_e) / (max_e - min_e)).clamp(0.0, 1.0);
    bottom - (t * (bottom - top) as f32).round() as i32
}

fn draw_polyline(img: &mut RgbImage, pts: &[(i32, i32)], color: Rgb<u8>) {
    for w in pts.windows(2) {
        draw_line(img, w[0].0, w[0].1, w[1].0, w[1].1, color);
    }
}

fn draw_rect(img: &mut RgbImage, x0: i32, y0: i32, x1: i32, y1: i32, color: Rgb<u8>) {
    draw_line(img, x0, y0, x1, y0, color);
    draw_line(img, x1, y0, x1, y1, color);
    draw_line(img, x1, y1, x0, y1, color);
    draw_line(img, x0, y1, x0, y0, color);
}

fn draw_line(img: &mut RgbImage, mut x0: i32, mut y0: i32, x1: i32, y1: i32, color: Rgb<u8>) {
    let dx = (x1 - x0).abs();
    let sx = if x0 < x1 { 1 } else { -1 };
    let dy = -(y1 - y0).abs();
    let sy = if y0 < y1 { 1 } else { -1 };
    let mut err = dx + dy;

    loop {
        if x0 >= 0 && y0 >= 0 && (x0 as u32) < img.width() && (y0 as u32) < img.height() {
            img.put_pixel(x0 as u32, y0 as u32, color);
        }
        if x0 == x1 && y0 == y1 {
            break;
        }
        let e2 = 2 * err;
        if e2 >= dy {
            err += dy;
            x0 += sx;
        }
        if e2 <= dx {
            err += dx;
            y0 += sy;
        }
    }
}

fn write_hillshade_png(input_tif: &Path, output_png: &Path) -> Result<(), String> {
    let tmp_tif = output_png.with_file_name("demo_hillshade.tif");

    let output = std::process::Command::new("gdaldem")
        .args([
            "hillshade",
            input_tif.to_str().ok_or("invalid input path")?,
            tmp_tif.to_str().ok_or("invalid temp path")?,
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

    // Read hillshade raster as u8 and write to PNG.
    let ds = gdal::Dataset::open(&tmp_tif).map_err(|e| format!("open hillshade: {}", e))?;
    let band = ds
        .rasterband(1)
        .map_err(|e| format!("hillshade band: {}", e))?;
    let (width, height) = ds.raster_size();

    let mut data = vec![0u8; width * height];
    band.read_into_slice((0, 0), (width, height), (width, height), &mut data, None)
        .map_err(|e| format!("read hillshade: {}", e))?;

    let mut img: ImageBuffer<Luma<u8>, Vec<u8>> = ImageBuffer::new(width as u32, height as u32);
    for y in 0..height {
        for x in 0..width {
            img.put_pixel(x as u32, y as u32, Luma([data[y * width + x]]));
        }
    }
    img.save(output_png)
        .map_err(|e| format!("save png: {}", e))?;

    let _ = std::fs::remove_file(&tmp_tif);
    Ok(())
}

fn write_float32_geotiff(
    path: &Path,
    data: &[f32],
    width: usize,
    height: usize,
    gt: &GeoTransform,
) {
    assert_eq!(data.len(), width * height);

    let driver = DriverManager::get_driver_by_name("GTiff").expect("GTiff driver");
    let mut ds = driver
        .create_with_band_type::<f32, _>(path, width, height, 1)
        .expect("create dataset");

    ds.set_geo_transform(&[
        gt.origin_x,
        gt.pixel_width,
        0.0,
        gt.origin_y,
        0.0,
        gt.pixel_height,
    ])
    .expect("set geotransform");

    // Use a common projected CRS (meters) for easier inspection; content is synthetic.
    let srs = SpatialRef::from_epsg(3857).expect("EPSG:3857");
    ds.set_spatial_ref(&srs).expect("set spatial ref");

    let mut band = ds.rasterband(1).expect("band 1");
    let mut buf = Buffer::new((width, height), data.to_vec());
    band.write((0, 0), (width, height), &mut buf)
        .expect("write raster");
    ds.flush_cache().expect("flush dataset");
}

fn grid_min_max(grid: &[f32]) -> Option<(f32, f32)> {
    let mut min_v = f32::INFINITY;
    let mut max_v = f32::NEG_INFINITY;
    for &v in grid {
        if v.is_finite() {
            min_v = min_v.min(v);
            max_v = max_v.max(v);
        }
    }
    if min_v.is_finite() && max_v.is_finite() {
        Some((min_v, max_v))
    } else {
        None
    }
}

fn write_grid_png(path: &Path, grid: &[f32], width: usize, height: usize) {
    let (min_v, max_v) = grid_min_max(grid).unwrap_or((0.0, 1.0));
    let (min_v, max_v) = if min_v >= max_v {
        (min_v, min_v + 1.0)
    } else {
        (min_v, max_v)
    };

    let mut img: ImageBuffer<Luma<u8>, Vec<u8>> = ImageBuffer::new(width as u32, height as u32);
    for y in 0..height {
        for x in 0..width {
            let v = grid[y * width + x];
            let t = ((v - min_v) / (max_v - min_v)).clamp(0.0, 1.0);
            let px = (t * 255.0).round() as u8;
            img.put_pixel(x as u32, y as u32, Luma([px]));
        }
    }

    img.save(path).expect("save png");
}

fn write_diff_png(path: &Path, before: &[f32], after: &[f32], width: usize, height: usize) {
    assert_eq!(before.len(), after.len());

    let mut diffs: Vec<f32> = Vec::with_capacity(before.len());
    for i in 0..before.len() {
        diffs.push(after[i] - before[i]);
    }

    // Visualize absolute diff.
    let abs_diffs: Vec<f32> = diffs.iter().map(|v| v.abs()).collect();
    let (min_v, max_v) = grid_min_max(&abs_diffs).unwrap_or((0.0, 1.0));
    let (min_v, max_v) = if min_v >= max_v {
        (min_v, min_v + 1.0)
    } else {
        (min_v, max_v)
    };

    let mut img: ImageBuffer<Luma<u8>, Vec<u8>> = ImageBuffer::new(width as u32, height as u32);
    for y in 0..height {
        for x in 0..width {
            let v = abs_diffs[y * width + x];
            let t = ((v - min_v) / (max_v - min_v)).clamp(0.0, 1.0);
            let px = (t * 255.0).round() as u8;
            img.put_pixel(x as u32, y as u32, Luma([px]));
        }
    }

    img.save(path).expect("save diff png");
}
