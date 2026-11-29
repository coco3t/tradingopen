//! Pure geometry helpers for a Fibonacci Speed Resistance Fan.
//!
//! This module is intentionally standalone: it is not registered by `lib.rs` and is not
//! connected to a chart canvas or drawing dispatcher. Callers project price/index values
//! through their own chart scales, then pass the resulting logical (CSS-pixel) level
//! coordinates to [`build_geometry`]. Geometry and hit testing are clipped to the supplied
//! logical viewport and use physical pixels internally, so tolerances remain expressed in
//! CSS pixels at any device-pixel ratio.
//!
//! Reference notes from the bundled charting-library build and public declarations:
//! the tool exposes two points, seven horizontal and seven vertical coefficient levels,
//! and a `reverse` flag. The bundled renderer derives horizontal levels from price values,
//! rounds vertical indices, draws axis-aligned grid segments between the anchors, and draws
//! fan lines from point 0 through the opposite anchor's x/y boundary. The declarations say
//! `reverse` defaults to false, while the bundled `createProperties` sets it to true when
//! absent; callers must therefore provide an explicit value. This implementation models
//! that geometry as rays from point 0 and does not claim renderer integration or exact
//! parity for undocumented edge behavior.

/// The seven coefficient values exposed by the bundled fan tool.
pub const DEFAULT_LEVEL_COEFFICIENTS: [f64; 7] = [0.0, 0.25, 0.382, 0.5, 0.618, 0.75, 1.0];

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

impl Point {
    pub const fn new(x: f64, y: f64) -> Self {
        Self { x, y }
    }

    fn is_finite(self) -> bool {
        self.x.is_finite() && self.y.is_finite()
    }

