use std::ops::Range;

use crate::core::multi_axis::MultiPriceScaleManager;
use crate::core::price_scale::PriceScale;
use crate::core::session::{ExchangeCalendar, ExtendedSessionSchedule, SessionPhase, TradingSession};
use crate::core::time_scale::TimeScale;
use crate::core::viewport::Viewport;
use crate::indicators::{
    compute_builtin_indicator, BuiltinIndicatorKind, BuiltinIndicatorSpec,
};
use crate::data::aggregated_bars::{
    kagi_lines_with_config, line_break_with_config, point_and_figure_with_box_size, renko,
    renko_high_low, AggregateError, Direction, KagiConfig, KagiSizing, LineBreakConfig, OhlcSample,
    PnfBoxSizing, PnfConfig, PnfSource, PriceSample, RenkoSource,
};
use crate::data::{
    Candle, CandleSeries, CandleStyle, ChartTheme, PriceSource, SeriesStyles, TickUpdate,
    VolumeOverlayState,
};
use crate::drawing::{
    hit_test_drawings, move_drawing_points, ChartBounds2D, DrawingHit, DrawingStore, HitPart,
    ScreenProjector, ScreenPt,
};
use crate::input::CrosshairState;
use crate::overlay::OverlayStore;

/// TradingView v29.4.0 `CustomTimezones` and `Etc/UTC` display timezone identifiers.
/// All valid `chrono_tz::Tz` identifiers (including `"UTC"`) remain accepted by `set_timezone`.
pub const SUPPORTED_DISPLAY_TIMEZONES: &[&str] = &[
    "Africa/Cairo", "Africa/Casablanca", "Africa/Johannesburg", "Africa/Lagos", "Africa/Nairobi", "Africa/Tunis",
    "America/Anchorage", "America/Argentina/Buenos_Aires", "America/Bogota", "America/Caracas", "America/El_Salvador", "America/Juneau", "America/Lima",
    "Etc/UTC",
    "America/Los_Angeles",
    "America/Chicago",
    "America/New_York",
    "America/Toronto",
    "America/Sao_Paulo",
    "America/Mexico_City", "America/Phoenix", "America/Santiago", "America/Vancouver",
    "Asia/Almaty", "Asia/Ashkhabad", "Asia/Bahrain", "Asia/Bangkok", "Asia/Chongqing", "Asia/Colombo", "Asia/Dhaka", "Asia/Ho_Chi_Minh", "Asia/Jakarta", "Asia/Jerusalem", "Asia/Karachi", "Asia/Kathmandu", "Asia/Kuala_Lumpur", "Asia/Kuwait", "Asia/Manila", "Asia/Muscat", "Asia/Nicosia", "Asia/Qatar", "Asia/Riyadh", "Asia/Taipei", "Asia/Tehran", "Asia/Yangon",
    "Atlantic/Azores", "Atlantic/Reykjavik", "Australia/Adelaide", "Australia/Brisbane", "Australia/Perth",
    "Pacific/Chatham", "Pacific/Fakaofo", "Pacific/Honolulu", "Pacific/Norfolk", "US/Mountain",
    "Europe/Amsterdam", "Europe/Athens", "Europe/Belgrade", "Europe/Bratislava", "Europe/Brussels", "Europe/Bucharest", "Europe/Budapest", "Europe/Copenhagen", "Europe/Dublin", "Europe/Helsinki", "Europe/Istanbul", "Europe/Lisbon", "Europe/Luxembourg", "Europe/Madrid", "Europe/Malta", "Europe/Moscow", "Europe/Oslo", "Europe/Prague", "Europe/Riga", "Europe/Rome", "Europe/Stockholm", "Europe/Tallinn", "Europe/Vienna", "Europe/Vilnius", "Europe/Warsaw",
    "Europe/London",
    "Europe/Berlin",
    "Europe/Paris",
    "Europe/Zurich",
    "Asia/Dubai",
    "Asia/Kolkata",
    "Asia/Singapore",
    "Asia/Shanghai",
    "Asia/Hong_Kong",
    "Asia/Seoul",
    "Asia/Tokyo",
    "Australia/Sydney",
    "Pacific/Auckland",
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RenderDirty {
    None,
    LastCandleOnly,
    Full,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
#[repr(u32)]
pub enum ChartType {
    Bars = 0,
    #[default]
    Candles = 1,
    Line = 2,
    Area = 3,
    Renko = 4,
    Kagi = 5,
    PointAndFigure = 6,
    LineBreak = 7,
    HeikenAshi = 8,
    HollowCandles = 9,
    Baseline = 10,
    HiLo = 12,
    Column = 13,
    LineWithMarkers = 14,
    Stepline = 15,
    HLCArea = 16,
    VolCandle = 19,
    HLCBars = 21,
}

impl ChartType {
    pub fn from_id(id: u32) -> Option<Self> {
        match id {
            0 => Some(Self::Bars),
            1 => Some(Self::Candles),
            2 => Some(Self::Line),
            3 => Some(Self::Area),
            4 => Some(Self::Renko),
            5 => Some(Self::Kagi),
            6 => Some(Self::PointAndFigure),
            7 => Some(Self::LineBreak),
            8 => Some(Self::HeikenAshi),
            9 => Some(Self::HollowCandles),
            10 => Some(Self::Baseline),
            12 => Some(Self::HiLo),
            13 => Some(Self::Column),
            14 => Some(Self::LineWithMarkers),
            15 => Some(Self::Stepline),
            16 => Some(Self::HLCArea),
            19 => Some(Self::VolCandle),
            21 => Some(Self::HLCBars),
            _ => None,
        }
    }

    /// Whether display positions retain a one-to-one mapping to source bar times.
    /// Synthetic value transformations such as Heikin-Ashi preserve each source
    /// timestamp; the four indexed chart types construct a separate timeline.
    pub fn uses_source_bar_times(self) -> bool {
        !matches!(self, Self::Renko | Self::Kagi | Self::PointAndFigure | Self::LineBreak)
    }
}

/// Synthetic bars retain the source timestamps and volume. Recurrence begins at the
/// first available source bar, including bars outside the viewport.
pub fn heiken_ashi(candles: &[Candle]) -> Vec<Candle> {
    let mut result: Vec<Candle> = Vec::with_capacity(candles.len());
    for c in candles {
        let close = (c.open + c.high + c.low + c.close) / 4.0;
        let open = result.last().map_or((c.open + c.close) / 2.0, |prev| (prev.open + prev.close) / 2.0);
        result.push(Candle { time: c.time, open, high: c.high.max(open).max(close),
            low: c.low.min(open).min(close), close, volume: c.volume });
    }
    result
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum CrosshairMode {
    #[default]
    Normal,
    Magnet,
}

/// TradingView `paneProperties.gridLinesMode` (`"both" | "vert" | "horz" | "none"`).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum GridLinesMode {
    #[default]
    Both,
    Vert,
    Horz,
    None,
}

impl GridLinesMode {
    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "both" => Some(Self::Both),
            "vert" | "vertical" => Some(Self::Vert),
            "horz" | "horizontal" => Some(Self::Horz),
            "none" | "off" => Some(Self::None),
            _ => None,
        }
    }

    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Both => "both",
            Self::Vert => "vert",
            Self::Horz => "horz",
            Self::None => "none",
        }
    }

    #[inline]
    pub const fn show_horz(self) -> bool {
        matches!(self, Self::Both | Self::Horz)
    }

    #[inline]
    pub const fn show_vert(self) -> bool {
        matches!(self, Self::Both | Self::Vert)
    }
}

/// Single line in TradingView `IWatermarkApi` (`WatermarkLine`).
#[derive(Clone, Debug, PartialEq)]
pub struct WatermarkLine {
    pub text: String,
    pub font_size: f32,
    pub line_height: f32,
    pub vert_offset: f32,
}

/// Chart watermark configuration (`IWatermarkApi` / `WatermarkContentData`).
#[derive(Clone, Debug, PartialEq)]
pub struct WatermarkConfig {
    pub visible: bool,
    pub color: [f32; 4],
    pub lines: Vec<WatermarkLine>,
}

impl Default for WatermarkConfig {
    fn default() -> Self {
        Self {
            visible: false,
            color: [0.584, 0.596, 0.631, 0.14],
            lines: Vec::new(),
        }
    }
}

/// TradingView `mainSeriesProperties` price reference lines configuration.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PriceLinesConfig {
    /// `mainSeriesProperties.showPriceLine` (default `true`).
    pub show_price_line: bool,
    /// `mainSeriesProperties.showPrevClosePriceLine` (default `false`).
    pub show_prev_close_line: bool,
    pub prev_close_price: Option<f64>,
    pub prev_close_color: [f32; 4],
    /// `mainSeriesProperties.highLowAvgPrice.highLowPriceLinesVisible` (default `false`).
    pub show_high_low_lines: bool,
    pub high_low_color: [f32; 4],
    /// `mainSeriesProperties.highLowAvgPrice.averageClosePriceLineVisible` (default `false`).
    pub show_avg_close_line: bool,
    pub avg_close_color: [f32; 4],
    /// `mainSeriesProperties.bidAsk.visible` (default `false`).
    pub show_bid_ask_lines: bool,
    pub bid_price: Option<f64>,
    pub ask_price: Option<f64>,
    pub bid_color: [f32; 4],
    pub ask_color: [f32; 4],
}

impl Default for PriceLinesConfig {
    fn default() -> Self {
        Self {
            show_price_line: true,
            show_prev_close_line: false,
            prev_close_price: None,
            prev_close_color: [0.333, 0.333, 0.333, 1.0], // #555555
            show_high_low_lines: false,
            high_low_color: [0.1608, 0.3843, 1.0, 0.85], // #2962FF
            show_avg_close_line: false,
            avg_close_color: [0.612, 0.153, 0.690, 0.85], // #9C27B0
            show_bid_ask_lines: false,
            bid_price: None,
            ask_price: None,
            bid_color: [0.1608, 0.3843, 1.0, 1.0], // #2962FF
            ask_color: [0.9686, 0.3216, 0.3725, 1.0], // #F7525F
        }
    }
}

/// Session break vertical divider lines configuration.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SessionBreaksConfig {
    pub visible: bool,
    pub color: [f32; 4],
}

impl Default for SessionBreaksConfig {
    fn default() -> Self {
        Self {
            visible: false,
            color: [0.298, 0.486, 0.996, 0.35],
        }
    }
}

/// Extended-hours (pre-market / post-market) background shading config
/// (`sessions.properties.graphics.backgrounds.preMarket` / `postMarket`).
#[derive(Clone, Debug, PartialEq)]
pub struct ExtendedHoursConfig {
    pub visible: bool,
    pub pre_market_visible: bool,
    pub post_market_visible: bool,
    pub pre_market_color: [f32; 4],
    pub post_market_color: [f32; 4],
    pub schedule: Option<ExtendedSessionSchedule>,
}

impl Default for ExtendedHoursConfig {
    fn default() -> Self {
        Self {
            visible: false,
            pre_market_visible: true,
            post_market_visible: true,
            // TradingView default subtle amber (#FF9800 @ 8%) for pre-market
            pre_market_color: [1.0, 0.596, 0.0, 0.08],
            // TradingView default subtle blue (#2962FF @ 8%) for post-market
            post_market_color: [0.161, 0.384, 1.0, 0.08],
            schedule: None,
        }
    }
}

/// Bar close countdown configuration (`mainSeriesProperties.showCountdown`).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct CountdownState {
    pub visible: bool,
    pub text: Option<String>,
}

#[derive(Clone, Copy, Debug)]
pub struct FractionalPriceFormat {
    pub minmov: u64,
    pub pricescale: u64,
    pub minmove2: u64,
    pub increments_per_unit: u64,
}

#[derive(Clone, Debug)]
pub struct ChartEngine {
    pub series: CandleSeries,
    pub chart_type: ChartType,
    pub viewport: Viewport,
    pub time_scale: TimeScale,
    /// IANA display timezone; timestamps and bar positions remain UTC.
    pub timezone: chrono_tz::Tz,
    pub price_scale: PriceScale,
    /// Multi-axis manager supporting up to 8 left/right/overlay price scales per pane.
    pub price_scales: MultiPriceScaleManager,
    /// Optional TradingView trading session specification for session-aware ticks/gaps.
    pub session: Option<TradingSession>,
    /// Selected bar price source for Kagi/LineBreak calculations (default `Close`).
    pub price_source: PriceSource,
    /// Independent TradingView main-series sources by style.
    pub line_price_source: PriceSource,
    pub baseline_price_source: PriceSource,
    pub stepline_price_source: PriceSource,
    pub area_price_source: PriceSource,
    pub column_price_source: PriceSource,
    pub line_with_markers_price_source: PriceSource,
    /// TradingView Baseline waterline position as a percentage of pane height.
    /// 0 is the bottom edge, 100 is the top edge; the default is the midpoint.
    pub baseline_base_level_percentage: f64,
    /// Default main-pane bottom volume histogram overlay configuration.
    pub volume_overlay: VolumeOverlayState,
    /// Resolved decimal display precision; None retains the legacy axis fallback.
    pub symbol_price_precision: Option<usize>,
    pub symbol_fractional_format: Option<FractionalPriceFormat>,
    pub theme: ChartTheme,
    pub candle_style: CandleStyle,
    /// Granular per-chart-type visual preferences (TradingView `SeriesPreferencesMap`).
    pub series_styles: SeriesStyles,
    pub grid_lines_mode: GridLinesMode,
    pub watermark: WatermarkConfig,
    pub price_lines: PriceLinesConfig,
    pub session_breaks: SessionBreaksConfig,
    pub extended_hours: ExtendedHoursConfig,
    pub countdown: CountdownState,
    pub drawings: DrawingStore,
    pub overlays: OverlayStore,
    builtin_indicators: Vec<BuiltinIndicatorSpec>,
    pub crosshair: CrosshairState,
    pub crosshair_mode: CrosshairMode,
    pub is_interacting: bool,
    pub interval_seconds: f64,
    replay_cutoff_time: Option<i64>,
    replay_full_candles: Option<Vec<Candle>>,
    extra_price_range: Option<(f64, f64)>,
    kagi_reversal: f64,
    kagi_atr_length: Option<u32>,
    kagi_candles: Vec<Candle>,
    renko_size: f64,
    renko_atr_length: Option<u32>,
    renko_source: RenkoSource,
    renko_candles: Vec<Candle>,
    line_break_lines: usize,
    line_break_candles: Vec<Candle>,
    point_figure_size: f64,
    point_figure_atr_length: Option<u32>,
    point_figure_source: PnfSource,
    point_figure_reversal: u32,
    point_figure_candles: Vec<Candle>,
    dirty: RenderDirty,
}

impl ChartEngine {
    pub fn new(series: CandleSeries, viewport: Viewport, theme: ChartTheme) -> Self {
        let mut engine = Self {
            series,
            chart_type: ChartType::default(),
            viewport,
            time_scale: TimeScale::new(),
            timezone: chrono_tz::UTC,
            price_scale: PriceScale::new(),
            price_scales: MultiPriceScaleManager::new(),
            session: None,
            price_source: PriceSource::Close,
            line_price_source: PriceSource::Close,
            baseline_price_source: PriceSource::Close,
            stepline_price_source: PriceSource::Close,
            area_price_source: PriceSource::Close,
            column_price_source: PriceSource::Close,
            line_with_markers_price_source: PriceSource::Close,
            baseline_base_level_percentage: 50.0,
            volume_overlay: VolumeOverlayState::default(),
            symbol_price_precision: None,
            symbol_fractional_format: None,
            theme,
            candle_style: CandleStyle::default(),
            series_styles: SeriesStyles::default(),
            grid_lines_mode: GridLinesMode::default(),
            watermark: WatermarkConfig::default(),
            price_lines: PriceLinesConfig::default(),
            session_breaks: SessionBreaksConfig::default(),
            extended_hours: ExtendedHoursConfig::default(),
            countdown: CountdownState::default(),
            drawings: DrawingStore::new(),
            overlays: OverlayStore::new(),
            builtin_indicators: Vec::new(),
            crosshair: CrosshairState::default(),
            crosshair_mode: CrosshairMode::Normal,
            is_interacting: false,
            interval_seconds: 60.0,
            replay_cutoff_time: None,
            replay_full_candles: None,
            extra_price_range: None,
            kagi_reversal: 1.0,
            kagi_atr_length: None,
            kagi_candles: Vec::new(),
            renko_size: 1.0,
            renko_atr_length: None,
            renko_source: RenkoSource::Close,
            renko_candles: Vec::new(),
            line_break_lines: 3,
            line_break_candles: Vec::new(),
            point_figure_size: 1.0,
            point_figure_atr_length: None,
            point_figure_source: PnfSource::Close,
            point_figure_reversal: 3,
            point_figure_candles: Vec::new(),
            dirty: RenderDirty::Full,
        };
        engine.fit_visible_price_scale();
        engine
    }

