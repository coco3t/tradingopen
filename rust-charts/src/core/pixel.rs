//! TradingView-compatible HiDPI media-to-bitmap coordinate and pixel-snapping helpers.
//!
//! All helpers are pure, `#[inline]`, and zero-allocation.
//!
//! ## `wgpu` NDC Quad vs Canvas 2D `0.5` Stroke Equivalence
//! In HTML Canvas 2D, `ctx.stroke()` expands `±lineWidth / 2` around the path coordinate:
//! - An odd-width stroke (e.g., `1px`) must be centered at `N + 0.5` to cover integer pixel
//!   `[N, N + 1)` without anti-aliased bleeding across two pixels.
//! - An even-width stroke (e.g., `2px`) must be centered at `N` to cover `[N - 1, N + 1)`.
//!
//! In `wgpu`, lines and candle geometry are rasterized as filled axis-aligned triangle quads in
//! physical framebuffer pixels (converted to NDC in the vertex shader). A filled quad with exact
//! integer edge coordinates `[start, start + length]` covers the exact pixel centers
//! `start + 0.5 .. start + length - 0.5` with 100% crisp, unblended edges.
//!
//! `positions_line` computes that exact integer `[start, start + length]` span directly:
//! - Pass `start_f32()` / `end_f32()` to quad-edge shaders (`lines.wgsl`).
//! - Pass `center_f32()` (`start + length * 0.5`, which equals `center_px + 0.5` for odd `length`
//!   and `center_px` for even `length`) to center-expanded shaders (`candle.wgsl`: `x_center ± w/2`).

/// An integer-aligned span `[start, start + length)` in physical bitmap pixels.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BitmapSpan {
    pub start: i32,
    pub length: i32,
}

impl BitmapSpan {
    /// Exclusive end edge in physical pixels (`start + length`).
    #[inline]
    pub const fn end(self) -> i32 {
        self.start + self.length
    }

    #[inline]
    pub const fn start_f32(self) -> f32 {
        self.start as f32
    }

    #[inline]
    pub const fn end_f32(self) -> f32 {
        self.end() as f32
    }

    /// Center coordinate for shaders that expand `center ± length * 0.5` (e.g. `candle.wgsl`).
    /// Yields `N + 0.5` for odd `length` and `N.0` for even `length`, matching Canvas 2D stroke
    /// parity while producing exact integer quad edges `[start, end]`.
    #[inline]
    pub fn center_f32(self) -> f32 {
        self.start as f32 + (self.length as f32) * 0.5
    }
}

/// Sanitizes a DPI scale factor to TradingView's `pixelRatio = Math.max(1, bitmap / media)`.
#[inline]
pub fn pixel_ratio(scale_factor: f32) -> f32 {
    if scale_factor.is_finite() && scale_factor >= 1.0 {
        scale_factor
    } else {
        1.0
    }
}

/// TradingView's base 1px bitmap stroke width: `Math.max(1, Math.floor(pixelRatio))`.
///
/// Crucially uses `floor()` rather than `round()`, so Windows 125% (`1.25x`) and 150% (`1.5x`)
/// displays render crisp `1px` hairlines while Retina `2.0x` displays render `2px` lines.
#[inline]
pub fn base_stroke_px(scale_factor: f32) -> i32 {
    pixel_ratio(scale_factor).floor().max(1.0) as i32
}

/// Snaps a line centered at `coord_media` (in logical pixels) into an exact integer physical
/// pixel span of width `max(1, desired_width_bitmap.round())`.
///
/// Matches TradingView's `center = Math.round(coord * ratio)`, `start = center - floor(w / 2)`,
/// `end = start + w`.
#[inline]
pub fn positions_line(
    coord_media: f32,
    ratio: f32,
    desired_width_bitmap: f32,
) -> BitmapSpan {
    let w = desired_width_bitmap.round().max(1.0) as i32;
    let center = (coord_media * ratio).round() as i32;
    let start = center - (w / 2);
    BitmapSpan { start, length: w }
}

/// Convenience wrapper for [`positions_line`] when `coord_bitmap` is already in physical pixels.
#[inline]
pub fn positions_line_bitmap(coord_bitmap: f32, desired_width_bitmap: f32) -> BitmapSpan {
    positions_line(coord_bitmap, 1.0, desired_width_bitmap)
}

