use crate::core::ChartEngine;

/// Maximum simultaneous touch/pointer contacts tracked inline without heap allocation.
pub const MAX_TRACKED_POINTERS: usize = 8;

/// Minimum logical (CSS/media) pixel separation between two fingers required to start
/// or continue a pinch-to-zoom gesture. Prevents division-by-near-zero explosions when
/// fingers start almost on top of each other.
pub const MIN_PINCH_DISTANCE_MEDIA: f64 = 4.0;

/// Lower safety clamp on a single pinch gesture's cumulative scale ratio.
pub const MIN_PINCH_SCALE_RATIO: f64 = 0.05;

/// Upper safety clamp on a single pinch gesture's cumulative scale ratio.
pub const MAX_PINCH_SCALE_RATIO: f64 = 20.0;

/// Active touch/pointer contact tracked in physical canvas pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ActivePointer {
    pub id: i64,
    pub x: f32,
    pub y: f32,
}

/// Immutable anchor snapshot captured when a 2-finger pinch begins, matching
/// TradingView's `_pinchInfo` (`startPinchDistance`, `startPinchMiddlePoint`,
/// `secondTouchId`) extended with the `TimeScale` baseline for zero-drift zooming.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PinchSnapshot {
    pub first_id: i64,
    pub second_id: i64,
    pub start_distance_media: f64,
    pub start_midpoint_x_media: f64,
    pub start_midpoint_y_media: f64,
    pub start_bar_spacing: f64,
    pub start_right_offset: f64,
    pub last_scale_ratio: f64,
}

/// Lifecycle transition produced by [`PinchZoomController`].
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum PinchUpdate {
    /// Event did not start, update, or terminate a pinch gesture.
    Ignored,
    /// Exactly two valid pointers formed a pinch snapshot.
    Started {
        anchor_x_media: f64,
        start_distance_media: f64,
    },
    /// Active pinch zoomed the time scale drift-free around `anchor_x_media`.
    Zoomed {
        anchor_x_media: f64,
        scale_ratio: f64,
    },
    /// Active pinch ended cleanly (pointer lifted, cancelled, >2 pointers, or blur/page-hide).
    Ended,
}

impl PinchUpdate {
    #[inline]
    pub fn changed(self) -> bool {
        !matches!(self, Self::Ignored)
    }
}

/// Zero-allocation two-finger pinch-to-zoom state machine (INTER03).
///
/// Tracks active touch/pointer IDs in a fixed inline buffer, snapshots the chart's
/// `TimeScale` and two-finger midpoint when two pointers are active inside the chart
/// region, and recomputes every move directly from that snapshot via
/// [`crate::core::TimeScale::zoom_at_x`] so rapid pinch-out / pinch-in cycles incur
/// zero cumulative floating-point drift.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct PinchZoomController {
    pointers: [Option<ActivePointer>; MAX_TRACKED_POINTERS],
    len: usize,
    snapshot: Option<PinchSnapshot>,
}

impl PinchZoomController {
    #[inline]
    pub fn new() -> Self {
        Self::default()
    }

    #[inline]
    pub fn active_pointer_count(&self) -> usize {
        self.len
    }

    #[inline]
    pub fn is_pinching(&self) -> bool {
        self.snapshot.is_some()
    }

    #[inline]
    pub fn snapshot(&self) -> Option<PinchSnapshot> {
        self.snapshot
    }

    /// Returns the last recorded physical pixel coordinates for `pointer_id`.
    #[inline]
    pub fn pointer_position(&self, pointer_id: i64) -> Option<(f32, f32)> {
        self.find_pointer(pointer_id).map(|p| (p.x, p.y))
    }

    /// Registers a new active pointer contact. Starts a pinch snapshot when active
    /// pointer count becomes 2 inside the chart area; ends an active pinch if a
    /// 3rd pointer arrives (matching TradingView `_checkPinchState`).
    pub fn on_pointer_down(
        &mut self,
        pointer_id: i64,
        x: f32,
        y: f32,
        engine: &mut ChartEngine,
    ) -> PinchUpdate {
        if !x.is_finite() || !y.is_finite() {
            return PinchUpdate::Ignored;
        }
        self.upsert_pointer(ActivePointer { id: pointer_id, x, y });

        if self.len == 2 {
            if self.snapshot.is_none() {
                return self.try_start_pinch(engine);
            }
            return PinchUpdate::Ignored;
        }

        if self.snapshot.take().is_some() {
            engine.is_interacting = false;
            return PinchUpdate::Ended;
        }

        PinchUpdate::Ignored
    }

