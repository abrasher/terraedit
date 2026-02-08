use super::channel::{ChannelMode, CrossSection};
use super::coords::NativeBounds;
use crate::editing::geometry::point_in_polygon;
use crate::storage::edits::{EditFeature, EditProperties, RegionControlPoint};
use delaunator::{triangulate, Point as DelaunayPoint};

#[derive(Debug, Clone)]
pub struct CompiledEdit {
    pub id: String,
    pub created_at: u64,
    pub enabled: bool,
    pub native_bounds: NativeBounds,
    pub kind: CompiledEditKind,
}

#[derive(Debug, Clone)]
pub enum CompiledEditKind {
    Berm {
        line: Vec<(f64, f64)>,
        top_width: f64,
        #[allow(dead_code)]
        left_slope: f64,
        #[allow(dead_code)]
        right_slope: f64,
        elevations: Vec<f64>,
    },
    Region {
        polygon: Vec<Vec<(f64, f64)>>, // outer ring + holes
        mode: RegionMode,
        elevation: f64,
        blend_distance: f64,
        control_points: Vec<CompiledRegionControlPoint>,
        triangles: Vec<CompiledRegionTriangle>,
    },
    Channel {
        centerline: Vec<(f64, f64)>,
        mode: ChannelMode,
        start_cross_section: CrossSection,
        end_cross_section: CrossSection,
    },
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum RegionMode {
    Absolute,
    Relative,
}

#[derive(Debug, Clone)]
pub struct CompiledRegionControlPoint {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub elevation: f64,
}

#[derive(Debug, Clone)]
pub struct CompiledRegionTriangle {
    pub indices: [usize; 3],
    pub bounds: NativeBounds,
}

fn build_region_triangles(points: &[CompiledRegionControlPoint]) -> Vec<CompiledRegionTriangle> {
    if points.len() < 3 {
        return Vec::new();
    }

    let delaunay_input: Vec<DelaunayPoint> = points
        .iter()
        .map(|p| DelaunayPoint { x: p.x, y: p.y })
        .collect();

    let triangulation = triangulate(&delaunay_input);
    let mut triangles = Vec::new();

    for tri in triangulation.triangles.chunks_exact(3) {
        let [a, b, c] = [tri[0], tri[1], tri[2]];
        let pa = &points[a];
        let pb = &points[b];
        let pc = &points[c];

        let min_x = pa.x.min(pb.x).min(pc.x);
        let min_y = pa.y.min(pb.y).min(pc.y);
        let max_x = pa.x.max(pb.x).max(pc.x);
        let max_y = pa.y.max(pb.y).max(pc.y);

        triangles.push(CompiledRegionTriangle {
            indices: [a, b, c],
            bounds: NativeBounds::new(min_x, min_y, max_x, max_y),
        });
    }

    triangles
}

fn compile_region_control_points(
    raw_points: &[RegionControlPoint],
    polygon: &[Vec<(f64, f64)>],
) -> Vec<CompiledRegionControlPoint> {
    raw_points
        .iter()
        .filter_map(|p| {
            if !p.x.is_finite() || !p.y.is_finite() || !p.elevation.is_finite() || p.id.is_empty() {
                return None;
            }

            if !point_in_polygon((p.x, p.y), polygon) {
                return None;
            }

            Some(CompiledRegionControlPoint {
                id: p.id.clone(),
                x: p.x,
                y: p.y,
                elevation: p.elevation,
            })
        })
        .collect()
}

impl CompiledEdit {
    pub fn from_feature(feature: &EditFeature) -> Result<Self, String> {
        let (id_opt, created_at, enabled) = match &feature.properties {
            EditProperties::Berm(p) => (p.id.clone(), p.created_at, p.enabled),
            EditProperties::Region(p) => (p.id.clone(), p.created_at, p.enabled),
            EditProperties::Channel(p) => (p.id.clone(), p.created_at, p.enabled),
        };

        let id = id_opt
            .filter(|id| !id.is_empty())
            .ok_or("CompiledEdit::from_feature: missing edit id")?;

        let kind = match &feature.properties {
            EditProperties::Berm(p) => {
                let coords = feature
                    .geometry
                    .get("coordinates")
                    .and_then(|c| c.as_array())
                    .ok_or("Invalid Berm geometry")?;

                if coords.is_empty() {
                    return Err("Empty Berm geometry".to_string());
                }

                let line: Vec<(f64, f64)> = coords
                    .iter()
                    .map(|c| {
                        let lon = c.get(0).and_then(|v| v.as_f64()).unwrap_or(0.0);
                        let lat = c.get(1).and_then(|v| v.as_f64()).unwrap_or(0.0);
                        (lon, lat)
                    })
                    .collect();

                CompiledEditKind::Berm {
                    line,
                    top_width: p.top_width,
                    left_slope: p.left_slope,
                    right_slope: p.right_slope,
                    elevations: p.elevations.clone(),
                }
            }
            EditProperties::Region(p) => {
                let coords = feature
                    .geometry
                    .get("coordinates")
                    .and_then(|c| c.as_array())
                    .ok_or("Invalid Region geometry")?;

                if coords.is_empty() {
                    return Err("Empty Region geometry".to_string());
                }

                let polygon: Vec<Vec<(f64, f64)>> = coords
                    .iter()
                    .map(|ring| {
                        let mut r: Vec<(f64, f64)> = ring
                            .as_array()
                            .map(|r| {
                                r.iter()
                                    .map(|c| {
                                        let lon = c.get(0).and_then(|v| v.as_f64()).unwrap_or(0.0);
                                        let lat = c.get(1).and_then(|v| v.as_f64()).unwrap_or(0.0);
                                        (lon, lat)
                                    })
                                    .collect()
                            })
                            .unwrap_or_default();

                        // Close ring if needed
                        if r.len() > 1 && r.first() != r.last() {
                            if let Some(first) = r.first().copied() {
                                r.push(first);
                            }
                        }
                        r
                    })
                    .collect();

                let mode = if p.mode == "absolute" {
                    RegionMode::Absolute
                } else {
                    RegionMode::Relative
                };

                let control_points = compile_region_control_points(&p.control_points, &polygon);
                let triangles = build_region_triangles(&control_points);

                CompiledEditKind::Region {
                    polygon,
                    mode,
                    elevation: p.elevation,
                    blend_distance: p.blend_distance,
                    control_points,
                    triangles,
                }
            }
            EditProperties::Channel(p) => {
                let coords = feature
                    .geometry
                    .get("coordinates")
                    .and_then(|c| c.as_array())
                    .ok_or("Invalid Channel geometry")?;

                if coords.len() < 2 {
                    return Err("Channel centerline must have at least 2 points".to_string());
                }

                let centerline: Vec<(f64, f64)> = coords
                    .iter()
                    .map(|c| {
                        let x = c.get(0).and_then(|v| v.as_f64()).unwrap_or(0.0);
                        let y = c.get(1).and_then(|v| v.as_f64()).unwrap_or(0.0);
                        (x, y)
                    })
                    .collect();

                // Validate cross-sections.
                p.start_cross_section.validate()?;
                p.end_cross_section.validate()?;

                CompiledEditKind::Channel {
                    centerline,
                    mode: p.mode,
                    start_cross_section: p.start_cross_section.clone(),
                    end_cross_section: p.end_cross_section.clone(),
                }
            }
        };

        let mut minx = f64::INFINITY;
        let mut miny = f64::INFINITY;
        let mut maxx = f64::NEG_INFINITY;
        let mut maxy = f64::NEG_INFINITY;

        match &kind {
            CompiledEditKind::Berm { line, .. } => {
                for &(x, y) in line {
                    minx = minx.min(x);
                    miny = miny.min(y);
                    maxx = maxx.max(x);
                    maxy = maxy.max(y);
                }
                // Expand by buffer/slope width? For now just the line
            }
            CompiledEditKind::Region { polygon, .. } => {
                for ring in polygon {
                    for &(x, y) in ring {
                        minx = minx.min(x);
                        miny = miny.min(y);
                        maxx = maxx.max(x);
                        maxy = maxy.max(y);
                    }
                }
            }
            CompiledEditKind::Channel {
                centerline,
                start_cross_section,
                end_cross_section,
                ..
            } => {
                for &(x, y) in centerline {
                    minx = minx.min(x);
                    miny = miny.min(y);
                    maxx = maxx.max(x);
                    maxy = maxy.max(y);
                }

                // Conservative symmetric expansion for bounds/culling.
                let hw = start_cross_section
                    .half_width()
                    .max(end_cross_section.half_width());
                minx -= hw;
                miny -= hw;
                maxx += hw;
                maxy += hw;
            }
        }

        Ok(Self {
            id,
            created_at,
            enabled,
            native_bounds: NativeBounds::new(minx, miny, maxx, maxy),
            kind,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::edits::{BermProperties, EditFeature};
    use serde_json::json;

    #[test]
    fn test_compiled_edit_berm() {
        let feature = EditFeature {
            feature_type: "Feature".to_string(),
            geometry: json!({
                "type": "LineString",
                "coordinates": [[0.0, 0.0], [1.0, 1.0]]
            }),
            properties: EditProperties::Berm(BermProperties {
                id: Some("test-berm".to_string()),
                created_at: 12345,
                enabled: true,
                edit_type: "berm".to_string(),
                elevations: vec![100.0, 110.0],
                top_width: 5.0,
                left_slope: 2.0,
                right_slope: 2.0,
            }),
        };

        let compiled = CompiledEdit::from_feature(&feature).unwrap();
        assert_eq!(compiled.id, "test-berm");
        assert!(compiled.native_bounds.min_x < compiled.native_bounds.max_x);
        assert!(compiled.native_bounds.min_y < compiled.native_bounds.max_y);

        if let CompiledEditKind::Berm { line, .. } = compiled.kind {
            assert_eq!(line.len(), 2);
        } else {
            panic!("Expected Berm kind");
        }
    }
}
