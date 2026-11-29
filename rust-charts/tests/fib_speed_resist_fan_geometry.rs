#[path = "../src/fib_speed_resist_fan_geometry.rs"]
mod geometry;

use geometry::{
    build_geometry, hit_test, horizontal_level_value, vertical_level_index, FanHitTarget,
    FanLineKind, Point, ProjectedLevel, Rect, DEFAULT_LEVEL_COEFFICIENTS,
};

fn standard_levels() -> (Vec<ProjectedLevel>, Vec<ProjectedLevel>) {
    let horizontal = vec![ProjectedLevel::new(1, 0.5, 50.0)];
    let vertical = vec![ProjectedLevel::new(1, 0.5, 50.0)];
    (horizontal, vertical)
}

#[test]
fn exposes_the_seven_public_default_coefficients() {
    assert_eq!(
        DEFAULT_LEVEL_COEFFICIENTS,
        [0.0, 0.25, 0.382, 0.5, 0.618, 0.75, 1.0]
    );
}

#[test]
fn resolves_horizontal_values_with_both_reverse_directions() {
    assert_eq!(horizontal_level_value(100.0, 80.0, 0.0, false), Some(80.0));
    assert_eq!(horizontal_level_value(100.0, 80.0, 1.0, false), Some(100.0));
    assert_eq!(horizontal_level_value(100.0, 80.0, 0.0, true), Some(100.0));
    assert_eq!(horizontal_level_value(100.0, 80.0, 1.0, true), Some(80.0));
}

#[test]
fn vertical_index_rounding_matches_javascript_ties_and_reverse() {
    assert_eq!(vertical_level_index(10, 14, 0.5, false), Some(12));
    assert_eq!(vertical_level_index(10, 14, 0.5, true), Some(12));
    assert_eq!(vertical_level_index(0, -1, 0.5, false), Some(0));
}

#[test]
fn creates_grid_segments_and_rays_from_first_anchor() {
    let (horizontal, vertical) = standard_levels();
    let geometry = build_geometry(
        [Point::new(20.0, 80.0), Point::new(80.0, 20.0)],
        Rect::new(0.0, 0.0, 100.0, 100.0),
        &horizontal,
        &vertical,
        1.0,
    )
    .unwrap();

    assert!(geometry.segments.contains(&geometry::Segment {
        kind: FanLineKind::HorizontalGrid { level: 1 },
        start: Point::new(20.0, 50.0),
        end: Point::new(80.0, 50.0),
    }));
    assert!(geometry.segments.iter().any(|line| {
        line.kind == FanLineKind::HorizontalFan { level: 1 }
            && line.start == Point::new(20.0, 80.0)
            && line.end == Point::new(100.0, 40.0)
    }));
    assert!(geometry.segments.iter().any(|line| {
        line.kind == FanLineKind::VerticalFan { level: 1 }
            && line.start == Point::new(20.0, 80.0)
            && line.end == Point::new(60.0, 0.0)
    }));
}

#[test]
fn clips_rays_that_start_outside_the_viewport() {
    let geometry = build_geometry(
        [Point::new(-10.0, 50.0), Point::new(0.0, 20.0)],
        Rect::new(0.0, 0.0, 100.0, 100.0),
        &[ProjectedLevel::new(1, 0.5, 20.0)],
        &[],
        1.0,
    )
    .unwrap();

    let ray = geometry
        .segments
        .iter()
        .find(|line| line.kind == FanLineKind::HorizontalFan { level: 1 })
        .unwrap();
    assert_eq!(ray.start, Point::new(0.0, 20.0));
    assert!((ray.end.x - 20.0 / 3.0).abs() < 1e-12);
    assert_eq!(ray.end.y, 0.0);
}

#[test]
fn omits_hidden_invalid_and_offscreen_levels() {
    let mut hidden = ProjectedLevel::new(1, 0.5, 50.0);
    hidden.visible = false;
    let levels = [
        hidden,
        ProjectedLevel::new(2, f64::NAN, 25.0),
        ProjectedLevel::new(3, 0.5, 150.0),
    ];
    let geometry = build_geometry(
        [Point::new(20.0, 80.0), Point::new(80.0, 20.0)],
        Rect::new(0.0, 0.0, 100.0, 100.0),
        &levels,
        &[],
        1.0,
    )
    .unwrap();
    assert_eq!(geometry.segments.len(), 1);
    assert_eq!(
        geometry.segments[0].kind,
        FanLineKind::HorizontalFan { level: 3 }
    );
    assert_eq!(geometry.segments[0].start, Point::new(20.0, 80.0));
    assert_eq!(geometry.segments[0].end.y, 100.0);
}

#[test]
fn hit_results_are_logical_pixel_invariant_across_dpr() {
    let horizontal = [ProjectedLevel::new(4, 0.5, 50.0)];
    let mut hit_results = Vec::new();
    for dpr in [1.0, 1.5, 2.0, 3.0] {
        let geometry = build_geometry(
            [Point::new(20.0, 80.0), Point::new(80.0, 20.0)],
            Rect::new(0.0, 0.0, 100.0, 100.0),
            &horizontal,
            &[],
            dpr,
        )
        .unwrap();
        hit_results.push(hit_test(&geometry, Point::new(50.0, 65.0), 1.0, 4.0));
    }
    assert!(hit_results.iter().all(|hit| {
        hit.is_some_and(|hit| {
            hit.target == FanHitTarget::Line(FanLineKind::HorizontalFan { level: 4 })
        })
    }));
    assert!(hit_results
        .iter()
        .all(|hit| (hit.unwrap().distance - hit_results[0].unwrap().distance).abs() < 1e-9));
}

#[test]
fn anchors_win_over_nearby_lines_and_outside_viewport_never_hits() {
    let (horizontal, vertical) = standard_levels();
    let geometry = build_geometry(
        [Point::new(20.0, 80.0), Point::new(80.0, 20.0)],
        Rect::new(0.0, 0.0, 100.0, 100.0),
        &horizontal,
        &vertical,
        2.0,
    )
    .unwrap();
    assert_eq!(
        hit_test(&geometry, Point::new(21.0, 79.0), 3.0, 4.0)
            .unwrap()
            .target,
        FanHitTarget::Anchor { index: 0 }
    );
    assert_eq!(hit_test(&geometry, Point::new(-1.0, 10.0), 3.0, 4.0), None);
}

#[test]
fn degenerate_anchors_and_invalid_inputs_are_safe() {
    let degenerate = build_geometry(
        [Point::new(50.0, 50.0), Point::new(50.0, 50.0)],
        Rect::new(0.0, 0.0, 100.0, 100.0),
        &[ProjectedLevel::new(1, 0.5, 50.0)],
        &[ProjectedLevel::new(1, 0.5, 50.0)],
        1.0,
    )
    .unwrap();
    assert!(degenerate.segments.iter().all(|line| {
        line.kind == FanLineKind::HorizontalGrid { level: 1 }
            || line.kind == FanLineKind::VerticalGrid { level: 1 }
    }));
    assert!(build_geometry(
        [Point::new(0.0, 0.0), Point::new(1.0, 1.0)],
        Rect::new(0.0, 0.0, 10.0, 10.0),
        &[],
        &[],
        0.0,
    )
    .is_none());
    assert_eq!(horizontal_level_value(1.0, f64::INFINITY, 0.5, false), None);
    assert_eq!(vertical_level_index(0, 1, f64::NAN, false), None);
}
