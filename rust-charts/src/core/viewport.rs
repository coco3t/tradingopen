use crate::core::pixel::pixel_ratio;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

impl Rect {
    #[inline]
    pub const fn new(x: f32, y: f32, width: f32, height: f32) -> Self {
        Self {
            x,
            y,
            width,
            height,
        }
    }

    #[inline]
    pub fn right(&self) -> f32 {
        self.x + self.width
    }

    #[inline]
    pub fn bottom(&self) -> f32 {
        self.y + self.height
    }

    #[inline]
    pub fn contains(&self, px: f32, py: f32) -> bool {
        px >= self.x && px < self.right() && py >= self.y && py < self.bottom()
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Viewport {
    pub width: f32,
    pub height: f32,
    pub scale_factor: f32,
    pub price_axis_width: f32,
    pub time_axis_height: f32,
    /// Optional logical main pane height; remaining space belongs to subpanes.
    pub main_pane_height: Option<f32>,
}

impl Viewport {
    pub const DEFAULT_PRICE_AXIS_WIDTH: f32 = 72.0;
    /// TradingView `TimeAxisWidget.optimalHeight()`:
    /// `borderSize(1) + offsetSize(5) + fontSize(12) + paddingTop(3) + paddingBottom(3) + labelBottomOffset(4) = 28`.
    pub const DEFAULT_TIME_AXIS_HEIGHT: f32 = 28.0;

    /// TradingView `PriceAxisWidget` padding constants (`@1880535`, `@1685866` at `fontSize = 12`).
    pub const PRICE_AXIS_BORDER_LOGICAL: f32 = 1.0;
    pub const PRICE_AXIS_ADDITIONAL_PADDING_INNER_LOGICAL: f32 = 4.0;
    pub const PRICE_AXIS_PADDING_INNER_LOGICAL: f32 = 4.0;
    pub const PRICE_AXIS_PADDING_OUTER_LOGICAL: f32 = 4.0;
    pub const PRICE_AXIS_EXTRA_PADDING_LOGICAL: f32 = 4.0;
    pub const PRICE_AXIS_MIN_TEXT_WIDTH_LOGICAL: f32 = 34.0;
    /// Logical X offset from `price_axis_rect.x` to price text (`border(1) + inner(4+4) = 9`).
    pub const PRICE_AXIS_TEXT_LEFT_LOGICAL: f32 = Self::PRICE_AXIS_BORDER_LOGICAL
        + Self::PRICE_AXIS_ADDITIONAL_PADDING_INNER_LOGICAL
        + Self::PRICE_AXIS_PADDING_INNER_LOGICAL;

    /// Computes TradingView's `PriceAxisWidget.optimalWidth()` (`@1685866`) in logical pixels:
    /// `ceil(max(max_label_width_media, 34) + 17)` rounded up to an even integer (minimum `52`).
    #[inline]
    pub fn optimal_price_axis_width_media(max_label_width_media: f32) -> f32 {
        let text_w = if max_label_width_media.is_finite() {
            max_label_width_media.max(Self::PRICE_AXIS_MIN_TEXT_WIDTH_LOGICAL)
        } else {
            Self::PRICE_AXIS_MIN_TEXT_WIDTH_LOGICAL
        };
        let pad = Self::PRICE_AXIS_BORDER_LOGICAL
            + Self::PRICE_AXIS_ADDITIONAL_PADDING_INNER_LOGICAL
            + Self::PRICE_AXIS_PADDING_INNER_LOGICAL
            + Self::PRICE_AXIS_PADDING_OUTER_LOGICAL
            + Self::PRICE_AXIS_EXTRA_PADDING_LOGICAL;
        let mut w = (text_w + pad).ceil() as i32;
        w += w & 1; // round up to an even logical pixel width
        w as f32
    }

    /// Hysteresis margin (logical px) before shrinking the price axis, preventing oscillation
    /// during panning/hovering while still allowing shrinks after major symbol regime changes.
    pub const PRICE_AXIS_SHRINK_HYSTERESIS_MEDIA: f32 = 12.0;

    /// Updates `price_axis_width` to the integer physical width corresponding to `width_media`.
    /// Returns `true` if `price_axis_width` changed (requiring candle/grid layout refresh).
    #[inline]
    pub fn set_price_axis_width_media(&mut self, width_media: f32) -> bool {
        if !width_media.is_finite() || width_media <= 0.0 {
            return false;
        }
        let target_phys = (width_media * pixel_ratio(self.scale_factor))
            .round()
            .clamp(0.0, self.width);
        if (target_phys - self.price_axis_width).abs() >= 1.0 {
            self.price_axis_width = target_phys;
            true
        } else {
            false
        }
    }

    /// Stabilized adaptive price-axis width update with high-water-mark hysteresis:
    /// - Grows immediately whenever `width_media` exceeds the current axis width (no clipping).
    /// - Never shrinks while `allow_shrink` is `false` (e.g. during active panning/dragging).
    /// - When `allow_shrink` is `true`, only shrinks if `width_media` is at least
    ///   [`Self::PRICE_AXIS_SHRINK_HYSTERESIS_MEDIA`] narrower than the current width.
    #[inline]
    pub fn update_price_axis_width_stabilized(
        &mut self,
        width_media: f32,
        allow_shrink: bool,
    ) -> bool {
        if !width_media.is_finite() || width_media <= 0.0 {
            return false;
        }
        let pr = pixel_ratio(self.scale_factor);
        let target_phys = (width_media * pr).round().clamp(0.0, self.width);
        let should_grow = target_phys >= self.price_axis_width + 1.0;
        let should_shrink = allow_shrink
            && self.price_axis_width - target_phys
                >= (Self::PRICE_AXIS_SHRINK_HYSTERESIS_MEDIA * pr).round().max(1.0);
        if should_grow || should_shrink {
            self.price_axis_width = target_phys;
            true
        } else {
            false
        }
    }

    /// Resets `price_axis_width` to the default scaled width (e.g. when switching symbols).
    #[inline]
    pub fn reset_price_axis_width(&mut self) {
        let pr = pixel_ratio(self.scale_factor);
        self.price_axis_width = (Self::DEFAULT_PRICE_AXIS_WIDTH * pr)
            .round()
            .clamp(0.0, self.width);
    }

    pub fn new(width: f32, height: f32, scale_factor: f32) -> Self {
        let sf = pixel_ratio(scale_factor);
        Self {
            width: width.max(0.0).round(),
            height: height.max(0.0).round(),
            scale_factor: sf,
            price_axis_width: (Self::DEFAULT_PRICE_AXIS_WIDTH * sf).round(),
            time_axis_height: (Self::DEFAULT_TIME_AXIS_HEIGHT * sf).round(),
            main_pane_height: None,
        }
    }

    pub fn resize(&mut self, width: f32, height: f32, scale_factor: f32) {
        let sf = if scale_factor.is_finite() && scale_factor > 0.0 {
            pixel_ratio(scale_factor)
        } else {
            self.scale_factor
        };
        let ratio = sf / self.scale_factor;
        self.width = width.max(0.0).round();
        self.height = height.max(0.0).round();
        self.scale_factor = sf;
        self.price_axis_width = (self.price_axis_width * ratio).round();
        self.time_axis_height = (self.time_axis_height * ratio).round();
    }

    /// Sanitized horizontal/vertical pixel ratio (`>= 1.0`) as `f64` for media/bitmap conversion.
    #[inline]
    pub fn pixel_ratio_f64(&self) -> f64 {
        pixel_ratio(self.scale_factor) as f64
    }

    /// Chart pane width in logical (media) pixels for `TimeScale` coordinate mapping.
    #[inline]
    pub fn chart_media_width(&self) -> f64 {
        self.chart_rect().width as f64 / self.pixel_ratio_f64()
    }

    #[inline]
    pub fn chart_rect(&self) -> Rect {
        let w = (self.width - self.price_axis_width).max(0.0).round();
        let available = (self.height - self.time_axis_height).max(0.0).round();
        let h = self.main_pane_height.map_or(available, |h| (h * pixel_ratio(self.scale_factor)).round().clamp(0.0, available));
        Rect::new(0.0, 0.0, w, h)
    }

    #[inline]
    pub fn price_axis_rect(&self) -> Rect {
        let chart = self.chart_rect();
        Rect::new(
            chart.right(),
            0.0,
            (self.width - chart.width).max(0.0),
            chart.height,
        )
    }

    #[inline]
    pub fn time_axis_rect(&self) -> Rect {
        let chart = self.chart_rect();
        Rect::new(
            0.0,
            (self.height - self.time_axis_height).max(0.0),
            chart.width,
            self.time_axis_height.min(self.height),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rect_bounds_and_contains() {
        let r = Rect::new(10.0, 20.0, 100.0, 50.0);
        assert_eq!(r.right(), 110.0);
        assert_eq!(r.bottom(), 70.0);
        assert!(r.contains(10.0, 20.0));
        assert!(r.contains(50.0, 40.0));
        assert!(!r.contains(110.0, 40.0));
        assert!(!r.contains(50.0, 70.0));
        assert!(!r.contains(9.9, 20.0));
    }

    #[test]
    fn viewport_partition_and_resize() {
        let mut vp = Viewport::new(1280.0, 720.0, 1.0);
        let chart = vp.chart_rect();
        let price = vp.price_axis_rect();
        let time = vp.time_axis_rect();

        assert_eq!(chart.x, 0.0);
        assert_eq!(chart.y, 0.0);
        assert_eq!(chart.width + price.width, vp.width);
        assert_eq!(chart.height + time.height, vp.height);
        assert_eq!(price.x, chart.right());
        assert_eq!(time.y, chart.bottom());
        assert_eq!(price.height, chart.height);
        assert_eq!(time.width, chart.width);

        // Non-overlapping boundary check
        assert!(chart.contains(chart.right() - 1.0, chart.bottom() - 1.0));
        assert!(!price.contains(chart.right() - 1.0, chart.bottom() - 1.0));
        assert!(price.contains(chart.right(), 10.0));
        assert!(time.contains(10.0, chart.bottom()));

        // Resize with 2x DPI scales axis sizes proportionally
        vp.resize(2560.0, 1440.0, 2.0);
        assert_eq!(vp.scale_factor, 2.0);
        assert_eq!(vp.price_axis_width, Viewport::DEFAULT_PRICE_AXIS_WIDTH * 2.0);
        assert_eq!(vp.time_axis_height, Viewport::DEFAULT_TIME_AXIS_HEIGHT * 2.0);
        assert_eq!(vp.chart_rect().width + vp.price_axis_rect().width, 2560.0);
    }

    #[test]
    fn reserved_subpane_keeps_time_axis_at_bottom_and_scales_logical_height() {
        let mut viewport = Viewport::new(800., 600., 2.);
        viewport.main_pane_height = Some(150.);
        assert_eq!(viewport.chart_rect().height, 300.);
        assert_eq!(viewport.price_axis_rect().height, 300.);
        assert_eq!(viewport.time_axis_rect().y, 544.);
        assert_eq!(viewport.time_axis_rect().height, 56.);
        viewport.resize(800., 500., 1.);
        assert_eq!(viewport.chart_rect().height, 150.);
        assert_eq!(viewport.time_axis_rect().y, 472.);
        viewport.main_pane_height = None;
        assert_eq!(viewport.chart_rect().bottom(), viewport.time_axis_rect().y);
    }

    #[test]
    fn viewport_tiny_window_clamps_to_zero() {
        let vp = Viewport::new(20.0, 10.0, 1.0);
        let chart = vp.chart_rect();
        assert_eq!(chart.width, 0.0);
        assert_eq!(chart.height, 0.0);
        assert_eq!(vp.price_axis_rect().width, 20.0);
        assert_eq!(vp.time_axis_rect().height, 10.0);
    }

    #[test]
    fn viewport_fractional_dprs_snap_axis_boundaries_to_integers() {
        for &dpr in &[1.0_f32, 1.1, 1.25, 1.5, 1.75, 2.0] {
            let mut vp = Viewport::new(1280.0 * dpr, 720.0 * dpr, dpr);
            let chart = vp.chart_rect();
            assert_eq!(chart.right().fract(), 0.0, "dpr={dpr}");
            assert_eq!(chart.bottom().fract(), 0.0, "dpr={dpr}");
            assert_eq!(vp.price_axis_width.fract(), 0.0, "dpr={dpr}");
            assert_eq!(vp.time_axis_height.fract(), 0.0, "dpr={dpr}");

            vp.resize(1920.0, 1080.0, dpr);
            let chart2 = vp.chart_rect();
            assert_eq!(chart2.right().fract(), 0.0, "resize dpr={dpr}");
            assert_eq!(chart2.bottom().fract(), 0.0, "resize dpr={dpr}");
        }
    }

    #[test]
    fn adaptive_price_axis_width_matches_tv_optimal_width() {
        // Minimum width: ceil(34 + 17) = 51 -> rounded up to even = 52
        assert_eq!(Viewport::optimal_price_axis_width_media(0.0), 52.0);
        assert_eq!(Viewport::optimal_price_axis_width_media(34.0), 52.0);
        // BTC label ~55 logical px -> ceil(55 + 17) = 72 (already even)
        assert_eq!(Viewport::optimal_price_axis_width_media(55.0), 72.0);
        // Micro-cap label ~68.2 logical px -> ceil(85.2) = 86 (even)
        assert_eq!(Viewport::optimal_price_axis_width_media(68.2), 86.0);

        let mut vp = Viewport::new(1920.0, 1080.0, 1.5);
        assert!(vp.set_price_axis_width_media(86.0));
        assert_eq!(vp.price_axis_width, (86.0 * 1.5_f32).round());
        assert!(!vp.set_price_axis_width_media(86.0));
    }
}
