#[cfg(not(target_arch = "wasm32"))]
use std::time::{Duration, Instant};

use crate::core::chart::{ChartType, CrosshairMode};
use crate::core::ChartEngine;
use crate::data::Candle;
use crate::input::pinch::{PinchUpdate, PinchZoomController};

/// TradingView v29.4.0 `MagnetTolerance = 50` in logical/CSS media pixels
/// (`library.6ef314468a2a940f40f4.js`, `class xd.align`).
pub const WEAK_MAGNET_TOLERANCE_PX: f64 = 50.0;

/// TradingView v29.4.0 `MaxNextEventDelay = 100` ms wheel gesture accumulator timeout
/// (`library.6ef314468a2a940f40f4.js`, `class To.processWheel`).
pub const WHEEL_GESTURE_RESET_MS: f64 = 100.0;

/// TradingView v29.4.0 `IgnoreSmallerDeltaCoeff = 3` dominant-axis lock ratio
/// (`library.6ef314468a2a940f40f4.js`, `class To.processWheel`).
pub const WHEEL_DOMINANT_AXIS_RATIO: f64 = 3.0;

/// Trackpad Ctrl+wheel pinch multiplier converting small browser pinch pixel deltas
/// into smooth TradingView zoom steps.
const TRACKPAD_PINCH_MULTIPLIER: f64 = 2.0;

/// TradingView v29.4.0 `MagnetMode` enum (`library.6ef314468a2a940f40f4.js` module `92693`).
///
/// Controls snapping behavior whenever magnet is enabled (`CrosshairMode::Magnet`):
/// - `WeakMagnet` (`0`): snaps crosshair Y/price to the nearest OHLC value only when
///   within [`WEAK_MAGNET_TOLERANCE_PX`] (`50` CSS px) vertically.
/// - `StrongMagnet` (`1`): always snaps crosshair Y/price to the nearest OHLC value.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
#[repr(u32)]
pub enum MagnetMode {
    #[default]
    WeakMagnet = 0,
    StrongMagnet = 1,
}

impl MagnetMode {
    #[inline]
    pub fn from_tv_code(code: u32) -> Option<Self> {
        match code {
            0 => Some(Self::WeakMagnet),
            1 => Some(Self::StrongMagnet),
            _ => None,
        }
    }

    #[inline]
    pub const fn as_tv_code(self) -> u32 {
        self as u32
    }
}

/// Unified 3-state crosshair snapping mode combining `core::chart::CrosshairMode`
/// (`Normal` / `Magnet`) with [`MagnetMode`] (`WeakMagnet` / `StrongMagnet`).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
#[repr(u32)]
pub enum CrosshairSnapMode {
    #[default]
    Normal = 0,
    WeakMagnet = 1,
    StrongMagnet = 2,
}

impl CrosshairSnapMode {
    #[inline]
    pub fn from_code(code: u32) -> Option<Self> {
        match code {
            0 => Some(Self::Normal),
            1 => Some(Self::WeakMagnet),
            2 => Some(Self::StrongMagnet),
            _ => None,
        }
    }

    #[inline]
    pub const fn as_code(self) -> u32 {
        self as u32
    }

    #[inline]
    pub const fn from_parts(mode: CrosshairMode, magnet_mode: MagnetMode) -> Self {
        match mode {
            CrosshairMode::Normal => Self::Normal,
            CrosshairMode::Magnet => match magnet_mode {
                MagnetMode::WeakMagnet => Self::WeakMagnet,
                MagnetMode::StrongMagnet => Self::StrongMagnet,
            },
        }
    }
}

/// Complete crosshair event payload aligned to TradingView's `CrossHairMovedEventParams`
/// (`charting_library.d.ts` L5826) so Wave 2 Wasm bindings can emit `crossHairMoved`
/// without recomputing coordinates or OHLC lookups on the JS side.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct CrosshairPayload {
    pub visible: bool,
    pub time: Option<i64>,
    pub price: f64,
    pub bar_index: Option<usize>,
    /// Crosshair X coordinate in logical/CSS media pixels (snapped bar center when on a bar).
    pub offset_x_media: f64,
    /// Crosshair Y coordinate in logical/CSS media pixels (snapped to OHLC when Magnet snaps).
    pub offset_y_media: f64,
    /// OHLC `(open, high, low, close)` of the hovered display bar, if any.
    pub snapped_ohlc: Option<(f64, f64, f64, f64)>,
}

impl CrosshairPayload {
    /// Builds a rich [`CrosshairPayload`] directly from `engine`'s current crosshair state.
    pub fn from_engine(engine: &ChartEngine) -> Self {
        let ch = engine.crosshair;
        if !ch.visible {
            return Self::default();
        }
        let pr = engine.viewport.pixel_ratio_f64();
        let snapped_ohlc = ch.bar_index.and_then(|idx| {
            engine
                .display_candles()
                .get(idx)
                .map(|c| (c.open, c.high, c.low, c.close))
        });
        Self {
            visible: true,
            time: ch.time,
            price: ch.price,
            bar_index: ch.bar_index,
            offset_x_media: ch.snapped_x as f64 / pr,
            offset_y_media: ch.y as f64 / pr,
            snapped_ohlc,
        }
    }

    /// Packs the payload into a fixed zero-alloc 10-element `f64` layout for Wasm export:
    /// `[visible (0|1), time (or NaN), price, bar_index (or NaN), offset_x_media, offset_y_media, open, high, low, close]`.
    #[inline]
    pub fn to_f64_array(&self) -> [f64; 10] {
        let (o, h, l, c) = self
            .snapped_ohlc
            .unwrap_or((f64::NAN, f64::NAN, f64::NAN, f64::NAN));
        [
            if self.visible { 1.0 } else { 0.0 },
            self.time.map_or(f64::NAN, |t| t as f64),
            if self.visible { self.price } else { f64::NAN },
            self.bar_index.map_or(f64::NAN, |idx| idx as f64),
            self.offset_x_media,
            self.offset_y_media,
            o,
            h,
            l,
            c,
        ]
    }
}

/// Browser `WheelEvent.deltaMode` values matching the DOM specification and TV `Po`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
#[repr(u32)]
pub enum WheelDeltaMode {
    #[default]
    Pixel = 0,
    Line = 1,
    Page = 2,
}

impl WheelDeltaMode {
    #[inline]
    pub fn from_dom_code(code: u32) -> Self {
        match code {
            1 => Self::Line,
            2 => Self::Page,
            _ => Self::Pixel,
        }
    }
}

/// Classification of a normalized wheel gesture for smooth trackpad vs discrete mouse wheel handling.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum WheelInputKind {
    /// Traditional notched mouse wheel (`Line`/`Page` mode or integer pixel notch >= 40px on Y only).
    DiscreteMouseWheel,
    /// Precision trackpad two-finger scroll/pan (small, fractional, or 2D pixel deltas).
    SmoothTrackpadScroll,
    /// Browser-synthesized trackpad pinch (`ctrlKey: true` with `DOM_DELTA_PIXEL`).
    TrackpadPinch,
}

/// Raw DOM `WheelEvent` parameters passed to [`WheelNormalizer`].
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DomWheelEvent {
    pub delta_x: f64,
    pub delta_y: f64,
    pub delta_mode: WheelDeltaMode,
    pub ctrl_key: bool,
    pub shift_key: bool,
    pub is_mac: bool,
    pub timestamp_ms: f64,
}

/// Output of [`WheelNormalizer::normalize`], already converted into `on_mouse_wheel_xy` sign
/// and unit conventions (positive `delta_y` zooms in; positive `delta_x` pans content right).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct NormalizedWheel {
    pub delta_x: f64,
    pub delta_y: f64,
    pub kind: WheelInputKind,
}

/// Stateful wheel / trackpad normalizer ported from TradingView v29.4.0's `Po` + `class To`
/// (`library.6ef314468a2a940f40f4.js` `@1649349`).
///
/// Features:
/// - Exact TV `DOM_DELTA_PIXEL` (`/ 100`), `DOM_DELTA_LINE` (`* 0.32`), and `DOM_DELTA_PAGE` (`* 1.20`) scaling.
/// - 100ms dominant-axis lock (`IgnoreSmallerDeltaCoeff = 3`) preventing accidental zoom while
///   panning horizontally on a trackpad (and vice versa).
/// - Non-macOS `Shift + Wheel` axis swap.
/// - Clean classification of discrete mouse wheel vs smooth trackpad scroll vs Ctrl+wheel trackpad pinch.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct WheelNormalizer {
    total_delta_x: f64,
    total_delta_y: f64,
    prev_wheel_time_ms: f64,
    has_prev: bool,
}

impl WheelNormalizer {
    #[inline]
    pub fn new() -> Self {
        Self::default()
    }

    #[inline]
    pub fn reset(&mut self) {
        self.total_delta_x = 0.0;
        self.total_delta_y = 0.0;
        self.prev_wheel_time_ms = 0.0;
        self.has_prev = false;
    }

    /// Classifies raw DOM wheel input as discrete mouse wheel, smooth trackpad scroll, or trackpad pinch.
    #[inline]
    pub fn classify(event: DomWheelEvent) -> WheelInputKind {
        let dx = if event.delta_x.is_finite() { event.delta_x } else { 0.0 };
        let dy = if event.delta_y.is_finite() { event.delta_y } else { 0.0 };

        if event.ctrl_key && event.delta_mode == WheelDeltaMode::Pixel {
            return WheelInputKind::TrackpadPinch;
        }
        if event.delta_mode != WheelDeltaMode::Pixel {
            return WheelInputKind::DiscreteMouseWheel;
        }
        let abs_y = dy.abs();
        let is_discrete_notch = dx.abs() < 1e-9 && abs_y >= 40.0 && abs_y.fract() < 1e-6;
        if is_discrete_notch {
            WheelInputKind::DiscreteMouseWheel
        } else {
            WheelInputKind::SmoothTrackpadScroll
        }
    }