/// Snaps a media-space interval `[start_media, end_media]` into exact integer physical pixel
/// bounds `[min_px, max_px)`.
#[inline]
pub fn positions_box(start_media: f32, end_media: f32, ratio: f32) -> BitmapSpan {
    let a = (start_media * ratio).round() as i32;
    let b = (end_media * ratio).round() as i32;
    let (lo, hi) = if a <= b { (a, b) } else { (b, a) };
    BitmapSpan {
        start: lo,
        length: hi - lo,
    }
}

/// Convenience wrapper for [`positions_box`] when both endpoints are already in physical pixels.
#[inline]
pub fn positions_box_bitmap(start_bitmap: f32, end_bitmap: f32) -> BitmapSpan {
    positions_box(start_bitmap, end_bitmap, 1.0)
}

/// Adjusts a bitmap width (`>= 2`) down by 1px when its parity disagrees with `base_stroke`
/// (`Math.floor(hpr)`), matching TradingView's `PaneRendererCandles` parity rule so centered
/// wicks split bodies into equal left and right pixel margins.
#[inline]
pub fn snap_parity_width(desired_width: i32, base_stroke: i32) -> i32 {
    let mut w = desired_width.max(1);
    if w >= 2 && (base_stroke & 1) != (w & 1) {
        w -= 1;
    }
    w.max(1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base_stroke_uses_floor_across_dprs() {
        assert_eq!(base_stroke_px(0.5), 1);
        assert_eq!(base_stroke_px(1.0), 1);
        assert_eq!(base_stroke_px(1.25), 1);
        assert_eq!(base_stroke_px(1.5), 1);
        assert_eq!(base_stroke_px(1.75), 1);
        assert_eq!(base_stroke_px(2.0), 2);
        assert_eq!(base_stroke_px(2.5), 2);
        assert_eq!(base_stroke_px(3.0), 3);
    }

    #[test]
    fn positions_line_snaps_odd_and_even_widths_across_dprs() {
        for &dpr in &[1.0_f32, 1.25, 1.5, 2.0] {
            let base_w = base_stroke_px(dpr);
            for &coord in &[0.0_f32, 10.2, 10.5, 10.9, 123.45, 400.75] {
                for &width in &[1, 2, 3, 4, 5, 6] {
                    let span = positions_line(coord, dpr, width as f32);
                    assert_eq!(span.length, width);
                    // wgpu center ± width/2 must recover exact integer edges [start, end]
                    let half = width as f32 * 0.5;
                    let left = span.center_f32() - half;
                    let right = span.center_f32() + half;
                    assert_eq!(left, span.start_f32());
                    assert_eq!(right, span.end_f32());
                    assert_eq!(left.fract(), 0.0);
                    assert_eq!(right.fract(), 0.0);
                }

                // Centered body + wick with matching parity share identical quad center
                let body_w = snap_parity_width(6, base_w);
                let wick_w = base_w.min(body_w);
                let body_span = positions_line(coord, dpr, body_w as f32);
                let wick_span = positions_line(coord, dpr, wick_w as f32);
                assert_eq!(body_span.center_f32(), wick_span.center_f32());
                assert_eq!(
                    wick_span.start - body_span.start,
                    body_span.end() - wick_span.end(),
                    "dpr={dpr}, coord={coord}, body_w={body_w}, wick_w={wick_w}"
                );
            }
        }
    }

    #[test]
    fn positions_line_matches_tv_round_at_point_nine() {
        // TV: center = Math.round(100.9 * 1.0) = 101, left = 101 - floor(0.5) = 101, right = 102
        let span = positions_line(100.9, 1.0, 1.0);
        assert_eq!(span, BitmapSpan { start: 101, length: 1 });
        assert_eq!(span.center_f32(), 101.5);

        // Even 2px line at 100.9: center = 101, left = 100, right = 102, center_f32 = 101.0
        let span_even = positions_line(100.9, 1.0, 2.0);
        assert_eq!(span_even, BitmapSpan { start: 100, length: 2 });
        assert_eq!(span_even.center_f32(), 101.0);
    }

    #[test]
    fn positions_box_snaps_media_and_reversed_bounds() {
        assert_eq!(
            positions_box(10.0, 20.0, 1.5),
            BitmapSpan { start: 15, length: 15 }
        );
        assert_eq!(
            positions_box(20.0, 10.0, 1.25),
            BitmapSpan { start: 13, length: 12 }
        );
        assert_eq!(
            positions_box_bitmap(10.4, 25.6),
            BitmapSpan { start: 10, length: 16 }
        );
    }
}