    /// Updates a tracked pointer's position and applies drift-free midpoint-anchored
    /// zoom when a two-finger pinch is active.
    pub fn on_pointer_move(
        &mut self,
        pointer_id: i64,
        x: f32,
        y: f32,
        engine: &mut ChartEngine,
    ) -> PinchUpdate {
        if !x.is_finite() || !y.is_finite() {
            return PinchUpdate::Ignored;
        }
        if !self.update_pointer(pointer_id, x, y) {
            return PinchUpdate::Ignored;
        }

        if self.len != 2 {
            return PinchUpdate::Ignored;
        }

        if self.snapshot.is_none() {
            return self.try_start_pinch(engine);
        }

        let Some(mut snap) = self.snapshot else {
            return PinchUpdate::Ignored;
        };
        let (Some(p1), Some(p2)) = (
            self.find_pointer(snap.first_id),
            self.find_pointer(snap.second_id),
        ) else {
            self.snapshot = None;
            engine.is_interacting = false;
            return PinchUpdate::Ended;
        };

        let pr = engine.viewport.pixel_ratio_f64();
        let cur_dist_media = Self::distance_media(p1, p2, pr);
        if !cur_dist_media.is_finite()
            || cur_dist_media < MIN_PINCH_DISTANCE_MEDIA
            || snap.start_distance_media < MIN_PINCH_DISTANCE_MEDIA
        {
            return PinchUpdate::Ignored;
        }

        let scale_ratio =
            (cur_dist_media / snap.start_distance_media).clamp(MIN_PINCH_SCALE_RATIO, MAX_PINCH_SCALE_RATIO);
        let pane_w_media = engine.viewport.chart_media_width();
        if !pane_w_media.is_finite() || pane_w_media <= 0.0 {
            return PinchUpdate::Ignored;
        }

        let anchor_x_media = snap.start_midpoint_x_media.clamp(0.0, pane_w_media);

        // Restore the pinch-start snapshot before invoking `zoom_at_x` so repeated
        // pinch moves and boundary clamping never accumulate floating-point drift.
        engine.time_scale.bar_spacing = snap.start_bar_spacing;
        engine.time_scale.right_offset = snap.start_right_offset;
        engine.time_scale.zoom_at_x(
            anchor_x_media,
            scale_ratio,
            engine.display_len(),
            pane_w_media,
        );
        engine.fit_visible_price_scale();
        engine.crosshair.visible = false;
        engine.mark_full_dirty();

        snap.last_scale_ratio = scale_ratio;
        self.snapshot = Some(snap);

        PinchUpdate::Zoomed {
            anchor_x_media,
            scale_ratio,
        }
    }

    /// Ends tracking for `pointer_id` when lifted (`pointerup` / `touchend`).
    pub fn on_pointer_up(&mut self, pointer_id: i64, engine: &mut ChartEngine) -> PinchUpdate {
        self.remove_pointer(pointer_id);
        if self.snapshot.is_some() && self.len != 2 {
            self.snapshot = None;
            engine.is_interacting = false;
            return PinchUpdate::Ended;
        }
        PinchUpdate::Ignored
    }

    /// Ends tracking for `pointer_id` when cancelled (`pointercancel` / `touchcancel`).
    pub fn on_pointer_cancel(&mut self, pointer_id: i64, engine: &mut ChartEngine) -> PinchUpdate {
        self.remove_pointer(pointer_id);
        if self.snapshot.is_some() && self.len != 2 {
            self.snapshot = None;
            engine.is_interacting = false;
            return PinchUpdate::Ended;
        }
        PinchUpdate::Ignored
    }