    /// Normalizes a raw DOM wheel event into `on_mouse_wheel_xy` deltas (`delta_x`, `delta_y`)
    /// while updating the 100ms dominant-axis gesture filter.
    pub fn normalize(&mut self, event: DomWheelEvent) -> NormalizedWheel {
        let raw_x = if event.delta_x.is_finite() { event.delta_x } else { 0.0 };
        let raw_y = if event.delta_y.is_finite() { event.delta_y } else { 0.0 };
        let ts = if event.timestamp_ms.is_finite() { event.timestamp_ms } else { 0.0 };

        let kind = Self::classify(event);

        if kind == WheelInputKind::TrackpadPinch {
            self.reset();
            let norm_y = (-raw_y / 100.0 * TRACKPAD_PINCH_MULTIPLIER).clamp(-1.0, 1.0);
            return NormalizedWheel {
                delta_x: 0.0,
                delta_y: norm_y,
                kind,
            };
        }

        if !self.has_prev || ts < self.prev_wheel_time_ms || (ts - self.prev_wheel_time_ms) > WHEEL_GESTURE_RESET_MS {
            self.total_delta_x = 0.0;
            self.total_delta_y = 0.0;
        }

        // TV `To.processWheel`: non-macOS Shift+Wheel maps vertical wheel into horizontal scroll.
        let swap_shift = !event.is_mac && event.shift_key;
        let mut dx = if swap_shift { -raw_y } else { raw_x };
        let mut dy = if swap_shift { raw_x } else { raw_y };

        self.total_delta_x += dx;
        self.total_delta_y += dy;
        self.prev_wheel_time_ms = ts;
        self.has_prev = true;

        if self.total_delta_x != 0.0 && self.total_delta_y != 0.0 {
            let abs_tx = self.total_delta_x.abs();
            let abs_ty = self.total_delta_y.abs();
            if abs_tx >= WHEEL_DOMINANT_AXIS_RATIO * abs_ty {
                dy = 0.0;
            }
            if abs_ty >= WHEEL_DOMINANT_AXIS_RATIO * abs_tx {
                dx = 0.0;
            }
        }

        // TV `Po`: Pixel `/100`, Line `*0.32`, Page `*1.20`.
        let scale = match event.delta_mode {
            WheelDeltaMode::Pixel => 0.01,
            WheelDeltaMode::Line => 0.32,
            WheelDeltaMode::Page => 1.20,
        };

        NormalizedWheel {
            delta_x: -dx * scale,
            delta_y: -dy * scale,
            kind,
        }
    }
}

/// Extracts TradingView's candidate snap prices for `chart_type` without heap allocation,
/// matching `library.6ef314468a2a940f40f4.js` `class xd.align`.
#[inline]
fn magnet_price_candidates(chart_type: ChartType, c: Candle) -> ([f64; 4], usize) {
    match chart_type {
        ChartType::HiLo => ([c.high, c.low, 0.0, 0.0], 2),
        ChartType::HLCArea | ChartType::HLCBars => ([c.high, c.close, c.low, 0.0], 3),
        ChartType::Line
        | ChartType::Area
        | ChartType::Baseline
        | ChartType::Column
        | ChartType::LineWithMarkers
        | ChartType::Stepline => ([c.close, 0.0, 0.0, 0.0], 1),
        ChartType::Bars
        | ChartType::Candles
        | ChartType::Renko
        | ChartType::Kagi
        | ChartType::PointAndFigure
        | ChartType::LineBreak
        | ChartType::HeikenAshi
        | ChartType::HollowCandles
        | ChartType::VolCandle => ([c.open, c.high, c.low, c.close], 4),
    }
}

#[derive(Clone, Copy, Debug)]
struct ClickTimestamp {
    #[cfg(not(target_arch = "wasm32"))]
    instant: Instant,
    #[cfg(target_arch = "wasm32")]
    millis: f64,
}

impl ClickTimestamp {
    #[inline]
    fn now() -> Self {
        #[cfg(not(target_arch = "wasm32"))]
        {
            Self {
                instant: Instant::now(),
            }
        }
        #[cfg(target_arch = "wasm32")]
        {
            Self {
                millis: js_sys::Date::now(),
            }
        }
    }

    #[inline]
    fn within_double_click(self, earlier: Self) -> bool {
        #[cfg(not(target_arch = "wasm32"))]
        {
            self.instant.duration_since(earlier.instant) <= Duration::from_millis(350)
        }
        #[cfg(target_arch = "wasm32")]
        {
            let dt = self.millis - earlier.millis;
            (0.0..=350.0).contains(&dt)
        }
    }
}

#[derive(Clone, Copy, Debug)]
struct AxisClick {
    time: ClickTimestamp,
    x: f32,
    y: f32,
}

impl AxisClick {
    // Coordinates are physical pixels; use a logical-pixel tolerance at every DPR.
    fn near(self, x: f32, y: f32, pixel_ratio: f64) -> bool {
        let tolerance = 5.0 * pixel_ratio;
        ((x as f64 - self.x as f64).powi(2) + (y as f64 - self.y as f64).powi(2)) <= tolerance * tolerance
    }

