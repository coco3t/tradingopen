use std::ops::Range;

/// Continuous floating-point logical bar range visible on the time scale
/// (matching TradingView's `LogicalRange` in `TimeScale._updateVisibleBars`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LogicalRange {
    pub from: f64,
    pub to: f64,
}

impl LogicalRange {
    #[inline]
    pub const fn new(from: f64, to: f64) -> Self {
        Self { from, to }
    }

    #[inline]
    pub fn length(&self) -> f64 {
        self.to - self.from
    }

    #[inline]
    pub fn is_empty(&self) -> bool {
        !self.from.is_finite() || !self.to.is_finite() || self.to < self.from
    }

    /// Strict integer logical bar bounds `[ceil(from), floor(to)]` (inclusive),
    /// returning `None` if empty.
    #[inline]
    pub fn strict_bar_bounds(&self) -> Option<(i64, i64)> {
        if self.is_empty() {
            return None;
        }
        let first = self.from.ceil() as i64;
        let last = self.to.floor() as i64;
        if first <= last {
            Some((first, last))
        } else {
            None
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TimeScale {
    pub bar_spacing: f64,
    pub min_bar_spacing: f64,
    pub max_bar_spacing: f64,
    pub right_offset: f64,
    /// TradingView `ITimeScaleApi.defaultRightOffset` (bars, default `10.0`).
    pub default_right_offset: f64,
    /// TradingView `ITimeScaleApi.defaultRightOffsetPercentage` (`[0.0, 99.0]`, default `5.0`).
    pub default_right_offset_percentage: f64,
    /// TradingView `ITimeScaleApi.usePercentageRightOffset` (default `false`).
    pub use_percentage_right_offset: bool,
}

impl Default for TimeScale {
    fn default() -> Self {
        Self::new()
    }
}

impl TimeScale {
    /// TradingView's default bar spacing (`6.0` logical px).
    pub const DEFAULT_BAR_SPACING: f64 = 6.0;
    /// TradingView's default right offset (`10.0` bars).
    pub const DEFAULT_RIGHT_OFFSET: f64 = 10.0;
    /// TradingView's default percentage right offset (`5.0` percent of pane width).
    pub const DEFAULT_RIGHT_OFFSET_PERCENTAGE: f64 = 5.0;
    /// TradingView's upper clamp for percentage right offset (`99.0` percent).
    pub const MAX_RIGHT_OFFSET_PERCENTAGE: f64 = 99.0;
    /// TradingView's minimum bar spacing (`Xh = 0.5` logical px) for long-history zoom-out.
    pub const MIN_BAR_SPACING: f64 = 0.5;
    /// TradingView's minimum visible bars when zooming in (`Qh = 2` -> `max = pane_width / 2`).
    pub const MIN_VISIBLE_BARS: f64 = 2.0;

    pub fn new() -> Self {
        Self {
            bar_spacing: Self::DEFAULT_BAR_SPACING,
            min_bar_spacing: Self::MIN_BAR_SPACING,
            max_bar_spacing: 500.0,
            right_offset: Self::DEFAULT_RIGHT_OFFSET,
            default_right_offset: Self::DEFAULT_RIGHT_OFFSET,
            default_right_offset_percentage: Self::DEFAULT_RIGHT_OFFSET_PERCENTAGE,
            use_percentage_right_offset: false,
        }
    }

    /// Resets bar spacing and right offset to TradingView defaults (`6.0`, `default_right_offset`).
    #[inline]
    pub fn reset(&mut self) {
        self.bar_spacing = Self::DEFAULT_BAR_SPACING;
        self.right_offset = self.default_right_offset;
    }

    /// Resets bar spacing to `DEFAULT_BAR_SPACING` and right offset to `target_default_right_offset(pane_width)`,
    /// honoring `use_percentage_right_offset` when enabled.
    #[inline]
    pub fn reset_with_width(&mut self, pane_width: f64) {
        self.bar_spacing = Self::DEFAULT_BAR_SPACING;
        self.right_offset = self.target_default_right_offset(pane_width);
    }

    /// TradingView `TimeScale.percentsToBarIndexLength(percent)`: `0.01 * percent * width / barSpacing`.
    #[inline]
    pub fn percents_to_bar_index_length(&self, percent: f64, pane_width: f64) -> f64 {
        if !percent.is_finite() || !pane_width.is_finite() || pane_width <= 0.0 || !self.bar_spacing.is_finite() || self.bar_spacing <= 0.0 {
            return 0.0;
        }
        0.01 * percent * pane_width / self.bar_spacing
    }

    /// TradingView `TimeScale.barIndexLengthToPercents(bars)`: `100 * bars * barSpacing / width`.
    #[inline]
    pub fn bar_index_length_to_percents(&self, bars: f64, pane_width: f64) -> f64 {
        if !bars.is_finite() || !pane_width.is_finite() || pane_width <= 0.0 || !self.bar_spacing.is_finite() || self.bar_spacing <= 0.0 {
            return 0.0;
        }
        100.0 * bars * self.bar_spacing / pane_width
    }

    /// TradingView `TimeScale.targetDefaultRightOffset()`: returns percentage-derived bars when
    /// `use_percentage_right_offset` is enabled and `pane_width > 0`, otherwise `default_right_offset`.
    #[inline]
    pub fn target_default_right_offset(&self, pane_width: f64) -> f64 {
        if self.use_percentage_right_offset && pane_width.is_finite() && pane_width > 0.0 && self.bar_spacing > 0.0 {
            self.percents_to_bar_index_length(self.default_right_offset_percentage, pane_width)
        } else {
            self.default_right_offset
        }
    }

    /// Sets `default_right_offset` (bars) and switches `use_percentage_right_offset` to `false`
    /// (matching TradingView's `_defaultRightOffset` subscription).
    pub fn set_default_right_offset(&mut self, offset: f64) -> bool {
        if !offset.is_finite() || offset < 0.0 {
            return false;
        }
        self.default_right_offset = offset;
        self.use_percentage_right_offset = false;
        true
    }

    /// Sets `default_right_offset_percentage` clamped to `[0.0, 99.0]` and enables
    /// `use_percentage_right_offset = true` (matching TradingView's `_defaultRightOffsetPercentage` subscription).
    pub fn set_default_right_offset_percentage(&mut self, percent: f64) -> bool {
        if !percent.is_finite() {
            return false;
        }
        self.default_right_offset_percentage = percent.clamp(0.0, Self::MAX_RIGHT_OFFSET_PERCENTAGE);
        self.use_percentage_right_offset = true;
        true
    }

    /// Toggles percentage right offset mode and updates `right_offset` to match `pane_width`.
    pub fn set_use_percentage_right_offset(&mut self, use_percentage: bool, pane_width: f64) {
        self.use_percentage_right_offset = use_percentage;
        if pane_width.is_finite() && pane_width > 0.0 {
            self.right_offset = self.target_default_right_offset(pane_width);
        }
    }

    /// Applies the active default right offset (fixed bars or percentage of `pane_width`) to `self.right_offset`.
    #[inline]
    pub fn apply_default_right_offset(&mut self, pane_width: f64) {
        self.right_offset = self.target_default_right_offset(pane_width);
    }

    /// Computes the effective upper bound on `bar_spacing` for `pane_width`.
    #[inline]
    pub fn effective_max_bar_spacing(&self, pane_width: f64) -> f64 {
        if pane_width > 0.0 {
            (pane_width / Self::MIN_VISIBLE_BARS)
                .min(self.max_bar_spacing)
                .max(self.min_bar_spacing)
        } else {
            self.max_bar_spacing.max(self.min_bar_spacing)
        }
    }

    /// Screen X coordinate of the rightmost (latest) bar center.
    #[inline]
    pub fn base_x(&self, pane_width: f64) -> f64 {
        pane_width - (self.right_offset + 0.5) * self.bar_spacing
    }

    /// Maps a bar index to its screen X center coordinate in pixels.
    #[inline]
    pub fn index_to_x(&self, index: usize, total_bars: usize, pane_width: f64) -> f64 {
        self.index_f64_to_x(index as f64, total_bars, pane_width)
    }

    /// Maps a continuous (possibly extrapolated) bar index to its screen X coordinate in pixels.
    #[inline]
    pub fn index_f64_to_x(&self, index: f64, total_bars: usize, pane_width: f64) -> f64 {
        if total_bars == 0 {
            return self.base_x(pane_width);
        }
        let last_idx = (total_bars - 1) as f64;
        self.base_x(pane_width) - (last_idx - index) * self.bar_spacing
    }

    /// Maps a screen X coordinate in pixels to a continuous floating-point bar index.
    #[inline]
    pub fn x_to_index_f64(&self, x: f64, total_bars: usize, pane_width: f64) -> f64 {
        if total_bars == 0 || self.bar_spacing <= 0.0 {
            return 0.0;
        }
        let last_idx = (total_bars - 1) as f64;
        last_idx - (self.base_x(pane_width) - x) / self.bar_spacing
    }

    /// Maps a screen X coordinate to the nearest clamped bar index, or `None` if empty.
    #[inline]
    pub fn x_to_snapped_index(&self, x: f64, total_bars: usize, pane_width: f64) -> Option<usize> {
        if total_bars == 0 {
            return None;
        }
        let idx_f = self.x_to_index_f64(x, total_bars, pane_width).round();
        let clamped = idx_f.clamp(0.0, (total_bars - 1) as f64) as usize;
        Some(clamped)
    }

    /// Returns the half-open index range `[start, end)` of bars visible within `[0, pane_width]`
    /// (with a 1-bar margin on each side for partial bars).
    pub fn visible_index_range(&self, total_bars: usize, pane_width: f64) -> Range<usize> {
        if total_bars == 0 || pane_width <= 0.0 || self.bar_spacing <= 0.0 {
            return 0..0;
        }

        let left_f = self
            .x_to_index_f64(-self.bar_spacing, total_bars, pane_width)
            .floor();
        let right_f = self
            .x_to_index_f64(pane_width + self.bar_spacing, total_bars, pane_width)
            .ceil();

        if right_f < 0.0 || left_f >= total_bars as f64 {
            return 0..0;
        }

        let start = left_f.max(0.0) as usize;
        let end = ((right_f + 1.0).min(total_bars as f64).max(0.0)) as usize;
        start.min(end)..end
    }

    /// Visible bar centers without the extra bars used by rendering.
    pub fn visible_data_range(&self, total_bars: usize, pane_width: f64) -> Range<usize> {
        if total_bars == 0 || !pane_width.is_finite() || pane_width <= 0.0 || !self.bar_spacing.is_finite() || self.bar_spacing <= 0.0 {
            return 0..0;
        }
        let start = self
            .x_to_index_f64(0.0, total_bars, pane_width)
            .ceil()
            .clamp(0.0, total_bars as f64) as usize;
        let end = (self
            .x_to_index_f64(pane_width, total_bars, pane_width)
            .floor()
            + 1.0)
            .clamp(0.0, total_bars as f64) as usize;
        start.min(end)..end
    }

    /// Strict continuous logical visible range `[from, to]` in bar-index space (AXIS07),
    /// distinguishing the true viewport edges from padded render prefetch bounds.
    ///
    /// - `from`: floating-point logical bar index at `x = 0.0` (may be negative when scrolled past history start).
    /// - `to`: floating-point logical bar index at `x = pane_width` (may exceed `total_bars - 1` when `right_offset > 0`).
    ///
    /// Returns `None` when `total_bars == 0`, `pane_width <= 0`, or `bar_spacing <= 0`.
    pub fn strict_visible_logical_range(
        &self,
        total_bars: usize,
        pane_width: f64,
    ) -> Option<LogicalRange> {
        if total_bars == 0
            || !pane_width.is_finite()
            || pane_width <= 0.0
            || !self.bar_spacing.is_finite()
            || self.bar_spacing <= 0.0
        {
            return None;
        }
        let from = self.x_to_index_f64(0.0, total_bars, pane_width);
        let to = self.x_to_index_f64(pane_width, total_bars, pane_width);
        if from.is_finite() && to.is_finite() {
            Some(LogicalRange::new(from, to))
        } else {
            None
        }
    }

    /// Alias for [`Self::visible_data_range`]: strict in-bounds data indices whose bar centers lie
    /// inside `[0.0, pane_width]` with zero render prefetch padding.
    #[inline]
    pub fn visible_strict_data_range(&self, total_bars: usize, pane_width: f64) -> Range<usize> {
        self.visible_data_range(total_bars, pane_width)
    }

    /// Padded render prefetch index range `[start, end)` expanding the strict visible range by
    /// `pad_bars` on both sides (clamped to `0..total_bars`) so clipped candles, lines, and area
    /// segments extend seamlessly past viewport borders.
    pub fn render_prefetch_range(
        &self,
        total_bars: usize,
        pane_width: f64,
        pad_bars: usize,
    ) -> Range<usize> {
        if total_bars == 0
            || !pane_width.is_finite()
            || pane_width <= 0.0
            || !self.bar_spacing.is_finite()
            || self.bar_spacing <= 0.0
        {
            return 0..0;
        }
        let pad_px = (pad_bars as f64) * self.bar_spacing;
        let left_f = self
            .x_to_index_f64(-pad_px, total_bars, pane_width)
            .floor();
        let right_f = self
            .x_to_index_f64(pane_width + pad_px, total_bars, pane_width)
            .ceil();

        if right_f < 0.0 || left_f >= total_bars as f64 {
            return 0..0;
        }

        let start = left_f.max(0.0) as usize;
        let end = ((right_f + 1.0).min(total_bars as f64).max(0.0)) as usize;
        start.min(end)..end
    }

    /// Resolves the effective bar interval (seconds) from an explicit `interval_secs` or by
    /// inspecting `timestamps` (using the last positive delta when `timestamps.len() >= 2`).
    fn effective_interval_secs(timestamps: &[i64], interval_secs: Option<i64>) -> Option<i64> {
        if let Some(iv) = interval_secs {
            if iv > 0 {
                return Some(iv);
            }
        }
        timestamps
            .windows(2)
            .rev()
            .map(|w| w[1].saturating_sub(w[0]))
            .find(|&delta| delta > 0)
    }

    /// Maps a screen X coordinate (logical pixels) to a UTC Unix timestamp (seconds),
    /// cleanly supporting single-bar series and future/past extrapolated coordinates (AXIS08).
    ///
    /// - Inside `[0, timestamps.len() - 1]`: snaps to the nearest bar's exact timestamp.
    /// - Outside (past `< 0` or future `>= timestamps.len()`): extrapolates by `round(delta_bars) * interval_secs`
    ///   using `interval_secs` (or inferred series step when `>= 2` bars). Returns `None` if empty or
    ///   no positive interval is available for extrapolation.
    pub fn x_to_time(
        &self,
        x: f64,
        timestamps: &[i64],
        interval_secs: Option<i64>,
        pane_width: f64,
    ) -> Option<i64> {
        if timestamps.is_empty()
            || !x.is_finite()
            || !pane_width.is_finite()
            || !self.bar_spacing.is_finite()
            || self.bar_spacing <= 0.0
        {
            return None;
        }
        let idx_f = self.x_to_index_f64(x, timestamps.len(), pane_width);
        if !idx_f.is_finite() {
            return None;
        }
        let snapped = idx_f.round();
        let last_idx = (timestamps.len() - 1) as f64;
        if snapped >= 0.0 && snapped <= last_idx {
            return timestamps.get(snapped as usize).copied();
        }
        let step = Self::effective_interval_secs(timestamps, interval_secs)?;
        if snapped > last_idx {
            let extra_bars = (snapped - last_idx).round();
            if extra_bars.abs() > (i64::MAX / step.max(1)) as f64 {
                return None;
            }
            let delta = (extra_bars as i64).checked_mul(step)?;
            timestamps.last()?.checked_add(delta)
        } else {
            let before_bars = snapped.round(); // negative
            if before_bars.abs() > (i64::MAX / step.max(1)) as f64 {
                return None;
            }
            let delta = (before_bars as i64).checked_mul(step)?;
            timestamps.first()?.checked_add(delta)
        }
    }

    /// Maps a UTC Unix timestamp (seconds) to its screen X coordinate (logical pixels),
    /// cleanly handling single-bar series, in-range interpolation, and future/past extrapolation (AXIS08).
    pub fn time_to_x(
        &self,
        time_secs: i64,
        timestamps: &[i64],
        interval_secs: Option<i64>,
        pane_width: f64,
    ) -> Option<f64> {
        if timestamps.is_empty()
            || !pane_width.is_finite()
            || !self.bar_spacing.is_finite()
            || self.bar_spacing <= 0.0
        {
            return None;
        }
        let first = *timestamps.first()?;
        let last = *timestamps.last()?;

        if time_secs == first {
            return Some(self.index_to_x(0, timestamps.len(), pane_width));
        }
        if time_secs == last {
            return Some(self.index_to_x(timestamps.len() - 1, timestamps.len(), pane_width));
        }
        if time_secs < first {
            let step = Self::effective_interval_secs(timestamps, interval_secs)?;
            let bars_before = (first as f64 - time_secs as f64) / (step as f64);
            return Some(self.index_f64_to_x(-bars_before, timestamps.len(), pane_width));
        }
        if time_secs > last {
            let step = Self::effective_interval_secs(timestamps, interval_secs)?;
            let bars_after = (time_secs as f64 - last as f64) / (step as f64);
            let idx = (timestamps.len() - 1) as f64 + bars_after;
            return Some(self.index_f64_to_x(idx, timestamps.len(), pane_width));
        }

        match timestamps.binary_search(&time_secs) {
            Ok(idx) => Some(self.index_to_x(idx, timestamps.len(), pane_width)),
            Err(right) => {
                let left = right - 1;
                let t0 = timestamps[left] as f64;
                let t1 = timestamps[right] as f64;
                let frac = if t1 > t0 {
                    (time_secs as f64 - t0) / (t1 - t0)
                } else {
                    0.0
                };
                Some(self.index_f64_to_x(left as f64 + frac, timestamps.len(), pane_width))
            }
        }
    }

    pub fn set_bar_spacing(&mut self, spacing: f64, pane_width: f64) -> bool {
        if !spacing.is_finite() || spacing <= 0.0 {
            return false;
        }
        self.bar_spacing = spacing.clamp(
            self.min_bar_spacing,
            self.effective_max_bar_spacing(pane_width),
        );
        true
    }

    pub fn set_right_offset(&mut self, offset: f64) -> bool {
        if !offset.is_finite() {
            return false;
        }
        self.right_offset = offset;
        true
    }

    /// Zooms the time scale around `cursor_x`, keeping the floating-point bar index
    /// under `cursor_x` pinned to the exact same pixel coordinate.
    pub fn zoom_at_x(
        &mut self,
        cursor_x: f64,
        zoom_factor: f64,
        total_bars: usize,
        pane_width: f64,
    ) {
        if !zoom_factor.is_finite() || zoom_factor <= 0.0 {
            return;
        }

        let effective_max = self.effective_max_bar_spacing(pane_width);
        let new_spacing =
            (self.bar_spacing * zoom_factor).clamp(self.min_bar_spacing, effective_max);

        if total_bars == 0 {
            self.bar_spacing = new_spacing;
            return;
        }

        let anchor_idx = self.x_to_index_f64(cursor_x, total_bars, pane_width);
        let last_idx = (total_bars - 1) as f64;
        self.bar_spacing = new_spacing;
        self.right_offset = (pane_width - cursor_x) / new_spacing - 0.5 - (last_idx - anchor_idx);
    }

    /// Scales `bar_spacing` deterministically during a time-axis horizontal drag
    /// anchored at the right edge (`pane_width`), matching TradingView's `TimeScale.scaleTo`.
    pub fn scale_to_x(
        &mut self,
        start_x: f64,
        current_x: f64,
        start_bar_spacing: f64,
        pane_width: f64,
    ) {
        if !start_x.is_finite()
            || !current_x.is_finite()
            || !start_bar_spacing.is_finite()
            || pane_width <= 0.0
        {
            return;
        }
        let max_w = pane_width.max(1.0);
        let t = (pane_width - current_x).clamp(1.0, max_w);
        let i = (pane_width - start_x).clamp(1.0, max_w);
        let effective_max = self.effective_max_bar_spacing(pane_width);
        self.bar_spacing = (start_bar_spacing * (t / i)).clamp(self.min_bar_spacing, effective_max);
    }

    /// Pans the time scale horizontally by `delta_x` pixels (positive drags content right).
    #[inline]
    pub fn pan_by_px(&mut self, delta_x: f64) {
        if self.bar_spacing > 0.0 && delta_x.is_finite() {
            self.right_offset -= delta_x / self.bar_spacing;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_data_handling() {
        let mut ts = TimeScale::new();
        assert_eq!(ts.x_to_snapped_index(100.0, 0, 800.0), None);
        assert_eq!(ts.visible_index_range(0, 800.0), 0..0);
        assert_eq!(ts.x_to_index_f64(100.0, 0, 800.0), 0.0);
        ts.zoom_at_x(400.0, 1.5, 0, 800.0);
        assert!((ts.bar_spacing - TimeScale::DEFAULT_BAR_SPACING * 1.5).abs() < 1e-9);
    }

    #[test]
    fn single_candle_mapping() {
        let ts = TimeScale::new();
        let pane_w = 800.0;
        let x0 = ts.index_to_x(0, 1, pane_w);
        assert!((x0 - ts.base_x(pane_w)).abs() < 1e-9);
        assert_eq!(ts.x_to_snapped_index(x0, 1, pane_w), Some(0));
        assert_eq!(ts.x_to_snapped_index(-1000.0, 1, pane_w), Some(0));
        assert_eq!(ts.x_to_snapped_index(2000.0, 1, pane_w), Some(0));
        assert_eq!(ts.visible_index_range(1, pane_w), 0..1);
    }

    #[test]
    fn index_x_roundtrip() {
        let ts = TimeScale::new();
        let total = 500;
        let pane_w = 1000.0;
        for idx in [0, 1, 42, 250, 498, 499] {
            let x = ts.index_to_x(idx, total, pane_w);
            let recovered = ts.x_to_index_f64(x, total, pane_w);
            assert!(
                (recovered - idx as f64).abs() < 1e-9,
                "idx={idx}, recovered={recovered}"
            );
            assert_eq!(ts.x_to_snapped_index(x, total, pane_w), Some(idx));
        }
    }

    #[test]
    fn zoom_at_x_preserves_cursor_anchor() {
        let mut ts = TimeScale::new();
        let total = 1000;
        let pane_w = 1200.0;

        for &cursor_x in &[0.0, 123.5, 600.0, 1150.0] {
            let anchor_before = ts.x_to_index_f64(cursor_x, total, pane_w);
            ts.zoom_at_x(cursor_x, 1.35, total, pane_w);
            let anchor_after = ts.x_to_index_f64(cursor_x, total, pane_w);
            assert!(
                (anchor_before - anchor_after).abs() < 1e-9,
                "cursor_x={cursor_x}: before={anchor_before}, after={anchor_after}"
            );

            // Also zoom out
            ts.zoom_at_x(cursor_x, 0.7, total, pane_w);
            let anchor_after_out = ts.x_to_index_f64(cursor_x, total, pane_w);
            assert!(
                (anchor_before - anchor_after_out).abs() < 1e-9,
                "zoom out cursor_x={cursor_x}: before={anchor_before}, after={anchor_after_out}"
            );
        }
    }

    #[test]
    fn pan_by_px_shifts_coordinates_by_exact_delta() {
        let mut ts = TimeScale::new();
        let total = 300;
        let pane_w = 800.0;
        let x_before = ts.index_to_x(250, total, pane_w);

        ts.pan_by_px(120.0);
        let x_after = ts.index_to_x(250, total, pane_w);
        assert!((x_after - (x_before + 120.0)).abs() < 1e-9);

        ts.pan_by_px(-45.5);
        let x_after_back = ts.index_to_x(250, total, pane_w);
        assert!((x_after_back - (x_after - 45.5)).abs() < 1e-9);
    }

    #[test]
    fn visible_index_range_clips_correctly() {
        let ts = TimeScale::new();
        let total = 1000;
        let pane_w = 800.0;
        let range = ts.visible_index_range(total, pane_w);
        assert!(!range.is_empty());
        assert!(range.end <= total);
        let first_x = ts.index_to_x(range.start, total, pane_w);
        let last_x = ts.index_to_x(range.end - 1, total, pane_w);
        assert!(first_x <= 0.0);
        assert!(last_x <= pane_w + ts.bar_spacing * 2.0);
    }

    #[test]
    fn zoom_clamps_to_tv_min_and_dynamic_max_bounds() {
        let mut ts = TimeScale::new();
        assert_eq!(ts.min_bar_spacing, 0.5);

        // Extreme zoom-out clamps at 0.5 logical px
        ts.zoom_at_x(200.0, 0.001, 5000, 400.0);
        assert_eq!(ts.bar_spacing, 0.5);

        // Extreme zoom-in clamps to pane_width / 2 (200.0 on a 400px pane)
        ts.zoom_at_x(200.0, 10_000.0, 5000, 400.0);
        assert_eq!(ts.bar_spacing, 200.0);
    }

    #[test]
    fn scale_to_x_is_deterministic_and_reversible() {
        let mut ts = TimeScale::new();
        let start_bs = ts.bar_spacing;
        let pane_w = 1000.0;
        let start_x = 600.0;

        // Drag left (current_x < start_x) stretches bar_spacing
        ts.scale_to_x(start_x, 200.0, start_bs, pane_w);
        assert!((ts.bar_spacing - start_bs * 2.0).abs() < 1e-9);

        // Returning cursor to start_x restores exact start_bar_spacing
        ts.scale_to_x(start_x, start_x, start_bs, pane_w);
        assert!((ts.bar_spacing - start_bs).abs() < 1e-9);
    }
}