    /// Resets all tracked pointers and ends any active pinch cleanly (e.g. on
    /// `window.blur`, `pagehide`, `visibilitychange`, or view reset).
    /// Returns `true` if a pinch gesture or active pointer state was cleared.
    pub fn cancel_all(&mut self, engine: &mut ChartEngine) -> bool {
        let was_pinching = self.snapshot.take().is_some();
        let had_pointers = self.len > 0;
        self.pointers = [None; MAX_TRACKED_POINTERS];
        self.len = 0;
        if was_pinching {
            engine.is_interacting = false;
        }
        was_pinching || had_pointers
    }

    /// Alias for [`Self::cancel_all`] intended for browser `blur` / `pagehide` handlers.
    #[inline]
    pub fn on_blur_or_page_hide(&mut self, engine: &mut ChartEngine) -> bool {
        self.cancel_all(engine)
    }

    fn try_start_pinch(&mut self, engine: &mut ChartEngine) -> PinchUpdate {
        let (Some(p1), Some(p2)) = (self.pointers[0], self.pointers[1]) else {
            return PinchUpdate::Ignored;
        };

        let chart = engine.viewport.chart_rect();
        let time_axis_y = engine.viewport.time_axis_rect().y;
        let mid_x = (p1.x + p2.x) * 0.5;
        let mid_y = (p1.y + p2.y) * 0.5;

        let in_chart_x = mid_x >= chart.x && mid_x < chart.right();
        let in_chart_y = mid_y >= chart.y && mid_y < time_axis_y;
        let either_in_chart = (p1.x >= chart.x
            && p1.x < chart.right()
            && p1.y >= chart.y
            && p1.y < time_axis_y)
            || (p2.x >= chart.x
                && p2.x < chart.right()
                && p2.y >= chart.y
                && p2.y < time_axis_y);
        if !(either_in_chart || (in_chart_x && in_chart_y)) {
            return PinchUpdate::Ignored;
        }

        let pane_w_media = engine.viewport.chart_media_width();
        let pr = engine.viewport.pixel_ratio_f64();
        let dist_media = Self::distance_media(p1, p2, pr);
        if !dist_media.is_finite()
            || dist_media < MIN_PINCH_DISTANCE_MEDIA
            || !pane_w_media.is_finite()
            || pane_w_media <= 0.0
            || engine.time_scale.bar_spacing <= 0.0
        {
            return PinchUpdate::Ignored;
        }

        let anchor_x_media = ((mid_x - chart.x) as f64 / pr).clamp(0.0, pane_w_media);
        let anchor_y_media = (mid_y - chart.y) as f64 / pr;

        self.snapshot = Some(PinchSnapshot {
            first_id: p1.id,
            second_id: p2.id,
            start_distance_media: dist_media,
            start_midpoint_x_media: anchor_x_media,
            start_midpoint_y_media: anchor_y_media,
            start_bar_spacing: engine.time_scale.bar_spacing,
            start_right_offset: engine.time_scale.right_offset,
            last_scale_ratio: 1.0,
        });
        engine.is_interacting = true;
        engine.crosshair.visible = false;

        PinchUpdate::Started {
            anchor_x_media,
            start_distance_media: dist_media,
        }
    }

    #[inline]
    fn distance_media(p1: ActivePointer, p2: ActivePointer, pr: f64) -> f64 {
        let dx = (p1.x as f64 - p2.x as f64) / pr;
        let dy = (p1.y as f64 - p2.y as f64) / pr;
        dx.hypot(dy)
    }

    #[inline]
    fn find_pointer(&self, pointer_id: i64) -> Option<ActivePointer> {
        self.pointers[..self.len]
            .iter()
            .flatten()
            .copied()
            .find(|p| p.id == pointer_id)
    }

    fn upsert_pointer(&mut self, pointer: ActivePointer) {
        for existing in self.pointers[..self.len].iter_mut().flatten() {
            if existing.id == pointer.id {
                *existing = pointer;
                return;
            }
        }
        if self.len < MAX_TRACKED_POINTERS {
            self.pointers[self.len] = Some(pointer);
            self.len += 1;
        }
    }