    pub fn set_timezone(&mut self, name: &str) -> bool {
        match name.parse::<chrono_tz::Tz>() {
            Ok(zone) => { self.timezone = zone; self.dirty = RenderDirty::Full; true }
            Err(_) => false,
        }
    }

    /// Installs a decimal symbol format, clearing the previous format on invalid or unsupported input.
    pub fn set_symbol_price_format(&mut self, minmov: f64, pricescale: f64, decimal: bool) -> bool {
        const MAX_SAFE_INTEGER: f64 = 9_007_199_254_740_991.0;
        let valid_integer = |n: f64| n.is_finite() && n > 0.0 && n <= MAX_SAFE_INTEGER && n.fract() == 0.0;
        let precision = if decimal && valid_integer(minmov) && valid_integer(pricescale) {
            let mut denominator = pricescale as u64;
            let mut twos = 0;
            let mut fives = 0;
            while denominator.is_multiple_of(2) { denominator /= 2; twos += 1; }
            while denominator.is_multiple_of(5) { denominator /= 5; fives += 1; }
            let digits = twos.max(fives);
            if denominator == 1 && digits <= 20 { Some(digits) } else { None }
        } else { None };
        self.symbol_price_precision = precision;
        self.symbol_fractional_format = None;
        self.price_scale.set_decimal_tick(precision.map(|_| (minmov as u64, pricescale as u64)));
        self.mark_full_dirty();
        precision.is_some()
    }

    /// Installs TradingView's dynamic minimum tick rules, clearing fixed formatting first.
    pub fn set_variable_tick_size(&mut self, raw: &str) -> bool {
        let ok = self.price_scale.set_variable_tick_size(raw);
        if ok {
            if !raw.trim().is_empty() { self.symbol_price_precision = None; }
            self.mark_full_dirty();
        }
        ok
    }

    /// Topmost-first hit-test over the engine's pure-Rust `DrawingStore`.
    pub fn hit_test_drawing(&self, x_px: f64, y_px: f64, tolerance_logical: f64) -> Option<DrawingHit> {
        let dpr = (self.viewport.scale_factor as f64).max(1.0);
        hit_test_drawings(&self.drawings, ScreenPt { x: x_px, y: y_px }, self, tolerance_logical, dpr)
    }

    /// Moves a drawing anchor (`Some(idx)`) or entire body (`None`) by `(dx_px, dy_px)` in screen space.
    pub fn move_drawing_by_px(&mut self, id: &str, anchor_index: Option<usize>, dx_px: f64, dy_px: f64) -> bool {
        let Some(existing) = self.drawings.get(id).cloned() else {
            return false;
        };
        let part = anchor_index.map(HitPart::Anchor).unwrap_or(HitPart::Body);
        let Some(next_points) = move_drawing_points(&existing, part, dx_px, dy_px, self) else {
            return false;
        };
        let ok = self.drawings.update_points(id, next_points);
        if ok {
            self.mark_full_dirty();
        }
        ok
    }

    /// Sets TradingView `paneProperties.gridLinesMode` (`"both" | "vert" | "horz" | "none"`).
    pub fn set_grid_lines_mode(&mut self, mode: &str) -> bool {
        let Some(parsed) = GridLinesMode::parse(mode) else {
            return false;
        };
        if self.grid_lines_mode != parsed {
            self.grid_lines_mode = parsed;
            self.mark_full_dirty();
        }
        true
    }

    /// Sets multi-line watermark text, color, and visibility (`IWatermarkApi`).
    pub fn set_watermark(&mut self, visible: bool, color: [f32; 4], lines: Vec<WatermarkLine>) {
        self.watermark = WatermarkConfig { visible, color, lines };
        self.mark_full_dirty();
    }

    pub fn set_watermark_visible(&mut self, visible: bool) {
        if self.watermark.visible != visible {
            self.watermark.visible = visible;
            self.mark_full_dirty();
        }
    }

    pub fn clear_watermark(&mut self) {
        self.watermark.lines.clear();
        self.watermark.visible = false;
        self.mark_full_dirty();
    }

    /// Computes `(visible_high, visible_low, visible_avg_close)` over the currently visible display bars.
    pub fn visible_high_low_avg_close(&self) -> Option<(f64, f64, f64)> {
        let (_, visible) = self.visible_candles();
        if visible.is_empty() {
            return None;
        }
        let mut hi = f64::NEG_INFINITY;
        let mut lo = f64::INFINITY;
        let mut sum_close = 0.0;
        let mut count = 0usize;
        for c in visible {
            if c.high.is_finite() && c.high > hi { hi = c.high; }
            if c.low.is_finite() && c.low < lo { lo = c.low; }
            if c.close.is_finite() {
                sum_close += c.close;
                count += 1;
            }
        }
        if count == 0 || !hi.is_finite() || !lo.is_finite() {
            return None;
        }
        Some((hi, lo, sum_close / count as f64))
    }

    /// Enables or disables TradingView's intraday bar-close countdown (`mainSeriesProperties.showCountdown`).
    pub fn set_show_countdown(&mut self, visible: bool) {
        if self.countdown.visible != visible {
            self.countdown.visible = visible;
            if !visible {
                self.countdown.text = None;
            }
            self.mark_full_dirty();
        }
    }

    /// Computes and updates the bar-close countdown string (`MM:SS` or `HH:MM:SS`) for `now_sec`.
    /// Only applies to intraday intervals (`interval_seconds < 86400`) and non-replay source-time charts.
    pub fn update_countdown_at(&mut self, now_sec: f64) -> Option<&str> {
        if !self.countdown.visible
            || self.replay_cutoff_time.is_some()
            || !self.chart_type.uses_source_bar_times()
            || !now_sec.is_finite()
            || !self.interval_seconds.is_finite()
            || self.interval_seconds <= 0.0
            || self.interval_seconds >= 86_400.0
        {
            self.countdown.text = None;
            return None;
        }
        let last = self.series.candles().last()?;
        let bar_end = (last.time as f64) + self.interval_seconds;
        let rem = (bar_end - now_sec).ceil().max(0.0) as u64;
        let hours = rem / 3600;
        let mins = (rem % 3600) / 60;
        let secs = rem % 60;
        let formatted = if hours > 0 {
            format!("{hours:02}:{mins:02}:{secs:02}")
        } else {
            format!("{mins:02}:{secs:02}")
        };
        if self.countdown.text.as_deref() != Some(formatted.as_str()) {
            self.countdown.text = Some(formatted);
            self.mark_full_dirty();
        }
        self.countdown.text.as_deref()
    }

    /// Native Bar Replay: restricts active bars to `time <= cutoff_sec` while preserving full history.
    /// Pass `None` to exit replay and restore all bars.
    pub fn set_replay_cutoff(&mut self, cutoff_sec: Option<i64>) -> bool {
        match cutoff_sec {
            None => self.exit_replay(),
            Some(cutoff) => {
                if self.replay_full_candles.is_none() {
                    self.replay_full_candles = Some(self.series.candles().to_vec());
                }
                let Some(full) = self.replay_full_candles.as_ref() else {
                    return false;
                };
                let filtered: Vec<Candle> = full.iter().copied().filter(|c| c.time <= cutoff).collect();
                self.replay_cutoff_time = Some(cutoff);
                let ok = self.replace_series(CandleSeries::with_candles(filtered), false);
                if ok {
                    self.countdown.text = None;
                }
                ok
            }
        }
    }

    /// Advances active Bar Replay by one source candle.
    pub fn replay_step_forward(&mut self) -> bool {
        let Some(cutoff) = self.replay_cutoff_time else { return false; };
        let next_time = self
            .replay_full_candles
            .as_ref()
            .and_then(|full| full.iter().find(|c| c.time > cutoff).map(|c| c.time));
        match next_time {
            Some(t) => self.set_replay_cutoff(Some(t)),
            None => false,
        }
    }

    /// Steps active Bar Replay backward by one source candle.
    pub fn replay_step_backward(&mut self) -> bool {
        let Some(cutoff) = self.replay_cutoff_time else { return false; };
        let prev_time = self
            .replay_full_candles
            .as_ref()
            .and_then(|full| full.iter().rev().find(|c| c.time < cutoff).map(|c| c.time));
        match prev_time {
            Some(t) => self.set_replay_cutoff(Some(t)),
            None => false,
        }
    }

    /// Exits Bar Replay and restores the full underlying candle series.
    pub fn exit_replay(&mut self) -> bool {
        let Some(full) = self.replay_full_candles.take() else {
            self.replay_cutoff_time = None;
            return false;
        };
        self.replay_cutoff_time = None;
        self.replace_series(CandleSeries::with_candles(full), false)
    }

    pub fn replay_cutoff_time(&self) -> Option<i64> {
        self.replay_cutoff_time
    }

    /// Scrolls the time scale back to the latest bar using TradingView's default right offset.
    pub fn scroll_to_realtime(&mut self) {
        let width = self.viewport.chart_media_width();
        self.time_scale.right_offset = self.time_scale.target_default_right_offset(width);
        self.fit_visible_price_scale();
        self.mark_full_dirty();
    }

    /// Centers the viewport on the target Unix timestamp (`time_sec`).
    pub fn scroll_to_time(&mut self, time_sec: f64) -> bool {
        if !time_sec.is_finite() {
            return false;
        }
        let candles = self.display_candles();
        if candles.is_empty() {
            return false;
        }
        let target = time_sec.round() as i64;
        let idx = match candles.binary_search_by_key(&target, |c| c.time) {
            Ok(i) => i,
            Err(i) => i.min(candles.len() - 1),
        };
        let width = self.viewport.chart_media_width();
        let visible_bars = (width / self.time_scale.bar_spacing.max(1e-6)).max(1.0);
        let right_index = (idx as f64) + visible_bars * 0.5;
        let right_offset = right_index - (candles.len() as f64 - 1.0);
        let changed = self.time_scale.set_right_offset(right_offset);
        self.fit_visible_price_scale();
        self.mark_full_dirty();
        changed || true
    }

    /// Fits all display candles into the current chart viewport width.
    pub fn fit_content(&mut self) -> bool {
        let len = self.display_len();
        if len == 0 {
            return false;
        }
        let width = self.viewport.chart_media_width();
        if !width.is_finite() || width <= 0.0 {
            return false;
        }
        let spacing = (width / (len as f64 + 2.0)).clamp(
            self.time_scale.min_bar_spacing,
            self.time_scale.max_bar_spacing,
        );
        self.time_scale.bar_spacing = spacing;
        self.time_scale.right_offset = 1.0;
        self.fit_visible_price_scale();
        self.mark_full_dirty();
        true
    }

    /// Sets `TimeScaleOptions.min_bar_spacing` (`> 0`).
    pub fn set_min_bar_spacing(&mut self, min_spacing: f64) -> bool {
        if !min_spacing.is_finite() || min_spacing <= 0.0 || min_spacing > self.time_scale.max_bar_spacing {
            return false;
        }
        self.time_scale.min_bar_spacing = min_spacing;
        if self.time_scale.bar_spacing < min_spacing {
            self.time_scale.bar_spacing = min_spacing;
            self.fit_visible_price_scale();
            self.mark_full_dirty();
        }
        true
    }

    pub fn min_bar_spacing(&self) -> f64 {
        self.time_scale.min_bar_spacing
    }

    /// Toggles visibility of the left price scale in `MultiPriceScaleManager`.
    pub fn set_left_price_scale_visible(&mut self, visible: bool) {
        use crate::core::multi_axis::{AxisSide, DEFAULT_LEFT_AXIS_ID};
        if !self.price_scales.slots().iter().any(|s| s.id == DEFAULT_LEFT_AXIS_ID) {
            let _ = self.price_scales.add_axis(DEFAULT_LEFT_AXIS_ID, AxisSide::Left);
        }
        if let Some(slot) = self.price_scales.slots_mut().iter_mut().find(|s| s.id == DEFAULT_LEFT_AXIS_ID) {
            slot.auto_hide_when_empty = !visible;
            slot.force_hidden = !visible;
            slot.visible = visible;
        }
        self.mark_full_dirty();
    }

    pub fn is_left_price_scale_visible(&self) -> bool {
        use crate::core::multi_axis::DEFAULT_LEFT_AXIS_ID;
        self.price_scales
            .slots()
            .iter()
            .find(|s| s.id == DEFAULT_LEFT_AXIS_ID)
            .map(|s| s.visible)
            .unwrap_or(false)
    }

    /// Exports display bars as TradingView-compatible CSV (`time,open,high,low,close,volume`).
    pub fn export_bars_csv(&self, visible_only: bool) -> String {
        let slice = if visible_only {
            self.visible_candles().1
        } else {
            self.display_candles()
        };
        let mut out = String::with_capacity(slice.len() * 48 + 32);
        out.push_str("time,open,high,low,close,volume\n");
        for c in slice {
            use std::fmt::Write as _;
            let _ = write!(out, "{},{},{},{},{},", c.time, c.open, c.high, c.low, c.close);
            if c.volume.is_finite() {
                let _ = writeln!(out, "{}", c.volume);
            } else {
                out.push('\n');
            }
        }
        out
    }

    /// Sets TradingView `paneProperties.topMargin` and `paneProperties.bottomMargin` (percentages in `0..=45`).
    pub fn set_price_scale_margins(&mut self, top_pct: f64, bottom_pct: f64) -> bool {
        if !top_pct.is_finite() || !bottom_pct.is_finite() || top_pct < 0.0 || bottom_pct < 0.0 || top_pct + bottom_pct > 90.0 {
            return false;
        }
        self.price_scale.top_margin = (top_pct / 100.0).clamp(0.0, 0.45);
        self.price_scale.bottom_margin = (bottom_pct / 100.0).clamp(0.0, 0.45);
        self.fit_visible_price_scale();
        self.mark_full_dirty();
        true
    }

