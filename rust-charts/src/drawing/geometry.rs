//! Pure-Rust drawing geometry, TradingView-exact primitives, hit-testing, and anchor/body editing.

use crate::drawing::analytics::compute_risk_reward_metrics;
use crate::drawing::model::{
    default_fib_retracement_levels, DrawingAnchor, DrawingObject, DrawingStore, DrawingToolKind,
};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ScreenPt {
    pub x: f64,
    pub y: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ChartBounds2D {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl ChartBounds2D {
    #[inline]
    pub fn right(self) -> f64 {
        self.x + self.width
    }
    #[inline]
    pub fn bottom(self) -> f64 {
        self.y + self.height
    }
}

/// Coordinate projector between chart data space `(time_sec, price)` and screen space `(x, y)`.
pub trait ScreenProjector {
    fn time_to_x(&self, time_sec: f64) -> Option<f64>;
    fn price_to_y(&self, price: f64) -> Option<f64>;
    fn x_to_time(&self, x: f64) -> Option<f64>;
    fn y_to_price(&self, y: f64) -> Option<f64>;
    fn bounds(&self) -> ChartBounds2D;
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Segment2D {
    pub x0: f64,
    pub y0: f64,
    pub x1: f64,
    pub y1: f64,
    pub dashed: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect2D {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Ellipse2D {
    pub cx: f64,
    pub cy: f64,
    pub rx: f64,
    pub ry: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TextAnnotation2D {
    pub x: f64,
    pub y: f64,
    pub text: String,
    pub color: [f32; 4],
    pub bg_color: Option<[f32; 4]>,
    pub font_size: f32,
    pub bold: bool,
}

#[derive(Clone, Debug, Default)]
pub struct DrawingPrimitives {
    pub anchors: Vec<ScreenPt>,
    pub segments: Vec<Segment2D>,
    /// Optional per-segment RGBA override aligned with `segments` (e.g., custom Fib level colors).
    pub segment_colors: Vec<Option<[f32; 4]>>,
    pub rects: Vec<Rect2D>,
    pub ellipses: Vec<Ellipse2D>,
    /// On-canvas text annotations rendered natively via `glyphon` (Fib levels, R:R stats, Measure, Notes/Callouts/Tables).
    pub annotations: Vec<TextAnnotation2D>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HitPart {
    Anchor(usize),
    Body,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DrawingHit {
    pub id: String,
    pub part: HitPart,
}

const FIB_CHANNEL_LEVELS: &[f64] = &[0.0, 0.236, 0.382, 0.5, 0.618, 0.786, 1.0, 1.618, 2.618];
const FIB_TREND_TIME_LEVELS: &[f64] = &[0.0, 0.382, 0.618, 1.0, 1.382, 1.618, 2.0, 2.618];
const FIB_TIMEZONE_STEPS: &[f64] = &[0.0, 1.0, 2.0, 3.0, 5.0, 8.0, 13.0, 21.0, 34.0, 55.0];
const GANN_RATIOS: &[f64] = &[0.125, 0.25, 0.333333, 0.5, 1.0, 2.0, 3.0, 4.0, 8.0];
const GANN_BOX_DIVISIONS: &[f64] = &[0.25, 0.382, 0.5, 0.618, 0.75];
const PHI: f64 = 1.618033988749895;

fn project_anchors(drawing: &DrawingObject, proj: &dyn ScreenProjector) -> Vec<ScreenPt> {
    let bounds = proj.bounds();
    if drawing.kind.is_anchored_percent() {
        return drawing
            .points
            .iter()
            .filter_map(|p| {
                if !p.time_sec.is_finite() || !p.price.is_finite() {
                    return None;
                }
                Some(ScreenPt {
                    x: bounds.x + p.time_sec.clamp(0.0, 1.0) * bounds.width,
                    y: bounds.y + p.price.clamp(0.0, 1.0) * bounds.height,
                })
            })
            .collect();
    }
    drawing
        .points
        .iter()
        .filter_map(|p| {
            let x = proj.time_to_x(p.time_sec)?;
            let y = proj.price_to_y(p.price)?;
            if x.is_finite() && y.is_finite() {
                Some(ScreenPt { x, y })
            } else {
                None
            }
        })
        .collect()
}

fn extend_ray(a: ScreenPt, b: ScreenPt, bounds: ChartBounds2D, both_ways: bool) -> Segment2D {
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let len = dx.hypot(dy);
    if len < 1e-6 {
        return Segment2D { x0: a.x, y0: a.y, x1: b.x, y1: b.y, dashed: false };
    }
    let diag = bounds.width.hypot(bounds.height).max(2000.0) * 2.0;
    let ux = dx / len;
    let uy = dy / len;
    let start = if both_ways {
        ScreenPt { x: a.x - ux * diag, y: a.y - uy * diag }
    } else {
        a
    };
    let end = ScreenPt { x: a.x + ux * diag, y: a.y + uy * diag };
    Segment2D { x0: start.x, y0: start.y, x1: end.x, y1: end.y, dashed: false }
}

/// Computes TradingView-aligned screen-space primitives for any of the 98 supported tools.
pub fn compute_drawing_primitives(
    drawing: &DrawingObject,
    proj: &dyn ScreenProjector,
    scale: f64,
) -> DrawingPrimitives {
    let mut out = DrawingPrimitives::default();
    let pts = project_anchors(drawing, proj);
    if pts.is_empty() {
        return out;
    }
    let b = proj.bounds();
    out.anchors = pts.clone();

    match drawing.kind {
        DrawingToolKind::HorizontalLine => {
            let y = pts[0].y;
            out.segments.push(Segment2D { x0: b.x, y0: y, x1: b.right(), y1: y, dashed: false });
        }
        DrawingToolKind::HorizontalRay => {
            let p = pts[0];
            out.segments.push(Segment2D { x0: p.x, y0: p.y, x1: b.right(), y1: p.y, dashed: false });
        }
        DrawingToolKind::VerticalLine => {
            let x = pts[0].x;
            out.segments.push(Segment2D { x0: x, y0: b.y, x1: x, y1: b.bottom(), dashed: false });
        }
        DrawingToolKind::CrossLine => {
            let p = pts[0];
            out.segments.push(Segment2D { x0: b.x, y0: p.y, x1: b.right(), y1: p.y, dashed: false });
            out.segments.push(Segment2D { x0: p.x, y0: b.y, x1: p.x, y1: b.bottom(), dashed: false });
        }
        DrawingToolKind::Ray if pts.len() >= 2 => {
            out.segments.push(extend_ray(pts[0], pts[1], b, false));
        }
        DrawingToolKind::Extended if pts.len() >= 2 => {
            out.segments.push(extend_ray(pts[0], pts[1], b, true));
        }
        DrawingToolKind::TrendLine
        | DrawingToolKind::InfoLine
        | DrawingToolKind::TrendAngle
        | DrawingToolKind::Arrow
        | DrawingToolKind::ArrowMarker
        | DrawingToolKind::RegressionTrend
        | DrawingToolKind::Forecast
            if pts.len() >= 2 =>
        {
            if drawing.style.extend_left && drawing.style.extend_right {
                out.segments.push(extend_ray(pts[0], pts[1], b, true));
            } else if drawing.style.extend_right {
                out.segments.push(extend_ray(pts[0], pts[1], b, false));
            } else if drawing.style.extend_left {
                out.segments.push(extend_ray(pts[1], pts[0], b, false));
            } else {
                out.segments.push(Segment2D { x0: pts[0].x, y0: pts[0].y, x1: pts[1].x, y1: pts[1].y, dashed: false });
            }
        }
        DrawingToolKind::ParallelChannel if pts.len() >= 3 => {
            let (p0, p1, p2) = (pts[0], pts[1], pts[2]);
            let p3 = ScreenPt { x: p2.x + (p1.x - p0.x), y: p2.y + (p1.y - p0.y) };
            out.segments.push(Segment2D { x0: p0.x, y0: p0.y, x1: p1.x, y1: p1.y, dashed: false });
            out.segments.push(Segment2D { x0: p2.x, y0: p2.y, x1: p3.x, y1: p3.y, dashed: false });
            // Midline
            out.segments.push(Segment2D {
                x0: (p0.x + p2.x) * 0.5,
                y0: (p0.y + p2.y) * 0.5,
                x1: (p1.x + p3.x) * 0.5,
                y1: (p1.y + p3.y) * 0.5,
                dashed: true,
            });
        }
        DrawingToolKind::FlatBottom | DrawingToolKind::DisjointAngle if pts.len() >= 3 => {
            let (p0, p1, p2) = (pts[0], pts[1], pts[2]);
            let p3 = if matches!(drawing.kind, DrawingToolKind::FlatBottom) {
                ScreenPt { x: p1.x, y: p2.y }
            } else {
                ScreenPt { x: p1.x, y: p2.y + (p0.y - p1.y) }
            };
            out.segments.push(Segment2D { x0: p0.x, y0: p0.y, x1: p1.x, y1: p1.y, dashed: false });
            out.segments.push(Segment2D { x0: p2.x, y0: p2.y, x1: p3.x, y1: p3.y, dashed: false });
        }
        DrawingToolKind::Pitchfork
        | DrawingToolKind::SchiffPitchfork
        | DrawingToolKind::SchiffPitchforkModified
        | DrawingToolKind::InsidePitchfork
        | DrawingToolKind::Pitchfan
            if pts.len() >= 3 =>
        {
            let (p0, p1, p2) = (pts[0], pts[1], pts[2]);
            let mid = ScreenPt { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
            let origin = match drawing.kind {
                DrawingToolKind::SchiffPitchfork => ScreenPt { x: p0.x, y: (p0.y + p1.y) * 0.5 },
                DrawingToolKind::SchiffPitchforkModified => ScreenPt { x: (p0.x + p1.x) * 0.5, y: (p0.y + p1.y) * 0.5 },
                DrawingToolKind::InsidePitchfork => ScreenPt { x: (p0.x + mid.x) * 0.5, y: (p0.y + mid.y) * 0.5 },
                _ => p0,
            };
            out.segments.push(extend_ray(origin, mid, b, false));
            if matches!(drawing.kind, DrawingToolKind::Pitchfan) {
                out.segments.push(extend_ray(origin, p1, b, false));
                out.segments.push(extend_ray(origin, p2, b, false));
            } else {
                let dx = mid.x - origin.x;
                let dy = mid.y - origin.y;
                out.segments.push(extend_ray(p1, ScreenPt { x: p1.x + dx, y: p1.y + dy }, b, false));
                out.segments.push(extend_ray(p2, ScreenPt { x: p2.x + dx, y: p2.y + dy }, b, false));
            }
        }
        DrawingToolKind::FibRetracement if pts.len() >= 2 => {
            let (p0, p1) = (pts[0], pts[1]);
            let left = if drawing.style.extend_left { b.x } else { p0.x.min(p1.x) };
            let right = if drawing.style.extend_right { b.right() } else { p0.x.max(p1.x) };
            let p0_price = drawing.points[0].price;
            let p1_price = drawing.points[1].price;
            let levels = if drawing.fib_levels.is_empty() {
                default_fib_retracement_levels()
            } else {
                drawing.fib_levels.clone()
            };
            for lvl in levels.iter().filter(|l| l.visible && l.coeff.is_finite()) {
                let effective = if drawing.style.reverse { 1.0 - lvl.coeff } else { lvl.coeff };
                let y = p1.y + (p0.y - p1.y) * effective;
                let level_price = p1_price + (p0_price - p1_price) * effective;
                out.segments.push(Segment2D { x0: left, y0: y, x1: right, y1: y, dashed: false });
                out.segment_colors.push(Some(lvl.color));
                let label_text = match &lvl.label {
                    Some(custom) if !custom.is_empty() => format!("{custom} ({level_price:.2})"),
                    _ => format!("{:.3} ({:.2})", lvl.coeff, level_price),
                };
                out.annotations.push(TextAnnotation2D {
                    x: left + 4.0 * scale,
                    y: y - 13.0 * scale,
                    text: label_text,
                    color: lvl.color,
                    bg_color: None,
                    font_size: 11.0,
                    bold: false,
                });
            }
            out.segments.push(Segment2D { x0: p0.x, y0: p0.y, x1: p1.x, y1: p1.y, dashed: true });
            out.segment_colors.push(None);
        }
        DrawingToolKind::FibTrendExt if pts.len() >= 3 => {
            let (p0, p1, p2) = (pts[0], pts[1], pts[2]);
            let dy = p1.y - p0.y;
            let d_price = drawing.points[1].price - drawing.points[0].price;
            let p2_price = drawing.points[2].price;
            let right = if drawing.style.extend_right {
                b.right()
            } else {
                p2.x.max(p1.x).max(p0.x) + 120.0 * scale
            };
            let left = if drawing.style.extend_left { b.x } else { p2.x };
            let levels = if drawing.fib_levels.is_empty() {
                default_fib_retracement_levels()
            } else {
                drawing.fib_levels.clone()
            };
            for lvl in levels.iter().filter(|l| l.visible && l.coeff.is_finite()) {
                let effective = if drawing.style.reverse { 1.0 - lvl.coeff } else { lvl.coeff };
                let y = p2.y + dy * effective;
                let level_price = p2_price + d_price * effective;
                out.segments.push(Segment2D { x0: left, y0: y, x1: right, y1: y, dashed: false });
                out.segment_colors.push(Some(lvl.color));
                let label_text = match &lvl.label {
                    Some(custom) if !custom.is_empty() => format!("{custom} ({level_price:.2})"),
                    _ => format!("{:.3} ({:.2})", lvl.coeff, level_price),
                };
                out.annotations.push(TextAnnotation2D {
                    x: left + 4.0 * scale,
                    y: y - 13.0 * scale,
                    text: label_text,
                    color: lvl.color,
                    bg_color: None,
                    font_size: 11.0,
                    bold: false,
                });
            }
            out.segments.push(Segment2D { x0: p0.x, y0: p0.y, x1: p1.x, y1: p1.y, dashed: true });
            out.segment_colors.push(None);
            out.segments.push(Segment2D { x0: p1.x, y0: p1.y, x1: p2.x, y1: p2.y, dashed: true });
            out.segment_colors.push(None);
        }
        DrawingToolKind::FibChannel if pts.len() >= 3 => {
            let (p0, p1, p2) = (pts[0], pts[1], pts[2]);
            // Perpendicular offset vector from base line (p0->p1) to p2
            let ox = p2.x - p0.x;
            let oy = p2.y - p0.y;
            for &lvl in FIB_CHANNEL_LEVELS {
                let a = ScreenPt { x: p0.x + ox * lvl, y: p0.y + oy * lvl };
                let c = ScreenPt { x: p1.x + ox * lvl, y: p1.y + oy * lvl };
                if drawing.style.extend_left && drawing.style.extend_right {
                    out.segments.push(extend_ray(a, c, b, true));
                } else if drawing.style.extend_right {
                    out.segments.push(extend_ray(a, c, b, false));
                } else {
                    out.segments.push(Segment2D { x0: a.x, y0: a.y, x1: c.x, y1: c.y, dashed: false });
                }
            }
        }
        DrawingToolKind::FibTrendTime if pts.len() >= 3 => {
            let step = pts[1].x - pts[0].x;
            if step.abs() >= 0.5 {
                for &k in FIB_TREND_TIME_LEVELS {
                    let x = pts[2].x + step * k;
                    out.segments.push(Segment2D { x0: x, y0: b.y, x1: x, y1: b.bottom(), dashed: false });
                }
            }
            out.segments.push(Segment2D { x0: pts[0].x, y0: pts[0].y, x1: pts[1].x, y1: pts[1].y, dashed: true });
            out.segments.push(Segment2D { x0: pts[1].x, y0: pts[1].y, x1: pts[2].x, y1: pts[2].y, dashed: true });
        }
        DrawingToolKind::FibSpeedResistFan if pts.len() >= 2 => {
            // TradingView LineToolFibSpeedResistanceFan: 7 H/V grid segments + fan rays from p0
            let (p0, p1) = (pts[0], pts[1]);
            let dx = p1.x - p0.x;
            let dy = p1.y - p0.y;
            let coeffs = [0.0, 0.25, 0.382, 0.5, 0.618, 0.75, 1.0];
            for &c in &coeffs {
                let eff = if drawing.style.reverse { 1.0 - c } else { c };
                let y = p0.y + dy * eff;
                let x = p0.x + dx * eff;
                // Internal grid lines
                out.segments.push(Segment2D { x0: p0.x, y0: y, x1: p1.x, y1: y, dashed: true });
                out.segments.push(Segment2D { x0: x, y0: p0.y, x1: x, y1: p1.y, dashed: true });
                // Fan rays from p0 through opposite boundaries
                if c > 0.0 {
                    out.segments.push(extend_ray(p0, ScreenPt { x: p1.x, y }, b, false));
                    out.segments.push(extend_ray(p0, ScreenPt { x, y: p1.y }, b, false));
                }
            }
        }
        DrawingToolKind::FibTimeZone | DrawingToolKind::CyclicLines | DrawingToolKind::TimeCycles if pts.len() >= 2 => {
            let step = pts[1].x - pts[0].x;
            if step.abs() >= 1.0 {
                if matches!(drawing.kind, DrawingToolKind::FibTimeZone) {
                    for &k in FIB_TIMEZONE_STEPS {
                        let x = pts[0].x + step * k;
                        out.segments.push(Segment2D { x0: x, y0: b.y, x1: x, y1: b.bottom(), dashed: false });
                    }
                } else {
                    for k in 0..12 {
                        let x = pts[0].x + step * (k as f64);
                        out.segments.push(Segment2D { x0: x, y0: b.y, x1: x, y1: b.bottom(), dashed: false });
                    }
                }
            }
        }
        DrawingToolKind::FibSpiral if pts.len() >= 2 => {
            // Golden ratio logarithmic spiral: r(theta) = r0 * PHI^(2 * theta / PI)
            let (p0, p1) = (pts[0], pts[1]);
            let r0 = (p1.x - p0.x).hypot(p1.y - p0.y).max(2.0);
            let base_angle = (p1.y - p0.y).atan2(p1.x - p0.x);
            let max_r = b.width.hypot(b.height).max(2000.0);
            let steps = 96;
            let max_theta = std::f64::consts::TAU * 2.5;
            let mut prev = ScreenPt { x: p0.x + r0 * base_angle.cos(), y: p0.y + r0 * base_angle.sin() };
            for i in 1..=steps {
                let theta = max_theta * (i as f64) / (steps as f64);
                let r = r0 * PHI.powf(2.0 * theta / std::f64::consts::PI);
                if r > max_r {
                    break;
                }
                let ang = base_angle + theta;
                let next = ScreenPt { x: p0.x + r * ang.cos(), y: p0.y + r * ang.sin() };
                out.segments.push(Segment2D { x0: prev.x, y0: prev.y, x1: next.x, y1: next.y, dashed: false });
                prev = next;
            }
        }
        DrawingToolKind::FibCircles | DrawingToolKind::FibSpeedResistArcs if pts.len() >= 2 => {
            let r = (pts[1].x - pts[0].x).hypot(pts[1].y - pts[0].y);
            for &lvl in &[0.236, 0.382, 0.5, 0.618, 0.786, 1.0, 1.618] {
                out.ellipses.push(Ellipse2D { cx: pts[0].x, cy: pts[0].y, rx: r * lvl, ry: r * lvl });
            }
        }
        DrawingToolKind::GannBoxFan if pts.len() >= 2 => {
            let dx = pts[1].x - pts[0].x;
            let dy = pts[1].y - pts[0].y;
            for &ratio in GANN_RATIOS {
                out.segments.push(extend_ray(
                    pts[0],
                    ScreenPt { x: pts[0].x + dx, y: pts[0].y + dy * ratio },
                    b,
                    false,
                ));
            }
        }
        DrawingToolKind::GannBox | DrawingToolKind::GannBoxSquare | DrawingToolKind::GannBoxFixed if pts.len() >= 2 => {
            let x = pts[0].x.min(pts[1].x);
            let y = pts[0].y.min(pts[1].y);
            let w = (pts[1].x - pts[0].x).abs();
            let h = (pts[1].y - pts[0].y).abs();
            out.rects.push(Rect2D { x, y, width: w, height: h });
            for &div in GANN_BOX_DIVISIONS {
                let gy = y + h * div;
                let gx = x + w * div;
                out.segments.push(Segment2D { x0: x, y0: gy, x1: x + w, y1: gy, dashed: true });
                out.segments.push(Segment2D { x0: gx, y0: y, x1: gx, y1: y + h, dashed: true });
            }
            // Gann diagonals
            out.segments.push(Segment2D { x0: x, y0: y, x1: x + w, y1: y + h, dashed: false });
            out.segments.push(Segment2D { x0: x, y0: y + h, x1: x + w, y1: y, dashed: false });
        }
        DrawingToolKind::LongPosition | DrawingToolKind::ShortPosition if pts.len() >= 2 => {
            // TradingView Risk/Reward: entry line + profit zone rect + loss zone rect + live stats text
            let entry = pts[0];
            let target = pts[1];
            let stop = if pts.len() >= 3 {
                pts[2]
            } else {
                ScreenPt { x: target.x, y: entry.y + (entry.y - target.y) }
            };
            let left = entry.x.min(target.x).min(stop.x);
            let right = entry.x.max(target.x).max(stop.x).max(left + 40.0 * scale);
            let w = right - left;
            // Profit zone
            let py0 = entry.y.min(target.y);
            let ph = (entry.y - target.y).abs();
            out.rects.push(Rect2D { x: left, y: py0, width: w, height: ph });
            // Loss zone
            let ly0 = entry.y.min(stop.y);
            let lh = (entry.y - stop.y).abs();
            out.rects.push(Rect2D { x: left, y: ly0, width: w, height: lh });
            // Entry horizontal line
            out.segments.push(Segment2D { x0: left, y0: entry.y, x1: right, y1: entry.y, dashed: false });

            let is_long = matches!(drawing.kind, DrawingToolKind::LongPosition);
            let entry_p = drawing.points[0].price;
            let target_p = drawing.points[1].price;
            let stop_p = if drawing.points.len() >= 3 {
                drawing.points[2].price
            } else {
                entry_p - (target_p - entry_p)
            };
            if let Some(m) = compute_risk_reward_metrics(is_long, entry_p, target_p, stop_p) {
                let profit_bg = [0.031, 0.600, 0.506, 0.85];
                let loss_bg = [0.949, 0.212, 0.271, 0.85];
                let neutral_bg = [0.16, 0.19, 0.25, 0.88];
                let white = [1.0, 1.0, 1.0, 1.0];
                out.annotations.push(TextAnnotation2D {
                    x: left + 6.0 * scale,
                    y: py0 + 3.0 * scale,
                    text: format!("Target: +{:.2} (+{:.2}%)", m.reward, m.reward_pct),
                    color: white,
                    bg_color: Some(profit_bg),
                    font_size: 11.0,
                    bold: true,
                });
                out.annotations.push(TextAnnotation2D {
                    x: left + 6.0 * scale,
                    y: entry.y - 8.0 * scale,
                    text: format!("R:R {:.2}", m.risk_reward_ratio),
                    color: white,
                    bg_color: Some(neutral_bg),
                    font_size: 11.0,
                    bold: true,
                });
                out.annotations.push(TextAnnotation2D {
                    x: left + 6.0 * scale,
                    y: ly0 + lh.max(16.0 * scale) - 16.0 * scale,
                    text: format!("Stop: -{:.2} (-{:.2}%)", m.risk, m.risk_pct),
                    color: white,
                    bg_color: Some(loss_bg),
                    font_size: 11.0,
                    bold: true,
                });
            }
        }
        DrawingToolKind::Rectangle
        | DrawingToolKind::DateRange
        | DrawingToolKind::PriceRange
        | DrawingToolKind::DateAndPriceRange
        | DrawingToolKind::Measure
        | DrawingToolKind::FixedRangeVolumeProfile
        | DrawingToolKind::BarsPattern
        | DrawingToolKind::GhostFeed
            if pts.len() >= 2 =>
        {
            let x = pts[0].x.min(pts[1].x);
            let y = pts[0].y.min(pts[1].y);
            let w = (pts[1].x - pts[0].x).abs();
            let h = (pts[1].y - pts[0].y).abs();
            out.rects.push(Rect2D { x, y, width: w, height: h });

            if matches!(
                drawing.kind,
                DrawingToolKind::Measure
                    | DrawingToolKind::DateRange
                    | DrawingToolKind::PriceRange
                    | DrawingToolKind::DateAndPriceRange
            ) {
                let dp = drawing.points[1].price - drawing.points[0].price;
                let pct = if drawing.points[0].price.abs() > 1e-12 {
                    (dp / drawing.points[0].price) * 100.0
                } else {
                    0.0
                };
                let dt_sec = (drawing.points[1].time_sec - drawing.points[0].time_sec).abs();
                let dur = if dt_sec >= 86400.0 {
                    format!("{:.1}d", dt_sec / 86400.0)
                } else if dt_sec >= 3600.0 {
                    format!("{:.1}h", dt_sec / 3600.0)
                } else {
                    format!("{:.0}m", dt_sec / 60.0)
                };
                let label = match drawing.kind {
                    DrawingToolKind::DateRange => format!("ΔT {dur}"),
                    DrawingToolKind::PriceRange => format!("{dp:+.2} ({pct:+.2}%)"),
                    _ => format!("{dp:+.2} ({pct:+.2}%) | {dur}"),
                };
                let bg = if dp >= 0.0 {
                    [0.031, 0.600, 0.506, 0.88]
                } else {
                    [0.949, 0.212, 0.271, 0.88]
                };
                out.annotations.push(TextAnnotation2D {
                    x: x + (w * 0.5 - 48.0 * scale).max(2.0 * scale),
                    y: y + h + 4.0 * scale,
                    text: label,
                    color: [1.0, 1.0, 1.0, 1.0],
                    bg_color: Some(bg),
                    font_size: 11.0,
                    bold: true,
                });
            }
        }
        DrawingToolKind::FibWedge if pts.len() >= 3 => {
            let (p0, p1, p2) = (pts[0], pts[1], pts[2]);
            out.segments.push(Segment2D { x0: p0.x, y0: p0.y, x1: p1.x, y1: p1.y, dashed: false });
            out.segments.push(Segment2D { x0: p0.x, y0: p0.y, x1: p2.x, y1: p2.y, dashed: false });
            let r_base = (p1.x - p0.x).hypot(p1.y - p0.y).max((p2.x - p0.x).hypot(p2.y - p0.y));
            let a1 = (p1.y - p0.y).atan2(p1.x - p0.x);
            let mut a2 = (p2.y - p0.y).atan2(p2.x - p0.x);
            let mut delta = a2 - a1;
            while delta > std::f64::consts::PI { delta -= std::f64::consts::TAU; }
            while delta < -std::f64::consts::PI { delta += std::f64::consts::TAU; }
            a2 = a1 + delta;
            for &lvl in &[0.236, 0.382, 0.5, 0.618, 0.786, 1.0] {
                let r = r_base * lvl;
                let steps = 16;
                let mut prev = ScreenPt { x: p0.x + r * a1.cos(), y: p0.y + r * a1.sin() };
                for i in 1..=steps {
                    let t = (i as f64) / (steps as f64);
                    let ang = a1 + (a2 - a1) * t;
                    let next = ScreenPt { x: p0.x + r * ang.cos(), y: p0.y + r * ang.sin() };
                    out.segments.push(Segment2D { x0: prev.x, y0: prev.y, x1: next.x, y1: next.y, dashed: false });
                    prev = next;
                }
            }
        }
        DrawingToolKind::SineLine if pts.len() >= 2 => {
            // TradingView SineLine: half-period = |p1.x - p0.x|, amplitude = p1.y - p0.y
            let (p0, p1) = (pts[0], pts[1]);
            let half_period = (p1.x - p0.x).abs();
            let amp = p1.y - p0.y;
            if half_period >= 2.0 {
                let period = half_period * 2.0;
                let x_start = b.x.min(p0.x);
                let x_end = b.right().max(p1.x);
                let step = (half_period / 12.0).clamp(2.0, 16.0);
                let mut x = x_start;
                let mut prev_y = p0.y + amp * ((x - p0.x) * std::f64::consts::TAU / period).sin();
                let mut guard = 0usize;
                while x < x_end && guard < 1024 {
                    let nx = (x + step).min(x_end);
                    let ny = p0.y + amp * ((nx - p0.x) * std::f64::consts::TAU / period).sin();
                    out.segments.push(Segment2D { x0: x, y0: prev_y, x1: nx, y1: ny, dashed: false });
                    x = nx;
                    prev_y = ny;
                    guard += 1;
                }
            }
        }
        DrawingToolKind::Arc if pts.len() >= 3 => {
            // Smooth quadratic Bezier arc passing through p0, bulging toward p2, ending at p1
            let (p0, p1, p2) = (pts[0], pts[1], pts[2]);
            let ctrl = ScreenPt {
                x: 2.0 * p2.x - 0.5 * (p0.x + p1.x),
                y: 2.0 * p2.y - 0.5 * (p0.y + p1.y),
            };
            let steps = 20;
            let mut prev = p0;
            for i in 1..=steps {
                let t = (i as f64) / (steps as f64);
                let mt = 1.0 - t;
                let next = ScreenPt {
                    x: mt * mt * p0.x + 2.0 * mt * t * ctrl.x + t * t * p1.x,
                    y: mt * mt * p0.y + 2.0 * mt * t * ctrl.y + t * t * p1.y,
                };
                out.segments.push(Segment2D { x0: prev.x, y0: prev.y, x1: next.x, y1: next.y, dashed: false });
                prev = next;
            }
        }
        DrawingToolKind::RotatedRectangle if pts.len() >= 3 => {
            let (p0, p1, p2) = (pts[0], pts[1], pts[2]);
            let dx = p1.x - p0.x;
            let dy = p1.y - p0.y;
            let len = dx.hypot(dy).max(1e-6);
            let nx = -dy / len;
            let ny = dx / len;
            let h = (p2.x - p0.x) * nx + (p2.y - p0.y) * ny;
            let c2 = ScreenPt { x: p1.x + nx * h, y: p1.y + ny * h };
            let c3 = ScreenPt { x: p0.x + nx * h, y: p0.y + ny * h };
            out.segments.push(Segment2D { x0: p0.x, y0: p0.y, x1: p1.x, y1: p1.y, dashed: false });
            out.segments.push(Segment2D { x0: p1.x, y0: p1.y, x1: c2.x, y1: c2.y, dashed: false });
            out.segments.push(Segment2D { x0: c2.x, y0: c2.y, x1: c3.x, y1: c3.y, dashed: false });
            out.segments.push(Segment2D { x0: c3.x, y0: c3.y, x1: p0.x, y1: p0.y, dashed: false });
        }
        DrawingToolKind::Circle if pts.len() >= 2 => {
            let r = (pts[1].x - pts[0].x).hypot(pts[1].y - pts[0].y);
            out.ellipses.push(Ellipse2D { cx: pts[0].x, cy: pts[0].y, rx: r, ry: r });
        }
        DrawingToolKind::Ellipse if pts.len() >= 2 => {
            let cx = (pts[0].x + pts[1].x) * 0.5;
            let cy = (pts[0].y + pts[1].y) * 0.5;
            let rx = (pts[1].x - pts[0].x).abs() * 0.5;
            let ry = (pts[1].y - pts[0].y).abs() * 0.5;
            out.ellipses.push(Ellipse2D { cx, cy, rx, ry });
        }
        DrawingToolKind::Triangle | DrawingToolKind::Projection if pts.len() >= 3 => {
            out.segments.push(Segment2D { x0: pts[0].x, y0: pts[0].y, x1: pts[1].x, y1: pts[1].y, dashed: false });
            out.segments.push(Segment2D { x0: pts[1].x, y0: pts[1].y, x1: pts[2].x, y1: pts[2].y, dashed: false });
            out.segments.push(Segment2D { x0: pts[2].x, y0: pts[2].y, x1: pts[0].x, y1: pts[0].y, dashed: false });
        }
        DrawingToolKind::Curve if pts.len() >= 2 => {
            // TradingView LineToolBezierQuadro: 2-point creation with 15% perpendicular control point
            let (p0, p1) = (pts[0], pts[1]);
            let ctrl = if pts.len() >= 3 {
                pts[2]
            } else {
                let dx = p1.x - p0.x;
                let dy = p1.y - p0.y;
                ScreenPt { x: (p0.x + p1.x) * 0.5 - dy * 0.15, y: (p0.y + p1.y) * 0.5 + dx * 0.15 }
            };
            let steps = 16;
            let mut prev = p0;
            for i in 1..=steps {
                let t = (i as f64) / (steps as f64);
                let mt = 1.0 - t;
                let next = ScreenPt {
                    x: mt * mt * p0.x + 2.0 * mt * t * ctrl.x + t * t * p1.x,
                    y: mt * mt * p0.y + 2.0 * mt * t * ctrl.y + t * t * p1.y,
                };
                out.segments.push(Segment2D { x0: prev.x, y0: prev.y, x1: next.x, y1: next.y, dashed: false });
                prev = next;
            }
        }
        DrawingToolKind::DoubleCurve if pts.len() >= 2 => {
            // TradingView LineToolBezierCubic: 2 endpoints + 2 derived cubic control points
            let (p0, p1) = (pts[0], pts[1]);
            let dx = p1.x - p0.x;
            let dy = p1.y - p0.y;
            let c1 = if pts.len() >= 3 { pts[2] } else { ScreenPt { x: p0.x + dx * 0.33 - dy * 0.15, y: p0.y + dy * 0.33 + dx * 0.15 } };
            let c2 = if pts.len() >= 4 { pts[3] } else { ScreenPt { x: p0.x + dx * 0.67 + dy * 0.15, y: p0.y + dy * 0.67 - dx * 0.15 } };
            let steps = 20;
            let mut prev = p0;
            for i in 1..=steps {
                let t = (i as f64) / (steps as f64);
                let mt = 1.0 - t;
                let next = ScreenPt {
                    x: mt * mt * mt * p0.x + 3.0 * mt * mt * t * c1.x + 3.0 * mt * t * t * c2.x + t * t * t * p1.x,
                    y: mt * mt * mt * p0.y + 3.0 * mt * mt * t * c1.y + 3.0 * mt * t * t * c2.y + t * t * t * p1.y,
                };
                out.segments.push(Segment2D { x0: prev.x, y0: prev.y, x1: next.x, y1: next.y, dashed: false });
                prev = next;
            }
        }
        DrawingToolKind::Flag => {
            // TradingView LineToolFlagMark exact 20x22 logical box anchored at pole base
            let p = pts[0];
            out.rects.push(Rect2D {
                x: p.x,
                y: p.y - 22.0 * scale,
                width: 20.0 * scale,
                height: 22.0 * scale,
            });
        }
        kind if kind.is_single_point_marker() => {
            let p = pts[0];
            let r = 12.0 * scale;
            out.rects.push(Rect2D { x: p.x - r, y: p.y - r, width: r * 2.0, height: r * 2.0 });
        }
        _ => {
            // Polyline, Path, Brush, Highlighter, XABCD, Elliott, SineLine, FibChannel, etc.
            for win in pts.windows(2) {
                out.segments.push(Segment2D {
                    x0: win[0].x,
                    y0: win[0].y,
                    x1: win[1].x,
                    y1: win[1].y,
                    dashed: false,
                });
            }
        }
    }

    // ---- On-canvas text annotations for text/note/callout/price-label/table/angle tools ----
    match drawing.kind {
        DrawingToolKind::TrendAngle | DrawingToolKind::InfoLine if pts.len() >= 2 => {
            let (p0, p1) = (pts[0], pts[1]);
            let angle_deg = (-(p1.y - p0.y)).atan2(p1.x - p0.x).to_degrees();
            let dp = drawing.points[1].price - drawing.points[0].price;
            let text = if matches!(drawing.kind, DrawingToolKind::TrendAngle) {
                format!("{angle_deg:.1}°")
            } else {
                format!("{dp:+.2} | {angle_deg:.1}°")
            };
            out.annotations.push(TextAnnotation2D {
                x: (p0.x + p1.x) * 0.5 + 4.0 * scale,
                y: (p0.y + p1.y) * 0.5 - 14.0 * scale,
                text,
                color: drawing.style.color,
                bg_color: Some([0.11, 0.13, 0.18, 0.85]),
                font_size: 11.0,
                bold: false,
            });
        }
        DrawingToolKind::Text
        | DrawingToolKind::AnchoredText
        | DrawingToolKind::Note
        | DrawingToolKind::AnchoredNote
        | DrawingToolKind::TextNote
        | DrawingToolKind::PriceNote
        | DrawingToolKind::Callout
        | DrawingToolKind::Comment
        | DrawingToolKind::Balloon
        | DrawingToolKind::PriceLabel
        | DrawingToolKind::Signpost => {
            let anchor = if pts.len() >= 2 && matches!(drawing.kind, DrawingToolKind::Callout | DrawingToolKind::TextNote | DrawingToolKind::PriceNote) {
                pts[1]
            } else {
                pts[0]
            };
            let label = if !drawing.text.is_empty() {
                drawing.text.clone()
            } else if matches!(drawing.kind, DrawingToolKind::PriceLabel | DrawingToolKind::PriceNote) {
                format!("{:.2}", drawing.points[0].price)
            } else {
                String::new()
            };
            if !label.is_empty() {
                let has_box = !matches!(drawing.kind, DrawingToolKind::Text | DrawingToolKind::AnchoredText);
                out.annotations.push(TextAnnotation2D {
                    x: anchor.x + 4.0 * scale,
                    y: anchor.y - 14.0 * scale,
                    text: label,
                    color: if has_box { [1.0, 1.0, 1.0, 1.0] } else { drawing.style.color },
                    bg_color: if has_box {
                        Some(drawing.style.fill_color.unwrap_or([
                            drawing.style.color[0],
                            drawing.style.color[1],
                            drawing.style.color[2],
                            0.85,
                        ]))
                    } else {
                        None
                    },
                    font_size: 12.0,
                    bold: matches!(drawing.kind, DrawingToolKind::PriceLabel | DrawingToolKind::Signpost),
                });
            }
        }
        DrawingToolKind::Table => {
            let anchor = pts[0];
            let content = if drawing.text.is_empty() { "Table" } else { drawing.text.as_str() };
            for (row_idx, row) in content.lines().enumerate() {
                out.annotations.push(TextAnnotation2D {
                    x: anchor.x + 6.0 * scale,
                    y: anchor.y + (row_idx as f64) * 18.0 * scale,
                    text: row.replace('|', "  |  "),
                    color: [0.92, 0.94, 0.98, 1.0],
                    bg_color: Some([0.12, 0.15, 0.20, 0.90]),
                    font_size: 11.0,
                    bold: row_idx == 0,
                });
            }
        }
        _ => {
            // Optional user label attached to any other drawing (TrendLine, HLine, Rect, etc.)
            if !drawing.text.is_empty() {
                let anchor = pts[0];
                out.annotations.push(TextAnnotation2D {
                    x: anchor.x + 4.0 * scale,
                    y: anchor.y - 14.0 * scale,
                    text: drawing.text.clone(),
                    color: drawing.style.color,
                    bg_color: None,
                    font_size: 11.0,
                    bold: false,
                });
            }
        }
    }

    out
}

fn dist_point_to_segment(px: f64, py: f64, seg: Segment2D) -> f64 {
    let dx = seg.x1 - seg.x0;
    let dy = seg.y1 - seg.y0;
    let len_sq = dx * dx + dy * dy;
    if len_sq < 1e-9 {
        return (px - seg.x0).hypot(py - seg.y0);
    }
    let t = (((px - seg.x0) * dx + (py - seg.y0) * dy) / len_sq).clamp(0.0, 1.0);
    let proj_x = seg.x0 + t * dx;
    let proj_y = seg.y0 + t * dy;
    (px - proj_x).hypot(py - proj_y)
}

/// Topmost-first DPR-invariant hit-testing over a `DrawingStore`.
pub fn hit_test_drawings(
    store: &DrawingStore,
    point: ScreenPt,
    proj: &dyn ScreenProjector,
    tolerance_logical: f64,
    dpr: f64,
) -> Option<DrawingHit> {
    if !point.x.is_finite() || !point.y.is_finite() {
        return None;
    }
    let scale = dpr.max(1.0);
    let tol = tolerance_logical.max(1.0) * scale;
    let anchor_tol = (tolerance_logical.max(6.0)) * scale;

    for drawing in store.drawings().iter().rev() {
        if !store.is_effectively_visible(drawing) {
            continue;
        }
        let locked = store.is_effectively_locked(drawing);
        let prim = compute_drawing_primitives(drawing, proj, scale);

        if !locked {
            for (idx, anchor) in prim.anchors.iter().enumerate() {
                if (point.x - anchor.x).hypot(point.y - anchor.y) <= anchor_tol {
                    return Some(DrawingHit { id: drawing.id.clone(), part: HitPart::Anchor(idx) });
                }
            }
        }

        let body_hit = prim.segments.iter().any(|&s| dist_point_to_segment(point.x, point.y, s) <= tol)
            || prim.rects.iter().any(|r| {
                point.x >= r.x - tol
                    && point.x <= r.x + r.width + tol
                    && point.y >= r.y - tol
                    && point.y <= r.y + r.height + tol
            })
            || prim.ellipses.iter().any(|e| {
                if e.rx < 1e-3 || e.ry < 1e-3 {
                    return false;
                }
                let nx = (point.x - e.cx) / e.rx;
                let ny = (point.y - e.cy) / e.ry;
                let d = nx.hypot(ny);
                let rim_tol = tol / e.rx.min(e.ry).max(1.0);
                (d - 1.0).abs() <= rim_tol
            });

        if body_hit {
            return Some(DrawingHit { id: drawing.id.clone(), part: HitPart::Body });
        }
    }
    None
}

/// Computes new anchor points when moving a drawing anchor or entire body by `(dx, dy)` in screen space.
pub fn move_drawing_points(
    drawing: &DrawingObject,
    part: HitPart,
    dx: f64,
    dy: f64,
    proj: &dyn ScreenProjector,
) -> Option<Vec<DrawingAnchor>> {
    if drawing.locked || !dx.is_finite() || !dy.is_finite() {
        return None;
    }
    let bounds = proj.bounds();
    let shift_point = |p: DrawingAnchor| -> Option<DrawingAnchor> {
        if drawing.kind.is_anchored_percent() {
            let sx = bounds.x + p.time_sec * bounds.width + dx;
            let sy = bounds.y + p.price * bounds.height + dy;
            return Some(DrawingAnchor {
                time_sec: ((sx - bounds.x) / bounds.width.max(1.0)).clamp(0.0, 1.0),
                price: ((sy - bounds.y) / bounds.height.max(1.0)).clamp(0.0, 1.0),
            });
        }
        let sx = proj.time_to_x(p.time_sec)?;
        let sy = proj.price_to_y(p.price)?;
        let nx = match drawing.kind {
            DrawingToolKind::HorizontalLine => sx,
            _ => sx + dx,
        };
        let ny = match drawing.kind {
            DrawingToolKind::VerticalLine => sy,
            _ => sy + dy,
        };
        Some(DrawingAnchor {
            time_sec: proj.x_to_time(nx)?,
            price: proj.y_to_price(ny)?,
        })
    };

    match part {
        HitPart::Anchor(idx) => {
            if idx >= drawing.points.len() {
                return None;
            }
            let mut next = drawing.points.clone();
            next[idx] = shift_point(next[idx])?;
            Some(next)
        }
        HitPart::Body => {
            let mut next = Vec::with_capacity(drawing.points.len());
            for &p in &drawing.points {
                next.push(shift_point(p)?);
            }
            Some(next)
        }
    }
}