    fn scale(self, factor: f64) -> Self {
        Self::new(self.x * factor, self.y * factor)
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Rect {
    pub left: f64,
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
}

impl Rect {
    pub const fn new(left: f64, top: f64, right: f64, bottom: f64) -> Self {
        Self {
            left,
            top,
            right,
            bottom,
        }
    }

    fn is_valid(self) -> bool {
        self.left.is_finite()
            && self.top.is_finite()
            && self.right.is_finite()
            && self.bottom.is_finite()
            && self.left <= self.right
            && self.top <= self.bottom
    }

    fn scale(self, factor: f64) -> Self {
        Self::new(
            self.left * factor,
            self.top * factor,
            self.right * factor,
            self.bottom * factor,
        )
    }

    fn contains(self, point: Point) -> bool {
        point.x >= self.left
            && point.x <= self.right
            && point.y >= self.top
            && point.y <= self.bottom
    }
}

/// One visible or hidden level after its price/index value has been projected to a screen
/// coordinate by the caller's chart scale.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ProjectedLevel {
    pub index: u8,
    pub coefficient: f64,
    /// y coordinate for a horizontal level, x coordinate for a vertical level.
    pub coordinate: f64,
    pub visible: bool,
}

impl ProjectedLevel {
    pub const fn new(index: u8, coefficient: f64, coordinate: f64) -> Self {
        Self {
            index,
            coefficient,
            coordinate,
            visible: true,
        }
    }
}

/// Resolve a horizontal price level using the bundled renderer's `reverse` convention.
/// The returned value is in the input price domain, before price-to-screen projection.
pub fn horizontal_level_value(
    first_price: f64,
    second_price: f64,
    coefficient: f64,
    reverse: bool,
) -> Option<f64> {
    if !first_price.is_finite() || !second_price.is_finite() || !coefficient.is_finite() {
        return None;
    }
    let (base, span) = if reverse {
        (first_price, second_price - first_price)
    } else {
        (second_price, first_price - second_price)
    };
    let value = base + coefficient * span;
    value.is_finite().then_some(value)
}

/// Resolve a vertical level to a rounded bar index, matching the bundled renderer's
/// `Math.round(base + coefficient * span)` operation. Ties round toward positive infinity.
pub fn vertical_level_index(
    first_index: i64,
    second_index: i64,
    coefficient: f64,
    reverse: bool,
) -> Option<i64> {
    if !coefficient.is_finite() {
        return None;
    }
    let (base, span) = if reverse {
        (first_index as f64, second_index as f64 - first_index as f64)
    } else {
        (
            second_index as f64,
            first_index as f64 - second_index as f64,
        )
    };
    let value = base + coefficient * span;
    if !value.is_finite() || value < i64::MIN as f64 || value >= i64::MAX as f64 {
        return None;
    }
    // Rust's f64::round uses ties away from zero; JavaScript Math.round uses floor(x + .5).
    Some((value + 0.5).floor() as i64)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FanLineKind {
    HorizontalFan { level: u8 },
    VerticalFan { level: u8 },
    HorizontalGrid { level: u8 },
    VerticalGrid { level: u8 },
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Segment {
    pub kind: FanLineKind,
    /// Physical-pixel coordinates.
    pub start: Point,
    /// Physical-pixel coordinates.
    pub end: Point,
}

#[derive(Clone, Debug, PartialEq)]
pub struct FanGeometry {
    /// Physical-pixel anchor coordinates. Their indices match the original two input points.
    pub anchors: [Point; 2],
    /// Physical-pixel clipping rectangle.
    pub clip: Rect,
    pub device_pixel_ratio: f64,
    pub segments: Vec<Segment>,
}

/// Build clipped fan rays and grid segments from two logical-pixel anchors.
///
/// `horizontal_levels` and `vertical_levels` are already projected by the caller, which
/// allows nonlinear price scales and discrete time scales. Each ray starts at anchor 0 and
/// passes through `(anchor1.x, level.y)` or `(level.x, anchor1.y)`. Its forward extension is
/// clipped to `viewport`. The axis-aligned grid lines span the anchor rectangle.
pub fn build_geometry(
    anchors: [Point; 2],
    viewport: Rect,
    horizontal_levels: &[ProjectedLevel],
    vertical_levels: &[ProjectedLevel],
    device_pixel_ratio: f64,
) -> Option<FanGeometry> {
    if !device_pixel_ratio.is_finite()
        || device_pixel_ratio <= 0.0
        || !viewport.is_valid()
        || !anchors[0].is_finite()
        || !anchors[1].is_finite()
    {
        return None;
    }

    let mut segments = Vec::new();
    for level in horizontal_levels.iter().copied().filter(valid_level) {
        let y = level.coordinate;
        if let Some((start, end)) = clip_segment(
            Point::new(anchors[0].x.min(anchors[1].x), y),
            Point::new(anchors[0].x.max(anchors[1].x), y),
            viewport,
        ) {
            segments.push(Segment {
                kind: FanLineKind::HorizontalGrid { level: level.index },
                start,
                end,
            });
        }
        let through = Point::new(anchors[1].x, y);
        if let Some((start, end)) = clip_ray(anchors[0], through, viewport) {
            segments.push(Segment {
                kind: FanLineKind::HorizontalFan { level: level.index },
                start,
                end,
            });
        }
    }

    for level in vertical_levels.iter().copied().filter(valid_level) {
        let x = level.coordinate;
        if let Some((start, end)) = clip_segment(
            Point::new(x, anchors[0].y.min(anchors[1].y)),
            Point::new(x, anchors[0].y.max(anchors[1].y)),
            viewport,
        ) {
            segments.push(Segment {
                kind: FanLineKind::VerticalGrid { level: level.index },
                start,
                end,
            });
        }
        let through = Point::new(x, anchors[1].y);
        if let Some((start, end)) = clip_ray(anchors[0], through, viewport) {
            segments.push(Segment {
                kind: FanLineKind::VerticalFan { level: level.index },
                start,
                end,
            });
        }
    }

    Some(FanGeometry {
        anchors: [
            anchors[0].scale(device_pixel_ratio),
            anchors[1].scale(device_pixel_ratio),
        ],
        clip: viewport.scale(device_pixel_ratio),
        device_pixel_ratio,
        segments: segments
            .into_iter()
            .map(|segment| Segment {
                kind: segment.kind,
                start: segment.start.scale(device_pixel_ratio),
                end: segment.end.scale(device_pixel_ratio),
            })
            .collect(),
    })
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FanHitTarget {
    Anchor { index: u8 },
    Line(FanLineKind),
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FanHit {
    pub target: FanHitTarget,
    /// Distance in logical/CSS pixels, independent of DPR.
    pub distance: f64,
}

/// Hit-test in logical/CSS pixels. Anchors take precedence over lines; otherwise the closest
/// line within `line_tolerance_css_px` wins. The anchor radius and tolerance are CSS pixels.
pub fn hit_test(
    geometry: &FanGeometry,
    point_css: Point,
    line_tolerance_css_px: f64,
    anchor_radius_css_px: f64,
) -> Option<FanHit> {
    if !point_css.is_finite()
        || !line_tolerance_css_px.is_finite()
        || line_tolerance_css_px < 0.0
        || !anchor_radius_css_px.is_finite()
        || anchor_radius_css_px < 0.0
    {
        return None;
    }
    let point = point_css.scale(geometry.device_pixel_ratio);
    if !geometry.clip.contains(point) {
        return None;
    }

    let anchor_limit = anchor_radius_css_px * geometry.device_pixel_ratio;
    let nearest_anchor = geometry
        .anchors
        .iter()
        .enumerate()
        .map(|(index, anchor)| (index, distance(point, *anchor)))
        .filter(|(_, d)| *d <= anchor_limit)
        .min_by(|a, b| a.1.total_cmp(&b.1));
    if let Some((index, d)) = nearest_anchor {
        return Some(FanHit {
            target: FanHitTarget::Anchor { index: index as u8 },
            distance: d / geometry.device_pixel_ratio,
        });
    }

    let line_limit = line_tolerance_css_px * geometry.device_pixel_ratio;
    geometry
        .segments
        .iter()
        .filter_map(|segment| {
            let d = distance_to_segment(point, segment.start, segment.end);
            (d <= line_limit).then_some((segment.kind, d))
        })
        .min_by(|a, b| a.1.total_cmp(&b.1))
        .map(|(kind, d)| FanHit {
            target: FanHitTarget::Line(kind),
            distance: d / geometry.device_pixel_ratio,
        })
}

fn valid_level(level: &ProjectedLevel) -> bool {
    level.visible && level.coefficient.is_finite() && level.coordinate.is_finite()
}

fn clip_segment(start: Point, end: Point, rect: Rect) -> Option<(Point, Point)> {
    let dx = end.x - start.x;
    let dy = end.y - start.y;
    let mut t0: f64 = 0.0;
    let mut t1: f64 = 1.0;
    for (p, q) in [
        (-dx, start.x - rect.left),
        (dx, rect.right - start.x),
        (-dy, start.y - rect.top),
        (dy, rect.bottom - start.y),
    ] {
        if p == 0.0 {
            if q < 0.0 {
                return None;
            }
        } else {
            let r = q / p;
            if p < 0.0 {
                t0 = t0.max(r);
            } else {
                t1 = t1.min(r);
            }
            if t0 > t1 {
                return None;
            }
        }
    }
    Some((
        Point::new(start.x + t0 * dx, start.y + t0 * dy),
        Point::new(start.x + t1 * dx, start.y + t1 * dy),
    ))
}

fn clip_ray(origin: Point, through: Point, rect: Rect) -> Option<(Point, Point)> {
    let dx = through.x - origin.x;
    let dy = through.y - origin.y;
    if dx == 0.0 && dy == 0.0 {
        return None;
    }
    let (mut enter, mut leave): (f64, f64) = (0.0, f64::INFINITY);
    for (origin_axis, delta, min, max) in [
        (origin.x, dx, rect.left, rect.right),
        (origin.y, dy, rect.top, rect.bottom),
    ] {
        if delta == 0.0 {
            if origin_axis < min || origin_axis > max {
                return None;
            }
            continue;
        }
        let mut a = (min - origin_axis) / delta;
        let mut b = (max - origin_axis) / delta;
        if a > b {
            std::mem::swap(&mut a, &mut b);
        }
        enter = enter.max(a);
        leave = leave.min(b);
        if enter > leave {
            return None;
        }
    }
    if leave < 0.0 || !enter.is_finite() || !leave.is_finite() {
        return None;
    }
    Some((
        Point::new(origin.x + enter * dx, origin.y + enter * dy),
        Point::new(origin.x + leave * dx, origin.y + leave * dy),
    ))
}

fn distance(a: Point, b: Point) -> f64 {
    (a.x - b.x).hypot(a.y - b.y)
}

fn distance_to_segment(point: Point, start: Point, end: Point) -> f64 {
    let dx = end.x - start.x;
    let dy = end.y - start.y;
    let length_squared = dx * dx + dy * dy;
    if length_squared == 0.0 {
        return distance(point, start);
    }
    let t =
        (((point.x - start.x) * dx + (point.y - start.y) * dy) / length_squared).clamp(0.0, 1.0);
    distance(point, Point::new(start.x + t * dx, start.y + t * dy))
}