    /// Applies a TradingView v29.4.0 `applyOverrides` key-value pair directly inside `ChartEngine`.
    pub fn apply_override(&mut self, key: &str, value: &str) -> bool {
        let parse_bool = |v: &str| match v.trim().to_ascii_lowercase().as_str() {
            "true" | "1" => Some(true),
            "false" | "0" => Some(false),
            _ => None,
        };
        match key.trim() {
            "paneProperties.gridLinesMode" => self.set_grid_lines_mode(value),
            "paneProperties.topMargin" => {
                let Ok(pct) = value.trim().parse::<f64>() else { return false; };
                if !pct.is_finite() || !(0.0..=45.0).contains(&pct) { return false; }
                self.price_scale.top_margin = pct / 100.0;
                self.fit_visible_price_scale();
                self.mark_full_dirty();
                true
            }
            "paneProperties.bottomMargin" => {
                let Ok(pct) = value.trim().parse::<f64>() else { return false; };
                if !pct.is_finite() || !(0.0..=45.0).contains(&pct) { return false; }
                self.price_scale.bottom_margin = pct / 100.0;
                self.fit_visible_price_scale();
                self.mark_full_dirty();
                true
            }
            "paneProperties.background" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.theme.background = c;
                self.mark_full_dirty();
                true
            }
            "paneProperties.vertGridProperties.color" | "paneProperties.horzGridProperties.color" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.theme.grid = c;
                self.mark_full_dirty();
                true
            }
            "paneProperties.crossHairProperties.color" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.theme.crosshair = c;
                self.theme.crosshair_line = c;
                self.mark_full_dirty();
                true
            }
            "scalesProperties.textColor" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.theme.text_muted = c;
                self.mark_full_dirty();
                true
            }
            "scalesProperties.lineColor" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.theme.border = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.showCountdown" => {
                let Some(b) = parse_bool(value) else { return false; };
                self.set_show_countdown(b);
                true
            }
            "mainSeriesProperties.showPriceLine" => {
                let Some(b) = parse_bool(value) else { return false; };
                self.price_lines.show_price_line = b;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.showPrevClosePriceLine" => {
                let Some(b) = parse_bool(value) else { return false; };
                self.price_lines.show_prev_close_line = b;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.prevClosePriceLineColor" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.price_lines.prev_close_color = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.highLowAvgPrice.highLowPriceLinesVisible" => {
                let Some(b) = parse_bool(value) else { return false; };
                self.price_lines.show_high_low_lines = b;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.highLowAvgPrice.averageClosePriceLineVisible" => {
                let Some(b) = parse_bool(value) else { return false; };
                self.price_lines.show_avg_close_line = b;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.bidAsk.visible" => {
                let Some(b) = parse_bool(value) else { return false; };
                self.price_lines.show_bid_ask_lines = b;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.bidAsk.bidLineColor" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.price_lines.bid_color = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.bidAsk.askLineColor" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.price_lines.ask_color = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.style" => {
                let Ok(id) = value.trim().parse::<u32>() else { return false; };
                self.set_chart_type(id)
            }
            // ---- Granular per-chart-type style overrides (SeriesPreferencesMap) ----
            "mainSeriesProperties.areaStyle.color1" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.series_styles.area.top_color = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.areaStyle.color2" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.series_styles.area.bottom_color = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.areaStyle.linecolor" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.series_styles.area.line_color = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.areaStyle.linewidth" => {
                let Ok(w) = value.trim().parse::<f32>() else { return false; };
                if !w.is_finite() || w <= 0.0 { return false; }
                self.series_styles.area.line_width = w;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.baselineStyle.topFillColor1" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.series_styles.baseline.top_fill_color1 = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.baselineStyle.topFillColor2" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.series_styles.baseline.top_fill_color2 = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.baselineStyle.bottomFillColor1" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.series_styles.baseline.bottom_fill_color1 = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.baselineStyle.bottomFillColor2" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.series_styles.baseline.bottom_fill_color2 = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.baselineStyle.topLineColor" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.series_styles.baseline.top_line_color = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.baselineStyle.bottomLineColor" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.series_styles.baseline.bottom_line_color = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.baselineStyle.baselineColor" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.series_styles.baseline.baseline_color = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.baselineStyle.baseLevelPercentage" => {
                let Ok(pct) = value.trim().parse::<f64>() else { return false; };
                self.set_baseline_base_level_percentage(pct)
            }
            "mainSeriesProperties.barStyle.upColor" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.series_styles.bar.up_color = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.barStyle.downColor" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.series_styles.bar.down_color = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.barStyle.thinBars" => {
                let Some(b) = parse_bool(value) else { return false; };
                self.series_styles.bar.thin_bars = b;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.barStyle.dontDrawOpen" => {
                let Some(b) = parse_bool(value) else { return false; };
                self.series_styles.bar.dont_draw_open = b;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.barStyle.barColorsOnPrevClose" => {
                let Some(b) = parse_bool(value) else { return false; };
                self.series_styles.bar.bar_colors_on_prev_close = b;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.lineStyle.color" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.series_styles.line.color = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.lineStyle.linewidth" => {
                let Ok(w) = value.trim().parse::<f32>() else { return false; };
                if !w.is_finite() || w <= 0.0 { return false; }
                self.series_styles.line.line_width = w;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.kagiStyle.upColor" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.series_styles.kagi.up_color = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.kagiStyle.downColor" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.series_styles.kagi.down_color = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.pnfStyle.upColor" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.series_styles.pnf.up_color = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.pnfStyle.downColor" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.series_styles.pnf.down_color = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.hollowCandleStyle.upColor" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                let s = self.series_styles.hollow_candle.get_or_insert(self.candle_style);
                s.up_body = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.hollowCandleStyle.downColor" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                let s = self.series_styles.hollow_candle.get_or_insert(self.candle_style);
                s.down_body = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.hollowCandleStyle.borderUpColor" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                let s = self.series_styles.hollow_candle.get_or_insert(self.candle_style);
                s.up_border = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.hollowCandleStyle.borderDownColor" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                let s = self.series_styles.hollow_candle.get_or_insert(self.candle_style);
                s.down_border = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.haStyle.upColor" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.series_styles.heiken_ashi.up_body = c;
                self.series_styles.heiken_ashi.up_border = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.haStyle.downColor" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.series_styles.heiken_ashi.down_body = c;
                self.series_styles.heiken_ashi.down_border = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.hlcAreaStyle.highLineColor" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.series_styles.hlc_area.high_line_color = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.hlcAreaStyle.lowLineColor" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.series_styles.hlc_area.low_line_color = c;
                self.mark_full_dirty();
                true
            }
            "mainSeriesProperties.hlcAreaStyle.closeLineColor" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.series_styles.hlc_area.close_line_color = c;
                self.mark_full_dirty();
                true
            }
            "sessions.properties.graphics.backgrounds.preMarket.visible" => {
                let Some(b) = parse_bool(value) else { return false; };
                self.extended_hours.pre_market_visible = b;
                self.extended_hours.visible = self.extended_hours.pre_market_visible || self.extended_hours.post_market_visible;
                self.mark_full_dirty();
                true
            }
            "sessions.properties.graphics.backgrounds.postMarket.visible" => {
                let Some(b) = parse_bool(value) else { return false; };
                self.extended_hours.post_market_visible = b;
                self.extended_hours.visible = self.extended_hours.pre_market_visible || self.extended_hours.post_market_visible;
                self.mark_full_dirty();
                true
            }
            "sessions.properties.graphics.backgrounds.preMarket.color" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.extended_hours.pre_market_color = c;
                self.mark_full_dirty();
                true
            }
            "sessions.properties.graphics.backgrounds.postMarket.color" => {
                let Some(c) = crate::drawing::parse_hex_color(value) else { return false; };
                self.extended_hours.post_market_color = c;
                self.mark_full_dirty();
                true
            }
            _ => false,
        }
    }

    // ---- Native Built-in Technical Indicator Engine ----

    /// Adds or updates a built-in technical indicator (`sma`, `ema`, `wma`, `rma`, `vwma`, `vwap`,
    /// `bb`, `kc`, `dc`, `supertrend`, `psar`, `ichimoku`, `rsi`, `macd`, `stoch`, `atr`, `cci`,
    /// `willr`, `obv`, `mom`, `roc`, `mfi`, `adx`) and renders it directly via `OverlayStore::study_panes`.
    pub fn add_builtin_indicator(&mut self, id: &str, kind_name: &str, params: &[f64]) -> bool {
        if id.trim().is_empty() {
            return false;
        }
        let Some(kind) = BuiltinIndicatorKind::from_id(kind_name) else {
            return false;
        };
        let spec = BuiltinIndicatorSpec {
            id: id.to_owned(),
            kind,
            params: params.to_vec(),
        };
        if let Some(existing) = self.builtin_indicators.iter_mut().find(|s| s.id == id) {
            *existing = spec.clone();
        } else {
            self.builtin_indicators.push(spec.clone());
        }
        let pane = compute_builtin_indicator(&spec.id, spec.kind, self.display_candles(), &spec.params);
        self.overlays.upsert_study_pane(pane);
        self.mark_full_dirty();
        true
    }

    /// Removes a built-in technical indicator by ID.
    pub fn remove_builtin_indicator(&mut self, id: &str) -> bool {
        let before = self.builtin_indicators.len();
        self.builtin_indicators.retain(|s| s.id != id);
        let removed_overlay = self.overlays.remove_study_pane(id);
        if self.builtin_indicators.len() != before || removed_overlay {
            self.mark_full_dirty();
            true
        } else {
            false
        }
    }

    /// Recomputes all active built-in technical indicators against the current `display_candles()`.
    pub fn recompute_builtin_indicators(&mut self) {
        if self.builtin_indicators.is_empty() {
            return;
        }
        let candles = self.display_candles().to_vec();
        for spec in &self.builtin_indicators {
            let pane = compute_builtin_indicator(&spec.id, spec.kind, &candles, &spec.params);
            self.overlays.upsert_study_pane(pane);
        }
    }

    /// Lists all active built-in indicator specifications.
    pub fn builtin_indicators(&self) -> &[BuiltinIndicatorSpec] {
        &self.builtin_indicators
    }

    // ---- Exchange Holiday Calendars & Extended-Hours Background Tinting ----

    /// Installs a built-in exchange calendar (`US`/`NYSE`/`NASDAQ`, `HKEX`, `CN`/`SSE`/`SZSE`,
    /// `LSE`, `TSE`, `CME`, `CRYPTO`) with multi-year market holidays and pre/post-market windows.
    pub fn set_exchange_calendar(&mut self, exchange_name: &str) -> bool {
        let Some(cal) = ExchangeCalendar::parse(exchange_name) else {
            return false;
        };
        let schedule = ExtendedSessionSchedule::for_exchange(cal);
        self.session = Some(schedule.regular.clone());
        self.extended_hours.schedule = Some(schedule);
        self.mark_full_dirty();
        true
    }

    /// Enables or disables TradingView-style pre-market / post-market background tinting.
    pub fn set_extended_hours_shading(
        &mut self,
        visible: bool,
        pre_market_color: Option<[f32; 4]>,
        post_market_color: Option<[f32; 4]>,
    ) {
        self.extended_hours.visible = visible;
        if let Some(c) = pre_market_color {
            self.extended_hours.pre_market_color = c;
        }
        if let Some(c) = post_market_color {
            self.extended_hours.post_market_color = c;
        }
        self.mark_full_dirty();
    }

    /// Classifies a UTC Unix timestamp (seconds) using the installed exchange extended-hours schedule.
    pub fn classify_bar_session_phase(&self, unix_sec: i64) -> SessionPhase {
        match &self.extended_hours.schedule {
            Some(sched) => sched.classify_timestamp(unix_sec),
            None => SessionPhase::Regular,
        }
    }

    /// Returns TradingView price scale mode code: 0 linear, 1 log, 2 percentage, 3 indexed to 100.
    pub fn price_scale_mode_code(&self) -> u8 {
        use crate::core::price_scale::{PriceScaleMode, RelativeScaleMode};
        match self.price_scale.relative_mode {
            Some(RelativeScaleMode::Percentage) => 2,
            Some(RelativeScaleMode::IndexedTo100) => 3,
            None => match self.price_scale.mode {
                PriceScaleMode::Linear => 0,
                PriceScaleMode::Logarithmic => 1,
            },
        }
    }

    /// Resolves TradingView's 4 right-click context zones (`price-axis`, `time-axis`, `drawing`, `pane`)
    /// along with the clicked price/time, hit drawing metadata, and current price-scale flags.
    pub fn hit_test_context_menu(&self, x_px: f64, y_px: f64, tolerance_logical: f64) -> ContextMenuHit {
        let chart = self.viewport.chart_rect();
        let price_axis = self.viewport.price_axis_rect();
        let time_axis = self.viewport.time_axis_rect();
        let xf = x_px as f32;
        let yf = y_px as f32;

        let mut zone = ContextMenuZone::Pane;
        let mut drawing_id: Option<String> = None;
        let mut drawing_locked = false;
        let mut drawing_hidden = false;

        if price_axis.contains(xf, yf) || xf >= chart.right() {
            zone = ContextMenuZone::PriceAxis;
        } else if time_axis.contains(xf, yf) || yf >= chart.bottom() {
            zone = ContextMenuZone::TimeAxis;
        } else if let Some(hit) = self.hit_test_drawing(x_px, y_px, tolerance_logical) {
            if let Some(d) = self.drawings.get(&hit.id) {
                zone = ContextMenuZone::Drawing;
                drawing_id = Some(d.id.clone());
                drawing_locked = d.locked;
                drawing_hidden = d.hidden;
            }
        }

        let raw_price = self.y_to_price(y_px);
        let raw_time = self.x_to_time(x_px);
        ContextMenuHit {
            zone,
            price: raw_price.is_finite().then_some(raw_price),
            time_sec: raw_time.is_finite().then_some(raw_time),
            drawing_id,
            drawing_locked,
            drawing_hidden,
            price_scale_mode: self.price_scale_mode_code(),
            inverted_scale: self.price_scale.inverted,
            auto_scale: self.price_scale.auto_scale,
            lock_price_to_bar_ratio: self.is_price_to_bar_ratio_locked(),
        }
    }

    /// Executes a TradingView context-menu action directly inside `ChartEngine`.
    /// Returns `true` when the action was recognized and applied in Rust.
    pub fn execute_context_action(&mut self, action: &str, drawing_id: Option<&str>) -> bool {
        match action {
            "price-scale-regular" => self.set_price_scale_mode(0),
            "price-scale-log" => self.set_price_scale_mode(1),
            "price-scale-percentage" => self.set_price_scale_mode(2),
            "price-scale-indexed-100" => self.set_price_scale_mode(3),
            "invert-scale" => {
                self.price_scale.inverted = !self.price_scale.inverted;
                self.fit_visible_price_scale();
                self.mark_full_dirty();
                true
            }
            "auto-scale" => {
                self.price_scale.auto_scale = !self.price_scale.auto_scale;
                self.fit_visible_price_scale();
                self.mark_full_dirty();
                true
            }
            "lock-price-to-bar-ratio" => {
                let next = !self.is_price_to_bar_ratio_locked();
                self.set_price_to_bar_ratio_locked(next)
            }
            "reset-price-scale" => {
                self.price_scale.inverted = false;
                self.price_scale.auto_scale = true;
                self.fit_visible_price_scale();
                self.mark_full_dirty();
                true
            }
            "remove-all-drawings" => {
                let ok = self.drawings.clear();
                if ok {
                    self.mark_full_dirty();
                }
                true
            }
            "drawing-bring-to-front" => {
                let Some(id) = drawing_id else { return false; };
                let ok = self.drawings.bring_to_front(id);
                if ok {
                    self.mark_full_dirty();
                }
                ok
            }
            "drawing-send-to-back" => {
                let Some(id) = drawing_id else { return false; };
                let ok = self.drawings.send_to_back(id);
                if ok {
                    self.mark_full_dirty();
                }
                ok
            }
            "drawing-toggle-lock" => {
                let Some(id) = drawing_id else { return false; };
                let Some(locked) = self.drawings.get(id).map(|d| !d.locked) else { return false; };
                let ok = self.drawings.set_locked(id, locked);
                if ok {
                    self.mark_full_dirty();
                }
                ok
            }
            "drawing-hide" => {
                let Some(id) = drawing_id else { return false; };
                let Some(hidden) = self.drawings.get(id).map(|d| !d.hidden) else { return false; };
                let ok = self.drawings.set_hidden(id, hidden);
                if ok {
                    self.mark_full_dirty();
                }
                ok
            }
            "drawing-delete" => {
                let Some(id) = drawing_id else { return false; };
                let ok = self.drawings.remove(id);
                if ok {
                    self.mark_full_dirty();
                }
                ok
            }
            _ => false,
        }
    }
}

/// TradingView v29.4.0 right-click context menu zones.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ContextMenuZone {
    Pane,
    PriceAxis,
    TimeAxis,
    Drawing,
}

