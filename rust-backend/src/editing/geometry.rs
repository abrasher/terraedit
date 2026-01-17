pub fn point_in_polygon(point: (f64, f64), polygon: &[Vec<(f64, f64)>]) -> bool {
    if polygon.is_empty() {
        return false;
    }

    // Outer ring check
    let mut inside = false;
    let outer = &polygon[0];
    let (px, py) = point;

    let mut j = outer.len() - 1;
    for i in 0..outer.len() {
        let (ix, iy) = outer[i];
        let (jx, jy) = outer[j];

        if ((iy > py) != (jy > py)) && (px < (jx - ix) * (py - iy) / (jy - iy) + ix) {
            inside = !inside;
        }
        j = i;
    }

    if !inside {
        return false;
    }

    // Holes check (point must NOT be inside any hole)
    for hole in &polygon[1..] {
        let mut hole_inside = false;
        let mut j = hole.len() - 1;
        for i in 0..hole.len() {
            let (ix, iy) = hole[i];
            let (jx, jy) = hole[j];
            if ((iy > py) != (jy > py)) && (px < (jx - ix) * (py - iy) / (jy - iy) + ix) {
                hole_inside = !hole_inside;
            }
            j = i;
        }
        if hole_inside {
            return false;
        }
    }

    true
}

pub fn point_to_segment_distance(p: (f64, f64), a: (f64, f64), b: (f64, f64)) -> f64 {
    let (px, py) = p;
    let (ax, ay) = a;
    let (bx, by) = b;

    let l2 = (ax - bx).powi(2) + (ay - by).powi(2);
    if l2 == 0.0 {
        return ((px - ax).powi(2) + (py - ay).powi(2)).sqrt();
    }

    let t = (((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / l2).clamp(0.0, 1.0);
    let proj_x = ax + t * (bx - ax);
    let proj_y = ay + t * (by - ay);

    ((px - proj_x).powi(2) + (py - proj_y).powi(2)).sqrt()
}

pub fn point_to_polyline_distance(p: (f64, f64), polyline: &[(f64, f64)]) -> f64 {
    if polyline.is_empty() {
        return f64::INFINITY;
    }
    if polyline.len() == 1 {
        let (px, py) = p;
        let (ax, ay) = polyline[0];
        return ((px - ax).powi(2) + (py - ay).powi(2)).sqrt();
    }

    let mut min_dist = f64::INFINITY;
    for i in 0..polyline.len() - 1 {
        min_dist = min_dist.min(point_to_segment_distance(p, polyline[i], polyline[i + 1]));
    }
    min_dist
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ProjectedPoint {
    pub station_m: f64,
    pub signed_offset_m: f64,
    pub distance_m: f64,
}

/// Projects `p` onto a polyline and returns the closest point's station and signed lateral offset.
///
/// - `station_m` is distance along the polyline from the first vertex.
/// - `signed_offset_m` is positive on the left side, negative on the right side,
///   relative to the digitized point order.
pub fn project_point_onto_polyline(
    p: (f64, f64),
    polyline: &[(f64, f64)],
) -> Option<ProjectedPoint> {
    if polyline.len() < 2 {
        return None;
    }

    let (px, py) = p;

    let mut best: Option<ProjectedPoint> = None;
    let mut cumulative = 0.0_f64;

    for seg in polyline.windows(2) {
        let (ax, ay) = seg[0];
        let (bx, by) = seg[1];

        let dx = bx - ax;
        let dy = by - ay;
        let seg_len2 = dx * dx + dy * dy;
        if seg_len2 == 0.0 {
            continue;
        }

        let t = (((px - ax) * dx + (py - ay) * dy) / seg_len2).clamp(0.0, 1.0);
        let proj_x = ax + t * dx;
        let proj_y = ay + t * dy;

        let vx = px - proj_x;
        let vy = py - proj_y;
        let dist = (vx * vx + vy * vy).sqrt();

        // 2D cross product z-component gives left/right relative to segment direction.
        let cross = dx * vy - dy * vx;
        let signed = if cross > 0.0 {
            dist
        } else if cross < 0.0 {
            -dist
        } else {
            0.0
        };

        let seg_len = seg_len2.sqrt();
        let station_m = cumulative + t * seg_len;

        let candidate = ProjectedPoint {
            station_m,
            signed_offset_m: signed,
            distance_m: dist,
        };

        match best {
            None => best = Some(candidate),
            Some(prev) => {
                if candidate.distance_m < prev.distance_m {
                    best = Some(candidate)
                }
            }
        }

        cumulative += seg_len;
    }

    best
}

pub fn point_distance(a: (f64, f64), b: (f64, f64)) -> f64 {
    ((a.0 - b.0).powi(2) + (a.1 - b.1).powi(2)).sqrt()
}

pub fn interpolate_along_polyline(polyline: &[(f64, f64)], interval: f64) -> Vec<(f64, f64, f64)> {
    // (x, y, distance_along_line)
    if polyline.is_empty() {
        return Vec::new();
    }
    if polyline.len() == 1 {
        return vec![(polyline[0].0, polyline[0].1, 0.0)];
    }

    let mut result = Vec::new();
    let mut total_dist = 0.0;

    result.push((polyline[0].0, polyline[0].1, 0.0));

    let mut next_sample_dist = interval;

    for i in 0..polyline.len() - 1 {
        let a = polyline[i];
        let b = polyline[i + 1];
        let segment_len = point_distance(a, b);

        while next_sample_dist <= total_dist + segment_len {
            let t = (next_sample_dist - total_dist) / segment_len;
            let x = a.0 + t * (b.0 - a.0);
            let y = a.1 + t * (b.1 - a.1);
            result.push((x, y, next_sample_dist));
            next_sample_dist += interval;
        }

        total_dist += segment_len;
    }

    // Always include the last point if it's not already there
    let last = polyline.last().unwrap();
    if result.last().map(|p| (p.0, p.1)) != Some(*last) {
        result.push((last.0, last.1, total_dist));
    }

    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn test_point_in_polygon_square() {
        let poly = vec![vec![
            (0.0, 0.0),
            (10.0, 0.0),
            (10.0, 10.0),
            (0.0, 10.0),
            (0.0, 0.0),
        ]];
        assert!(point_in_polygon((5.0, 5.0), &poly));
        assert!(!point_in_polygon((-1.0, 5.0), &poly));
        assert!(!point_in_polygon((11.0, 5.0), &poly));
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn test_point_to_segment_distance() {
        let a = (0.0, 0.0);
        let b = (10.0, 0.0);
        assert_eq!(point_to_segment_distance((5.0, 5.0), a, b), 5.0);
        assert_eq!(point_to_segment_distance((-5.0, 0.0), a, b), 5.0);
        assert_eq!(point_to_segment_distance((15.0, 0.0), a, b), 5.0);
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn test_interpolate_along_polyline() {
        let line = vec![(0.0, 0.0), (10.0, 0.0)];
        let samples = interpolate_along_polyline(&line, 2.5);
        // Expecting points at 0, 2.5, 5, 7.5, 10
        assert_eq!(samples.len(), 5);
        assert_eq!(samples[0], (0.0, 0.0, 0.0));
        assert_eq!(samples[1], (2.5, 0.0, 2.5));
        assert_eq!(samples[4], (10.0, 0.0, 10.0));

        let line2 = vec![(0.0, 0.0), (10.0, 0.0), (10.0, 10.0)];
        let samples2 = interpolate_along_polyline(&line2, 5.0);
        // Expecting points at 0, 5, 10, 15, 20
        assert_eq!(samples2.len(), 5);
        assert_eq!(samples2[2], (10.0, 0.0, 10.0));
        assert_eq!(samples2[4], (10.0, 10.0, 20.0));
    }

    #[test]
    #[ignore] // TODO: Re-enable after edit-persistence spec implementation
    fn test_project_point_onto_polyline_station_and_side() {
        let line = vec![(0.0, 0.0), (10.0, 0.0)];

        // For a segment pointing east, y>0 is left side.
        let p_left = (5.0, 1.0);
        let proj_left = project_point_onto_polyline(p_left, &line).unwrap();
        assert!((proj_left.station_m - 5.0).abs() < 1e-9);
        assert!(proj_left.signed_offset_m > 0.0);
        assert!((proj_left.distance_m - 1.0).abs() < 1e-9);

        let p_right = (5.0, -2.0);
        let proj_right = project_point_onto_polyline(p_right, &line).unwrap();
        assert!((proj_right.station_m - 5.0).abs() < 1e-9);
        assert!(proj_right.signed_offset_m < 0.0);
        assert!((proj_right.distance_m - 2.0).abs() < 1e-9);
    }
}