    fn update_pointer(&mut self, pointer_id: i64, x: f32, y: f32) -> bool {
        for existing in self.pointers[..self.len].iter_mut().flatten() {
            if existing.id == pointer_id {
                existing.x = x;
                existing.y = y;
                return true;
            }
        }
        false
    }

    fn remove_pointer(&mut self, pointer_id: i64) -> bool {
        let mut found = None;
        for (idx, slot) in self.pointers[..self.len].iter().enumerate() {
            if let Some(p) = *slot {
                if p.id == pointer_id {
                    found = Some(idx);
                    break;
                }
            }
        }
        let Some(idx) = found else {
            return false;
        };
        for i in idx..self.len.saturating_sub(1) {
            self.pointers[i] = self.pointers[i + 1];
        }
        self.len -= 1;
        self.pointers[self.len] = None;
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::Viewport;
    use crate::data::{generate_mock_candles, CandleSeries, ChartTheme};

    fn make_engine(dpr: f32) -> ChartEngine {
        let candles = generate_mock_candles(200, 1_700_000_040, 60, 100.0);
        let series = CandleSeries::with_candles(candles);
        let viewport = Viewport::new(1000.0 * dpr, 600.0 * dpr, dpr);
        ChartEngine::new(series, viewport, ChartTheme::dark())
    }

    #[test]
    fn two_finger_pinch_zooms_around_midpoint_and_is_drift_free() {
        for dpr in [1.0_f32, 2.0_f32] {
            let mut engine = make_engine(dpr);
            let mut pinch = PinchZoomController::new();
            let chart = engine.viewport.chart_rect();
            let pr = engine.viewport.pixel_ratio_f64();
            let pane_w_media = engine.viewport.chart_media_width();

            let p1_x = chart.x + 200.0 * dpr;
            let p2_x = chart.x + 400.0 * dpr;
            let py = chart.y + 200.0 * dpr;
            let expected_mid_media = 300.0_f64;

            let start_bs = engine.time_scale.bar_spacing;
            let start_offset = engine.time_scale.right_offset;
            let anchor_idx_before = engine.time_scale.x_to_index_f64(
                expected_mid_media,
                engine.display_len(),
                pane_w_media,
            );

            assert_eq!(pinch.on_pointer_down(1, p1_x, py, &mut engine), PinchUpdate::Ignored);
            assert!(!pinch.is_pinching());

            let started = pinch.on_pointer_down(2, p2_x, py, &mut engine);
            assert!(matches!(started, PinchUpdate::Started { .. }));
            assert!(pinch.is_pinching());
            assert!(engine.is_interacting);

            // Spread fingers across 20 incremental steps to 2x distance, then return to 1x.
            for step in 1..=20 {
                let spread = 5.0 * step as f32 * dpr;
                let update = pinch.on_pointer_move(1, p1_x - spread, py, &mut engine);
                assert!(matches!(update, PinchUpdate::Zoomed { .. }));
                let update2 = pinch.on_pointer_move(2, p2_x + spread, py, &mut engine);
                assert!(matches!(update2, PinchUpdate::Zoomed { .. }));
            }

            // At step 20: separation grew from 200 logical px to 400 logical px -> exact 2.0x.
            assert!(
                (engine.time_scale.bar_spacing - start_bs * 2.0).abs() < 1e-9,
                "dpr={dpr}: got {}, expected {}",
                engine.time_scale.bar_spacing,
                start_bs * 2.0
            );
            let anchor_idx_zoomed = engine.time_scale.x_to_index_f64(
                expected_mid_media,
                engine.display_len(),
                pane_w_media,
            );
            assert!((anchor_idx_zoomed - anchor_idx_before).abs() < 1e-9);
            assert!(!engine.crosshair.visible);

            // Pinch back to original finger positions -> bit-accurate return (zero cumulative drift).
            let _ = pinch.on_pointer_move(1, p1_x, py, &mut engine);
            let _ = pinch.on_pointer_move(2, p2_x, py, &mut engine);
            assert!((engine.time_scale.bar_spacing - start_bs).abs() < 1e-11);
            assert!((engine.time_scale.right_offset - start_offset).abs() < 1e-11);

            // Lift 2nd finger -> ends pinch cleanly while leaving 1st pointer tracked.
            assert_eq!(pinch.on_pointer_up(2, &mut engine), PinchUpdate::Ended);
            assert!(!pinch.is_pinching());
            assert!(!engine.is_interacting);
            assert_eq!(pinch.active_pointer_count(), 1);

            // Moving remaining finger does not zoom.
            let bs_after_end = engine.time_scale.bar_spacing;
            assert_eq!(
                pinch.on_pointer_move(1, p1_x + 50.0 * dpr, py, &mut engine),
                PinchUpdate::Ignored
            );
            assert_eq!(engine.time_scale.bar_spacing, bs_after_end);
            assert_eq!(pinch.on_pointer_up(1, &mut engine), PinchUpdate::Ignored);
            assert_eq!(pinch.active_pointer_count(), 0);
            let _ = pr;
        }
    }

    #[test]
    fn pinch_handles_pointer_cancel_third_finger_and_blur_cleanly() {
        let mut engine = make_engine(1.0);
        let mut pinch = PinchZoomController::new();
        let chart = engine.viewport.chart_rect();

        // Start pinch
        pinch.on_pointer_down(10, chart.x + 150.0, chart.y + 150.0, &mut engine);
        assert!(matches!(
            pinch.on_pointer_down(20, chart.x + 350.0, chart.y + 150.0, &mut engine),
            PinchUpdate::Started { .. }
        ));
        assert!(pinch.is_pinching());

        // 3rd finger ends pinch cleanly (matching TV _checkPinchState)
        assert_eq!(
            pinch.on_pointer_down(30, chart.x + 450.0, chart.y + 150.0, &mut engine),
            PinchUpdate::Ended
        );
        assert!(!pinch.is_pinching());
        assert!(!engine.is_interacting);
        assert_eq!(pinch.active_pointer_count(), 3);

        // Blur/page-hide clears everything
        assert!(pinch.on_blur_or_page_hide(&mut engine));
        assert_eq!(pinch.active_pointer_count(), 0);
        assert!(!pinch.on_blur_or_page_hide(&mut engine));

        // New pinch ended via pointer_cancel
        pinch.on_pointer_down(1, chart.x + 100.0, chart.y + 100.0, &mut engine);
        pinch.on_pointer_down(2, chart.x + 300.0, chart.y + 100.0, &mut engine);
        assert!(pinch.is_pinching());
        assert_eq!(pinch.on_pointer_cancel(2, &mut engine), PinchUpdate::Ended);
        assert!(!pinch.is_pinching());
        assert!(!engine.is_interacting);

        // Blur while pinching resets is_interacting and clears snapshot
        pinch.on_pointer_down(3, chart.x + 300.0, chart.y + 100.0, &mut engine);
        assert!(pinch.is_pinching());
        assert!(engine.is_interacting);
        assert!(pinch.on_blur_or_page_hide(&mut engine));
        assert!(!pinch.is_pinching());
        assert!(!engine.is_interacting);
        assert_eq!(pinch.active_pointer_count(), 0);
    }

    #[test]
    fn pinch_ignores_non_finite_and_tiny_initial_separation_until_spread() {
        let mut engine = make_engine(1.0);
        let mut pinch = PinchZoomController::new();
        let chart = engine.viewport.chart_rect();

        assert_eq!(
            pinch.on_pointer_down(1, f32::NAN, 100.0, &mut engine),
            PinchUpdate::Ignored
        );

        // Start 2 fingers only 1px apart (< MIN_PINCH_DISTANCE_MEDIA)
        pinch.on_pointer_down(1, chart.x + 200.0, chart.y + 200.0, &mut engine);
        assert_eq!(
            pinch.on_pointer_down(2, chart.x + 201.0, chart.y + 200.0, &mut engine),
            PinchUpdate::Ignored
        );
        assert!(!pinch.is_pinching());

        // Spreading them apart activates the pinch cleanly on move
        let started = pinch.on_pointer_move(2, chart.x + 260.0, chart.y + 200.0, &mut engine);
        assert!(matches!(started, PinchUpdate::Started { .. }));
        assert!(pinch.is_pinching());
    }
}