impl ContextMenuZone {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Pane => "pane",
            Self::PriceAxis => "price-axis",
            Self::TimeAxis => "time-axis",
            Self::Drawing => "drawing",
        }
    }

    pub fn from_str(s: &str) -> Option<Self> {
        match s {
            "pane" => Some(Self::Pane),
            "price-axis" => Some(Self::PriceAxis),
            "time-axis" => Some(Self::TimeAxis),
            "drawing" => Some(Self::Drawing),
            _ => None,
        }
    }

    pub const fn aria_label(self, is_zh: bool) -> &'static str {
        if is_zh {
            match self {
                Self::Pane => "图表窗格菜单",
                Self::PriceAxis => "价格坐标菜单",
                Self::TimeAxis => "时间坐标菜单",
                Self::Drawing => "绘图对象菜单",
            }
        } else {
            match self {
                Self::Pane => "Chart pane menu",
                Self::PriceAxis => "Price scale menu",
                Self::TimeAxis => "Time scale menu",
                Self::Drawing => "Drawing object menu",
            }
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ContextMenuItemKind {
    Action,
    Checkbox,
    Separator,
}

impl ContextMenuItemKind {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Action => "action",
            Self::Checkbox => "checkbox",
            Self::Separator => "separator",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ContextMenuItemSpec {
    pub id: String,
    pub kind: ContextMenuItemKind,
    pub label: Option<String>,
    pub action: Option<String>,
    pub checked: bool,
    pub disabled: bool,
    pub shortcut: Option<String>,
    pub danger: bool,
}

#[derive(Clone, Debug, Default)]
pub struct ContextMenuStateInput {
    pub formatted_price: Option<String>,
    pub has_price: bool,
    pub magnet_mode: u8, // 0 = off, 1 = weak, 2 = strong
    pub can_paste_drawings: bool,
    pub has_drawings: bool,
    pub has_indicators: bool,
    pub timezone: Option<String>,
    pub drawing_locked: bool,
    pub drawing_hidden: bool,
}

impl ContextMenuItemSpec {
    fn action(id: &str, label: impl Into<String>, action: &str, shortcut: Option<&str>, disabled: bool, danger: bool) -> Self {
        Self {
            id: id.to_string(),
            kind: ContextMenuItemKind::Action,
            label: Some(label.into()),
            action: Some(action.to_string()),
            checked: false,
            disabled,
            shortcut: shortcut.map(str::to_string),
            danger,
        }
    }

    fn checkbox(id: &str, label: impl Into<String>, action: &str, checked: bool, shortcut: Option<&str>) -> Self {
        Self {
            id: id.to_string(),
            kind: ContextMenuItemKind::Checkbox,
            label: Some(label.into()),
            action: Some(action.to_string()),
            checked,
            disabled: false,
            shortcut: shortcut.map(str::to_string),
            danger: false,
        }
    }

    fn separator(id: &str) -> Self {
        Self {
            id: id.to_string(),
            kind: ContextMenuItemKind::Separator,
            label: None,
            action: None,
            checked: false,
            disabled: false,
            shortcut: None,
            danger: false,
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct SubPaneLegendAnchor {
    pub pane_id: String,
    pub script_id: String,
    pub x: f32,
    pub y: f32,
    pub max_width: f32,
}

impl ChartEngine {
    /// Computes logical-pixel `(x, y, max_width)` legend anchors for each visible sub-pane
    /// directly inside `ChartEngine`, aligned to `viewport.chart_rect()`.
    pub fn compute_sub_pane_legend_anchors(
        &self,
        pane_ids: &[String],
        script_ids: &[String],
        ys: &[f32],
        heights: &[f32],
        collapsed: &[bool],
    ) -> Vec<SubPaneLegendAnchor> {
        let dpr = crate::core::pixel_ratio(self.viewport.scale_factor).max(1.0);
        let chart = self.viewport.chart_rect();
        let chart_x = chart.x / dpr;
        let chart_w = chart.width / dpr;
        let count = pane_ids
            .len()
            .min(script_ids.len())
            .min(ys.len())
            .min(heights.len())
            .min(collapsed.len());
        let mut out = Vec::with_capacity(count);
        for i in 0..count {
            if collapsed[i] || heights[i] <= 0.0 || script_ids[i].is_empty() {
                continue;
            }
            out.push(SubPaneLegendAnchor {
                pane_id: pane_ids[i].clone(),
                script_id: script_ids[i].clone(),
                x: chart_x + 8.0,
                y: ys[i] + 4.0,
                max_width: (chart_w - 44.0).max(120.0),
            });
        }
        out
    }

    /// Builds localized TradingView v29.4.0 context menu items for the given hit zone directly in Rust.
    pub fn build_context_menu_items(
        &self,
        zone: ContextMenuZone,
        locale: &str,
        input: &ContextMenuStateInput,
    ) -> Vec<ContextMenuItemSpec> {
        let is_zh = locale.eq_ignore_ascii_case("zh") || locale.to_ascii_lowercase().starts_with("zh-");
        match zone {
            ContextMenuZone::Pane => {
                let price_str = input.formatted_price.as_deref().filter(|s| !s.is_empty());
                let alert_label = match (price_str, is_zh) {
                    (Some(p), true) => format!("在 {p} 添加警报"),
                    (Some(p), false) => format!("Add Alert at {p}"),
                    (None, true) => "在此价格添加警报".to_string(),
                    (None, false) => "Add Alert at Price".to_string(),
                };
                let copy_label = match (price_str, is_zh) {
                    (Some(p), true) => format!("复制价格 ({p})"),
                    (Some(p), false) => format!("Copy Price ({p})"),
                    (None, true) => "复制价格".to_string(),
                    (None, false) => "Copy Price".to_string(),
                };
                let magnet_label = match (input.magnet_mode, is_zh) {
                    (1, true) => "磁铁模式：弱磁",
                    (2, true) => "磁铁模式：强磁",
                    (_, true) => "磁铁模式：关闭",
                    (1, false) => "Magnet Mode: Weak",
                    (2, false) => "Magnet Mode: Strong",
                    (_, false) => "Magnet Mode: Off",
                };
                vec![
                    ContextMenuItemSpec::action("reset-chart-view", if is_zh { "重置图表视图" } else { "Reset Chart View" }, "reset-chart-view", Some("Alt+R"), false, false),
                    ContextMenuItemSpec::action("add-alert-at-price", alert_label, "add-alert-at-price", Some("Alt+A"), false, false),
                    ContextMenuItemSpec::separator("sep-pane-1"),
                    ContextMenuItemSpec::action("copy-price", copy_label, "copy-price", None, !input.has_price, false),
                    ContextMenuItemSpec::checkbox("toggle-magnet", magnet_label, "toggle-magnet", input.magnet_mode != 0, None),
                    ContextMenuItemSpec::separator("sep-pane-2"),
                    ContextMenuItemSpec::action("paste-drawings", if is_zh { "粘贴" } else { "Paste" }, "paste-drawings", Some("Ctrl+V"), !input.can_paste_drawings, false),
                    ContextMenuItemSpec::action("remove-all-drawings", if is_zh { "删除所有绘图" } else { "Remove All Drawings" }, "remove-all-drawings", None, !input.has_drawings, true),
                    ContextMenuItemSpec::action("remove-all-indicators", if is_zh { "删除所有指标" } else { "Remove All Indicators" }, "remove-all-indicators", None, !input.has_indicators, true),
                    ContextMenuItemSpec::separator("sep-pane-3"),
                    ContextMenuItemSpec::action("open-settings", if is_zh { "设置…" } else { "Settings..." }, "open-settings", None, false, false),
                ]
            }
            ContextMenuZone::PriceAxis => {
                let mode = self.price_scale_mode_code();
                vec![
                    ContextMenuItemSpec::checkbox("price-scale-regular", if is_zh { "常规坐标" } else { "Regular" }, "price-scale-regular", mode == 0, None),
                    ContextMenuItemSpec::checkbox("price-scale-log", if is_zh { "对数坐标" } else { "Logarithmic" }, "price-scale-log", mode == 1, Some("Alt+L")),
                    ContextMenuItemSpec::checkbox("price-scale-percentage", if is_zh { "百分比坐标" } else { "Percentage" }, "price-scale-percentage", mode == 2, Some("Alt+P")),
                    ContextMenuItemSpec::checkbox("price-scale-indexed-100", if is_zh { "基准 100" } else { "Indexed to 100" }, "price-scale-indexed-100", mode == 3, None),
                    ContextMenuItemSpec::separator("sep-price-1"),
                    ContextMenuItemSpec::checkbox("invert-scale", if is_zh { "翻转坐标" } else { "Invert Scale" }, "invert-scale", self.price_scale.inverted, Some("Alt+I")),
                    ContextMenuItemSpec::checkbox("auto-scale", if is_zh { "自动（适应屏幕数据）" } else { "Auto (Fits Data to Screen)" }, "auto-scale", self.price_scale.auto_scale, None),
                    ContextMenuItemSpec::checkbox("lock-price-to-bar-ratio", if is_zh { "锁定价格与 K 线比例" } else { "Lock Price to Bar Ratio" }, "lock-price-to-bar-ratio", self.is_price_to_bar_ratio_locked(), None),
                    ContextMenuItemSpec::separator("sep-price-2"),
                    ContextMenuItemSpec::action("reset-price-scale", if is_zh { "重置价格坐标" } else { "Reset Price Scale" }, "reset-price-scale", Some("Alt+R"), false, false),
                ]
            }
            ContextMenuZone::TimeAxis => {
                let tz_label = match (input.timezone.as_deref().filter(|s| !s.is_empty()), is_zh) {
                    (Some(tz), true) => format!("时区 ({tz})"),
                    (Some(tz), false) => format!("Timezone ({tz})"),
                    (None, true) => "时区…".to_string(),
                    (None, false) => "Timezone...".to_string(),
                };
                vec![
                    ContextMenuItemSpec::action("reset-time-scale", if is_zh { "重置时间坐标" } else { "Reset Time Scale" }, "reset-time-scale", None, false, false),
                    ContextMenuItemSpec::action("go-to-date", if is_zh { "跳转到日期…" } else { "Go to Date..." }, "go-to-date", Some("Alt+G"), false, false),
                    ContextMenuItemSpec::separator("sep-time-1"),
                    ContextMenuItemSpec::action("open-timezone-selector", tz_label, "open-timezone-selector", None, false, false),
                ]
            }
            ContextMenuZone::Drawing => {
                let locked = input.drawing_locked;
                let hidden = input.drawing_hidden;
                vec![
                    ContextMenuItemSpec::action("drawing-settings", if is_zh { "设置…" } else { "Settings..." }, "drawing-settings", None, false, false),
                    ContextMenuItemSpec::action("drawing-clone", if is_zh { "克隆" } else { "Clone" }, "drawing-clone", Some("Ctrl+D"), false, false),
                    ContextMenuItemSpec::separator("sep-drawing-1"),
                    ContextMenuItemSpec::action("drawing-bring-to-front", if is_zh { "置于顶层" } else { "Bring to Front" }, "drawing-bring-to-front", None, false, false),
                    ContextMenuItemSpec::action("drawing-send-to-back", if is_zh { "置于底层" } else { "Send to Back" }, "drawing-send-to-back", None, false, false),
                    ContextMenuItemSpec::separator("sep-drawing-2"),
                    ContextMenuItemSpec::checkbox("drawing-toggle-lock", if locked { if is_zh { "解锁" } else { "Unlock" } } else { if is_zh { "锁定" } else { "Lock" } }, "drawing-toggle-lock", locked, None),
                    ContextMenuItemSpec::checkbox("drawing-hide", if hidden { if is_zh { "显示" } else { "Show" } } else { if is_zh { "隐藏" } else { "Hide" } }, "drawing-hide", hidden, None),
                    ContextMenuItemSpec::separator("sep-drawing-3"),
                    ContextMenuItemSpec::action("drawing-delete", if is_zh { "删除" } else { "Delete" }, "drawing-delete", Some("Del"), locked, true),
                ]
            }
        }
    }
}

/// Result of right-click hit-testing inside `ChartEngine`.
#[derive(Clone, Debug, PartialEq)]
pub struct ContextMenuHit {
    pub zone: ContextMenuZone,
    pub price: Option<f64>,
    pub time_sec: Option<f64>,
    pub drawing_id: Option<String>,
    pub drawing_locked: bool,
    pub drawing_hidden: bool,
    pub price_scale_mode: u8,
    pub inverted_scale: bool,
    pub auto_scale: bool,
    pub lock_price_to_bar_ratio: bool,
}

impl ScreenProjector for ChartEngine {
    fn time_to_x(&self, time_sec: f64) -> Option<f64> {
        let v = self.time_to_x(time_sec);
        v.is_finite().then_some(v)
    }
    fn price_to_y(&self, price: f64) -> Option<f64> {
        let v = self.price_to_y(price);
        v.is_finite().then_some(v)
    }
    fn x_to_time(&self, x: f64) -> Option<f64> {
        let v = self.x_to_time(x);
        v.is_finite().then_some(v)
    }
    fn y_to_price(&self, y: f64) -> Option<f64> {
        let v = self.y_to_price(y);
        v.is_finite().then_some(v)
    }
    fn bounds(&self) -> ChartBounds2D {
        let r = self.viewport.chart_rect();
        ChartBounds2D {
            x: r.x as f64,
            y: r.y as f64,
            width: r.width as f64,
            height: r.height as f64,
        }
    }
}

impl ChartEngine {

    /// Installs a TradingView fractional format; invalid input clears the current format.
    pub fn set_symbol_fractional_format(&mut self, minmov: f64, pricescale: f64, minmove2: f64) -> bool {
        const MAX_SAFE: f64 = 9_007_199_254_740_991.0;
        let integer = |n: f64| n.is_finite() && (0.0..=MAX_SAFE).contains(&n) && n.fract() == 0.0;
        let format = if integer(minmov) && minmov > 0.0 && integer(pricescale) && pricescale > 1.0 && integer(minmove2) {
            let (m, s, sub) = (minmov as u64, pricescale as u64, minmove2 as u64);
            if s.is_power_of_two() && s % m == 0 && (s / m).is_power_of_two()
                && (sub == 0 || ([2, 4, 8].contains(&sub) && (s / m) % sub == 0 && s / sub > 1)) {
                Some(FractionalPriceFormat { minmov: m, pricescale: s, minmove2: sub, increments_per_unit: s / m })
            } else { None }
        } else { None };
        self.symbol_price_precision = None;
        self.symbol_fractional_format = format;
        self.price_scale.set_decimal_tick(format.map(|f| (f.minmov, f.pricescale)));
        self.mark_full_dirty();
        format.is_some()
    }

    pub fn set_chart_type(&mut self, id: u32) -> bool {
        let Some(chart_type) = ChartType::from_id(id) else {
            return false;
        };
        if self.chart_type != chart_type {
            if chart_type == ChartType::Renko {
                let Ok(bricks) = Self::build_renko(&self.series, self.renko_size, self.renko_atr_length, self.renko_source) else { return false; };
                self.renko_candles = bricks;
            }
            if chart_type == ChartType::Kagi {
                let Ok(lines) = Self::build_kagi(&self.series, self.kagi_reversal, self.kagi_atr_length, self.price_source) else { return false; };
                self.kagi_candles = lines;
            }
            if chart_type == ChartType::LineBreak {
                let Ok(lines) = Self::build_line_break(&self.series, self.line_break_lines, self.price_source) else { return false; };
                self.line_break_candles = lines;
            }
            if chart_type == ChartType::PointAndFigure {
                let Ok(columns) = Self::build_point_figure(&self.series, self.point_figure_size, self.point_figure_atr_length, self.point_figure_source, self.point_figure_reversal) else { return false; };
                self.point_figure_candles = columns;
            }
            self.chart_type = chart_type;
            self.fit_visible_price_scale();
            self.mark_full_dirty();
        }
        true
    }

    fn build_renko(
        series: &CandleSeries,
        fixed_size: f64,
        atr_length: Option<u32>,
        source: RenkoSource,
    ) -> Result<Vec<Candle>, AggregateError> {
        // Local approximation: compute Wilder ATR on source OHLC and rebuild all
        // bricks with its latest value. TradingView's server-side study is opaque.
        let size = if let Some(length) = atr_length {
            match crate::data::aggregated_bars::latest_atr(
                series.candles().iter().map(|c| (c.high, c.low, c.close)),
                length as usize,
            )? {
                Some(value) if value > 0.0 => value,
                _ => return Ok(Vec::new()),
            }
        } else {
            fixed_size
        };
        let lines = match source {
            RenkoSource::Close => {
                let samples: Vec<_> = series
                    .candles()
                    .iter()
                    .map(|c| PriceSample {
                        time: c.time,
                        price: c.close,
                    })
                    .collect();
                renko(&samples, size)?
            }
            RenkoSource::HighLow => {
                let samples: Vec<_> = series
                    .candles()
                    .iter()
                    .map(|c| OhlcSample {
                        time: c.time,
                        open: c.open,
                        high: c.high,
                        low: c.low,
                        close: c.close,
                    })
                    .collect();
                renko_high_low(&samples, size)?
            }
        };
        Ok(lines
            .into_iter()
            .map(|b| Candle {
                time: b.time,
                open: b.open,
                close: b.close,
                high: b.open.max(b.close),
                low: b.open.min(b.close),
                volume: 0.0,
            })
            .collect())
    }

    fn ohlc_samples(series: &CandleSeries) -> Vec<OhlcSample> {
        series
            .candles()
            .iter()
            .map(|c| OhlcSample {
                time: c.time,
                open: c.open,
                high: c.high,
                low: c.low,
                close: c.close,
            })
            .collect()
    }

    fn build_kagi(
        series: &CandleSeries,
        reversal: f64,
        atr_length: Option<u32>,
        source: PriceSource,
    ) -> Result<Vec<Candle>, AggregateError> {
        let samples = Self::ohlc_samples(series);
        let sizing = match atr_length {
            Some(period) => KagiSizing::Atr(period as usize),
            None => KagiSizing::Fixed(reversal),
        };
        let config = KagiConfig { source, sizing };
        Ok(kagi_lines_with_config(&samples, config)?
            .into_iter()
            .map(|b| Candle {
                time: b.time,
                open: b.open,
                close: b.close,
                high: b.open.max(b.close),
                low: b.open.min(b.close),
                volume: 0.0,
            })
            .collect())
    }

    /// Fixed absolute reversal for Kagi; failed rebuilds leave state unchanged.
    pub fn set_kagi_reversal(&mut self, reversal: f64) -> bool {
        if !reversal.is_finite() || reversal <= 0.0 { return false; }
        let lines = if self.chart_type == ChartType::Kagi {
            match Self::build_kagi(&self.series, reversal, self.kagi_atr_length, self.price_source) { Ok(v) => Some(v), Err(_) => return false }
        } else { None };
        self.kagi_reversal = reversal;
        if let Some(lines) = lines { self.kagi_candles = lines; self.fit_visible_price_scale(); self.mark_full_dirty(); }
        true
    }
    pub fn kagi_reversal(&self) -> f64 { self.kagi_reversal }

    /// None selects fixed Kagi reversal; Some selects a positive Wilder ATR period.
    pub fn set_kagi_atr_length(&mut self, length: Option<u32>) -> bool {
        if length == Some(0) { return false; }
        let lines = if self.chart_type == ChartType::Kagi {
            match Self::build_kagi(&self.series, self.kagi_reversal, length, self.price_source) { Ok(v) => Some(v), Err(_) => return false }
        } else { None };
        self.kagi_atr_length = length;
        if let Some(lines) = lines { self.kagi_candles = lines; self.fit_visible_price_scale(); self.mark_full_dirty(); }
        true
    }
    pub fn kagi_atr_length(&self) -> Option<u32> { self.kagi_atr_length }

    fn build_line_break(
        series: &CandleSeries,
        count: usize,
        source: PriceSource,
    ) -> Result<Vec<Candle>, AggregateError> {
        let samples = Self::ohlc_samples(series);
        Ok(line_break_with_config(&samples, LineBreakConfig::new(count, source))?
            .into_iter()
            .map(|b| Candle {
                time: b.time,
                open: b.open,
                close: b.close,
                high: b.open.max(b.close),
                low: b.open.min(b.close),
                volume: 0.0,
            })
            .collect())
    }

    /// Sets the positive reversal window. Failed rebuilds leave all state unchanged.
    pub fn set_line_break_lines(&mut self, count: u32) -> bool {
        if count == 0 { return false; }
        let lines = if self.chart_type == ChartType::LineBreak {
            match Self::build_line_break(&self.series, count as usize, self.price_source) { Ok(v) => Some(v), Err(_) => return false }
        } else { None };
        self.line_break_lines = count as usize;
        if let Some(lines) = lines { self.line_break_candles = lines; self.fit_visible_price_scale(); self.mark_full_dirty(); }
        true
    }
    pub fn line_break_lines(&self) -> u32 { self.line_break_lines as u32 }

    fn build_point_figure(
        series: &CandleSeries,
        fixed_size: f64,
        atr_length: Option<u32>,
        source: PnfSource,
        reversal: u32,
    ) -> Result<Vec<Candle>, AggregateError> {
        let samples = Self::ohlc_samples(series);
        let sizing = match atr_length {
            Some(period) => PnfBoxSizing::Atr(period as usize),
            None => PnfBoxSizing::Fixed(fixed_size),
        };
        let config = PnfConfig {
            source,
            sizing,
            reversal_boxes: reversal as usize,
        };
        let (resolved_size, columns) = point_and_figure_with_box_size(&samples, config)?;
        let Some(size) = resolved_size else {
            return Ok(Vec::new());
        };
        columns
            .into_iter()
            .map(|b| {
                let sign = if b.direction == Direction::Up { 1.0 } else { -1.0 };
                let open = b.first - sign * size;
                let close = b.last;
                let high = b.first.max(b.last) + size * 0.5;
                let low = b.first.min(b.last) - size * 0.5;
                if !open.is_finite() || !close.is_finite() || !high.is_finite() || !low.is_finite() || open == close || high <= low {
                    return Err(AggregateError::InvalidParameter);
                }
                Ok(Candle { time: b.time, open, close, high, low, volume: 0.0 })
            })
            .collect()
    }

    /// Set both fixed box size and positive reversal count atomically.
    pub fn set_point_figure_parameters(&mut self, size: f64, reversal: u32) -> bool {
        if !size.is_finite() || size <= 0.0 || reversal == 0 { return false; }
        let columns = if self.chart_type == ChartType::PointAndFigure {
            match Self::build_point_figure(&self.series, size, self.point_figure_atr_length, self.point_figure_source, reversal) { Ok(v) => Some(v), Err(_) => return false }
        } else { None };
        self.point_figure_size = size;
        self.point_figure_reversal = reversal;
        if let Some(columns) = columns { self.point_figure_candles = columns; self.fit_visible_price_scale(); self.mark_full_dirty(); }
        true
    }
    pub fn point_figure_box_size(&self) -> f64 { self.point_figure_size }
    pub fn point_figure_reversal(&self) -> u32 { self.point_figure_reversal }

    /// None selects fixed P&F box size; Some selects a positive Wilder ATR period.
    pub fn set_point_figure_atr_length(&mut self, length: Option<u32>) -> bool {
        if length == Some(0) { return false; }
        let columns = if self.chart_type == ChartType::PointAndFigure {
            match Self::build_point_figure(&self.series, self.point_figure_size, length, self.point_figure_source, self.point_figure_reversal) { Ok(v) => Some(v), Err(_) => return false }
        } else { None };
        self.point_figure_atr_length = length;
        if let Some(columns) = columns { self.point_figure_candles = columns; self.fit_visible_price_scale(); self.mark_full_dirty(); }
        true
    }
    pub fn point_figure_atr_length(&self) -> Option<u32> { self.point_figure_atr_length }

    /// Selects Close vs High/Low source mode for Point & Figure charts.
    pub fn set_point_figure_source(&mut self, source: PnfSource) -> bool {
        let columns = if self.chart_type == ChartType::PointAndFigure {
            match Self::build_point_figure(&self.series, self.point_figure_size, self.point_figure_atr_length, source, self.point_figure_reversal) { Ok(v) => Some(v), Err(_) => return false }
        } else { None };
        self.point_figure_source = source;
        if let Some(columns) = columns { self.point_figure_candles = columns; self.fit_visible_price_scale(); self.mark_full_dirty(); }
        true
    }
    pub fn point_figure_source(&self) -> PnfSource { self.point_figure_source }

    /// Sets the active bar price source (rebuilding Kagi/LineBreak atomically if active).
    pub fn set_price_source(&mut self, source: PriceSource) -> bool {
        match self.chart_type {
            ChartType::Kagi => {
                let Ok(lines) = Self::build_kagi(&self.series, self.kagi_reversal, self.kagi_atr_length, source) else { return false; };
                self.kagi_candles = lines;
            }
            ChartType::LineBreak => {
                let Ok(lines) = Self::build_line_break(&self.series, self.line_break_lines, source) else { return false; };
                self.line_break_candles = lines;
            }
            _ => {}
        }
        match self.chart_type {
            ChartType::Line => self.line_price_source = source,
            ChartType::Baseline => self.baseline_price_source = source,
            ChartType::Stepline => self.stepline_price_source = source,
            ChartType::Area => self.area_price_source = source,
            ChartType::Column => self.column_price_source = source,
            ChartType::LineWithMarkers => self.line_with_markers_price_source = source,
            _ => self.price_source = source,
        }
        self.fit_visible_price_scale();
        self.mark_full_dirty();
        true
    }
    pub fn price_source(&self) -> PriceSource {
        match self.chart_type {
            ChartType::Line => self.line_price_source,
            ChartType::Baseline => self.baseline_price_source,
            ChartType::Stepline => self.stepline_price_source,
            ChartType::Area => self.area_price_source,
            ChartType::Column => self.column_price_source,
            ChartType::LineWithMarkers => self.line_with_markers_price_source,
            _ => self.price_source,
        }
    }

    /// Sets the TradingView Baseline waterline position in the inclusive 0..=100 range.
    pub fn set_baseline_base_level_percentage(&mut self, percentage: f64) -> bool {
        if !percentage.is_finite() || !(0.0..=100.0).contains(&percentage) {
            return false;
        }
        if (self.baseline_base_level_percentage - percentage).abs() > f64::EPSILON {
            self.baseline_base_level_percentage = percentage;
            self.mark_full_dirty();
        }
        true
    }

    pub fn baseline_base_level_percentage(&self) -> f64 {
        self.baseline_base_level_percentage
    }

    /// The plotted value for source-based line styles.
    pub fn plotted_price(&self, candle: &Candle) -> f64 {
        if matches!(self.chart_type, ChartType::Line | ChartType::Baseline | ChartType::Stepline | ChartType::Area | ChartType::Column | ChartType::LineWithMarkers) {
            candle.source_price(self.price_source())
        } else { candle.close }
    }

    /// Toggles the main-pane bottom volume histogram overlay.
    pub fn set_volume_visible(&mut self, visible: bool) {
        if self.volume_overlay.visible != visible {
            self.volume_overlay.visible = visible;
            self.mark_full_dirty();
        }
    }
    pub fn is_volume_visible(&self) -> bool { self.volume_overlay.visible }

    /// Sets the volume overlay height fraction in `(0.0, 1.0]`.
    pub fn set_volume_height_ratio(&mut self, ratio: f32) -> bool {
        if !self.volume_overlay.set_height_ratio(ratio) {
            return false;
        }
        self.mark_full_dirty();
        true
    }

    /// Locks or unlocks TradingView Price-to-Bar Ratio on the main price scale.
    pub fn set_price_to_bar_ratio_locked(&mut self, locked: bool) -> bool {
        let pane_h = self.viewport.chart_rect().height as f64;
        let ok = self
            .price_scale
            .set_price_to_bar_ratio_locked(locked, self.time_scale.bar_spacing, pane_h);
        if ok {
            self.mark_full_dirty();
        }
        ok
    }
    pub fn is_price_to_bar_ratio_locked(&self) -> bool {
        self.price_scale.is_price_to_bar_ratio_locked()
    }

    /// Returns the locked Price-to-Bar ratio, or computes the current live ratio when unlocked.
    pub fn get_price_to_bar_ratio(&self) -> Option<f64> {
        self.price_scale.get_price_to_bar_ratio().or_else(|| {
            self.price_scale.compute_price_to_bar_ratio(
                self.time_scale.bar_spacing,
                self.viewport.chart_rect().height as f64,
            )
        })
    }

    /// Explicitly sets a Price-to-Bar ratio (or clears it with `None`) and applies it immediately.
    pub fn set_price_to_bar_ratio(&mut self, ratio: Option<f64>) -> bool {
        let ok = match ratio {
            Some(r) => {
                let pane_h = self.viewport.chart_rect().height as f64;
                if self.price_scale.apply_price_to_bar_ratio(r, self.time_scale.bar_spacing, pane_h) {
                    true
                } else {
                    self.price_scale.set_price_to_bar_ratio(Some(r))
                }
            }
            None => self.price_scale.set_price_to_bar_ratio(None),
        };
        if ok {
            self.mark_full_dirty();
        }
        ok
    }

    /// Parses and installs a TradingView session spec (empty string clears the session).
    pub fn set_session(&mut self, spec: &str) -> bool {
        let trimmed = spec.trim();
        if trimmed.is_empty() {
            self.session = None;
            self.mark_full_dirty();
            return true;
        }
        match TradingSession::parse_with_timezone(trimmed, self.timezone.name()) {
            Ok(session) => {
                self.session = Some(session);
                self.mark_full_dirty();
                true
            }
            Err(_) => false,
        }
    }
    pub fn session(&self) -> Option<&TradingSession> { self.session.as_ref() }

    fn indexed_display(&self) -> bool { !self.chart_type.uses_source_bar_times() }
    fn build_active_display(&self, series: &CandleSeries) -> Result<Vec<Candle>, AggregateError> {
        match self.chart_type {
            ChartType::PointAndFigure => Self::build_point_figure(series, self.point_figure_size, self.point_figure_atr_length, self.point_figure_source, self.point_figure_reversal),
            ChartType::Renko => Self::build_renko(series, self.renko_size, self.renko_atr_length, self.renko_source),
            ChartType::Kagi => Self::build_kagi(series, self.kagi_reversal, self.kagi_atr_length, self.price_source),
            ChartType::LineBreak => Self::build_line_break(series, self.line_break_lines, self.price_source),
            _ => unreachable!(),
        }
    }
    fn set_active_display(&mut self, bars: Vec<Candle>) {
        match self.chart_type {
            ChartType::PointAndFigure => self.point_figure_candles = bars,
            ChartType::Renko => self.renko_candles = bars,
            ChartType::Kagi => self.kagi_candles = bars,
            ChartType::LineBreak => self.line_break_candles = bars,
            _ => unreachable!(),
        }
    }

    /// Fixed absolute brick size. Invalid or excessive output leaves state unchanged.
    pub fn set_renko_brick_size(&mut self, size: f64) -> bool {
        if !size.is_finite() || size <= 0.0 { return false; }
        let bricks = if self.chart_type == ChartType::Renko {
            match Self::build_renko(&self.series, size, self.renko_atr_length, self.renko_source) { Ok(b) => Some(b), Err(_) => return false }
        } else { None };
        self.renko_size = size;
        if let Some(bricks) = bricks { self.renko_candles = bricks; self.fit_visible_price_scale(); self.mark_full_dirty(); }
        true
    }
    pub fn renko_brick_size(&self) -> f64 { self.renko_size }

    /// None selects fixed size; Some selects a positive Wilder ATR period.
    /// Rebuild failure leaves both configuration and display unchanged.
    pub fn set_renko_atr_length(&mut self, length: Option<u32>) -> bool {
        if length == Some(0) { return false; }
        let bricks = if self.chart_type == ChartType::Renko {
            match Self::build_renko(&self.series, self.renko_size, length, self.renko_source) { Ok(b) => Some(b), Err(_) => return false }
        } else { None };
        self.renko_atr_length = length;
        if let Some(bricks) = bricks { self.renko_candles = bricks; self.fit_visible_price_scale(); self.mark_full_dirty(); }
        true
    }
    pub fn renko_atr_length(&self) -> Option<u32> { self.renko_atr_length }

    /// Selects Close vs High/Low Renko brick calculation; defaults to `RenkoSource::Close`.
    /// Rebuild failure leaves both configuration and display unchanged.
    pub fn set_renko_source(&mut self, source: RenkoSource) -> bool {
        let bricks = if self.chart_type == ChartType::Renko {
            match Self::build_renko(&self.series, self.renko_size, self.renko_atr_length, source) {
                Ok(b) => Some(b),
                Err(_) => return false,
            }
        } else {
            None
        };
        self.renko_source = source;
        if let Some(bricks) = bricks {
            self.renko_candles = bricks;
            self.fit_visible_price_scale();
            self.mark_full_dirty();
        }
        true
    }
    pub fn renko_source(&self) -> RenkoSource { self.renko_source }


    /// Replaces or appends the last source candle, rebuilding active synthetic bars atomically.
    pub fn update_source_candle(&mut self, candle: Candle) -> TickUpdate {
        if !self.indexed_display() {
            let update = self.series.update_last_candle(candle);
            if update == TickUpdate::Ignored { return update; }
            if update == TickUpdate::AppendedNew && self.time_scale.right_offset < 0.0 { self.time_scale.right_offset -= 1.0; }
            if update == TickUpdate::UpdatedLast && self.price_scale.relative_mode.is_none() && !matches!(self.chart_type, ChartType::HeikenAshi | ChartType::VolCandle) &&
                candle.high <= self.price_scale.max && candle.low >= self.price_scale.min {
                self.mark_last_candle_dirty();
            } else {
                self.fit_visible_price_scale();
                self.mark_full_dirty();
            }
            return update;
        }
        let mut series = self.series.clone();
        let update = series.update_last_candle(candle);
        if update == TickUpdate::Ignored { return update; }
        let old_len = self.display_len();
        let Ok(bars) = self.build_active_display(&series) else { return TickUpdate::Ignored; };
        self.set_active_display(bars);
        self.series = series;
        if self.time_scale.right_offset < 0.0 {
            self.time_scale.right_offset -= self.display_len() as f64 - old_len as f64;
        }
        self.fit_visible_price_scale();
        self.mark_full_dirty();
        update
    }

    /// Select an axis mode only when a visible reference is available and no comparison bounds exist.
    pub fn set_price_scale_mode(&mut self, mode: u8) -> bool {
        use crate::core::price_scale::{PriceScaleMode, RelativeScaleMode};
        let mut next = self.price_scale;
        match mode {
            0 => { next.mode = PriceScaleMode::Linear; next.relative_mode = None; }
            1 => {
                if next.min <= 0.0 {
                    if !next.auto_scale { return false; }
                    next.min = 1.0; next.max = 100.0;
                }
                next.mode = PriceScaleMode::Logarithmic; next.relative_mode = None;
            }
            2 | 3 => {
                if self.extra_price_range.is_some() { return false; }
                let (range, candles) = self.visible_candles();
                let available = if self.chart_type == ChartType::HeikenAshi {
                    let synthetic = heiken_ashi(self.display_candles());
                    next.set_relative_base_from_candles(&synthetic[range])
                } else if self.chart_type == ChartType::Line {
                    candles.iter().map(|c| self.plotted_price(c)).find(|v| v.is_finite() && *v != 0.0).is_some_and(|v| next.set_relative_base(v))
                } else { next.set_relative_base_from_candles(candles) };
                if !available { return false; }
                next.mode = PriceScaleMode::Linear;
                next.relative_mode = Some(if mode == 2 { RelativeScaleMode::Percentage } else { RelativeScaleMode::IndexedTo100 });
            }
            _ => return false,
        }
        self.price_scale = next;
        self.fit_visible_price_scale();
        self.mark_full_dirty();
        true
    }

    /// Supply the visible bounds of comparison series. Manual scaling is unchanged.
    pub fn set_extra_price_range(&mut self, min: f64, max: f64) -> bool {
        if self.price_scale.relative_mode.is_some() || !min.is_finite() || !max.is_finite() || min > max { return false; }
        if self.extra_price_range != Some((min, max)) {
            self.extra_price_range = Some((min, max));
            self.fit_visible_price_scale();
            self.mark_full_dirty();
        }
        true
    }

    pub fn clear_extra_price_range(&mut self) {
        if self.extra_price_range.take().is_some() {
            self.fit_visible_price_scale();
            self.mark_full_dirty();
        }
    }

    #[inline]
    pub fn toggle_crosshair_mode(&mut self) -> CrosshairMode {
        self.crosshair_mode = match self.crosshair_mode {
            CrosshairMode::Normal => CrosshairMode::Magnet,
            CrosshairMode::Magnet => CrosshairMode::Normal,
        };
        self.crosshair_mode
    }

    #[inline]
    pub fn mark_full_dirty(&mut self) {
        self.dirty = RenderDirty::Full;
    }

    #[inline]
    pub fn mark_last_candle_dirty(&mut self) {
        if self.dirty == RenderDirty::None {
            self.dirty = RenderDirty::LastCandleOnly;
        }
    }

    /// Bars indexed by the horizontal display scale. Kept separate from source
    /// access so synthetic series can later supply a different timeline.
    pub fn display_candles(&self) -> &[Candle] {
        match self.chart_type { ChartType::PointAndFigure => &self.point_figure_candles, ChartType::Renko => &self.renko_candles, ChartType::Kagi => &self.kagi_candles, ChartType::LineBreak => &self.line_break_candles, _ => self.series.candles() }
    }

    pub fn display_len(&self) -> usize { self.display_candles().len() }

    #[inline]
    pub fn take_render_dirty(&mut self) -> RenderDirty {
        std::mem::replace(&mut self.dirty, RenderDirty::None)
    }

    /// Merges a live trade tick into the series and sets the minimal dirty flag.
    /// When the tick updates the last candle in-place and stays within `[price_scale.min, price_scale.max]`,
    /// only `RenderDirty::LastCandleOnly` is set (enabling a 32-byte partial GPU buffer upload).
    pub fn push_live_tick(
        &mut self,
        time: i64,
        price: f64,
        volume: f64,
        interval_secs: i64,
    ) -> TickUpdate {
        if self.indexed_display() {
            let mut series = self.series.clone();
            let update = series.push_tick(time, price, volume, interval_secs);
            if update == TickUpdate::Ignored { return update; }
            let Ok(bars) = self.build_active_display(&series) else { return TickUpdate::Ignored; };
            let old_len = self.display_len();
            self.series = series;
            self.set_active_display(bars);
            if self.time_scale.right_offset < 0.0 { self.time_scale.right_offset -= self.display_len() as f64 - old_len as f64; }
            self.fit_visible_price_scale();
            self.mark_full_dirty();
            return update;
        }
        let update = self.series.push_tick(time, price, volume, interval_secs);
        if update == TickUpdate::Ignored {
            return update;
        }
        if update == TickUpdate::AppendedNew && self.time_scale.right_offset < 0.0 {
            self.time_scale.right_offset -= 1.0;
        }
        let within_price_bounds = price >= self.price_scale.min && price <= self.price_scale.max;

        if update == TickUpdate::UpdatedLast && within_price_bounds && self.price_scale.relative_mode.is_none() && !matches!(self.chart_type, ChartType::HeikenAshi | ChartType::VolCandle) {
            self.mark_last_candle_dirty();
        } else {
            self.fit_visible_price_scale();
            self.mark_full_dirty();
        }

        update
    }

    /// Returns the visible index range and the corresponding candle slice for the current viewport.
    pub fn visible_candles(&self) -> (Range<usize>, &[Candle]) {
        let candles = self.display_candles();
        let pane_width = self.viewport.chart_media_width();
        let range = self
            .time_scale
            .visible_index_range(candles.len(), pane_width);
        let slice = &candles[range.clone()];
        (range, slice)
    }

    /// Auto-fits the price scale to the currently visible candles when `price_scale.auto_scale` is enabled.
    pub fn fit_visible_price_scale(&mut self) {
        let candles = self.display_candles();
        let pane_width = self.viewport.chart_media_width();
        let range = self
            .time_scale
            .visible_index_range(candles.len(), pane_width);
        let mut scale = self.price_scale;
        if scale.relative_mode.is_some() {
            let visible = &candles[range.clone()];
            let found = if self.chart_type == ChartType::HeikenAshi {
                let synthetic = heiken_ashi(candles);
                scale.set_relative_base_from_candles(&synthetic[range.clone()])
            } else if matches!(self.chart_type, ChartType::Line | ChartType::Baseline | ChartType::Stepline | ChartType::Area | ChartType::Column | ChartType::LineWithMarkers) {
                visible.iter().map(|c| self.plotted_price(c)).find(|v| v.is_finite() && *v != 0.0).is_some_and(|v| scale.set_relative_base(v))
            } else {
                scale.set_relative_base_from_candles(visible)
            };
            // An empty viewport keeps the last reference; nonempty invalid data must
            // never be displayed against an unrelated previous reference.
            if !found && !visible.is_empty() { scale.clear_relative_base(); }
        }
        if !scale.auto_scale {
            if scale.is_price_to_bar_ratio_locked() {
                scale.apply_ratio_lock(
                    self.time_scale.bar_spacing,
                    self.viewport.chart_rect().height as f64,
                );
            }
            self.price_scale = scale;
            return;
        }
        if self.chart_type == ChartType::HeikenAshi {
            let synthetic = heiken_ashi(candles);
            scale.auto_fit_candles_with_extra(&synthetic[range], self.extra_price_range);
        } else if self.chart_type == ChartType::VolCandle {
            let valid: Vec<Candle> = candles[range].iter().copied().filter(|c| c.volume.is_finite() && c.volume > 0.0).collect();
            scale.auto_fit_candles_with_extra(&valid, self.extra_price_range);
        } else if matches!(self.chart_type, ChartType::Column | ChartType::Line | ChartType::Baseline | ChartType::Stepline | ChartType::Area | ChartType::LineWithMarkers) {
            let points: Vec<Candle> = candles[range].iter().map(|c| { let value = self.plotted_price(c); Candle { low: value, high: value, open: value, close: value, ..*c } }).collect();
            scale.auto_fit_candles_with_extra(&points, self.extra_price_range);
        } else {
            scale.auto_fit_candles_with_extra(&candles[range], self.extra_price_range);
        }
        self.price_scale = scale;
    }

    pub fn visible_data_times(&self) -> Option<(f64, f64)> {
        let range = self
            .time_scale
            .visible_data_range(self.display_len(), self.viewport.chart_media_width());
        if range.is_empty() {
            return None;
        }
        let bars = self.display_candles();
        Some((
            bars[range.start].time as f64,
            bars[range.end - 1].time as f64,
        ))
    }

    /// Changes the horizontal range in timestamp space, including fractional bars and whitespace.
    pub fn set_visible_range(&mut self, from: f64, to: f64) -> bool {
        let width = self.viewport.chart_media_width();
        if !from.is_finite()
            || !to.is_finite()
            || from >= to
            || self.display_len() == 0
            || width <= 0.0
        {
            return false;
        }
        let from_index = self.time_to_index(from);
        let to_index = self.time_to_index(to);
        if to_index <= from_index {
            return false;
        }
        self.time_scale
            .set_bar_spacing(width / (to_index - from_index), width);
        self.time_scale.right_offset = to_index - (self.display_len() - 1) as f64 - 0.5;
        self.fit_visible_price_scale();
        self.mark_full_dirty();
        true
    }

    pub fn replace_series(&mut self, series: CandleSeries, preserve_view: bool) -> bool {
        let chart = self.viewport.chart_rect();
        let anchor_time = self.x_to_time(chart.x as f64 + chart.width as f64);
        if self.indexed_display() {
            let Ok(bars) = self.build_active_display(&series) else { return false; };
            self.set_active_display(bars);
        }
        self.series = series;
        if preserve_view && anchor_time.is_finite() && self.display_len() != 0 {
            let anchor_index = self.time_to_index(anchor_time);
            self.time_scale.right_offset = anchor_index - (self.display_len() - 1) as f64 - 0.5;
        } else if !preserve_view {
            self.viewport.reset_price_axis_width();
            self.time_scale.reset();
            self.price_scale.auto_scale = true;
        }
        self.fit_visible_price_scale();
        self.mark_full_dirty();
        true
    }

    /// Maps a Unix timestamp (seconds) to a physical screen X pixel coordinate inside the chart,
    /// using binary search with linear interpolation inside the series and interval extrapolation
    /// past either edge. Returns `f64::NAN` if the series is empty or `time_sec` is non-finite.
    /// In Renko, an exact event time selects the last brick at that timestamp. The inverse
    /// may return the same timestamp for several distinct brick positions.
    fn time_to_index(&self, time_sec: f64) -> f64 {
        if !time_sec.is_finite() {
            return f64::NAN;
        }
        let candles = self.display_candles();
        let len = candles.len();
        if len == 0 {
            return f64::NAN;
        }

        // Exact duplicated times resolve to the final display brick of that event.
        let upper = candles.partition_point(|c| (c.time as f64) <= time_sec);
        if upper > 0 && candles[upper - 1].time as f64 == time_sec { return (upper - 1) as f64; }
        if len == 1 {
            (time_sec - candles[0].time as f64) / self.interval_seconds
        } else if time_sec <= candles[0].time as f64 {
            let step = (candles[1].time - candles[0].time).max(1) as f64;
            (time_sec - candles[0].time as f64) / step
        } else if time_sec >= candles[len - 1].time as f64 {
            let step = (candles[len - 1].time - candles[len - 2].time).max(1) as f64;
            (len - 1) as f64 + (time_sec - candles[len - 1].time as f64) / step
        } else {
            let pos = candles.partition_point(|c| (c.time as f64) < time_sec);
            if pos < len && (candles[pos].time as f64 - time_sec).abs() < 1e-9 {
                pos as f64
            } else {
                let i0 = pos.saturating_sub(1);
                let i1 = (i0 + 1).min(len - 1);
                let t0 = candles[i0].time as f64;
                let t1 = candles[i1].time as f64;
                let frac = if t1 > t0 {
                    (time_sec - t0) / (t1 - t0)
                } else {
                    0.0
                };
                i0 as f64 + frac
            }
        }
    }

    pub fn time_to_x(&self, time_sec: f64) -> f64 {
        let idx_f = self.time_to_index(time_sec);
        if !idx_f.is_finite() {
            return f64::NAN;
        }
        let len = self.display_len();
        let chart = self.viewport.chart_rect();
        let pr = self.viewport.pixel_ratio_f64();
        let pane_w_media = self.viewport.chart_media_width();
        let x_media = self.time_scale.index_f64_to_x(idx_f, len, pane_w_media);
        chart.x as f64 + x_media * pr
    }

    /// Maps a physical screen X pixel coordinate to a Unix timestamp in seconds, interpolating
    /// between bars and extrapolating smoothly past either series edge. Returns `f64::NAN` if empty.
    pub fn x_to_time(&self, x_px: f64) -> f64 {
        if !x_px.is_finite() {
            return f64::NAN;
        }
        let candles = self.display_candles();
        let len = candles.len();
        if len == 0 {
            return f64::NAN;
        }

        let chart = self.viewport.chart_rect();
        let pr = self.viewport.pixel_ratio_f64();
        let pane_w_media = self.viewport.chart_media_width();
        let x_media = (x_px - chart.x as f64) / pr;
        let idx_f = self.time_scale.x_to_index_f64(x_media, len, pane_w_media);

        if len == 1 {
            candles[0].time as f64 + idx_f * self.interval_seconds
        } else if idx_f <= 0.0 {
            let step = (candles[1].time - candles[0].time).max(1) as f64;
            candles[0].time as f64 + idx_f * step
        } else if idx_f >= (len - 1) as f64 {
            let step = (candles[len - 1].time - candles[len - 2].time).max(1) as f64;
            candles[len - 1].time as f64 + (idx_f - (len - 1) as f64) * step
        } else {
            let i0 = idx_f.floor() as usize;
            let i1 = (i0 + 1).min(len - 1);
            let frac = idx_f - i0 as f64;
            let t0 = candles[i0].time as f64;
            let t1 = candles[i1].time as f64;
            t0 + frac * (t1 - t0)
        }
    }

    /// Maps a price value to a physical screen Y pixel coordinate inside `chart_rect`.
    pub fn price_to_y(&self, price: f64) -> f64 {
        let chart = self.viewport.chart_rect();
        if !price.is_finite() || chart.height <= 0.0 {
            return f64::NAN;
        }
        chart.y as f64 + self.price_scale.price_to_y(price, chart.height as f64)
    }

    /// Maps a physical screen Y pixel coordinate inside `chart_rect` to a price value.
    pub fn y_to_price(&self, y_px: f64) -> f64 {
        let chart = self.viewport.chart_rect();
        if !y_px.is_finite() || chart.height <= 0.0 {
            return f64::NAN;
        }
        self.price_scale
            .y_to_price(y_px - chart.y as f64, chart.height as f64)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::data::generate_mock_candles;

    #[test]
    fn source_time_axis_matches_every_supported_non_aggregated_style() {
        let source: Vec<Candle> = [100., 103., 101., 104., 99.].into_iter().enumerate().map(|(i, close)| Candle {
            time: 60 + i as i64 * 60, open: close, high: close + 1., low: close - 1., close, volume: 1.,
        }).collect();
        let indexed_ids = [4, 5, 6, 7];
        let source_time_ids = [0, 1, 2, 3, 8, 9, 10, 12, 13, 14, 15, 16, 19, 21];

        for id in source_time_ids {
            let chart_type = ChartType::from_id(id).expect("source-time ChartType is supported");
            assert!(chart_type.uses_source_bar_times(), "ChartType {id}");
            let mut engine = ChartEngine::new(CandleSeries::with_candles(source.clone()), Viewport::new(800., 600., 1.), ChartTheme::dark());
            assert!(engine.set_chart_type(id), "ChartType {id}");
            assert!(!engine.indexed_display(), "ChartType {id}");
            assert_eq!(engine.display_candles().iter().map(|c| c.time).collect::<Vec<_>>(), source.iter().map(|c| c.time).collect::<Vec<_>>(), "ChartType {id}");
        }

        for id in indexed_ids {
            let chart_type = ChartType::from_id(id).expect("indexed ChartType is supported");
            assert!(!chart_type.uses_source_bar_times(), "ChartType {id}");
            let mut engine = ChartEngine::new(CandleSeries::with_candles(source.clone()), Viewport::new(800., 600., 1.), ChartTheme::dark());
            assert!(engine.set_chart_type(id), "ChartType {id}");
            assert!(engine.indexed_display(), "ChartType {id}");
        }
    }

    #[test]
    fn relative_axis_tracks_visible_base_manual_range_and_live_updates() {
        let bars: Vec<Candle> = (0..300).map(|i| { let p = 100.0 + i as f64; Candle { time: i * 60, open: p, high: p + 1., low: p - 1., close: p, volume: 1. } }).collect();
        let mut e = ChartEngine::new(CandleSeries::with_candles(bars), Viewport::new(800., 600., 1.), ChartTheme::dark());
        assert!(e.set_extra_price_range(1000., 1100.));
        assert!(!e.set_price_scale_mode(2));
        e.clear_extra_price_range();
        assert!(e.set_price_scale_mode(2));
        let first = e.visible_candles().1[0].close;
        assert_eq!(e.price_scale.relative_base(), Some(first));
        assert!((e.price_scale.display_value(first * 1.1) - 10.).abs() < 1e-9);
        assert!(!e.set_extra_price_range(1000., 1100.));
        assert!(e.price_scale.set_range(80., 500.));
        assert!(e.set_visible_range(600., 1800.));
        let next = e.visible_candles().1[0].close;
        assert_ne!(first, next);
        assert_eq!(e.price_scale.relative_base(), Some(next));
        assert_eq!((e.price_scale.min, e.price_scale.max), (80., 500.));
        assert!(e.set_price_scale_mode(3));
        assert!((e.price_scale.display_value(next) - 100.).abs() < 1e-9);
        let y = e.price_to_y(125.);
        assert!((e.y_to_price(y) - 125.).abs() < 1e-9);

        let only = Candle { time: 60, open: 100., high: 110., low: 90., close: 100., volume: 1. };
        let mut live = ChartEngine::new(CandleSeries::with_candles(vec![only]), Viewport::new(800., 600., 1.), ChartTheme::dark());
        assert!(live.set_price_scale_mode(2));
        assert!(live.price_scale.set_range(80., 120.));
        live.take_render_dirty();
        assert_eq!(live.push_live_tick(60, 105., 1., 60), TickUpdate::UpdatedLast);
        assert_eq!(live.price_scale.relative_base(), Some(105.));
        assert_eq!((live.price_scale.min, live.price_scale.max), (80., 120.));
        assert_eq!(live.take_render_dirty(), RenderDirty::Full);
        let mut empty = ChartEngine::new(CandleSeries::new(), Viewport::new(800., 600., 1.), ChartTheme::dark());
        assert!(!empty.set_price_scale_mode(2));
    }

    #[test]
    fn point_figure_columns_rebuild_atomically_and_fit_bounds() {
        let make = |time, close| Candle { time, open: close, high: close, low: close, close, volume: 1. };
        let source = vec![make(60, 100.), make(120, 103.), make(180, 100.), make(240, 104.)];
        let mut e = ChartEngine::new(CandleSeries::with_candles(source.clone()), Viewport::new(800., 600., 1.), ChartTheme::dark());
        assert!(e.set_chart_type(6));
        let b = e.display_candles();
        assert_eq!(b.len(), 3);
        assert_eq!((b[0].open, b[0].close), (100., 103.));
        assert_eq!((b[1].open, b[1].close), (103., 100.));
        assert_eq!((b[2].open, b[2].close), (100., 104.));
        assert_eq!(e.series.candles(), source);
        assert!(e.price_scale.min < 99.5 && e.price_scale.max > 104.5);
        assert!(e.set_extra_price_range(200., 220.));
        assert!(e.price_scale.max > 220.);
        let before = e.display_candles().to_vec();
        assert!(!e.set_point_figure_parameters(0., 3));
        assert!(!e.set_point_figure_parameters(0.000001, 3));
        assert_eq!(e.display_candles(), before);
        assert_eq!(e.point_figure_box_size(), 1.);
        e.take_render_dirty();
        assert_eq!(e.update_source_candle(make(240, 101.)), TickUpdate::UpdatedLast);
        assert_eq!(e.display_len(), 2);
        assert_eq!(e.take_render_dirty(), RenderDirty::Full);
        let source_before = e.series.candles().to_vec();
        let display_before = e.display_candles().to_vec();
        assert_eq!(e.update_source_candle(make(240, 1_000_000.)), TickUpdate::Ignored);
        assert_eq!(e.series.candles(), source_before);
        assert_eq!(e.display_candles(), display_before);
        assert!(e.set_point_figure_parameters(2., 1));
        assert_eq!(e.point_figure_reversal(), 1);
        assert!(e.set_chart_type(1));
        assert_eq!(e.display_candles(), e.series.candles());
    }

    #[test]
    fn kagi_rebuilds_from_close_and_rolls_back_failed_updates() {
        let make = |time, close| Candle { time, open: close, high: close, low: close, close, volume: 1. };
        let source = vec![make(60, 100.), make(120, 103.), make(180, 101.), make(240, 104.), make(300, 99.)];
        let mut e = ChartEngine::new(CandleSeries::with_candles(source.clone()), Viewport::new(800., 600., 1.), ChartTheme::dark());
        assert!(e.set_kagi_reversal(2.));
        assert!(e.set_chart_type(5));
        assert_eq!(e.display_len(), 4);
        assert_eq!(e.series.candles(), source);
        assert!(e.price_scale.min < 99. && e.price_scale.max > 104.);
        assert!(!e.set_kagi_reversal(f64::NAN));
        assert_eq!(e.kagi_reversal(), 2.);
        let x = e.time_to_x(240.);
        assert!((e.x_to_time(x) - 240.).abs() < 1e-8);
        e.take_render_dirty();
        assert_eq!(e.update_source_candle(make(300, 103.)), TickUpdate::UpdatedLast);
        assert_eq!(e.display_len(), 3);
        assert_eq!(e.take_render_dirty(), RenderDirty::Full);
        let snapshot = e.display_candles().to_vec();
        assert_eq!(e.update_source_candle(make(240, 80.)), TickUpdate::Ignored);
        assert_eq!(e.display_candles(), snapshot);
        let before_source = e.series.candles().to_vec();
        let before_display = e.display_candles().to_vec();
        let oversized = CandleSeries::with_candles((0..100_002).map(|i| make(i, if i % 2 == 0 { 100. } else { 103. })).collect());
        assert!(!e.replace_series(oversized, false));
        assert_eq!(e.series.candles(), before_source);
        assert_eq!(e.display_candles(), before_display);
        assert!(e.set_chart_type(1));
        assert_eq!(e.display_candles(), e.series.candles());
    }

    #[test]
    fn line_break_display_tracks_source_and_retries_atomically() {
        let make = |time, close| Candle { time, open: close, high: close, low: close, close, volume: 1. };
        let source = vec![make(60, 100.), make(120, 101.), make(180, 102.), make(240, 100.5), make(300, 99.)];
        for dpr in [1., 1.5, 2.] {
            let mut e = ChartEngine::new(CandleSeries::with_candles(source.clone()), Viewport::new(800. * dpr, 600. * dpr, dpr), ChartTheme::dark());
            assert_eq!(e.line_break_lines(), 3);
            assert!(!e.set_line_break_lines(0));
            assert!(e.set_chart_type(7));
            assert_eq!(e.display_candles().iter().map(|c| c.time).collect::<Vec<_>>(), vec![120, 180, 300]);
            assert_eq!(e.series.candles(), source);
            assert!(e.price_scale.min < 99. && e.price_scale.max > 102.);
            for t in [120., 180., 300.] { assert!((e.x_to_time(e.time_to_x(t)) - t).abs() < 1e-7); }
            e.take_render_dirty();
            assert_eq!(e.update_source_candle(make(300, 101.)), TickUpdate::UpdatedLast);
            assert_eq!(e.display_len(), 2);
            assert_eq!(e.take_render_dirty(), RenderDirty::Full);
            assert_eq!(e.update_source_candle(make(300, 99.)), TickUpdate::UpdatedLast);
            assert_eq!(e.display_len(), 3);
            assert!(e.set_line_break_lines(1));
            assert_eq!(e.line_break_lines(), 1);
            assert_eq!(e.display_len(), 4);
            let snapshot = e.display_candles().to_vec();
            assert_eq!(e.update_source_candle(make(240, 80.)), TickUpdate::Ignored);
            assert_eq!(e.display_candles(), snapshot);
            assert!(e.set_chart_type(1));
            assert_eq!(e.display_candles(), e.series.candles());
        }
        let mut e = ChartEngine::new(CandleSeries::new(), Viewport::new(800., 600., 1.), ChartTheme::dark());
        assert!(e.set_chart_type(7));
        let big = CandleSeries::with_candles((0..100_002).map(|i| make(i, i as f64)).collect());
        assert!(!e.replace_series(big, false));
        assert_eq!(e.display_len(), 0);
        assert_eq!(e.series.len(), 0);
        assert!(e.replace_series(CandleSeries::with_candles(source), false));
        assert_eq!(e.display_len(), 3);
    }

    #[test]
    fn renko_display_rebuilds_maps_duplicate_times_and_keeps_source() {
        let make = |time, close| Candle { time, open: close, high: close, low: close, close, volume: 1. };
        let source = vec![make(60, 100.), make(120, 103.), make(180, 105.)];
        let mut e = ChartEngine::new(CandleSeries::with_candles(source.clone()), Viewport::new(800., 600., 1.), ChartTheme::dark());
        assert!(e.set_chart_type(4));
        assert_eq!(e.display_len(), 5);
        assert_eq!(e.series.candles(), source);
        assert_eq!(e.display_candles().iter().map(|b| b.close).collect::<Vec<_>>(), vec![101., 102., 103., 104., 105.]);
        let chart = e.viewport.chart_rect();
        let x = |i| chart.x as f64 + e.time_scale.index_to_x(i, e.display_len(), e.viewport.chart_media_width()) * e.viewport.pixel_ratio_f64();
        assert!((e.time_to_x(120.) - x(2)).abs() < 1e-8);
        for i in 0..3 { assert!((e.x_to_time(x(i)) - 120.).abs() < 1e-8); }
        assert!(e.price_scale.min < 100. && e.price_scale.max > 105.);
        assert!(!e.set_renko_brick_size(0.));
        let before = e.display_candles().to_vec();
        assert!(!e.set_renko_brick_size(0.000001));
        assert_eq!(e.display_candles(), before);
        assert_eq!(e.renko_brick_size(), 1.);
        e.take_render_dirty();
        assert_eq!(e.update_source_candle(make(180, 101.)), TickUpdate::UpdatedLast);
        assert_eq!(e.take_render_dirty(), RenderDirty::Full);
        assert_eq!(e.display_candles().last().unwrap().close, 101.);
        assert!(e.set_renko_brick_size(2.));
        assert_eq!(e.renko_brick_size(), 2.);
        assert!(e.set_chart_type(1));
        assert_eq!(e.display_candles(), e.series.candles());
        assert!(e.set_chart_type(4));
        assert_eq!(e.renko_brick_size(), 2.);
        let before_source = e.series.candles().to_vec();
        let before_display = e.display_candles().to_vec();
        assert_eq!(e.update_source_candle(make(180, 1_000_000.)), TickUpdate::Ignored);
        assert_eq!(e.series.candles(), before_source);
        assert_eq!(e.display_candles(), before_display);
    }

    #[test]
    fn approximate_renko_atr_rebuilds_and_preserves_configuration() {
        let make = |time, close| Candle { time, open: close, high: close + 1., low: close - 1., close, volume: 1. };
        let source = vec![make(60, 100.), make(120, 104.), make(180, 106.)];
        let mut e = ChartEngine::new(CandleSeries::with_candles(source.clone()), Viewport::new(800., 600., 1.), ChartTheme::dark());
        assert_eq!(e.renko_atr_length(), None);
        assert!(e.set_renko_atr_length(Some(2)));
        assert!(e.set_chart_type(4));
        assert_eq!(e.display_candles().len(), 1);
        let original = e.display_candles().to_vec();
        assert!(!e.set_renko_atr_length(Some(0)));
        assert_eq!(e.renko_atr_length(), Some(2));
        assert_eq!(e.display_candles(), original);
        assert_eq!(e.update_source_candle(make(180, 101.)), TickUpdate::UpdatedLast);
        assert_ne!(e.display_candles(), original);
        assert!(e.replace_series(CandleSeries::with_candles(source), false));
        assert_eq!(e.display_candles(), original);
        assert!(e.set_renko_atr_length(Some(10)));
        assert!(e.display_candles().is_empty());
        assert!(e.set_renko_atr_length(None));
        assert_eq!(e.display_candles().len(), 6);
    }

    #[test]
    fn comparison_bounds_fit_with_main_series_and_preserve_manual_scale() {
        let bars = generate_mock_candles(10, 0, 60, 100.0);
        let mut engine = ChartEngine::new(CandleSeries::with_candles(bars), Viewport::new(800., 600., 1.), ChartTheme::dark());
        let original = (engine.price_scale.min, engine.price_scale.max);
        assert!(engine.set_extra_price_range(200., 220.));
        assert!(engine.price_scale.min < original.1 && engine.price_scale.max > 220.);
        assert!(!engine.set_extra_price_range(f64::NAN, 1.));
        engine.clear_extra_price_range();
        assert_eq!((engine.price_scale.min, engine.price_scale.max), original);
        assert!(engine.price_scale.set_range(50., 150.));
        assert!(engine.set_extra_price_range(200., 220.));
        assert_eq!((engine.price_scale.min, engine.price_scale.max), (50., 150.));
        engine.clear_extra_price_range();
        assert_eq!((engine.price_scale.min, engine.price_scale.max), (50., 150.));
    }

    #[test]
    fn heiken_ashi_recurrence_scale_and_live_update() {
        let bars = vec![
            Candle { time: 60, open: 10., high: 15., low: 9., close: 14., volume: 5. },
            Candle { time: 120, open: 14., high: 16., low: 12., close: 13., volume: 6. },
        ];
        let transformed = heiken_ashi(&bars);
        assert_eq!((transformed[0].open, transformed[0].close), (12., 12.));
        assert_eq!((transformed[1].open, transformed[1].high, transformed[1].low, transformed[1].close), (12., 16., 12., 13.75));
        assert_eq!(transformed[1].time, 120);
        let mut engine = ChartEngine::new(CandleSeries::with_candles(bars), Viewport::new(800., 600., 1.), ChartTheme::dark());
        assert!(engine.set_chart_type(8));
        assert!(engine.price_scale.min < 9. && engine.price_scale.max > 16.);
        engine.take_render_dirty();
        assert_eq!(engine.push_live_tick(121, 13.5, 1., 60), TickUpdate::UpdatedLast);
        assert_eq!(engine.take_render_dirty(), RenderDirty::Full);
        assert_eq!(engine.series.candles()[1].open, 14.);
    }

    #[test]
    fn visible_data_distinguishes_empty_epoch_zero_and_offscreen_history() {
        let mut engine = ChartEngine::new(
            CandleSeries::with_candles(vec![]), Viewport::new(800., 600., 1.), ChartTheme::dark(),
        );
        assert_eq!(engine.visible_data_times(), None);
        assert!(engine.x_to_time(engine.viewport.chart_rect().x as f64).is_nan());
        let bar = Candle { time: 0, open: 1., high: 2., low: 0., close: 1., volume: 1. };
        engine.replace_series(CandleSeries::with_candles(vec![bar]), false);
        assert_eq!(engine.visible_data_times(), Some((0., 0.)));
        engine.time_scale.right_offset = -1000.;
        assert_eq!(engine.visible_data_times(), None);
        assert!(engine.x_to_time(engine.viewport.chart_rect().x as f64) < 0.);
        let old = Candle { time: -315619200, ..bar };
        engine.replace_series(CandleSeries::with_candles(vec![old]), false);
        engine.time_scale.right_offset = 0.;
        assert_eq!(engine.visible_data_times(), Some((-315619200., -315619200.)));
    }

    #[test]
    fn set_visible_range_maps_requested_time_edges_and_rejects_invalid_input() {
        let bars = generate_mock_candles(200, 1_700_000_000, 60, 100.0);
        let from = bars[50].time as f64;
        let to = bars[150].time as f64;
        let mut engine = ChartEngine::new(
            CandleSeries::with_candles(bars),
            Viewport::new(1200.0, 600.0, 1.5),
            ChartTheme::dark(),
        );
        assert!(engine.set_visible_range(from, to));
        let rect = engine.viewport.chart_rect();
        assert!((engine.time_to_x(from) - rect.x as f64).abs() < 1e-6);
        assert!((engine.time_to_x(to) - (rect.x + rect.width) as f64).abs() < 1e-6);
        let scale = engine.time_scale;
        assert!(!engine.set_visible_range(to, from));
        assert!(!engine.set_visible_range(f64::NAN, to));
        assert_eq!(engine.time_scale, scale);
        let (visible_from, visible_to) = engine.visible_data_times().unwrap();
        assert!(visible_from >= from && visible_to <= to);
    }

    #[test]
    fn prepending_and_appending_history_preserves_existing_bar_coordinates() {
        let bars = generate_mock_candles(200, 1_700_000_000, 60, 100.0);
        let anchor_time = bars[150].time as f64;
        let mut engine = ChartEngine::new(
            CandleSeries::with_candles(bars[100..190].to_vec()),
            Viewport::new(1000.0, 700.0, 2.0),
            ChartTheme::dark(),
        );
        engine.time_scale.bar_spacing = 8.5;
        engine.time_scale.right_offset = -25.0;
        let before = engine.time_to_x(anchor_time);
        engine.replace_series(CandleSeries::with_candles(bars), true);
        assert!((engine.time_to_x(anchor_time) - before).abs() < 1e-6);
        assert_eq!(engine.time_scale.bar_spacing, 8.5);
    }

    #[test]
    fn single_bar_uses_configured_interval_and_ignored_ticks_leave_render_clean() {
        let mut engine = ChartEngine::new(
            CandleSeries::with_candles(generate_mock_candles(1, 1_700_000_040, 3600, 100.0)),
            Viewport::new(800.0, 600.0, 1.0),
            ChartTheme::dark(),
        );
        engine.interval_seconds = 3600.0;
        let start = engine.time_to_x(1_700_000_040.0);
        assert!((engine.time_to_x(1_700_003_640.0) - start - 6.0).abs() < 1e-9);
        engine.take_render_dirty();
        assert_eq!(engine.push_live_tick(1, 1.0, 1.0, 60), TickUpdate::Ignored);
        assert_eq!(engine.take_render_dirty(), RenderDirty::None);
    }

    #[test]
    fn live_bar_volume_replacements_refit_volume_candles() {
        let first = Candle { time: 60, open: 10., high: 11., low: 9., close: 10., volume: 1. };
        let mut last = Candle { time: 120, open: 50., high: 60., low: 40., close: 50., volume: 5. };
        let mut engine = ChartEngine::new(CandleSeries::with_candles(vec![first, last]), Viewport::new(800., 600., 1.), ChartTheme::dark());
        assert!(engine.set_chart_type(19));
        assert!(engine.price_scale.max >= 60.);
        engine.take_render_dirty();
        last.volume = f64::NAN;
        assert_eq!(engine.update_source_candle(last), TickUpdate::UpdatedLast);
        assert!(engine.series.last().unwrap().volume.is_nan());
        assert_eq!(engine.take_render_dirty(), RenderDirty::Full);
        assert!(engine.price_scale.max < 40.);
        last.volume = 0.;
        assert_eq!(engine.update_source_candle(last), TickUpdate::UpdatedLast);
        assert_eq!(engine.series.last().unwrap().volume, 0.);
        assert_eq!(engine.take_render_dirty(), RenderDirty::Full);
        last.volume = 5.;
        assert_eq!(engine.update_source_candle(last), TickUpdate::UpdatedLast);
        assert!(engine.price_scale.max >= 60.);
        assert_eq!(engine.take_render_dirty(), RenderDirty::Full);
        assert_eq!(engine.push_live_tick(121, 50., 1., 60), TickUpdate::UpdatedLast);
        assert_eq!(engine.take_render_dirty(), RenderDirty::Full);
    }

    #[test]
    fn push_live_tick_sets_last_candle_only_vs_full_dirty() {
        let candles = generate_mock_candles(50, 1_700_000_040, 60, 100.0);
        let last_time = candles.last().unwrap().time;
        let last_close = candles.last().unwrap().close;
        let mut engine = ChartEngine::new(
            CandleSeries::with_candles(candles),
            Viewport::new(800.0, 600.0, 1.0),
            ChartTheme::dark(),
        );

        // Initial state is Full dirty
        assert_eq!(engine.take_render_dirty(), RenderDirty::Full);
        assert_eq!(engine.take_render_dirty(), RenderDirty::None);

        // Intra-bar tick within current price bounds -> LastCandleOnly
        let u1 = engine.push_live_tick(last_time + 15, last_close, 1.0, 60);
        assert_eq!(u1, TickUpdate::UpdatedLast);
        assert_eq!(engine.take_render_dirty(), RenderDirty::LastCandleOnly);

        // Intra-bar tick breaching current price bounds -> Full + auto-fit
        let breakout_price = engine.price_scale.max + 50.0;
        let u2 = engine.push_live_tick(last_time + 30, breakout_price, 2.0, 60);
        assert_eq!(u2, TickUpdate::UpdatedLast);
        assert_eq!(engine.take_render_dirty(), RenderDirty::Full);
        assert!(engine.price_scale.max > breakout_price);

        // New bar bucket -> Full
        let u3 = engine.push_live_tick(last_time + 60, breakout_price, 1.5, 60);
        assert_eq!(u3, TickUpdate::AppendedNew);
        assert_eq!(engine.take_render_dirty(), RenderDirty::Full);
    }

    #[test]
    fn toggle_crosshair_mode_switches_normal_and_magnet() {
        let mut engine = ChartEngine::new(
            CandleSeries::new(),
            Viewport::new(800.0, 600.0, 1.0),
            ChartTheme::dark(),
        );
        assert_eq!(engine.crosshair_mode, CrosshairMode::Normal);
        assert_eq!(engine.toggle_crosshair_mode(), CrosshairMode::Magnet);
        assert_eq!(engine.crosshair_mode, CrosshairMode::Magnet);
        assert_eq!(engine.toggle_crosshair_mode(), CrosshairMode::Normal);
    }

    #[test]
    fn coordinate_getters_roundtrip_in_range_and_extrapolated() {
        let empty = ChartEngine::new(
            CandleSeries::new(),
            Viewport::new(1200.0, 600.0, 1.5),
            ChartTheme::dark(),
        );
        assert!(empty.time_to_x(1_700_000_000.0).is_nan());
        assert!(empty.x_to_time(500.0).is_nan());

        let candles = generate_mock_candles(100, 1_700_000_000, 60, 65_000.0);
        let t0 = candles[0].time as f64;
        let t50 = candles[50].time as f64;
        let t_mid = t50 + 30.0;
        let t_future = candles[99].time as f64 + 300.0;
        let t_past = t0 - 180.0;
        let engine = ChartEngine::new(
            CandleSeries::with_candles(candles),
            Viewport::new(1500.0, 900.0, 1.5),
            ChartTheme::dark(),
        );

        for &t in &[t_past, t0, t50, t_mid, t_future] {
            let x = engine.time_to_x(t);
            assert!(x.is_finite(), "t={t}");
            let back = engine.x_to_time(x);
            assert!((back - t).abs() < 1e-6, "t={t} -> x={x} -> back={back}");
        }

        let mid_price = (engine.price_scale.min + engine.price_scale.max) * 0.5;
        let y = engine.price_to_y(mid_price);
        assert!(y.is_finite());
        assert!((engine.y_to_price(y) - mid_price).abs() < 1e-9);
    }

    #[test]
    fn supported_display_timezones_all_parse_and_accept_utc_alias() {
        let mut engine = ChartEngine::new(
            CandleSeries::new(),
            Viewport::new(800.0, 600.0, 1.0),
            ChartTheme::dark(),
        );
        assert!(SUPPORTED_DISPLAY_TIMEZONES.len() >= 19);
        for &tz in SUPPORTED_DISPLAY_TIMEZONES {
            assert!(engine.set_timezone(tz), "expected supported timezone {tz} to parse");
            assert_eq!(engine.timezone.name(), tz);
        }
        assert!(engine.set_timezone("UTC"));
        assert_eq!(engine.timezone, chrono_tz::UTC);
        assert!(!engine.set_timezone("Mars/Olympus"));
        assert_eq!(engine.timezone, chrono_tz::UTC);
    }

    #[test]
    fn renko_high_low_mode_diverges_from_close_works_with_atr_and_rolls_back() {
        let bars = vec![
            Candle { time: 60, open: 100.0, high: 100.5, low: 99.5, close: 100.0, volume: 1.0 },
            // Close only moves +1.0 (< 2.0), but high reaches 104.5 (+4.5 -> two 2.0 bricks in HL mode)
            Candle { time: 120, open: 100.0, high: 104.5, low: 99.5, close: 101.0, volume: 1.0 },
            // Close stays at 101.5, but low plunges to 99.5 (<= 104 - 4 = 100 -> reversal down brick)
            Candle { time: 180, open: 101.0, high: 103.5, low: 99.5, close: 101.5, volume: 1.0 },
        ];
        let mut engine = ChartEngine::new(
            CandleSeries::with_candles(bars),
            Viewport::new(800.0, 600.0, 1.0),
            ChartTheme::dark(),
        );
        assert_eq!(engine.renko_source(), RenkoSource::Close);
        assert!(engine.set_renko_brick_size(2.0));
        assert!(engine.set_chart_type(4));
        // Close mode produces 0 bricks (closes stayed within [100, 101.5])
        assert!(engine.display_candles().is_empty());

        // Switching to High/Low mode produces bricks from highs/lows
        assert!(engine.set_renko_source(RenkoSource::HighLow));
        assert_eq!(engine.renko_source(), RenkoSource::HighLow);
        assert_eq!(
            engine.display_candles().iter().map(|b| (b.open, b.close)).collect::<Vec<_>>(),
            vec![(100.0, 102.0), (102.0, 104.0), (102.0, 100.0)]
        );

        // Switching back to Close restores Close semantics
        assert!(engine.set_renko_source(RenkoSource::Close));
        assert!(engine.display_candles().is_empty());

        // ATR + HighLow works cleanly
        assert!(engine.set_renko_atr_length(Some(2)));
        assert!(engine.set_renko_source(RenkoSource::HighLow));
        assert!(!engine.display_candles().is_empty());

        // Zero/negative prices work safely in HighLow mode
        assert!(engine.set_renko_atr_length(None));
        assert!(engine.set_renko_brick_size(1.0));
        let neg_bars = vec![
            Candle { time: 60, open: -2.0, high: -1.5, low: -2.5, close: -2.0, volume: 1.0 },
            Candle { time: 120, open: -2.0, high: 1.2, low: -2.2, close: -1.5, volume: 1.0 },
            Candle { time: 180, open: -1.5, high: 0.5, low: -2.5, close: -0.5, volume: 1.0 },
        ];
        assert!(engine.replace_series(CandleSeries::with_candles(neg_bars), false));
        assert_eq!(
            engine.display_candles().iter().map(|b| (b.open, b.close)).collect::<Vec<_>>(),
            vec![(-2.0, -1.0), (-1.0, 0.0), (0.0, 1.0), (0.0, -1.0), (-1.0, -2.0)]
        );

        // Transactional rollback on excessive brick count in HighLow mode
        let snapshot = engine.display_candles().to_vec();
        assert!(!engine.set_renko_brick_size(1e-7));
        assert_eq!(engine.renko_brick_size(), 1.0);
        assert_eq!(engine.display_candles(), snapshot);
    }

    #[test]
    fn wave2_engine_wiring_covers_price_source_volume_ratio_lock_session_and_atr_aggregates() {
        let bars = generate_mock_candles(40, 1_704_067_200, 3600, 100.0);
        let mut engine = ChartEngine::new(
            CandleSeries::with_candles(bars),
            Viewport::new(1000.0, 600.0, 1.0),
            ChartTheme::dark(),
        );

        // PriceSource + Kagi/PnF ATR + PnF HighLow
        assert_eq!(engine.price_source(), PriceSource::Close);
        assert!(engine.set_price_source(PriceSource::Hlc3));
        assert_eq!(engine.price_source(), PriceSource::Hlc3);
        assert!(engine.set_kagi_atr_length(Some(14)));
        assert_eq!(engine.kagi_atr_length(), Some(14));
        assert!(!engine.set_kagi_atr_length(Some(0)));
        assert!(engine.set_chart_type(5));
        assert!(engine.set_point_figure_atr_length(Some(14)));
        assert_eq!(engine.point_figure_atr_length(), Some(14));
        assert!(engine.set_point_figure_source(PnfSource::HighLow));
        assert_eq!(engine.point_figure_source(), PnfSource::HighLow);
        assert!(engine.set_chart_type(6));
        assert!(engine.set_chart_type(9)); // HollowCandles

        // Volume overlay visibility + height ratio
        assert!(engine.is_volume_visible());
        engine.set_volume_visible(false);
        assert!(!engine.is_volume_visible());
        assert!(engine.set_volume_height_ratio(0.25));
        assert!(!engine.set_volume_height_ratio(0.0));

        // Price-to-Bar Ratio lock
        assert!(!engine.is_price_to_bar_ratio_locked());
        let live_ratio = engine.get_price_to_bar_ratio().unwrap();
        assert!(live_ratio > 0.0);
        assert!(engine.set_price_to_bar_ratio_locked(true));
        assert!(engine.is_price_to_bar_ratio_locked());
        assert!(engine.set_price_to_bar_ratio(Some(live_ratio * 2.0)));
        assert!(engine.set_price_to_bar_ratio_locked(false));
        assert!(!engine.is_price_to_bar_ratio_locked());

        // TradingSession parsing & clearing
        assert!(engine.session().is_none());
        assert!(engine.set_timezone("America/New_York"));
        assert!(engine.set_session("0930-1600"));
        assert!(engine.session().is_some());
        assert!(!engine.set_session("not-a-session"));
        assert!(engine.set_session(""));
        assert!(engine.session().is_none());
    }

    #[test]
    fn line_price_source_drives_plot_and_auto_range_without_changing_raw_bars() {
        let bars = vec![
            Candle { time: 1, open: 10., high: 20., low: 5., close: 12., volume: 1. },
            Candle { time: 2, open: 11., high: 30., low: 6., close: 13., volume: 1. },
        ];
        let mut engine = ChartEngine::new(CandleSeries::with_candles(bars.clone()), Viewport::new(800., 600., 1.), ChartTheme::dark());
        assert!(engine.set_chart_type(2));
        assert!(engine.set_price_source(PriceSource::High));
        assert_eq!(engine.plotted_price(&bars[1]), 30.);
        assert!(engine.price_scale.min > 10.);
        assert!(engine.price_scale.max > 30.);
        assert_eq!(engine.display_candles(), bars.as_slice());
        assert!(engine.set_price_scale_mode(2));
        assert_eq!(engine.price_scale.relative_base(), Some(20.));
        assert!(engine.set_price_scale_mode(0));
        assert!(engine.set_chart_type(1));
        assert_eq!(engine.plotted_price(&bars[1]), 13.);
    }

    #[test]
    fn baseline_and_stepline_use_selected_source_for_plot_and_auto_range() {
        let bars = vec![
            Candle { time: 1, open: 10., high: 20., low: 5., close: 12., volume: 1. },
            Candle { time: 2, open: 11., high: 30., low: 6., close: 13., volume: 1. },
        ];
        for style in [ChartType::Baseline, ChartType::Stepline] {
            let mut engine = ChartEngine::new(CandleSeries::with_candles(bars.clone()), Viewport::new(800., 600., 1.), ChartTheme::dark());
            assert!(engine.set_chart_type(style as u32));
            assert!(engine.set_price_source(PriceSource::High));
            assert_eq!(engine.plotted_price(&bars[1]), 30.);
            assert!(engine.price_scale.max > 30.);
            assert!(engine.price_scale.min > 10.);
            assert_eq!(engine.display_candles(), bars.as_slice());
        }
    }

    #[test]
    fn line_baseline_and_stepline_keep_independent_price_sources() {
        let mut engine = ChartEngine::new(CandleSeries::new(), Viewport::new(800., 600., 1.), ChartTheme::dark());
        assert!(engine.set_chart_type(2));
        assert!(engine.set_price_source(PriceSource::High));
        assert!(engine.set_chart_type(10));
        assert_eq!(engine.price_source(), PriceSource::Close);
        assert!(engine.set_price_source(PriceSource::Low));
        assert!(engine.set_chart_type(15));
        assert_eq!(engine.price_source(), PriceSource::Close);
        assert!(engine.set_price_source(PriceSource::Open));
        assert!(engine.set_chart_type(2));
        assert_eq!(engine.price_source(), PriceSource::High);
        assert!(engine.set_chart_type(10));
        assert_eq!(engine.price_source(), PriceSource::Low);
        assert!(engine.set_chart_type(15));
        assert_eq!(engine.price_source(), PriceSource::Open);
    }

    #[test]
    fn baseline_base_level_percentage_defaults_to_midpoint_and_rejects_out_of_range() {
        let mut engine = ChartEngine::new(CandleSeries::new(), Viewport::new(800., 600., 1.), ChartTheme::dark());
        assert_eq!(engine.baseline_base_level_percentage(), 50.0);
        assert!(!engine.set_baseline_base_level_percentage(-0.01));
        assert!(!engine.set_baseline_base_level_percentage(100.01));
        assert!(!engine.set_baseline_base_level_percentage(f64::NAN));
        assert!(engine.set_baseline_base_level_percentage(25.0));
        assert_eq!(engine.baseline_base_level_percentage(), 25.0);
        assert!(engine.set_baseline_base_level_percentage(0.0));
        assert!(engine.set_baseline_base_level_percentage(100.0));
    }

    #[test]
    fn area_column_and_marker_line_keep_independent_price_sources() {
        let mut engine = ChartEngine::new(CandleSeries::new(), Viewport::new(800., 600., 1.), ChartTheme::dark());
        for (style, source) in [(ChartType::Area, PriceSource::High), (ChartType::Column, PriceSource::Low), (ChartType::LineWithMarkers, PriceSource::Open)] {
            assert!(engine.set_chart_type(style as u32));
            assert!(engine.set_price_source(source));
            assert_eq!(engine.price_source(), source);
        }
        assert!(engine.set_chart_type(ChartType::Area as u32));
        assert_eq!(engine.price_source(), PriceSource::High);
        assert!(engine.set_chart_type(ChartType::Column as u32));
        assert_eq!(engine.price_source(), PriceSource::Low);
        assert!(engine.set_chart_type(ChartType::LineWithMarkers as u32));
        assert_eq!(engine.price_source(), PriceSource::Open);
    }
}