    fn matches(self, now: ClickTimestamp, x: f32, y: f32, pixel_ratio: f64) -> bool {
        now.within_double_click(self.time) && self.near(x, y, pixel_ratio)
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct CrosshairState {
    pub visible: bool,
    pub x: f32,
    pub y: f32,
    pub snapped_x: f32,
    pub bar_index: Option<usize>,
    pub time: Option<i64>,
    pub price: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum InteractionMode {
    Idle,
    Panning {
        start_x: f64,
        start_right_offset: f64,
        start_y: f64,
        price_min: f64,
        price_max: f64,
        price_scroll: bool,
        price_auto_scale: bool,
    },
    PriceScaling {
        start_y: f64,
        snapshot_min: f64,
        snapshot_max: f64,
    },
    TimeScaling {
        start_x: f64,
        start_bar_spacing: f64,
    },
}

#[derive(Clone, Debug)]
pub struct InteractionController {
    mode: InteractionMode,
    last_cursor: Option<(f32, f32)>,
    last_price_click: Option<AxisClick>,
    last_time_click: Option<AxisClick>,
    double_click_held: bool,
    magnet_mode: MagnetMode,
    weak_magnet_tolerance_px: f64,
    pinch: PinchZoomController,
    wheel_normalizer: WheelNormalizer,
}

impl Default for InteractionController {
    fn default() -> Self {
        Self::new()
    }
}

impl InteractionController {
    // A maximized study has no main plot, but still shares the chart's time
    // scale. Its price scale and crosshair belong to the study overlay.
    fn contains_time_interaction(x: f32, y: f32, engine: &ChartEngine) -> bool {
        let chart = engine.viewport.chart_rect();
        chart.contains(x, y)
            || (chart.height == 0.0
                && x >= chart.x && x < chart.right()
                && y >= chart.y && y < engine.viewport.time_axis_rect().y)
    }

    pub fn new() -> Self {
        Self {
            mode: InteractionMode::Idle,
            last_cursor: None,
            last_price_click: None,
            last_time_click: None,
            double_click_held: false,
            magnet_mode: MagnetMode::WeakMagnet,
            weak_magnet_tolerance_px: WEAK_MAGNET_TOLERANCE_PX,
            pinch: PinchZoomController::new(),
            wheel_normalizer: WheelNormalizer::new(),
        }
    }

    #[inline]
    pub fn mode(&self) -> InteractionMode {
        self.mode
    }

    #[inline]
    pub fn magnet_mode(&self) -> MagnetMode {
        self.magnet_mode
    }

    /// Sets the active TradingView magnet strength (`WeakMagnet` / `StrongMagnet`) and refreshes
    /// crosshair snapping when magnet is enabled.
    pub fn set_magnet_mode(&mut self, mode: MagnetMode, engine: &mut ChartEngine) -> bool {
        if self.magnet_mode == mode {
            return false;
        }
        self.magnet_mode = mode;
        self.refresh_crosshair(engine)
    }

    /// Sets both TradingView's `magnetEnabled` flag and `magnetMode` in one step and refreshes crosshair.
    pub fn set_magnet(
        &mut self,
        enabled: bool,
        mode: MagnetMode,
        engine: &mut ChartEngine,
    ) -> bool {
        let next_mode = if enabled {
            CrosshairMode::Magnet
        } else {
            CrosshairMode::Normal
        };
        let state_changed = engine.crosshair_mode != next_mode || self.magnet_mode != mode;
        engine.crosshair_mode = next_mode;
        self.magnet_mode = mode;
        self.refresh_crosshair(engine) || state_changed
    }

    /// Returns the unified 3-state snapping mode (`Normal` / `WeakMagnet` / `StrongMagnet`).
    #[inline]
    pub fn crosshair_snap_mode(&self, engine: &ChartEngine) -> CrosshairSnapMode {
        CrosshairSnapMode::from_parts(engine.crosshair_mode, self.magnet_mode)
    }

    /// Sets the unified 3-state snapping mode (`Normal` / `WeakMagnet` / `StrongMagnet`) and refreshes crosshair.
    pub fn set_crosshair_snap_mode(
        &mut self,
        mode: CrosshairSnapMode,
        engine: &mut ChartEngine,
    ) -> bool {
        match mode {
            CrosshairSnapMode::Normal => {
                let changed = engine.crosshair_mode != CrosshairMode::Normal;
                engine.crosshair_mode = CrosshairMode::Normal;
                self.refresh_crosshair(engine) || changed
            }
            CrosshairSnapMode::WeakMagnet => {
                self.set_magnet(true, MagnetMode::WeakMagnet, engine)
            }
            CrosshairSnapMode::StrongMagnet => {
                self.set_magnet(true, MagnetMode::StrongMagnet, engine)
            }
        }
    }

    /// Cycles `Normal -> WeakMagnet -> StrongMagnet -> Normal` and refreshes crosshair.
    pub fn cycle_crosshair_snap_mode(&mut self, engine: &mut ChartEngine) -> CrosshairSnapMode {
        let next = match self.crosshair_snap_mode(engine) {
            CrosshairSnapMode::Normal => CrosshairSnapMode::WeakMagnet,
            CrosshairSnapMode::WeakMagnet => CrosshairSnapMode::StrongMagnet,
            CrosshairSnapMode::StrongMagnet => CrosshairSnapMode::Normal,
        };
        self.set_crosshair_snap_mode(next, engine);
        next
    }

    #[inline]
    pub fn weak_magnet_tolerance_px(&self) -> f64 {
        self.weak_magnet_tolerance_px
    }

    /// Configures Weak Magnet vertical tolerance in logical/CSS media pixels (default `50.0`).
    pub fn set_weak_magnet_tolerance_px(&mut self, tolerance_px: f64) -> bool {
        if !tolerance_px.is_finite() || tolerance_px <= 0.0 {
            return false;
        }
        self.weak_magnet_tolerance_px = tolerance_px;
        true
    }

    #[inline]
    pub fn pinch(&self) -> &PinchZoomController {
        &self.pinch
    }

    #[inline]
    pub fn is_pinching(&self) -> bool {
        self.pinch.is_pinching()
    }

    /// Handles a touch/pointer down for two-finger pinch-to-zoom. If a 2nd finger starts
    /// a pinch while single-finger panning is active, cancels the pan cleanly so they never fight.
    pub fn on_touch_pointer_down(
        &mut self,
        pointer_id: i64,
        x: f32,
        y: f32,
        engine: &mut ChartEngine,
    ) -> PinchUpdate {
        let update = self.pinch.on_pointer_down(pointer_id, x, y, engine);
        if matches!(update, PinchUpdate::Started { .. }) && self.mode != InteractionMode::Idle {
            self.mode = InteractionMode::Idle;
            self.double_click_held = false;
        }
        update
    }

    /// Handles a touch/pointer move for two-finger pinch-to-zoom.
    pub fn on_touch_pointer_move(
        &mut self,
        pointer_id: i64,
        x: f32,
        y: f32,
        engine: &mut ChartEngine,
    ) -> PinchUpdate {
        let update = self.pinch.on_pointer_move(pointer_id, x, y, engine);
        if matches!(update, PinchUpdate::Started { .. }) && self.mode != InteractionMode::Idle {
            self.mode = InteractionMode::Idle;
            self.double_click_held = false;
        }
        update
    }

    /// Handles a touch/pointer up for two-finger pinch-to-zoom.
    pub fn on_touch_pointer_up(
        &mut self,
        pointer_id: i64,
        engine: &mut ChartEngine,
    ) -> PinchUpdate {
        self.pinch.on_pointer_up(pointer_id, engine)
    }

    /// Handles a touch/pointer cancel for two-finger pinch-to-zoom.
    pub fn on_touch_pointer_cancel(
        &mut self,
        pointer_id: i64,
        engine: &mut ChartEngine,
    ) -> PinchUpdate {
        self.pinch.on_pointer_cancel(pointer_id, engine)
    }

    /// Resets any active drag, double-click hold, wheel accumulator, or two-finger pinch
    /// cleanly on browser `blur` / `pagehide` / `visibilitychange`.
    pub fn on_blur_or_page_hide(&mut self, engine: &mut ChartEngine) -> bool {
        let pinch_cleared = self.pinch.on_blur_or_page_hide(engine);
        let drag_cleared = self.mode != InteractionMode::Idle || self.double_click_held;
        self.mode = InteractionMode::Idle;
        self.double_click_held = false;
        self.wheel_normalizer.reset();
        if drag_cleared {
            engine.is_interacting = false;
        }
        pinch_cleared || drag_cleared
    }

    /// Builds a rich TradingView-compatible [`CrosshairPayload`] from `engine`.
    #[inline]
    pub fn crosshair_payload(&self, engine: &ChartEngine) -> CrosshairPayload {
        CrosshairPayload::from_engine(engine)
    }

    #[inline]
    pub fn wheel_normalizer_mut(&mut self) -> &mut WheelNormalizer {
        &mut self.wheel_normalizer
    }

    /// Normalizes a raw DOM `WheelEvent` (mouse wheel, precision trackpad scroll, or
    /// Ctrl+wheel trackpad pinch) and dispatches it through [`Self::on_mouse_wheel_xy`].
    pub fn on_dom_wheel(&mut self, event: DomWheelEvent, engine: &mut ChartEngine) -> bool {
        let normalized = self.wheel_normalizer.normalize(event);
        self.on_mouse_wheel_xy(normalized.delta_x, normalized.delta_y, engine)
    }

    /// Normalizes a raw DOM `WheelEvent` over a study subpane and dispatches it to [`Self::study_wheel`].
    pub fn study_dom_wheel(
        &mut self,
        x: f32,
        event: DomWheelEvent,
        engine: &mut ChartEngine,
    ) -> bool {
        let normalized = self.wheel_normalizer.normalize(event);
        self.study_wheel(x, normalized.delta_x, normalized.delta_y, engine)
    }

    /// A study plot shares only the horizontal time scale with the main plot.
    pub fn study_pan_start(&mut self, x: f32, engine: &mut ChartEngine) -> bool {
        let chart = engine.viewport.chart_rect();
        if self.mode != InteractionMode::Idle || !x.is_finite() || x < chart.x || x >= chart.right() { return false; }
        self.mode = InteractionMode::Panning {
            start_x: x as f64,
            start_right_offset: engine.time_scale.right_offset,
            start_y: f64::NAN,
            price_min: f64::NAN,
            price_max: f64::NAN,
            price_scroll: false,
            price_auto_scale: false,
        };
        engine.is_interacting = true;
        engine.crosshair.visible = false;
        true
    }

    pub fn study_pan_move(&mut self, x: f32, engine: &mut ChartEngine) -> bool {
        let InteractionMode::Panning { start_x, start_right_offset, .. } = self.mode else { return false; };
        if !x.is_finite() || engine.time_scale.bar_spacing <= 0.0 { return false; }
        engine.time_scale.right_offset = start_right_offset - (x as f64 - start_x) / engine.viewport.pixel_ratio_f64() / engine.time_scale.bar_spacing;
        engine.fit_visible_price_scale();
        engine.crosshair.visible = false;
        engine.mark_full_dirty();
        true
    }

    pub fn study_wheel(&mut self, x: f32, delta_x: f64, delta_y: f64, engine: &mut ChartEngine) -> bool {
        let chart = engine.viewport.chart_rect();
        if self.mode != InteractionMode::Idle || !x.is_finite() || x < chart.x || x >= chart.right() { return false; }
        let mut changed = false;
        if delta_x.is_finite() && delta_x.abs() > 1e-9 {
            engine.time_scale.pan_by_px(delta_x * 80.0);
            changed = true;
        }
        if delta_y.is_finite() && delta_y.abs() > 1e-9 {
            let cursor_x = (x - chart.x) as f64 / engine.viewport.pixel_ratio_f64();
            let width = engine.viewport.chart_media_width();
            engine.time_scale.zoom_at_x(cursor_x, 1.0 + 0.1 * delta_y.clamp(-1.0, 1.0), engine.display_len(), width);
            changed = true;
        }
        if changed {
            engine.fit_visible_price_scale();
            engine.crosshair.visible = false;
            engine.mark_full_dirty();
        }
        changed
    }

    pub fn on_cursor_moved(&mut self, x: f32, y: f32, engine: &mut ChartEngine) -> bool {
        self.last_cursor = Some((x, y));
        // A drag is not the first click of a double click, even if the pointer
        // returns to the starting position before release.
        let pr = engine.viewport.pixel_ratio_f64();
        if self.last_price_click.is_some_and(|click| !click.near(x, y, pr)) {
            self.last_price_click = None;
        }
        if self.last_time_click.is_some_and(|click| !click.near(x, y, pr)) {
            self.last_time_click = None;
        }

        match self.mode {
            InteractionMode::Panning {
                start_x,
                start_right_offset,
                start_y,
                price_min,
                price_max,
                price_scroll,
                price_auto_scale,
            } => {
                let dx = x as f64 - start_x;
                let pr = engine.viewport.pixel_ratio_f64();
                if engine.time_scale.bar_spacing > 0.0 && dx.is_finite() {
                    let next_offset =
                        start_right_offset - (dx / pr) / engine.time_scale.bar_spacing;
                    if (next_offset - engine.time_scale.right_offset).abs() > 0.0 {
                        engine.time_scale.right_offset = next_offset;
                        engine.mark_full_dirty();
                    }
                }
                let dy = y as f64 - start_y;
                // Keep a click or a purely horizontal pan on auto scale. The price
                // range becomes manual only after an actual vertical drag, matching
                // the chart interaction users expect from TradingView.
                let vertical_drag = start_y.is_finite() && dy.abs() >= 0.5;
                if price_scroll && start_y.is_finite() && (vertical_drag || !engine.price_scale.auto_scale) {
                    let chart = engine.viewport.chart_rect();
                    if engine.price_scale.scroll_by_pixels(
                        price_min,
                        price_max,
                        dy,
                        chart.height as f64,
                    ) {
                        if vertical_drag {
                            engine.price_scale.auto_scale = false;
                        }
                        engine.mark_full_dirty();
                    }
                } else if price_auto_scale {
                    engine.fit_visible_price_scale();
                }
                self.update_crosshair(x, y, engine);
                true
            }
            InteractionMode::PriceScaling {
                start_y,
                snapshot_min,
                snapshot_max,
            } => {
                let h = engine.viewport.chart_rect().height as f64;
                if h > 0.0 {
                    let start_from_bottom = (h - start_y).max(0.0);
                    let cur_from_bottom = (h - y as f64).max(0.0);
                    let pad = 0.2 * (h - 1.0).max(1.0);
                    let scale_factor =
                        ((start_from_bottom + pad) / (cur_from_bottom + pad)).max(0.1);
                    let mid = (snapshot_min + snapshot_max) * 0.5;
                    let half_span = ((snapshot_max - snapshot_min) * 0.5 * scale_factor).max(1e-12);
                    engine.price_scale.auto_scale = false;
                    engine.price_scale.min = mid - half_span;
                    engine.price_scale.max = mid + half_span;
                    engine.mark_full_dirty();
                }
                self.update_crosshair(x, y, engine);
                true
            }
            InteractionMode::TimeScaling {
                start_x,
                start_bar_spacing,
            } => {
                let chart = engine.viewport.chart_rect();
                let pr = engine.viewport.pixel_ratio_f64();
                let pane_w_media = engine.viewport.chart_media_width();
                let start_x_media = (start_x - chart.x as f64) / pr;
                let cur_x_media = (x as f64 - chart.x as f64) / pr;
                engine
                    .time_scale
                    .scale_to_x(start_x_media, cur_x_media, start_bar_spacing, pane_w_media);
                engine.fit_visible_price_scale();
                engine.mark_full_dirty();
                self.update_crosshair(x, y, engine);
                true
            }
            InteractionMode::Idle => self.update_crosshair(x, y, engine),
        }
    }

    pub fn on_cursor_left(&mut self, engine: &mut ChartEngine) -> bool {
        if self.mode == InteractionMode::Idle && engine.crosshair.visible {
            engine.crosshair.visible = false;
            true
        } else {
            false
        }
    }

    pub fn on_mouse_button(
        &mut self,
        pressed: bool,
        is_left: bool,
        engine: &mut ChartEngine,
    ) -> bool {
        if !is_left {
            return false;
        }

        if !pressed {
            self.double_click_held = false;
            if self.mode != InteractionMode::Idle {
                self.mode = InteractionMode::Idle;
                engine.is_interacting = false;
                return true;
            }
            return false;
        }

        // Repeated down events while held cannot form a double click.
        if self.double_click_held || self.mode != InteractionMode::Idle {
            return false;
        }
        let Some((x, y)) = self.last_cursor else {
            return false;
        };

        if Self::contains_time_interaction(x, y, engine) {
            self.last_price_click = None;
            self.last_time_click = None;
            self.mode = InteractionMode::Panning {
                start_x: x as f64,
                start_right_offset: engine.time_scale.right_offset,
                start_y: y as f64,
                price_min: engine.price_scale.min,
                price_max: engine.price_scale.max,
                // Main-pane scrolling shifts the captured range even when a
                // price-to-bar ratio is locked; the range span is preserved by
                // `scroll_by_pixels`, while the lock continues to control zoom.
                price_scroll: true,
                price_auto_scale: engine.price_scale.auto_scale,
            };
            engine.is_interacting = true;
            true
        } else if engine.viewport.price_axis_rect().contains(x, y) {
            self.last_time_click = None;
            let now = ClickTimestamp::now();
            if self
                .last_price_click
                .is_some_and(|click| click.matches(now, x, y, engine.viewport.pixel_ratio_f64()))
            {
                self.last_price_click = None;
                self.double_click_held = true;
                self.mode = InteractionMode::Idle;
                engine.is_interacting = false;
                engine.price_scale.auto_scale = true;
                engine.fit_visible_price_scale();
                engine.mark_full_dirty();
            } else {
                self.last_price_click = Some(AxisClick { time: now, x, y });
                self.mode = InteractionMode::PriceScaling {
                    start_y: y as f64,
                    snapshot_min: engine.price_scale.min,
                    snapshot_max: engine.price_scale.max,
                };
                engine.is_interacting = true;
            }
            true
        } else if engine.viewport.time_axis_rect().contains(x, y) {
            self.last_price_click = None;
            let now = ClickTimestamp::now();
            if self
                .last_time_click
                .is_some_and(|click| click.matches(now, x, y, engine.viewport.pixel_ratio_f64()))
            {
                self.last_time_click = None;
                self.double_click_held = true;
                self.mode = InteractionMode::Idle;
                engine.is_interacting = false;
                engine.time_scale.reset();
                engine.fit_visible_price_scale();
                engine.mark_full_dirty();
            } else {
                self.last_time_click = Some(AxisClick { time: now, x, y });
                self.mode = InteractionMode::TimeScaling {
                    start_x: x as f64,
                    start_bar_spacing: engine.time_scale.bar_spacing,
                };
                engine.is_interacting = true;
            }
            true
        } else {
            false
        }
    }

    /// Handles vertical mouse wheel zoom using TradingView's exact sensitivity curve:
    /// `zoom_scale = clamp(delta_y, -1.0, 1.0)`, `zoom_factor = 1.0 + 0.1 * zoom_scale`.
    /// Callers should normalize `LineDelta` by `* 0.32` and `PixelDelta` by `/ 100.0`.
    pub fn on_mouse_wheel(&mut self, delta_y: f64, engine: &mut ChartEngine) -> bool {
        self.on_mouse_wheel_xy(0.0, delta_y, engine)
    }

    /// Handles 2D mouse wheel / trackpad input:
    /// - `delta_x` (normalized by `/ 100.0` or `* 0.32`): horizontal pan (`delta_x * 80.0` px)
    /// - `delta_y` (normalized by `/ 100.0` or `* 0.32`): cursor-anchored time zoom in `chart_rect`
    ///   or midpoint price scaling in `price_axis_rect`.
    pub fn on_mouse_wheel_xy(
        &mut self,
        delta_x: f64,
        delta_y: f64,
        engine: &mut ChartEngine,
    ) -> bool {
        let Some((x, y)) = self.last_cursor else {
            return false;
        };

        let mut changed = false;
        let chart = engine.viewport.chart_rect();

        let in_time_interaction = Self::contains_time_interaction(x, y, engine);
        if delta_x.is_finite() && delta_x.abs() > 1e-9 && in_time_interaction {
            engine.time_scale.pan_by_px(delta_x * 80.0);
            engine.fit_visible_price_scale();
            engine.mark_full_dirty();
            changed = true;
        }

        if delta_y.is_finite() && delta_y.abs() > 1e-9 {
            let zoom_scale = delta_y.clamp(-1.0, 1.0);
            if in_time_interaction {
                let zoom_factor = 1.0 + 0.1 * zoom_scale;
                let pr = engine.viewport.pixel_ratio_f64();
                let cursor_x_media = (x - chart.x) as f64 / pr;
                let pane_w_media = engine.viewport.chart_media_width();
                engine.time_scale.zoom_at_x(
                    cursor_x_media,
                    zoom_factor,
                    engine.display_len(),
                    pane_w_media,
                );
                engine.fit_visible_price_scale();
                engine.mark_full_dirty();
                changed = true;
            } else if engine.viewport.price_axis_rect().contains(x, y) {
                let h = chart.height as f64;
                if h > 0.0 {
                    let denom = (0.2 * h + 15.0 * zoom_scale).max(1.0);
                    let factor = ((0.2 * h) / denom).max(0.1);
                    engine.price_scale.zoom_by_factor(factor);
                    engine.mark_full_dirty();
                    changed = true;
                }
            }
        }

        if changed {
            self.update_crosshair(x, y, engine);
        }
        changed
    }

    pub fn reset_view(&mut self, engine: &mut ChartEngine) {
        self.pinch.cancel_all(engine);
        self.wheel_normalizer.reset();
        self.mode = InteractionMode::Idle;
        self.double_click_held = false;
        engine.is_interacting = false;
        engine.price_scale.auto_scale = true;
        engine.time_scale.reset();
        engine.fit_visible_price_scale();
        engine.mark_full_dirty();
        self.refresh_crosshair(engine);
    }

    /// Recomputes crosshair snapping at the last known cursor position (e.g. after toggling Magnet mode).
    pub fn refresh_crosshair(&self, engine: &mut ChartEngine) -> bool {
        if let Some((x, y)) = self.last_cursor {
            self.update_crosshair(x, y, engine)
        } else {
            false
        }
    }

    fn update_crosshair(&self, x: f32, y: f32, engine: &mut ChartEngine) -> bool {
        let chart = engine.viewport.chart_rect();
        let prev = engine.crosshair;

        if chart.contains(x, y) {
            let total = engine.display_len();
            let pr = engine.viewport.pixel_ratio_f64();
            let pane_w_media = engine.viewport.chart_media_width();
            let pane_h = chart.height as f64;
            let cursor_x_media = (x - chart.x) as f64 / pr;
            let bar_index = engine
                .time_scale
                .x_to_snapped_index(cursor_x_media, total, pane_w_media);
            let (snapped_x, time) = if let Some(idx) = bar_index {
                let x_media = engine.time_scale.index_to_x(idx, total, pane_w_media);
                (
                    (x_media * pr) as f32 + chart.x,
                    Some(engine.display_candles()[idx].time),
                )
            } else {
                (x, None)
            };

            let mut snapped_y = y;
            let mut price = engine.price_scale.y_to_price((y - chart.y) as f64, pane_h);

            if engine.crosshair_mode == CrosshairMode::Magnet {
                if let Some(idx) = bar_index {
                    let c = engine.display_candles()[idx];
                    let (candidates, count) = magnet_price_candidates(engine.chart_type, c);
                    let mut best_dist_phys = f64::INFINITY;
                    let mut best_y = y;
                    let mut best_price = price;
                    for &p in &candidates[..count] {
                        let py = engine.price_scale.price_to_y(p, pane_h) as f32 + chart.y;
                        let dist_phys = ((py - y) as f64).abs();
                        if dist_phys < best_dist_phys {
                            best_dist_phys = dist_phys;
                            best_y = py;
                            best_price = p;
                        }
                    }

                    // TradingView `class xd.align`: StrongMagnet always snaps; WeakMagnet snaps
                    // strictly when screen-space media distance < 50 logical px.
                    let should_snap = match self.magnet_mode {
                        MagnetMode::StrongMagnet => best_dist_phys.is_finite(),
                        MagnetMode::WeakMagnet => {
                            (best_dist_phys / pr) < self.weak_magnet_tolerance_px
                        }
                    };
                    if should_snap {
                        snapped_y = best_y;
                        price = best_price;
                    }
                }
            }

            engine.crosshair = CrosshairState {
                visible: true,
                x,
                y: snapped_y,
                snapped_x,
                bar_index,
                time,
                price,
            };
        } else {
            engine.crosshair.visible = false;
        }

        engine.crosshair != prev
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::{TimeScale, Viewport};
    use crate::data::{generate_mock_candles, CandleSeries, ChartTheme};

    fn make_engine() -> ChartEngine {
        let candles = generate_mock_candles(200, 1_700_000_040, 60, 100.0);
        let series = CandleSeries::with_candles(candles);
        let viewport = Viewport::new(1000.0, 600.0, 1.0);
        ChartEngine::new(series, viewport, ChartTheme::dark())
    }

    #[test]
    fn maximized_study_supports_time_pan_and_anchored_zoom_without_main_price_interaction() {
        let mut engine = make_engine();
        let mut ctrl = InteractionController::new();
        engine.viewport.main_pane_height = Some(0.0);
        let x = 420.0;
        let y = 250.0;
        let width = engine.viewport.chart_media_width();
        let before = engine.time_scale.x_to_index_f64(x as f64, engine.display_len(), width);
        ctrl.on_cursor_moved(x, y, &mut engine);
        assert!(!engine.crosshair.visible);
        assert!(ctrl.on_mouse_wheel(0.32, &mut engine));
        let after = engine.time_scale.x_to_index_f64(x as f64, engine.display_len(), width);
        assert!((before - after).abs() < 1e-9);
        let offset = engine.time_scale.right_offset;
        assert!(ctrl.on_mouse_button(true, true, &mut engine));
        assert!(matches!(ctrl.mode(), InteractionMode::Panning { .. }));
        ctrl.on_cursor_moved(x + 60.0, y, &mut engine);
        assert_ne!(engine.time_scale.right_offset, offset);
        assert!(!engine.crosshair.visible);
        assert!(ctrl.on_mouse_button(false, true, &mut engine));

        let price_min = engine.price_scale.min;
        let price_max = engine.price_scale.max;
        let axis_x = engine.viewport.chart_rect().right() + 5.0;
        ctrl.on_cursor_moved(axis_x, y, &mut engine);
        assert!(!ctrl.on_mouse_button(true, true, &mut engine));
        assert!(!ctrl.on_mouse_wheel(0.32, &mut engine));
        assert_eq!((engine.price_scale.min, engine.price_scale.max), (price_min, price_max));
    }

    #[test]
    fn non_maximized_study_does_not_turn_into_main_plot_input() {
        let mut engine = make_engine();
        let mut ctrl = InteractionController::new();
        engine.viewport.main_pane_height = Some(150.0);
        ctrl.on_cursor_moved(420.0, 250.0, &mut engine);
        assert!(!ctrl.on_mouse_button(true, true, &mut engine));
        assert!(!ctrl.on_mouse_wheel(0.32, &mut engine));
        assert!(!engine.crosshair.visible);
    }

    #[test]
    fn explicit_study_input_only_changes_time_and_releases_cleanly() {
        for height in [0.0, 150.0] {
            let mut engine = make_engine();
            engine.viewport.main_pane_height = Some(height);
            engine.price_scale.auto_scale = false;
            let prices = (engine.price_scale.min, engine.price_scale.max);
            let mut ctrl = InteractionController::new();
            let axis_x = engine.viewport.chart_rect().right() + 1.0;
            assert!(!ctrl.study_pan_start(axis_x, &mut engine));
            assert!(!ctrl.study_wheel(axis_x, 0.0, 1.0, &mut engine));
            let width = engine.viewport.chart_media_width();
            let anchor = engine.time_scale.x_to_index_f64(420.0, engine.display_len(), width);
            assert!(ctrl.study_wheel(420.0, 0.0, 0.32, &mut engine));
            assert!((anchor - engine.time_scale.x_to_index_f64(420.0, engine.display_len(), width)).abs() < 1e-9);
            let before = engine.time_scale.right_offset;
            assert!(ctrl.study_pan_start(420.0, &mut engine));
            assert!(!ctrl.study_pan_start(430.0, &mut engine));
            let spacing = engine.time_scale.bar_spacing;
            assert!(!ctrl.study_wheel(420.0, 0.5, 0.32, &mut engine));
            assert_eq!(engine.time_scale.bar_spacing, spacing);
            assert_eq!(engine.time_scale.right_offset, before);
            assert!(ctrl.study_pan_move(480.0, &mut engine));
            assert_ne!(engine.time_scale.right_offset, before);
            assert!(!engine.crosshair.visible);
            assert!(ctrl.on_mouse_button(false, true, &mut engine));
            assert_eq!(ctrl.mode(), InteractionMode::Idle);
            assert!(!ctrl.study_pan_move(500.0, &mut engine));
            assert_eq!((engine.price_scale.min, engine.price_scale.max), prices);
        }
    }

    #[test]
    fn study_input_preserves_source_time_mapping_for_each_source_time_style() {
        for id in [0, 1, 2, 3, 8, 9, 10, 12, 13, 14, 15, 16, 19, 21] {
            let mut engine = make_engine();
            assert!(engine.set_chart_type(id));
            engine.viewport.main_pane_height = Some(150.0);
            engine.price_scale.auto_scale = false;
            let prices = (engine.price_scale.min, engine.price_scale.max);
            let mut ctrl = InteractionController::new();
            let time = engine.series.candles()[100].time as f64;
            let before = engine.time_to_x(time);
            assert!(ctrl.study_wheel(before as f32, 0.0, 0.32, &mut engine), "style {id}");
            assert!((engine.time_to_x(time) - before).abs() < 0.001, "style {id}");
            assert!(ctrl.study_pan_start(before as f32, &mut engine), "style {id}");
            assert!(ctrl.study_pan_move(before as f32 + 60.0, &mut engine), "style {id}");
            assert!(ctrl.on_mouse_button(false, true, &mut engine));
            let after = engine.time_to_x(time);
            assert!((after - before - 60.0).abs() < 0.001, "style {id}");
            assert!((engine.x_to_time(after) - time).abs() < 0.001, "style {id}");
            assert_eq!((engine.price_scale.min, engine.price_scale.max), prices, "style {id}");
        }
    }

    #[test]
    fn renko_crosshair_and_zoom_use_brick_indices() {
        use crate::data::Candle;
        let c = |time, price| Candle { time, open: price, high: price, low: price, close: price, volume: 1. };
        let mut engine = ChartEngine::new(CandleSeries::with_candles(vec![c(1, 100.), c(2, 103.)]), Viewport::new(800., 600., 1.), ChartTheme::dark());
        assert!(engine.set_chart_type(4));
        let mut ctrl = InteractionController::new();
        let rect = engine.viewport.chart_rect();
        let x = rect.x + engine.time_scale.index_to_x(1, engine.display_len(), engine.viewport.chart_media_width()) as f32;
        ctrl.on_cursor_moved(x, 250., &mut engine);
        assert_eq!(engine.crosshair.bar_index, Some(1));
        assert_eq!(engine.crosshair.time, Some(2));
        let before = engine.time_scale.x_to_index_f64(x as f64 - rect.x as f64, engine.display_len(), engine.viewport.chart_media_width());
        assert!(ctrl.on_mouse_wheel(0.32, &mut engine));
        let after = engine.time_scale.x_to_index_f64(x as f64 - rect.x as f64, engine.display_len(), engine.viewport.chart_media_width());
        assert!((before-after).abs() < 1e-6);
    }

    #[test]
    fn wheel_zoom_matches_tv_sensitivity_and_is_anchored_to_cursor_x() {
        let mut engine = make_engine();
        let mut ctrl = InteractionController::new();
        let pane_w = engine.viewport.chart_rect().width as f64;
        let cursor_x = 420.0_f32;

        ctrl.on_cursor_moved(cursor_x, 250.0, &mut engine);
        let bs_before = engine.time_scale.bar_spacing;
        let anchor_before =
            engine
                .time_scale
                .x_to_index_f64(cursor_x as f64, engine.display_len(), pane_w);

        // Single wheel notch normalized by TV's 0.32 factor -> +3.2% bar_spacing
        assert!(ctrl.on_mouse_wheel(0.32, &mut engine));
        let expected_bs = bs_before * (1.0 + 0.1 * 0.32);
        assert!((engine.time_scale.bar_spacing - expected_bs).abs() < 1e-9);

        let anchor_after =
            engine
                .time_scale
                .x_to_index_f64(cursor_x as f64, engine.display_len(), pane_w);
        assert!((anchor_before - anchor_after).abs() < 1e-9);
        assert!(engine.crosshair.visible);
    }

    #[test]
    fn left_drag_pans_time_scale() {
        let mut engine = make_engine();
        let mut ctrl = InteractionController::new();
        let pane_w = engine.viewport.chart_rect().width as f64;
        let x_before = engine.time_scale.index_to_x(190, engine.display_len(), pane_w);

        ctrl.on_cursor_moved(300.0, 200.0, &mut engine);
        assert!(ctrl.on_mouse_button(true, true, &mut engine));
        assert!(matches!(ctrl.mode(), InteractionMode::Panning { .. }));

        assert!(ctrl.on_cursor_moved(380.0, 205.0, &mut engine));
        let x_after = engine.time_scale.index_to_x(190, engine.display_len(), pane_w);
        assert!((x_after - (x_before + 80.0)).abs() < 1e-9);

        assert!(ctrl.on_mouse_button(false, true, &mut engine));
        assert_eq!(ctrl.mode(), InteractionMode::Idle);
    }

    #[test]
    fn main_plot_vertical_drag_pans_price_scale_without_drift() {
        let mut engine = make_engine();
        let mut ctrl = InteractionController::new();
        let start_x = 300.0;
        let start_y = 200.0;
        let chart_height = engine.viewport.chart_rect().height as f64;

        ctrl.on_cursor_moved(start_x, start_y, &mut engine);
        assert!(ctrl.on_mouse_button(true, true, &mut engine));
        let initial_min = engine.price_scale.min;
        let initial_max = engine.price_scale.max;
        let initial_span = initial_max - initial_min;
        let reference_price = (initial_min + initial_max) * 0.5;
        let reference_y = engine.price_scale.price_to_y(reference_price, chart_height);

        assert!(ctrl.on_cursor_moved(start_x, start_y + 80.0, &mut engine));
        assert!(!engine.price_scale.auto_scale);
        assert_ne!(engine.price_scale.min, initial_min);
        assert!((engine.price_scale.max - engine.price_scale.min - initial_span).abs() < 1e-9);
        let shifted_y = engine.price_scale.price_to_y(reference_price, chart_height);
        assert!(shifted_y > reference_y);

        // The range is calculated from the drag snapshot, so returning to the
        // starting pointer position restores the exact original range.
        assert!(ctrl.on_cursor_moved(start_x, start_y, &mut engine));
        assert!((engine.price_scale.min - initial_min).abs() < 1e-9);
        assert!((engine.price_scale.max - initial_max).abs() < 1e-9);
        assert!(ctrl.on_mouse_button(false, true, &mut engine));
    }

    #[test]
    fn horizontal_pan_keeps_auto_price_scale_until_vertical_drag() {
        let mut engine = make_engine();
        let mut ctrl = InteractionController::new();
        let start_x = 300.0;
        let start_y = 200.0;

        assert!(engine.price_scale.auto_scale);
        ctrl.on_cursor_moved(start_x, start_y, &mut engine);
        assert!(ctrl.on_mouse_button(true, true, &mut engine));
        assert!(ctrl.on_cursor_moved(start_x + 80.0, start_y, &mut engine));
        assert!(engine.price_scale.auto_scale);
        assert!(ctrl.on_cursor_moved(start_x + 80.0, start_y + 0.25, &mut engine));
        assert!(engine.price_scale.auto_scale);
        assert!(ctrl.on_cursor_moved(start_x + 80.0, start_y + 1.0, &mut engine));
        assert!(!engine.price_scale.auto_scale);
        assert!(ctrl.on_mouse_button(false, true, &mut engine));
    }

    #[test]
    fn locked_price_ratio_still_allows_vertical_pan() {
        let mut engine = make_engine();
        let pane_height = engine.viewport.chart_rect().height as f64;
        assert!(engine.price_scale.set_price_to_bar_ratio_locked(
            true,
            engine.time_scale.bar_spacing,
            pane_height,
        ));
        let initial_min = engine.price_scale.min;
        let initial_max = engine.price_scale.max;
        let initial_span = initial_max - initial_min;
        let mut ctrl = InteractionController::new();

        ctrl.on_cursor_moved(300.0, 200.0, &mut engine);
        assert!(ctrl.on_mouse_button(true, true, &mut engine));
        assert!(ctrl.on_cursor_moved(300.0, 260.0, &mut engine));
        assert!(engine.price_scale.is_price_to_bar_ratio_locked());
        assert!((engine.price_scale.max - engine.price_scale.min - initial_span).abs() < 1e-9);
        assert_ne!(engine.price_scale.min, initial_min);
        assert!(ctrl.on_mouse_button(false, true, &mut engine));
    }

    #[test]
    fn price_axis_anchored_drag_is_drift_free_and_double_click_resets_auto_scale() {
        let mut engine = make_engine();
        let mut ctrl = InteractionController::new();
        let price_rect = engine.viewport.price_axis_rect();
        let px = price_rect.x + 20.0;
        let py = 200.0;

        ctrl.on_cursor_moved(px, py, &mut engine);
        assert!(ctrl.on_mouse_button(true, true, &mut engine));
        assert!(matches!(ctrl.mode(), InteractionMode::PriceScaling { .. }));

        let min_before = engine.price_scale.min;
        let max_before = engine.price_scale.max;
        let span_before = max_before - min_before;

        // Drag down stretches price span
        assert!(ctrl.on_cursor_moved(px, py + 100.0, &mut engine));
        assert!(!engine.price_scale.auto_scale);
        assert!((engine.price_scale.max - engine.price_scale.min) > span_before);

        // Drag back to start_y restores exact original min/max (zero drift)
        assert!(ctrl.on_cursor_moved(px, py, &mut engine));
        assert!((engine.price_scale.min - min_before).abs() < 1e-9);
        assert!((engine.price_scale.max - max_before).abs() < 1e-9);

        assert!(ctrl.on_mouse_button(false, true, &mut engine));
        // A drag is not a click; two subsequent stationary clicks reset the axis.
        assert!(ctrl.on_mouse_button(true, true, &mut engine));
        assert!(!engine.price_scale.auto_scale);
        assert!(ctrl.on_mouse_button(false, true, &mut engine));
        assert!(ctrl.on_mouse_button(true, true, &mut engine));
        assert!(engine.price_scale.auto_scale);
        assert_eq!(ctrl.mode(), InteractionMode::Idle);
    }

    #[test]
    fn time_axis_drag_zooms_and_double_click_resets_defaults() {
        let mut engine = make_engine();
        let mut ctrl = InteractionController::new();
        let time_rect = engine.viewport.time_axis_rect();
        let start_x = 500.0;
        let ty = time_rect.y + 10.0;
        let start_bs = engine.time_scale.bar_spacing;

        ctrl.on_cursor_moved(start_x, ty, &mut engine);
        assert!(ctrl.on_mouse_button(true, true, &mut engine));
        assert!(matches!(ctrl.mode(), InteractionMode::TimeScaling { .. }));

        // Drag left increases bar_spacing
        assert!(ctrl.on_cursor_moved(250.0, ty, &mut engine));
        assert!(engine.time_scale.bar_spacing > start_bs);

        assert!(ctrl.on_mouse_button(false, true, &mut engine));
        engine.time_scale.right_offset = 42.0;

        // The preceding drag cannot be the first click of a double click.
        assert!(ctrl.on_mouse_button(true, true, &mut engine));
        assert_ne!(engine.time_scale.right_offset, TimeScale::DEFAULT_RIGHT_OFFSET);
        assert!(ctrl.on_mouse_button(false, true, &mut engine));
        assert!(ctrl.on_mouse_button(true, true, &mut engine));
        assert_eq!(engine.time_scale.bar_spacing, TimeScale::DEFAULT_BAR_SPACING);
        assert_eq!(engine.time_scale.right_offset, TimeScale::DEFAULT_RIGHT_OFFSET);
        assert_eq!(ctrl.mode(), InteractionMode::Idle);
    }

    #[test]
    fn axis_double_click_requires_nearby_stationary_clicks() {
        for dpr in [1.0, 2.0] {
            let mut engine = make_engine();
            engine.viewport.scale_factor = dpr;
            let mut ctrl = InteractionController::new();
            let axis = engine.viewport.time_axis_rect();
            let x = axis.x + 200.0;
            let y = axis.y + 5.0;
            engine.time_scale.right_offset = 42.0;
            ctrl.on_cursor_moved(x, y, &mut engine);
            assert!(ctrl.on_mouse_button(true, true, &mut engine));
            assert!(!ctrl.on_mouse_button(true, true, &mut engine));
            assert_eq!(engine.time_scale.right_offset, 42.0);
            assert!(ctrl.on_mouse_button(false, true, &mut engine));
            // Two separate locations are two single clicks.
            ctrl.on_cursor_moved(x + 20.0 * dpr, y, &mut engine);
            assert!(ctrl.on_mouse_button(true, true, &mut engine));
            assert_eq!(engine.time_scale.right_offset, 42.0);
            assert!(ctrl.on_mouse_button(false, true, &mut engine));
            // Small device-scaled pointer movement remains a double click.
            ctrl.on_cursor_moved(x + 22.0 * dpr, y, &mut engine);
            assert!(ctrl.on_mouse_button(true, true, &mut engine));
            assert_eq!(engine.time_scale.right_offset, TimeScale::DEFAULT_RIGHT_OFFSET);
            // Reset leaves the interaction idle, but the second press is still held.
            assert!(!ctrl.on_mouse_button(true, true, &mut engine));
            assert_eq!(ctrl.mode(), InteractionMode::Idle);
            ctrl.on_mouse_button(false, true, &mut engine);
            assert!(ctrl.on_mouse_button(true, true, &mut engine));
            assert!(matches!(ctrl.mode(), InteractionMode::TimeScaling { .. }));
        }
    }

    #[test]
    fn crosshair_snaps_to_nearest_bar_and_hides_on_leave() {
        let mut engine = make_engine();
        let mut ctrl = InteractionController::new();
        let pane_w = engine.viewport.chart_rect().width as f64;
        let target_idx = 185;
        let target_x = engine
            .time_scale
            .index_to_x(target_idx, engine.display_len(), pane_w) as f32;

        assert!(ctrl.on_cursor_moved(target_x + 1.5, 220.0, &mut engine));
        assert!(engine.crosshair.visible);
        assert_eq!(engine.crosshair.bar_index, Some(target_idx));
        assert_eq!(
            engine.crosshair.time,
            Some(engine.display_candles()[target_idx].time)
        );
        assert!((engine.crosshair.snapped_x - target_x).abs() < 1e-4);

        assert!(ctrl.on_cursor_left(&mut engine));
        assert!(!engine.crosshair.visible);
    }

    #[test]
    fn magnet_mode_snaps_crosshair_y_and_price_to_nearest_ohlc() {
        let mut engine = make_engine();
        let mut ctrl = InteractionController::new();
        let chart = engine.viewport.chart_rect();
        let target_idx = 185;
        let candle = engine.display_candles()[target_idx];
        let target_x = engine
            .time_scale
            .index_to_x(target_idx, engine.display_len(), chart.width as f64) as f32;
        let high_y = engine.price_scale.price_to_y(candle.high, chart.height as f64) as f32 + chart.y;

        engine.toggle_crosshair_mode();
        assert_eq!(engine.crosshair_mode, CrosshairMode::Magnet);

        // Place cursor slightly above candle.high -> should snap to candle.high
        assert!(ctrl.on_cursor_moved(target_x, (high_y - 3.0).max(chart.y), &mut engine));
        assert_eq!(engine.crosshair.bar_index, Some(target_idx));
        assert!((engine.crosshair.price - candle.high).abs() < 1e-9);
        assert!((engine.crosshair.y - high_y).abs() < 1e-4);
    }

    #[test]
    fn panning_is_drift_free_and_stabilizes_price_axis_width() {
        let mut engine = make_engine();
        let mut ctrl = InteractionController::new();
        let initial_offset = engine.time_scale.right_offset;

        ctrl.on_cursor_moved(500.0, 250.0, &mut engine);
        assert!(ctrl.on_mouse_button(true, true, &mut engine));
        assert!(engine.is_interacting);

        // Simulate 50 incremental drag steps left and 50 steps back to origin while
        // feeding fluctuating optimal price-axis widths (±4px) — axis width must stay locked.
        let locked_width = engine.viewport.price_axis_width;
        for step in 1..=50 {
            let x = 500.0 - step as f32 * 3.0;
            assert!(ctrl.on_cursor_moved(x, 250.0 + (step % 5) as f32, &mut engine));
            let fluctuating_w = 72.0 - ((step % 3) * 2) as f32;
            assert!(
                !engine
                    .viewport
                    .update_price_axis_width_stabilized(fluctuating_w, !engine.is_interacting),
                "price axis must not shrink/oscillate during panning"
            );
            assert_eq!(engine.viewport.price_axis_width, locked_width);
        }
        for step in (0..50).rev() {
            let x = 500.0 - step as f32 * 3.0;
            assert!(ctrl.on_cursor_moved(x, 250.0, &mut engine));
        }

        // Exact bit-for-bit return to starting offset (zero cumulative drift)
        assert!((engine.time_scale.right_offset - initial_offset).abs() < 1e-12);
        assert!(ctrl.on_mouse_button(false, true, &mut engine));
        assert!(!engine.is_interacting);

        // When idle, small shrink (4px < 12px hysteresis) is ignored, large shrink (20px) is accepted.
        assert!(!engine.viewport.update_price_axis_width_stabilized(68.0, true));
        assert!(engine.viewport.update_price_axis_width_stabilized(52.0, true));
    }

    fn make_engine_with_dpr(dpr: f32) -> ChartEngine {
        let candles = generate_mock_candles(200, 1_700_000_040, 60, 100.0);
        let series = CandleSeries::with_candles(candles);
        let viewport = Viewport::new(1000.0 * dpr, 600.0 * dpr, dpr);
        ChartEngine::new(series, viewport, ChartTheme::dark())
    }

    #[test]
    fn weak_vs_strong_magnet_respects_tv_50px_media_tolerance_at_multiple_dprs() {
        for dpr in [1.0_f32, 2.0_f32, 3.0_f32] {
            let mut engine = make_engine_with_dpr(dpr);
            let mut ctrl = InteractionController::new();
            let pr = engine.viewport.pixel_ratio_f64();
            let chart = engine.viewport.chart_rect();
            let pane_w_media = engine.viewport.chart_media_width();

            // Place a known compact candle in the middle of a wide vertical price range so we
            // have > 100 logical px of headroom above candle.high for testing tolerance bounds.
            let target_idx = 185;
            engine.price_scale.auto_scale = false;
            let candle = engine.display_candles()[target_idx];
            let mid_price = (candle.high + candle.low) * 0.5;
            let half_span = ((candle.high - candle.low) * 8.0).max(20.0);
            engine.price_scale.min = mid_price - half_span;
            engine.price_scale.max = mid_price + half_span;

            let target_x_media =
                engine
                    .time_scale
                    .index_to_x(target_idx, engine.display_len(), pane_w_media);
            let target_x = (target_x_media * pr) as f32 + chart.x;
            let high_y =
                engine.price_scale.price_to_y(candle.high, chart.height as f64) as f32 + chart.y;

            // Default magnet mode is WeakMagnet (TV MagnetMode.WeakMagnet = 0).
            assert_eq!(ctrl.magnet_mode(), MagnetMode::WeakMagnet);
            assert_eq!(
                ctrl.crosshair_snap_mode(&engine),
                CrosshairSnapMode::Normal
            );

            // Enable WeakMagnet.
            ctrl.set_crosshair_snap_mode(CrosshairSnapMode::WeakMagnet, &mut engine);
            assert_eq!(
                ctrl.crosshair_snap_mode(&engine),
                CrosshairSnapMode::WeakMagnet
            );

            // 30 logical px above candle.high (< 50px tolerance) -> MUST snap to candle.high.
            let near_y = high_y - 30.0 * dpr;
            assert!(chart.contains(target_x, near_y));
            ctrl.on_cursor_moved(target_x, near_y, &mut engine);
            assert!(
                (engine.crosshair.price - candle.high).abs() < 1e-9,
                "dpr={dpr}: WeakMagnet should snap within 30 logical px"
            );
            assert!((engine.crosshair.y - high_y).abs() < 1e-3);

            // 60 logical px above candle.high (>= 50px tolerance) -> MUST NOT snap in WeakMagnet.
            let far_y = high_y - 60.0 * dpr;
            assert!(chart.contains(target_x, far_y));
            let expected_unsnapped_price =
                engine
                    .price_scale
                    .y_to_price((far_y - chart.y) as f64, chart.height as f64);
            ctrl.on_cursor_moved(target_x, far_y, &mut engine);
            assert!(
                (engine.crosshair.y - far_y).abs() < 1e-4,
                "dpr={dpr}: WeakMagnet must not snap at 60 logical px"
            );
            assert!((engine.crosshair.price - expected_unsnapped_price).abs() < 1e-9);

            // Switching to StrongMagnet at the exact same far cursor position MUST snap immediately.
            assert!(ctrl.set_magnet_mode(MagnetMode::StrongMagnet, &mut engine));
            assert_eq!(
                ctrl.crosshair_snap_mode(&engine),
                CrosshairSnapMode::StrongMagnet
            );
            assert!(
                (engine.crosshair.price - candle.high).abs() < 1e-9,
                "dpr={dpr}: StrongMagnet must snap even at 60 logical px"
            );
            assert!((engine.crosshair.y - high_y).abs() < 1e-3);

            // Cycling StrongMagnet -> Normal unsnaps cleanly.
            assert_eq!(
                ctrl.cycle_crosshair_snap_mode(&mut engine),
                CrosshairSnapMode::Normal
            );
            assert!((engine.crosshair.y - far_y).abs() < 1e-4);
            assert_eq!(
                ctrl.cycle_crosshair_snap_mode(&mut engine),
                CrosshairSnapMode::WeakMagnet
            );
            assert_eq!(
                ctrl.cycle_crosshair_snap_mode(&mut engine),
                CrosshairSnapMode::StrongMagnet
            );
        }
    }

    #[test]
    fn magnet_candidates_follow_tv_series_styles() {
        use crate::data::Candle;

        let bar = Candle {
            time: 1_700_000_000,
            open: 110.0,
            high: 130.0,
            low: 90.0,
            close: 100.0,
            volume: 10.0,
        };
        let mut engine = ChartEngine::new(
            CandleSeries::with_candles(vec![bar]),
            Viewport::new(800.0, 600.0, 1.0),
            ChartTheme::dark(),
        );
        engine.price_scale.auto_scale = false;
        engine.price_scale.min = 80.0;
        engine.price_scale.max = 140.0;

        let mut ctrl = InteractionController::new();
        ctrl.set_crosshair_snap_mode(CrosshairSnapMode::StrongMagnet, &mut engine);

        let chart = engine.viewport.chart_rect();
        let x = chart.x
            + engine
                .time_scale
                .index_to_x(0, 1, engine.viewport.chart_media_width()) as f32;
        let open_y = engine.price_scale.price_to_y(bar.open, chart.height as f64) as f32 + chart.y;

        // Candles (OHLC): cursor at open_y snaps to open (110.0).
        ctrl.on_cursor_moved(x, open_y, &mut engine);
        assert!((engine.crosshair.price - 110.0).abs() < 1e-9);

        // Line style (close only): snaps to close (100.0) even when cursor is on open (110.0).
        assert!(engine.set_chart_type(ChartType::Line as u32));
        ctrl.refresh_crosshair(&mut engine);
        assert!((engine.crosshair.price - 100.0).abs() < 1e-9);

        // HiLo style (high/low only): cursor at open_y (110, equidistant from 90 and 130; 112 closer to 130).
        assert!(engine.set_chart_type(ChartType::HiLo as u32));
        let near_112_y =
            engine.price_scale.price_to_y(112.0, chart.height as f64) as f32 + chart.y;
        ctrl.on_cursor_moved(x, near_112_y, &mut engine);
        assert!((engine.crosshair.price - 130.0).abs() < 1e-9);

        // HLCBars style (high/close/low; skips open): cursor at 104 snaps to close (100.0).
        assert!(engine.set_chart_type(ChartType::HLCBars as u32));
        let near_104_y =
            engine.price_scale.price_to_y(104.0, chart.height as f64) as f32 + chart.y;
        ctrl.on_cursor_moved(x, near_104_y, &mut engine);
        assert!((engine.crosshair.price - 100.0).abs() < 1e-9);
    }

    #[test]
    fn crosshair_payload_reports_media_coordinates_and_snapped_ohlc() {
        for dpr in [1.0_f32, 2.0_f32] {
            let mut engine = make_engine_with_dpr(dpr);
            let mut ctrl = InteractionController::new();
            let pr = engine.viewport.pixel_ratio_f64();
            let chart = engine.viewport.chart_rect();
            let pane_w_media = engine.viewport.chart_media_width();

            // Initially hidden
            let hidden = ctrl.crosshair_payload(&engine);
            assert!(!hidden.visible);
            assert_eq!(hidden.time, None);
            assert_eq!(hidden.bar_index, None);
            assert_eq!(hidden.snapped_ohlc, None);
            let packed_hidden = hidden.to_f64_array();
            assert_eq!(packed_hidden[0], 0.0);
            assert!(packed_hidden[1].is_nan());
            assert!(packed_hidden[6].is_nan());

            // Move cursor onto bar 185 with StrongMagnet enabled
            ctrl.set_crosshair_snap_mode(CrosshairSnapMode::StrongMagnet, &mut engine);
            let target_idx = 185;
            let candle = engine.display_candles()[target_idx];
            let target_x_media =
                engine
                    .time_scale
                    .index_to_x(target_idx, engine.display_len(), pane_w_media);
            let target_x = (target_x_media * pr) as f32 + chart.x;
            let high_y =
                engine.price_scale.price_to_y(candle.high, chart.height as f64) as f32 + chart.y;

            ctrl.on_cursor_moved(target_x + 1.0, high_y - 2.0, &mut engine);
            let payload = ctrl.crosshair_payload(&engine);
            assert!(payload.visible);
            assert_eq!(payload.bar_index, Some(target_idx));
            assert_eq!(payload.time, Some(candle.time));
            assert!((payload.price - candle.high).abs() < 1e-9);
            assert!((payload.offset_x_media - (chart.x as f64 / pr + target_x_media)).abs() < 1e-3);
            assert!((payload.offset_y_media - high_y as f64 / pr).abs() < 1e-3);
            assert_eq!(
                payload.snapped_ohlc,
                Some((candle.open, candle.high, candle.low, candle.close))
            );

            let packed = payload.to_f64_array();
            assert_eq!(packed[0], 1.0);
            assert_eq!(packed[1], candle.time as f64);
            assert!((packed[2] - candle.high).abs() < 1e-9);
            assert_eq!(packed[3], target_idx as f64);
            assert!((packed[4] - payload.offset_x_media).abs() < 1e-9);
            assert!((packed[5] - payload.offset_y_media).abs() < 1e-9);
            assert_eq!((packed[6], packed[7], packed[8], packed[9]), (candle.open, candle.high, candle.low, candle.close));

            // Leaving canvas resets payload cleanly
            assert!(ctrl.on_cursor_left(&mut engine));
            assert!(!ctrl.crosshair_payload(&engine).visible);
        }
    }

    #[test]
    fn wheel_normalizer_distinguishes_mouse_trackpad_pinch_and_locks_dominant_axis() {
        let mut norm = WheelNormalizer::new();

        // 1. Discrete mouse wheel in DOM_DELTA_LINE mode (TV Po: * 0.32, negated)
        let line_evt = DomWheelEvent {
            delta_x: 0.0,
            delta_y: -1.0,
            delta_mode: WheelDeltaMode::Line,
            ctrl_key: false,
            shift_key: false,
            is_mac: false,
            timestamp_ms: 100.0,
        };
        let out = norm.normalize(line_evt);
        assert_eq!(out.kind, WheelInputKind::DiscreteMouseWheel);
        assert!((out.delta_y - 0.32).abs() < 1e-12);
        assert_eq!(out.delta_x, 0.0);

        // 2. Discrete mouse wheel in DOM_DELTA_PAGE mode (TV Po: * 1.20)
        let page_evt = DomWheelEvent {
            delta_x: 0.0,
            delta_y: -1.0,
            delta_mode: WheelDeltaMode::Page,
            ctrl_key: false,
            shift_key: false,
            is_mac: false,
            timestamp_ms: 500.0,
        };
        let out_page = norm.normalize(page_evt);
        assert_eq!(out_page.kind, WheelInputKind::DiscreteMouseWheel);
        assert!((out_page.delta_y - 1.20).abs() < 1e-12);

        // 3. Discrete pixel mouse notch (100px vertical only)
        let notch_evt = DomWheelEvent {
            delta_x: 0.0,
            delta_y: -100.0,
            delta_mode: WheelDeltaMode::Pixel,
            ctrl_key: false,
            shift_key: false,
            is_mac: false,
            timestamp_ms: 900.0,
        };
        let out_notch = norm.normalize(notch_evt);
        assert_eq!(out_notch.kind, WheelInputKind::DiscreteMouseWheel);
        assert!((out_notch.delta_y - 1.0).abs() < 1e-12);

        // 4. Smooth trackpad horizontal scroll with minor accidental vertical drift (< 1/3):
        //    TV 3x dominant-axis filter suppresses delta_y cleanly!
        let trackpad_h = DomWheelEvent {
            delta_x: 18.0,
            delta_y: 4.0,
            delta_mode: WheelDeltaMode::Pixel,
            ctrl_key: false,
            shift_key: false,
            is_mac: true,
            timestamp_ms: 1200.0,
        };
        let out_h = norm.normalize(trackpad_h);
        assert_eq!(out_h.kind, WheelInputKind::SmoothTrackpadScroll);
        assert!((out_h.delta_x - (-0.18)).abs() < 1e-12);
        assert_eq!(out_h.delta_y, 0.0);

        // After > 100ms delay, accumulator resets so vertical scroll is no longer suppressed.
        let trackpad_v = DomWheelEvent {
            delta_x: 2.0,
            delta_y: -12.0,
            delta_mode: WheelDeltaMode::Pixel,
            ctrl_key: false,
            shift_key: false,
            is_mac: true,
            timestamp_ms: 1350.0,
        };
        let out_v = norm.normalize(trackpad_v);
        assert_eq!(out_v.kind, WheelInputKind::SmoothTrackpadScroll);
        assert_eq!(out_v.delta_x, 0.0);
        assert!((out_v.delta_y - 0.12).abs() < 1e-12);

        // 5. Browser Ctrl+wheel trackpad pinch zooms smoothly with zero horizontal pan.
        let pinch_evt = DomWheelEvent {
            delta_x: 5.0,
            delta_y: -10.0,
            delta_mode: WheelDeltaMode::Pixel,
            ctrl_key: true,
            shift_key: false,
            is_mac: true,
            timestamp_ms: 1400.0,
        };
        let out_pinch = norm.normalize(pinch_evt);
        assert_eq!(out_pinch.kind, WheelInputKind::TrackpadPinch);
        assert_eq!(out_pinch.delta_x, 0.0);
        assert!((out_pinch.delta_y - 0.20).abs() < 1e-12);

        // 6. Non-Mac Shift+Wheel swaps vertical wheel into horizontal pan (TV To.processWheel).
        let shift_evt = DomWheelEvent {
            delta_x: 0.0,
            delta_y: 100.0,
            delta_mode: WheelDeltaMode::Pixel,
            ctrl_key: false,
            shift_key: true,
            is_mac: false,
            timestamp_ms: 2000.0,
        };
        let out_shift = norm.normalize(shift_evt);
        assert!((out_shift.delta_x - 1.0).abs() < 1e-12);
        assert_eq!(out_shift.delta_y, 0.0);
    }

    #[test]
    fn interaction_controller_pinch_cancels_pan_and_blur_resets_state() {
        let mut engine = make_engine();
        let mut ctrl = InteractionController::new();
        let chart = engine.viewport.chart_rect();

        // Start single-finger pan via mouse/touch down
        ctrl.on_cursor_moved(chart.x + 250.0, chart.y + 200.0, &mut engine);
        assert!(ctrl.on_mouse_button(true, true, &mut engine));
        assert!(matches!(ctrl.mode(), InteractionMode::Panning { .. }));

        // Second finger joins -> pinch starts and cancels active pan cleanly
        ctrl.on_touch_pointer_down(1, chart.x + 250.0, chart.y + 200.0, &mut engine);
        let started = ctrl.on_touch_pointer_down(2, chart.x + 450.0, chart.y + 200.0, &mut engine);
        assert!(matches!(started, PinchUpdate::Started { .. }));
        assert!(ctrl.is_pinching());
        assert_eq!(ctrl.mode(), InteractionMode::Idle);

        // Blur/page-hide resets pinch + interaction cleanly
        assert!(ctrl.on_blur_or_page_hide(&mut engine));
        assert!(!ctrl.is_pinching());
        assert!(!engine.is_interacting);

        // DOM wheel helper zooms anchored at cursor X
        let bs_before = engine.time_scale.bar_spacing;
        assert!(ctrl.on_dom_wheel(
            DomWheelEvent {
                delta_x: 0.0,
                delta_y: -15.0,
                delta_mode: WheelDeltaMode::Pixel,
                ctrl_key: true,
                shift_key: false,
                is_mac: true,
                timestamp_ms: 100.0,
            },
            &mut engine,
        ));
        assert!(engine.time_scale.bar_spacing > bs_before);
    }
}
