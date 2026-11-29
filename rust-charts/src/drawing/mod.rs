//! Pure-Rust drawing engine sunk from the Web overlay layer into `rust-charts`.

pub mod analytics;
pub mod geometry;
pub mod model;

pub use analytics::{
    compute_anchored_vwap, compute_fixed_range_volume_profile, compute_regression_trend,
    compute_risk_reward_metrics, RegressionTrendResult, RiskRewardMetrics, VolumeProfileBin,
    VolumeProfileResult,
};
pub use geometry::{
    compute_drawing_primitives, hit_test_drawings, move_drawing_points, ChartBounds2D, DrawingHit,
    DrawingPrimitives, Ellipse2D, HitPart, Rect2D, ScreenProjector, ScreenPt, Segment2D,
    TextAnnotation2D,
};
pub use model::{
    default_fib_retracement_levels, DrawingAnchor, DrawingGroup, DrawingObject, DrawingStore,
    DrawingStyle, DrawingToolKind, FibLevel, LineStyleKind, ALL_DRAWING_TOOLS,
};

/// Parses `#RRGGBB` or `#RRGGBBAA` hex color strings into normalized linear RGBA `[f32; 4]`.
pub fn parse_hex_color(hex: &str) -> Option<[f32; 4]> {
    let s = hex.trim().strip_prefix('#')?;
    if s.len() != 6 && s.len() != 8 {
        return None;
    }
    let r = u8::from_str_radix(&s[0..2], 16).ok()?;
    let g = u8::from_str_radix(&s[2..4], 16).ok()?;
    let b = u8::from_str_radix(&s[4..6], 16).ok()?;
    let a = if s.len() == 8 {
        u8::from_str_radix(&s[6..8], 16).ok()?
    } else {
        255
    };
    Some([r as f32 / 255.0, g as f32 / 255.0, b as f32 / 255.0, a as f32 / 255.0])
}
