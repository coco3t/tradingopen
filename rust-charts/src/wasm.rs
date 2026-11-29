use std::{cell::Cell, rc::Rc};
use wasm_bindgen::prelude::*;
use wasm_bindgen::JsCast;

fn poll_screenshot(
    device: wgpu::Device,
    done: Rc<Cell<bool>>,
    reject: js_sys::Function,
    remaining: u32,
) {
    if done.get() {
        return;
    }
    if remaining == 0 {
        done.set(true);
        let _ = reject.call1(
            &JsValue::UNDEFINED,
            &JsValue::from_str("screenshot readback timed out"),
        );
        return;
    }
    let callback = Closure::once_into_js(move || {
        let _ = device.poll(wgpu::PollType::Poll);
        poll_screenshot(device, done, reject, remaining - 1);
    });
    if let Some(window) = web_sys::window() {
        let _ = window
            .set_timeout_with_callback_and_timeout_and_arguments_0(callback.unchecked_ref(), 10);
    }
}

use crate::core::chart::CrosshairMode;
use crate::core::{ChartEngine, Viewport};
use crate::data::{parse_bar_columns, Candle, CandleSeries, ChartTheme};
use crate::input::InteractionController;
use crate::render::ChartRenderer;

// The aggregate builders use placeholder zero volume: it is not an observed volume.
fn display_candle_fields(engine: &ChartEngine, index: usize) -> Vec<f64> {
    let Some(candle) = engine.display_candles().get(index) else { return Vec::new(); };
    let volume = match engine.chart_type {
        crate::core::chart::ChartType::Renko | crate::core::chart::ChartType::Kagi | crate::core::chart::ChartType::LineBreak | crate::core::chart::ChartType::PointAndFigure => f64::NAN,
        _ => candle.volume,
    };
    vec![index as f64, candle.time as f64, candle.open, candle.high, candle.low, candle.close, volume]
}

/// WebAssembly chart handle bridging browser `<canvas>` events and market data to `rust-charts`.
#[wasm_bindgen]
pub struct WasmChart {
    engine: ChartEngine,
    interaction: InteractionController,
    renderer: ChartRenderer,
}

#[wasm_bindgen]
impl WasmChart {
    /// Initializes a `wgpu` (WebGPU with automatic WebGL2 fallback) chart renderer bound to `canvas`.
    pub async fn create(
        canvas: web_sys::HtmlCanvasElement,
        width: u32,
        height: u32,
        dpr: f32,
    ) -> Result<WasmChart, JsValue> {
        console_error_panic_hook::set_once();

        let scale = if dpr.is_finite() && dpr > 0.0 {
            dpr
        } else {
            1.0
        };
        let renderer = ChartRenderer::new_from_canvas(canvas, width, height, scale)
            .await
            .map_err(|err| JsValue::from_str(&err))?;

        let viewport = Viewport::new(width as f32, height as f32, scale);
        let engine = ChartEngine::new(CandleSeries::new(), viewport, ChartTheme::dark());

        Ok(Self {
            engine,
            interaction: InteractionController::new(),
            renderer,
        })
    }

    /// Set the IANA display timezone without changing source timestamps.
    pub fn set_timezone(&mut self, timezone: &str) -> bool { self.engine.set_timezone(timezone) }
    pub fn get_timezone(&self) -> String { self.engine.timezone.name().to_owned() }

    /// Returns the curated list of supported IANA display timezones for major global financial hubs.
    pub fn supported_timezones() -> Vec<String> {
        crate::core::chart::SUPPORTED_DISPLAY_TIMEZONES
            .iter()
            .map(|&tz| tz.to_owned())
            .collect()
    }

    /// Sets a supported TradingView series type; returns false for unsupported IDs.
    pub fn set_chart_type(&mut self, chart_type: u32) -> bool {
        self.engine.set_chart_type(chart_type)
    }

    pub fn chart_type(&self) -> u32 {
        self.engine.chart_type as u32
    }

    /// Absolute close-sample Kagi reversal; defaults to 1.0.
    pub fn set_kagi_reversal(&mut self, reversal: f64) -> bool { self.engine.set_kagi_reversal(reversal) }
    pub fn kagi_reversal(&self) -> f64 { self.engine.kagi_reversal() }
    /// Zero selects fixed Kagi reversal; positive values select Wilder ATR period.
    pub fn set_kagi_atr(&mut self, length: u32) -> bool {
        self.engine.set_kagi_atr_length((length != 0).then_some(length))
    }
    pub fn kagi_atr(&self) -> u32 { self.engine.kagi_atr_length().unwrap_or(0) }

    /// Absolute close-sample Renko brick size; defaults to 1.0.
    pub fn set_renko_brick_size(&mut self, size: f64) -> bool { self.engine.set_renko_brick_size(size) }
    pub fn renko_brick_size(&self) -> f64 { self.engine.renko_brick_size() }
    /// Zero selects fixed mode; positive values select approximate Wilder ATR mode.
    pub fn set_renko_atr_length(&mut self, length: u32) -> bool { self.engine.set_renko_atr_length((length != 0).then_some(length)) }
    pub fn renko_atr_length(&self) -> u32 { self.engine.renko_atr_length().unwrap_or(0) }
    /// Selects Renko price source: `"close"` (default) or `"high_low"` (aliases: `"hl"`, `"highlow"`, `"wick"`).
    pub fn set_renko_source(&mut self, source: &str) -> bool {
        let parsed = match source.trim().to_ascii_lowercase().as_str() {
            "close" => crate::data::aggregated_bars::RenkoSource::Close,
            "high_low" | "highlow" | "hl" | "wick" => {
                crate::data::aggregated_bars::RenkoSource::HighLow
            }
            _ => return false,
        };
        self.engine.set_renko_source(parsed)
    }
    /// Returns the active Renko price source (`"close"` or `"high_low"`).
    pub fn renko_source(&self) -> String {
        match self.engine.renko_source() {
            crate::data::aggregated_bars::RenkoSource::Close => "close".to_owned(),
            crate::data::aggregated_bars::RenkoSource::HighLow => "high_low".to_owned(),
        }
    }


    /// Positive close-based line-break reversal window; defaults to 3.
    pub fn set_line_break_lines(&mut self, count: f64) -> bool {
        if !count.is_finite() || count < 1.0 || count > u32::MAX as f64 || count.fract() != 0.0 { return false; }
        self.engine.set_line_break_lines(count as u32)
    }
    /// Alias for `set_line_break_lines` for Wave 2 settings callers.
    pub fn set_linebreak_lines(&mut self, count: f64) -> bool {
        self.set_line_break_lines(count)
    }
    pub fn line_break_lines(&self) -> u32 { self.engine.line_break_lines() }

    /// Fixed absolute box size and positive integer reversal. Defaults to 1 and 3.
    pub fn set_point_figure_parameters(&mut self, size: f64, reversal: f64) -> bool {
        if !reversal.is_finite() || reversal < 1.0 || reversal > u32::MAX as f64 || reversal.fract() != 0.0 { return false; }
        self.engine.set_point_figure_parameters(size, reversal as u32)
    }
    pub fn point_figure_box_size(&self) -> f64 { self.engine.point_figure_box_size() }
    pub fn point_figure_reversal(&self) -> u32 { self.engine.point_figure_reversal() }
    /// Zero selects fixed P&F box size; positive values select Wilder ATR period.
    pub fn set_pnf_atr(&mut self, length: u32) -> bool {
        self.engine.set_point_figure_atr_length((length != 0).then_some(length))
    }
    pub fn pnf_atr(&self) -> u32 { self.engine.point_figure_atr_length().unwrap_or(0) }
    /// Selects P&F price source: `"close"` (default) or `"high_low"` (aliases: `"hl"`, `"highlow"`).
    pub fn set_pnf_source(&mut self, source: &str) -> bool {
        let parsed = match source.trim().to_ascii_lowercase().as_str() {
            "close" => crate::data::aggregated_bars::PnfSource::Close,
            "high_low" | "highlow" | "hl" => crate::data::aggregated_bars::PnfSource::HighLow,
            _ => return false,
        };
        self.engine.set_point_figure_source(parsed)
    }
    pub fn pnf_source(&self) -> String {
        match self.engine.point_figure_source() {
            crate::data::aggregated_bars::PnfSource::Close => "close".to_owned(),
            crate::data::aggregated_bars::PnfSource::HighLow => "high_low".to_owned(),
        }
    }

    /// Selects the active bar price source (`"open"`, `"high"`, `"low"`, `"close"`, `"hl2"`, `"hlc3"`, `"ohlc4"`, `"hlcc4"`).
    pub fn set_price_source(&mut self, source: &str) -> bool {
        let Some(parsed) = crate::data::PriceSource::parse(source) else {
            return false;
        };
        self.engine.set_price_source(parsed)
    }
    pub fn price_source(&self) -> String {
        self.engine.price_source().as_str().to_owned()
    }

    /// Sets Baseline's waterline position as a pane-height percentage (0..=100).
    pub fn set_baseline_base_level_percentage(&mut self, percentage: f64) -> bool {
        self.engine.set_baseline_base_level_percentage(percentage)
    }
    pub fn baseline_base_level_percentage(&self) -> f64 {
        self.engine.baseline_base_level_percentage()
    }

    /// Shows or hides the GPU bottom-overlay volume histogram.
    pub fn set_volume_visible(&mut self, visible: bool) {
        self.engine.set_volume_visible(visible);
    }
    pub fn is_volume_visible(&self) -> bool {
        self.engine.is_volume_visible()
    }
    /// Sets the bottom volume overlay height fraction in `(0.0, 1.0]` (default `0.2`).
    pub fn set_volume_height_ratio(&mut self, ratio: f32) -> bool {
        self.engine.set_volume_height_ratio(ratio)
    }

    /// Locks or unlocks TradingView Price-to-Bar Ratio scaling on the main price axis.
    pub fn set_price_to_bar_ratio_locked(&mut self, locked: bool) -> bool {
        let ok = self.engine.set_price_to_bar_ratio_locked(locked);
        if ok {
            self.interaction.refresh_crosshair(&mut self.engine);
        }
        ok
    }
    pub fn is_price_to_bar_ratio_locked(&self) -> bool {
        self.engine.is_price_to_bar_ratio_locked()
    }
    /// Returns the locked or current live Price-to-Bar ratio, or `NaN` if unavailable.
    pub fn get_price_to_bar_ratio(&self) -> f64 {
        self.engine.get_price_to_bar_ratio().unwrap_or(f64::NAN)
    }
    /// Sets an explicit Price-to-Bar ratio (`NaN` clears); positive finite values lock and apply immediately.
    pub fn set_price_to_bar_ratio(&mut self, ratio: f64) -> bool {
        let arg = if ratio.is_nan() { None } else { Some(ratio) };
        let ok = self.engine.set_price_to_bar_ratio(arg);
        if ok {
            self.interaction.refresh_crosshair(&mut self.engine);
        }
        ok
    }

    /// Parses and installs a TradingView session specification (empty string clears).
    pub fn set_session(&mut self, spec: &str) -> bool {
        self.engine.set_session(spec)
    }

    /// Reserve space below the main plot, leaving the time axis at the canvas bottom.
    pub fn set_main_pane_height(&mut self, height: f32) -> bool {
        if !height.is_finite() || height < 0.0 { return false; }
        self.engine.viewport.main_pane_height = Some(height);
        self.engine.fit_visible_price_scale();
        self.engine.mark_full_dirty();
        self.interaction.refresh_crosshair(&mut self.engine);
        true
    }
    pub fn reset_main_pane_height(&mut self) {
        self.engine.viewport.main_pane_height = None;
        self.engine.fit_visible_price_scale();
        self.engine.mark_full_dirty();
        self.interaction.refresh_crosshair(&mut self.engine);
    }

    pub fn set_extra_price_range(&mut self, min: f64, max: f64) -> bool {
        self.engine.set_extra_price_range(min, max)
    }

    pub fn clear_extra_price_range(&mut self) {
        self.engine.clear_extra_price_range();
    }

    /// Loads additional TTF/OTF font bytes into `glyphon`'s font database.
    pub fn load_font(&mut self, bytes: &[u8]) {
        if !bytes.is_empty() {
            self.renderer.load_font_bytes(bytes.to_vec());
            self.engine.mark_full_dirty();
        }
    }

    /// Replaces the entire historical candle series from parallel `Float64Array` columns.
    pub fn set_bars(
        &mut self,
        times_sec: &[f64],
        opens: &[f64],
        highs: &[f64],
        lows: &[f64],
        closes: &[f64],
        volumes: &[f64],
    ) -> Result<(), JsValue> {
        let bars = parse_bar_columns([times_sec, opens, highs, lows, closes, volumes])
            .map_err(JsValue::from_str)?;
        let changed = self.engine.replace_series(bars, false);
        self.interaction.refresh_crosshair(&mut self.engine);
        if changed { Ok(()) } else { Err(JsValue::from_str("Synthetic rebuild failed: invalid input or output exceeds 100,000 bars")) }
    }

    pub fn set_bars_preserving_view(
        &mut self,
        times_sec: &[f64],
        opens: &[f64],
        highs: &[f64],
        lows: &[f64],
        closes: &[f64],
        volumes: &[f64],
    ) -> Result<(), JsValue> {
        let bars = parse_bar_columns([times_sec, opens, highs, lows, closes, volumes])
            .map_err(JsValue::from_str)?;
        let changed = self.engine.replace_series(bars, true);
        self.interaction.refresh_crosshair(&mut self.engine);
        if changed { Ok(()) } else { Err(JsValue::from_str("Synthetic rebuild failed: invalid input or output exceeds 100,000 bars")) }
    }

    /// Set resolved decimal metadata; invalid or unsupported input clears it.
    pub fn set_symbol_price_format(&mut self, minmov: f64, pricescale: f64, decimal: bool) -> bool {
        self.engine.set_symbol_price_format(minmov, pricescale, decimal)
    }

    pub fn set_variable_tick_size(&mut self, raw: &str) -> bool {
        self.engine.set_variable_tick_size(raw)
    }

    pub fn set_symbol_fractional_format(&mut self, minmov: f64, pricescale: f64, minmove2: f64) -> bool {
        self.engine.set_symbol_fractional_format(minmov, pricescale, minmove2)
    }

    pub fn set_interval_seconds(&mut self, seconds: f64) -> bool {
        if !seconds.is_finite() || seconds <= 0.0 {
            return false;
        }
        self.engine.interval_seconds = seconds;
        true
    }

    pub fn set_visible_range(&mut self, from_sec: f64, to_sec: f64) -> bool {
        let changed = self.engine.set_visible_range(from_sec, to_sec);
        if changed {
            self.interaction.refresh_crosshair(&mut self.engine);
        }
        changed
    }

    pub fn get_bar_spacing(&self) -> f64 {
        self.engine.time_scale.bar_spacing
    }

    pub fn set_bar_spacing(&mut self, spacing: f64) -> bool {
        let changed = self
            .engine
            .time_scale
            .set_bar_spacing(spacing, self.engine.viewport.chart_media_width());
        if changed {
            self.engine.fit_visible_price_scale();
            self.engine.mark_full_dirty();
            self.interaction.refresh_crosshair(&mut self.engine);
        }
        changed
    }

    pub fn get_right_offset(&self) -> f64 {
        self.engine.time_scale.right_offset
    }

    pub fn set_right_offset(&mut self, offset: f64) -> bool {
        let changed = self.engine.time_scale.set_right_offset(offset);
        if changed {
            self.engine.fit_visible_price_scale();
            self.engine.mark_full_dirty();
            self.interaction.refresh_crosshair(&mut self.engine);
        }
        changed
    }

    pub fn get_price_auto_scale(&self) -> bool {
        self.engine.price_scale.auto_scale
    }

    pub fn set_price_auto_scale(&mut self, enabled: bool) {
        self.engine.price_scale.auto_scale = enabled;
        self.engine.fit_visible_price_scale();
        self.engine.mark_full_dirty();
        self.interaction.refresh_crosshair(&mut self.engine);
    }

    pub fn get_price_inverted(&self) -> bool {
        self.engine.price_scale.inverted
    }

    pub fn set_price_inverted(&mut self, inverted: bool) {
        self.engine.price_scale.inverted = inverted;
        self.engine.fit_visible_price_scale();
        self.engine.mark_full_dirty();
        self.interaction.refresh_crosshair(&mut self.engine);
    }

    /// Price scale mode: 0 linear, 1 logarithmic, 2 percentage, 3 indexed to 100.
    pub fn get_price_scale_mode(&self) -> u8 {
        use crate::core::price_scale::{PriceScaleMode, RelativeScaleMode};
        match self.engine.price_scale.relative_mode {
            Some(RelativeScaleMode::Percentage) => 2,
            Some(RelativeScaleMode::IndexedTo100) => 3,
            None => match self.engine.price_scale.mode { PriceScaleMode::Linear => 0, PriceScaleMode::Logarithmic => 1 },
        }
    }

    pub fn set_price_scale_mode(&mut self, mode: u8) -> bool {
        if !self.engine.set_price_scale_mode(mode) { return false; }
        self.interaction.refresh_crosshair(&mut self.engine);
        true
    }

    pub fn set_price_range(&mut self, min: f64, max: f64) -> bool {
        if !self.engine.price_scale.set_range(min, max) {
            return false;
        }
        self.engine.mark_full_dirty();
        self.interaction.refresh_crosshair(&mut self.engine);
        true
    }

    /// Updates the latest candle in-place when `time_sec == last.time` (using the fast 32-byte
    /// partial GPU buffer path when within current price bounds) or appends a new bar when
    /// `time_sec > last.time`.
    pub fn update_bar(
        &mut self,
        time_sec: f64,
        open: f64,
        high: f64,
        low: f64,
        close: f64,
        volume: f64,
    ) -> Result<(), JsValue> {
        if !time_sec.is_finite()
            || time_sec.abs() > 9_007_199_254_740_991.0
            || !open.is_finite()
            || !high.is_finite()
            || !low.is_finite()
            || !close.is_finite()
        {
            return Err(JsValue::from_str("Invalid bar values"));
        }
        let time = time_sec.round() as i64;
        let candle = Candle {
            time,
            open,
            high,
            low,
            close,
            volume,
        };
        if !candle.is_valid() {
            return Err(JsValue::from_str("Invalid OHLCV bar"));
        }

        if self.engine.update_source_candle(candle) != crate::data::TickUpdate::Ignored {
            self.interaction.refresh_crosshair(&mut self.engine);
            Ok(())
        } else {
            Err(JsValue::from_str("Bar update rejected: older bar or synthetic rebuild failed"))
        }
    }

    /// Resizes the chart viewport and GPU swapchain to physical pixel dimensions `(width, height)`.
    pub fn resize(&mut self, width: u32, height: u32, dpr: f32) {
        let scale = if dpr.is_finite() && dpr > 0.0 {
            dpr
        } else {
            self.engine.viewport.scale_factor
        };
        self.renderer.resize(width, height, scale);
        if width == 0 || height == 0 {
            return;
        }
        self.engine
            .viewport
            .resize(width as f32, height as f32, scale);
        self.engine.fit_visible_price_scale();
        self.engine.mark_full_dirty();
        self.interaction.refresh_crosshair(&mut self.engine);
    }

    /// Switches between TradingView dark (`is_dark = true`) and light (`is_dark = false`) themes.
    pub fn set_theme(&mut self, is_dark: bool) {
        self.engine.theme = if is_dark {
            ChartTheme::dark()
        } else {
            ChartTheme::light()
        };
        self.engine.mark_full_dirty();
    }

    /// Atomically replace ordinary candlestick colors (RGB) and visibility.
    pub fn set_candle_style(&mut self, colors: &[u32], draw_body: bool, draw_border: bool, draw_wick: bool) -> bool {
        if colors.len() != 6 || colors.iter().any(|&c| c > 0xffffff) { return false; }
        let rgba = |c: u32| [((c >> 16) & 255) as f32 / 255.0, ((c >> 8) & 255) as f32 / 255.0, (c & 255) as f32 / 255.0, 1.0];
        self.engine.candle_style = crate::data::CandleStyle {
            up_body: rgba(colors[0]), down_body: rgba(colors[1]), up_border: rgba(colors[2]), down_border: rgba(colors[3]),
            up_wick: rgba(colors[4]), down_wick: rgba(colors[5]), draw_body, draw_border, draw_wick,
        };
        self.engine.mark_full_dirty();
        true
    }

    /// Applies custom RGB (`0xRRGGBB`) theme colors:
    /// `[background, grid, border, text_muted, up_candle, down_candle, crosshair_line, crosshair_badge_bg]`
    /// (with an optional 9th element for `crosshair_badge_text`).
    pub fn set_custom_theme_colors(&mut self, colors: &[u32]) -> bool {
        if !(8..=9).contains(&colors.len()) || colors.iter().any(|&c| c > 0xffffff) {
            return false;
        }
        let rgba = |c: u32| [
            ((c >> 16) & 255) as f32 / 255.0,
            ((c >> 8) & 255) as f32 / 255.0,
            (c & 255) as f32 / 255.0,
            1.0,
        ];
        let bg = rgba(colors[0]);
        let grid = rgba(colors[1]);
        let border = rgba(colors[2]);
        let text_muted = rgba(colors[3]);
        let up = rgba(colors[4]);
        let down = rgba(colors[5]);
        let crosshair = rgba(colors[6]);
        let badge_bg = rgba(colors[7]);
        let badge_text = colors.get(8).map(|&c| rgba(c)).unwrap_or([1.0, 1.0, 1.0, 1.0]);

        let t = &mut self.engine.theme;
        t.background = bg;
        t.surface = grid;
        t.grid = grid;
        t.border = border;
        t.text_muted = text_muted;
        t.up_candle = up;
        t.up_wick = up;
        t.last_price_up = up;
        t.down_candle = down;
        t.down_wick = down;
        t.last_price_down = down;
        t.crosshair = crosshair;
        t.crosshair_line = crosshair;
        t.crosshair_badge_bg = badge_bg;
        t.crosshair_badge_text = badge_text;
        t.last_price_badge_text = badge_text;
        self.engine.mark_full_dirty();
        true
    }

    pub fn on_pointer_move(&mut self, x: f32, y: f32) -> bool {
        self.interaction.on_cursor_moved(x, y, &mut self.engine)
    }

    pub fn on_pointer_leave(&mut self) -> bool {
        self.interaction.on_cursor_left(&mut self.engine)
    }

    pub fn on_pointer_down(&mut self, x: f32, y: f32, is_left: bool) -> bool {
        let moved = self.interaction.on_cursor_moved(x, y, &mut self.engine);
        let pressed = self
            .interaction
            .on_mouse_button(true, is_left, &mut self.engine);
        moved || pressed
    }

    pub fn on_pointer_up(&mut self, is_left: bool) -> bool {
        self.interaction
            .on_mouse_button(false, is_left, &mut self.engine)
    }

    pub fn on_study_pan_start(&mut self, x: f32) -> bool {
        self.interaction.study_pan_start(x, &mut self.engine)
    }

    pub fn on_study_pan_move(&mut self, x: f32) -> bool {
        self.interaction.study_pan_move(x, &mut self.engine)
    }

    pub fn on_study_wheel(&mut self, x: f32, delta_x: f64, delta_y: f64) -> bool {
        self.interaction.study_wheel(x, delta_x, delta_y, &mut self.engine)
    }

    pub fn on_wheel(&mut self, delta_x: f64, delta_y: f64) -> bool {
        self.interaction
            .on_mouse_wheel_xy(delta_x, delta_y, &mut self.engine)
    }

    /// Toggles Magnet crosshair snapping and returns `true` when Magnet mode is active.
    pub fn toggle_magnet(&mut self) -> bool {
        let mode = self.engine.toggle_crosshair_mode();
        self.interaction.refresh_crosshair(&mut self.engine);
        mode == CrosshairMode::Magnet
    }

    /// Sets 3-state magnet snapping mode: `0 = Normal (Off)`, `1 = WeakMagnet`, `2 = StrongMagnet`.
    pub fn set_magnet_mode(&mut self, mode: u32) -> bool {
        let Some(snap) = crate::input::CrosshairSnapMode::from_code(mode) else {
            return false;
        };
        self.interaction
            .set_crosshair_snap_mode(snap, &mut self.engine);
        true
    }

    /// Returns the active 3-state magnet mode: `0 = Normal`, `1 = WeakMagnet`, `2 = StrongMagnet`.
    pub fn magnet_mode(&self) -> u32 {
        self.interaction.crosshair_snap_mode(&self.engine) as u32
    }

    /// Cycles `Normal (0) -> WeakMagnet (1) -> StrongMagnet (2) -> Normal (0)` and returns the new code.
    pub fn cycle_magnet_mode(&mut self) -> u32 {
        self.interaction
            .cycle_crosshair_snap_mode(&mut self.engine) as u32
    }

    /// Tracks a touch/pointer down for two-finger pinch-to-zoom. Returns `true` if pinch state changed.
    pub fn on_pinch_pointer_down(&mut self, pointer_id: i32, x: f32, y: f32) -> bool {
        self.interaction
            .on_touch_pointer_down(i64::from(pointer_id), x, y, &mut self.engine)
            .changed()
    }

    /// Tracks a touch/pointer move for two-finger pinch-to-zoom. Returns `true` if view changed.
    pub fn on_pinch_pointer_move(&mut self, pointer_id: i32, x: f32, y: f32) -> bool {
        let update =
            self.interaction
                .on_touch_pointer_move(i64::from(pointer_id), x, y, &mut self.engine);
        matches!(
            update,
            crate::input::PinchUpdate::Started { .. } | crate::input::PinchUpdate::Zoomed { .. }
        )
    }

    /// Tracks a touch/pointer up for two-finger pinch-to-zoom. Returns `true` if pinch state changed.
    pub fn on_pinch_pointer_up(&mut self, pointer_id: i32) -> bool {
        self.interaction
            .on_touch_pointer_up(i64::from(pointer_id), &mut self.engine)
            .changed()
    }

    /// Tracks a touch/pointer cancel for two-finger pinch-to-zoom. Returns `true` if pinch state changed.
    pub fn on_pinch_pointer_cancel(&mut self, pointer_id: i32) -> bool {
        self.interaction
            .on_touch_pointer_cancel(i64::from(pointer_id), &mut self.engine)
            .changed()
    }

    /// Returns `true` while a two-finger pinch gesture is actively zooming the time scale.
    pub fn is_pinching(&self) -> bool {
        self.interaction.is_pinching()
    }

    /// Clears active drags, double-click holds, wheel gesture state, and pinches on window blur/hide.
    pub fn on_blur(&mut self) -> bool {
        self.interaction.on_blur_or_page_hide(&mut self.engine)
    }

    /// Returns a 10-element crosshair payload `[visible, x, y, snapped_x, bar_index, time, price, snap_mode, ohlc_open, ohlc_close]`
    /// (see `CrosshairPayload::to_f64_array`).
    pub fn crosshair_payload(&self) -> Vec<f64> {
        self.interaction
            .crosshair_payload(&self.engine)
            .to_f64_array()
            .to_vec()
    }

    pub fn reset_view(&mut self) {
        self.interaction.reset_view(&mut self.engine);
    }

    /// Hit-tests TradingView's 4 right-click context zones (`price-axis`, `time-axis`, `drawing`, `pane`)
    /// inside `rust-charts` and returns a JS object with zone, price, timeSec, drawing metadata, and scale flags.
    pub fn hit_test_context_menu(&self, x_px: f64, y_px: f64, tolerance_logical: f64) -> js_sys::Object {
        let hit = self.engine.hit_test_context_menu(x_px, y_px, tolerance_logical);
        let obj = js_sys::Object::new();
        let _ = js_sys::Reflect::set(&obj, &JsValue::from_str("zone"), &JsValue::from_str(hit.zone.as_str()));
        let _ = js_sys::Reflect::set(
            &obj,
            &JsValue::from_str("price"),
            &hit.price.map(JsValue::from_f64).unwrap_or(JsValue::NULL),
        );
        let _ = js_sys::Reflect::set(
            &obj,
            &JsValue::from_str("timeSec"),
            &hit.time_sec.map(JsValue::from_f64).unwrap_or(JsValue::NULL),
        );
        let _ = js_sys::Reflect::set(
            &obj,
            &JsValue::from_str("drawingId"),
            &hit.drawing_id.as_deref().map(JsValue::from_str).unwrap_or(JsValue::NULL),
        );
        let _ = js_sys::Reflect::set(&obj, &JsValue::from_str("drawingLocked"), &JsValue::from_bool(hit.drawing_locked));
        let _ = js_sys::Reflect::set(&obj, &JsValue::from_str("drawingHidden"), &JsValue::from_bool(hit.drawing_hidden));
        let _ = js_sys::Reflect::set(&obj, &JsValue::from_str("priceScaleMode"), &JsValue::from_f64(hit.price_scale_mode as f64));
        let _ = js_sys::Reflect::set(&obj, &JsValue::from_str("invertedScale"), &JsValue::from_bool(hit.inverted_scale));
        let _ = js_sys::Reflect::set(&obj, &JsValue::from_str("autoScale"), &JsValue::from_bool(hit.auto_scale));
        let _ = js_sys::Reflect::set(&obj, &JsValue::from_str("lockPriceToBarRatio"), &JsValue::from_bool(hit.lock_price_to_bar_ratio));
        obj
    }

    /// Executes a TradingView right-click context action inside `rust-charts`.
    pub fn execute_context_action(&mut self, action: &str, drawing_id: Option<String>) -> bool {
        let handled = match action {
            "reset-chart-view" | "reset-time-scale" => {
                self.interaction.reset_view(&mut self.engine);
                true
            }
            "toggle-magnet" => {
                self.interaction.cycle_crosshair_snap_mode(&mut self.engine);
                true
            }
            _ => self.engine.execute_context_action(action, drawing_id.as_deref()),
        };
        if handled {
            self.interaction.refresh_crosshair(&mut self.engine);
        }
        handled
    }

    /// Returns the localized ARIA label for a context menu zone from `rust-charts`.
    pub fn context_menu_aria_label(&self, zone: &str, locale: &str) -> String {
        let z = crate::core::chart::ContextMenuZone::from_str(zone)
            .unwrap_or(crate::core::chart::ContextMenuZone::Pane);
        let is_zh = locale.eq_ignore_ascii_case("zh") || locale.to_ascii_lowercase().starts_with("zh-");
        z.aria_label(is_zh).to_string()
    }

    /// Builds localized TradingView v29.4.0 context menu items inside `rust-charts` for the given zone.
    #[allow(clippy::too_many_arguments)]
    pub fn build_context_menu_items(
        &self,
        zone: &str,
        locale: &str,
        formatted_price: Option<String>,
        has_price: bool,
        magnet_mode: u8,
        can_paste_drawings: bool,
        has_drawings: bool,
        has_indicators: bool,
        timezone: Option<String>,
        drawing_locked: bool,
        drawing_hidden: bool,
    ) -> js_sys::Array {
        let z = crate::core::chart::ContextMenuZone::from_str(zone)
            .unwrap_or(crate::core::chart::ContextMenuZone::Pane);
        let input = crate::core::chart::ContextMenuStateInput {
            formatted_price,
            has_price,
            magnet_mode,
            can_paste_drawings,
            has_drawings,
            has_indicators,
            timezone,
            drawing_locked,
            drawing_hidden,
        };
        let specs = self.engine.build_context_menu_items(z, locale, &input);
        let arr = js_sys::Array::new();
        for spec in specs {
            let obj = js_sys::Object::new();
            let _ = js_sys::Reflect::set(&obj, &JsValue::from_str("id"), &JsValue::from_str(&spec.id));
            let _ = js_sys::Reflect::set(&obj, &JsValue::from_str("kind"), &JsValue::from_str(spec.kind.as_str()));
            if let Some(label) = spec.label {
                let _ = js_sys::Reflect::set(&obj, &JsValue::from_str("label"), &JsValue::from_str(&label));
            }
            if let Some(action) = spec.action {
                let _ = js_sys::Reflect::set(&obj, &JsValue::from_str("action"), &JsValue::from_str(&action));
            }
            if spec.kind == crate::core::chart::ContextMenuItemKind::Checkbox {
                let _ = js_sys::Reflect::set(&obj, &JsValue::from_str("checked"), &JsValue::from_bool(spec.checked));
            }
            if spec.disabled {
                let _ = js_sys::Reflect::set(&obj, &JsValue::from_str("disabled"), &JsValue::from_bool(true));
            }
            if let Some(shortcut) = spec.shortcut {
                let _ = js_sys::Reflect::set(&obj, &JsValue::from_str("shortcut"), &JsValue::from_str(&shortcut));
            }
            if spec.danger {
                let _ = js_sys::Reflect::set(&obj, &JsValue::from_str("danger"), &JsValue::from_bool(true));
            }
            arr.push(&obj);
        }
        arr
    }

    // -------------------------------------------------------------------------
    // Pure-Rust Drawing & Overlay Engine Wasm API (sunk from Web layer)
    // -------------------------------------------------------------------------

    /// Lists all 98 TradingView v29.4.0 drawing tool identifiers supported by `rust-charts`.
    pub fn supported_drawing_tools(&self) -> Vec<String> {
        crate::drawing::ALL_DRAWING_TOOLS
            .iter()
            .map(|k| k.tv_id().to_string())
            .collect()
    }

    #[allow(clippy::too_many_arguments)]
    pub fn upsert_drawing(
        &mut self,
        id: &str,
        tool_id: &str,
        times: &[f64],
        prices: &[f64],
        color_hex: &str,
        line_width: f32,
        line_style: u8,
        text: &str,
        locked: bool,
        hidden: bool,
    ) -> bool {
        let Some(kind) = crate::drawing::DrawingToolKind::from_id(tool_id) else {
            return false;
        };
        if times.len() != prices.len() || times.is_empty() {
            return false;
        }
        let points: Vec<crate::drawing::DrawingAnchor> = times
            .iter()
            .zip(prices.iter())
            .map(|(&time_sec, &price)| crate::drawing::DrawingAnchor { time_sec, price })
            .collect();
        let mut obj = crate::drawing::DrawingObject::new(id, kind, points);
        if let Some(rgba) = crate::drawing::parse_hex_color(color_hex) {
            obj.style.color = rgba;
        }
        if line_width.is_finite() && line_width > 0.0 {
            obj.style.line_width = line_width;
        }
        obj.style.line_style = crate::drawing::LineStyleKind::from_u8(line_style);
        obj.text = text.to_string();
        obj.locked = locked;
        obj.hidden = hidden;
        let ok = self.engine.drawings.upsert(obj);
        if ok {
            self.engine.mark_full_dirty();
        }
        ok
    }

    pub fn set_drawing_fill_color(&mut self, id: &str, fill_color_hex: &str, fill_opacity: f32) -> bool {
        let Some(existing) = self.engine.drawings.get(id).cloned() else {
            return false;
        };
        let mut updated = existing;
        if fill_color_hex.is_empty() && fill_opacity < 0.0 {
            updated.style.fill_color = None;
        } else {
            let base = crate::drawing::parse_hex_color(fill_color_hex).unwrap_or(updated.style.color);
            let alpha = if fill_opacity.is_finite() {
                fill_opacity.clamp(0.0, 1.0)
            } else {
                0.14
            };
            updated.style.fill_color = Some([base[0], base[1], base[2], alpha]);
        }
        let ok = self.engine.drawings.upsert(updated);
        if ok {
            self.engine.mark_full_dirty();
        }
        ok
    }

    pub fn remove_drawing(&mut self, id: &str) -> bool {
        let ok = self.engine.drawings.remove(id);
        if ok { self.engine.mark_full_dirty(); }
        ok
    }

    pub fn clear_drawings(&mut self) -> bool {
        let ok = self.engine.drawings.clear();
        if ok { self.engine.mark_full_dirty(); }
        ok
    }

    pub fn drawing_count(&self) -> usize {
        self.engine.drawings.len()
    }

    pub fn undo_drawing(&mut self) -> bool {
        let ok = self.engine.drawings.undo();
        if ok { self.engine.mark_full_dirty(); }
        ok
    }

    pub fn redo_drawing(&mut self) -> bool {
        let ok = self.engine.drawings.redo();
        if ok { self.engine.mark_full_dirty(); }
        ok
    }

    pub fn can_undo_drawing(&self) -> bool {
        self.engine.drawings.can_undo()
    }

    pub fn can_redo_drawing(&self) -> bool {
        self.engine.drawings.can_redo()
    }

    pub fn bring_drawing_to_front(&mut self, id: &str) -> bool {
        let ok = self.engine.drawings.bring_to_front(id);
        if ok { self.engine.mark_full_dirty(); }
        ok
    }

    pub fn send_drawing_to_back(&mut self, id: &str) -> bool {
        let ok = self.engine.drawings.send_to_back(id);
        if ok { self.engine.mark_full_dirty(); }
        ok
    }

    /// Returns `""` on miss, `"<id>:body"` on body hit, or `"<id>:anchor:<index>"` on anchor hit.
    pub fn hit_test_drawing(&self, x_px: f64, y_px: f64, tolerance_logical: f64) -> String {
        match self.engine.hit_test_drawing(x_px, y_px, tolerance_logical) {
            None => String::new(),
            Some(hit) => match hit.part {
                crate::drawing::HitPart::Body => format!("{}:body", hit.id),
                crate::drawing::HitPart::Anchor(idx) => format!("{}:anchor:{}", hit.id, idx),
            },
        }
    }

    pub fn move_drawing_by_px(&mut self, id: &str, anchor_index: i32, dx_px: f64, dy_px: f64) -> bool {
        let anchor = if anchor_index >= 0 { Some(anchor_index as usize) } else { None };
        self.engine.move_drawing_by_px(id, anchor, dx_px, dy_px)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn upsert_trading_line(
        &mut self,
        id: &str,
        is_position: bool,
        price: f64,
        text: &str,
        quantity: &str,
        color_hex: &str,
        line_style: u8,
        line_width: f32,
    ) -> bool {
        let color = crate::drawing::parse_hex_color(color_hex).unwrap_or([0.1608, 0.3843, 1.0, 1.0]);
        let ok = self.engine.overlays.upsert_trading_line(crate::overlay::TradingLineOverlay {
            id: id.to_string(),
            kind: if is_position { crate::overlay::TradingLineKind::Position } else { crate::overlay::TradingLineKind::Order },
            price,
            text: text.to_string(),
            quantity: quantity.to_string(),
            color,
            line_style: crate::drawing::LineStyleKind::from_u8(line_style),
            line_width: if line_width.is_finite() && line_width > 0.0 { line_width } else { 1.0 },
            extend_left: true,
            editable: true,
        });
        if ok { self.engine.mark_full_dirty(); }
        ok
    }

    pub fn remove_trading_line(&mut self, id: &str) -> bool {
        let ok = self.engine.overlays.remove_trading_line(id);
        if ok { self.engine.mark_full_dirty(); }
        ok
    }

    pub fn trading_line_count(&self) -> usize {
        self.engine.overlays.trading_lines().len()
    }

    pub fn upsert_execution_marker(
        &mut self,
        id: &str,
        time_sec: f64,
        price: f64,
        is_buy: bool,
        text: &str,
        color_hex: &str,
    ) -> bool {
        if !time_sec.is_finite() || !price.is_finite() {
            return false;
        }
        let color = crate::drawing::parse_hex_color(color_hex).unwrap_or([0.031, 0.6, 0.506, 1.0]);
        let ok = self.engine.overlays.upsert_execution(crate::overlay::ExecutionMarker {
            id: id.to_string(),
            time_sec: time_sec.round() as i64,
            price,
            direction: if is_buy { crate::overlay::ExecutionDirection::Buy } else { crate::overlay::ExecutionDirection::Sell },
            text: text.to_string(),
            color,
        });
        if ok { self.engine.mark_full_dirty(); }
        ok
    }

    pub fn clear_execution_markers(&mut self) {
        self.engine.overlays.clear_executions();
        self.engine.mark_full_dirty();
    }

    pub fn execution_marker_count(&self) -> usize {
        self.engine.overlays.executions().len()
    }

    pub fn upsert_comparison_series(
        &mut self,
        id: &str,
        symbol: &str,
        times: &[f64],
        values: &[f64],
        color_hex: &str,
        independent_scale: bool,
    ) -> bool {
        if times.len() != values.len() {
            return false;
        }
        let color = crate::drawing::parse_hex_color(color_hex).unwrap_or([1.0, 0.427, 0.0, 1.0]);
        let points = times
            .iter()
            .zip(values.iter())
            .filter(|(&t, _)| t.is_finite())
            .map(|(&t, &v)| (t.round() as i64, v))
            .collect();
        let ok = self.engine.overlays.upsert_comparison(crate::overlay::ComparisonSeriesOverlay {
            id: id.to_string(),
            symbol: symbol.to_string(),
            color,
            independent_scale,
            visible: true,
            points,
        });
        if ok { self.engine.mark_full_dirty(); }
        ok
    }

    pub fn remove_comparison_series(&mut self, id: &str) -> bool {
        let ok = self.engine.overlays.remove_comparison(id);
        if ok { self.engine.mark_full_dirty(); }
        ok
    }

    // -------------------------------------------------------------------------
    // Grid, Watermark, Reference Price Lines, Session Breaks, Countdown, Replay,
    // Multi-Axis, TimeScale Navigation & Analytics Wasm APIs
    // -------------------------------------------------------------------------

    /// Sets TradingView `paneProperties.gridLinesMode` (`"both" | "vert" | "horz" | "none"`).
    pub fn set_grid_lines_mode(&mut self, mode: &str) -> bool {
        self.engine.set_grid_lines_mode(mode)
    }

    pub fn grid_lines_mode(&self) -> String {
        self.engine.grid_lines_mode.as_str().to_owned()
    }

    /// Sets a multi-line chart watermark (`IWatermarkApi`).
    pub fn set_watermark(&mut self, visible: bool, color_hex: &str, primary_text: &str, secondary_text: &str) {
        let color = crate::drawing::parse_hex_color(color_hex)
            .unwrap_or([0.584, 0.596, 0.631, 0.14]);
        let mut lines = Vec::new();
        if !primary_text.is_empty() {
            lines.push(crate::core::chart::WatermarkLine {
                text: primary_text.to_string(),
                font_size: 48.0,
                line_height: 56.0,
                vert_offset: 0.0,
            });
        }
        if !secondary_text.is_empty() {
            lines.push(crate::core::chart::WatermarkLine {
                text: secondary_text.to_string(),
                font_size: 24.0,
                line_height: 30.0,
                vert_offset: 6.0,
            });
        }
        self.engine.set_watermark(visible, color, lines);
    }

    pub fn set_watermark_visible(&mut self, visible: bool) {
        self.engine.set_watermark_visible(visible);
    }

    pub fn clear_watermark(&mut self) {
        self.engine.clear_watermark();
    }

    pub fn set_show_price_line(&mut self, visible: bool) {
        self.engine.price_lines.show_price_line = visible;
        self.engine.mark_full_dirty();
    }

    pub fn set_prev_close_line(&mut self, visible: bool, price: f64, color_hex: &str) {
        self.engine.price_lines.show_prev_close_line = visible;
        self.engine.price_lines.prev_close_price = price.is_finite().then_some(price);
        if let Some(c) = crate::drawing::parse_hex_color(color_hex) {
            self.engine.price_lines.prev_close_color = c;
        }
        self.engine.mark_full_dirty();
    }

    pub fn set_high_low_lines(&mut self, visible: bool, color_hex: &str) {
        self.engine.price_lines.show_high_low_lines = visible;
        if let Some(c) = crate::drawing::parse_hex_color(color_hex) {
            self.engine.price_lines.high_low_color = c;
        }
        self.engine.mark_full_dirty();
    }

    pub fn set_avg_close_line(&mut self, visible: bool, color_hex: &str) {
        self.engine.price_lines.show_avg_close_line = visible;
        if let Some(c) = crate::drawing::parse_hex_color(color_hex) {
            self.engine.price_lines.avg_close_color = c;
        }
        self.engine.mark_full_dirty();
    }

    pub fn set_bid_ask_lines(&mut self, visible: bool, bid: f64, ask: f64, bid_hex: &str, ask_hex: &str) {
        self.engine.price_lines.show_bid_ask_lines = visible;
        self.engine.price_lines.bid_price = bid.is_finite().then_some(bid);
        self.engine.price_lines.ask_price = ask.is_finite().then_some(ask);
        if let Some(c) = crate::drawing::parse_hex_color(bid_hex) {
            self.engine.price_lines.bid_color = c;
        }
        if let Some(c) = crate::drawing::parse_hex_color(ask_hex) {
            self.engine.price_lines.ask_color = c;
        }
        self.engine.mark_full_dirty();
    }

    pub fn set_show_session_breaks(&mut self, visible: bool, color_hex: &str) {
        self.engine.session_breaks.visible = visible;
        if let Some(c) = crate::drawing::parse_hex_color(color_hex) {
            self.engine.session_breaks.color = c;
        }
        self.engine.mark_full_dirty();
    }

    /// Installs a built-in exchange holiday calendar (`US`/`NYSE`/`NASDAQ`, `HKEX`, `CN`, `LSE`, `TSE`, `CME`, `CRYPTO`).
    pub fn set_exchange_calendar(&mut self, exchange_name: &str) -> bool {
        self.engine.set_exchange_calendar(exchange_name)
    }

    /// Enables or disables TradingView-style pre-market / post-market background tinting.
    pub fn set_extended_hours_shading(
        &mut self,
        visible: bool,
        pre_color_hex: &str,
        post_color_hex: &str,
    ) {
        let pre = crate::drawing::parse_hex_color(pre_color_hex);
        let post = crate::drawing::parse_hex_color(post_color_hex);
        self.engine.set_extended_hours_shading(visible, pre, post);
    }

    /// Updates the text annotation on an existing drawing (Note, Callout, Text, PriceLabel, Table, etc.).
    pub fn set_drawing_text(&mut self, id: &str, text: &str) -> bool {
        let ok = self.engine.drawings.set_text(id, text);
        if ok {
            self.engine.mark_full_dirty();
        }
        ok
    }

    /// Configures custom per-level Fib coefficients, colors (comma-separated `#RRGGBB`), and visibility flags (`1`/`0`).
    pub fn set_drawing_fib_levels(
        &mut self,
        id: &str,
        coeffs: &[f64],
        colors_csv: &str,
        visible_flags: &[u8],
    ) -> bool {
        let colors: Vec<[f32; 4]> = colors_csv
            .split(',')
            .map(|s| crate::drawing::parse_hex_color(s.trim()).unwrap_or([0.47, 0.48, 0.53, 1.0]))
            .collect();
        let mut levels = Vec::with_capacity(coeffs.len());
        for (i, &coeff) in coeffs.iter().enumerate() {
            let color = colors.get(i).copied().unwrap_or([0.47, 0.48, 0.53, 1.0]);
            let visible = visible_flags.get(i).copied().unwrap_or(1) != 0;
            levels.push(crate::drawing::FibLevel {
                coeff,
                color,
                visible,
                label: None,
            });
        }
        let ok = self.engine.drawings.set_fib_levels(id, levels);
        if ok {
            self.engine.mark_full_dirty();
        }
        ok
    }

    /// Adds or updates a native Rust built-in technical indicator (`sma`, `ema`, `wma`, `rma`, `vwma`,
    /// `vwap`, `bb`, `kc`, `dc`, `supertrend`, `psar`, `ichimoku`, `rsi`, `macd`, `stoch`, `atr`,
    /// `cci`, `willr`, `obv`, `mom`, `roc`, `mfi`, `adx`).
    pub fn add_builtin_indicator(&mut self, id: &str, kind_name: &str, params: &[f64]) -> bool {
        self.engine.add_builtin_indicator(id, kind_name, params)
    }

    /// Removes a native Rust built-in technical indicator by ID.
    pub fn remove_builtin_indicator(&mut self, id: &str) -> bool {
        self.engine.remove_builtin_indicator(id)
    }

    /// Returns comma-separated IDs of all supported native Rust built-in technical indicators.
    pub fn list_builtin_indicators(&self) -> String {
        crate::indicators::ALL_BUILTIN_INDICATORS
            .iter()
            .map(|k| k.id())
            .collect::<Vec<_>>()
            .join(",")
    }

    pub fn set_show_countdown(&mut self, visible: bool) {
        self.engine.set_show_countdown(visible);
    }

    pub fn update_countdown_at(&mut self, now_sec: f64) -> String {
        self.engine.update_countdown_at(now_sec).unwrap_or("").to_owned()
    }

    /// Native Bar Replay cutoff (`NaN` exits replay).
    pub fn set_replay_cutoff(&mut self, cutoff_sec: f64) -> bool {
        let arg = if cutoff_sec.is_finite() { Some(cutoff_sec.round() as i64) } else { None };
        let ok = self.engine.set_replay_cutoff(arg);
        if ok {
            self.interaction.refresh_crosshair(&mut self.engine);
        }
        ok
    }

    pub fn replay_step_forward(&mut self) -> bool {
        let ok = self.engine.replay_step_forward();
        if ok {
            self.interaction.refresh_crosshair(&mut self.engine);
        }
        ok
    }

    pub fn replay_step_backward(&mut self) -> bool {
        let ok = self.engine.replay_step_backward();
        if ok {
            self.interaction.refresh_crosshair(&mut self.engine);
        }
        ok
    }

    pub fn exit_replay(&mut self) -> bool {
        let ok = self.engine.exit_replay();
        if ok {
            self.interaction.refresh_crosshair(&mut self.engine);
        }
        ok
    }

    pub fn replay_cutoff_time(&self) -> f64 {
        self.engine.replay_cutoff_time().map(|t| t as f64).unwrap_or(f64::NAN)
    }

    pub fn set_left_price_scale_visible(&mut self, visible: bool) {
        self.engine.set_left_price_scale_visible(visible);
    }

    pub fn is_left_price_scale_visible(&self) -> bool {
        self.engine.is_left_price_scale_visible()
    }

    pub fn scroll_to_realtime(&mut self) {
        self.engine.scroll_to_realtime();
        self.interaction.refresh_crosshair(&mut self.engine);
    }

    pub fn scroll_to_time(&mut self, time_sec: f64) -> bool {
        let ok = self.engine.scroll_to_time(time_sec);
        if ok {
            self.interaction.refresh_crosshair(&mut self.engine);
        }
        ok
    }

    pub fn fit_content(&mut self) -> bool {
        let ok = self.engine.fit_content();
        if ok {
            self.interaction.refresh_crosshair(&mut self.engine);
        }
        ok
    }

    pub fn set_min_bar_spacing(&mut self, min_spacing: f64) -> bool {
        self.engine.set_min_bar_spacing(min_spacing)
    }

    pub fn min_bar_spacing(&self) -> f64 {
        self.engine.min_bar_spacing()
    }

    pub fn clone_drawing(&mut self, id: &str, new_id: &str) -> bool {
        let ok = self.engine.drawings.clone_drawing(id, new_id);
        if ok {
            self.engine.mark_full_dirty();
        }
        ok
    }

    pub fn export_drawings_json(&self) -> String {
        self.engine.drawings.export_json()
    }

    pub fn export_bars_csv(&self, visible_only: bool) -> String {
        self.engine.export_bars_csv(visible_only)
    }

    /// Applies a TradingView v29.4.0 `applyOverrides` key-value pair directly inside `rust-charts`.
    pub fn apply_override(&mut self, key: &str, value: &str) -> bool {
        let ok = self.engine.apply_override(key, value);
        if ok {
            self.interaction.refresh_crosshair(&mut self.engine);
        }
        ok
    }

    pub fn set_price_scale_margins(&mut self, top_pct: f64, bottom_pct: f64) -> bool {
        let ok = self.engine.set_price_scale_margins(top_pct, bottom_pct);
        if ok {
            self.interaction.refresh_crosshair(&mut self.engine);
        }
        ok
    }

    pub fn set_drawing_style_flags(
        &mut self,
        id: &str,
        extend_left: bool,
        extend_right: bool,
        reverse: bool,
    ) -> bool {
        let ok = self.engine.drawings.set_style_flags(id, extend_left, extend_right, reverse);
        if ok {
            self.engine.mark_full_dirty();
        }
        ok
    }

    #[allow(clippy::too_many_arguments)]
    pub fn upsert_study_plot(
        &mut self,
        pane_id: &str,
        title: &str,
        overlay_main_pane: bool,
        plot_id: &str,
        times: &[f64],
        values: &[f64],
        color_hex: &str,
        style_code: u8,
    ) -> bool {
        if pane_id.is_empty() || times.len() != values.len() {
            return false;
        }
        let color = crate::drawing::parse_hex_color(color_hex).unwrap_or([0.1608, 0.3843, 1.0, 1.0]);
        let style = match style_code {
            1 => crate::overlay::StudyPlotStyle::Histogram,
            2 => crate::overlay::StudyPlotStyle::Columns,
            3 => crate::overlay::StudyPlotStyle::Circles,
            4 => crate::overlay::StudyPlotStyle::Area,
            _ => crate::overlay::StudyPlotStyle::Line,
        };
        let points: Vec<(i64, f64)> = times
            .iter()
            .zip(values.iter())
            .filter(|(&t, _)| t.is_finite())
            .map(|(&t, &v)| (t.round() as i64, v))
            .collect();
        let plot = crate::overlay::StudyPlot {
            id: plot_id.to_string(),
            title: title.to_string(),
            color,
            line_width: 1.5,
            style,
            visible: true,
            points,
        };
        let mut pane = self
            .engine
            .overlays
            .study_panes()
            .iter()
            .find(|p| p.id == pane_id)
            .cloned()
            .unwrap_or(crate::overlay::StudyPaneOverlay {
                id: pane_id.to_string(),
                title: title.to_string(),
                overlay_main_pane,
                visible: true,
                collapsed: false,
                height_ratio: 0.25,
                scale: crate::overlay::StudyValueScale::default(),
                plots: Vec::new(),
                hlines: Vec::new(),
            });
        pane.overlay_main_pane = overlay_main_pane;
        if let Some(existing) = pane.plots.iter_mut().find(|p| p.id == plot_id) {
            *existing = plot;
        } else {
            pane.plots.push(plot);
        }
        let ok = self.engine.overlays.upsert_study_pane(pane);
        if ok {
            self.engine.mark_full_dirty();
        }
        ok
    }

    pub fn remove_study_pane(&mut self, pane_id: &str) -> bool {
        let ok = self.engine.overlays.remove_study_pane(pane_id);
        if ok {
            self.engine.mark_full_dirty();
        }
        ok
    }

    /// Sets indicator/overlay last-value badges rendered on the main right price axis in Rust.
    pub fn set_axis_price_badges(&mut self, values: &[f64], rgb_colors: &[u32]) {
        let mut badges = Vec::with_capacity(values.len().min(rgb_colors.len()));
        for (i, (&val, &rgb)) in values.iter().zip(rgb_colors.iter()).enumerate() {
            if !val.is_finite() {
                continue;
            }
            let r = ((rgb >> 16) & 0xFF) as f32 / 255.0;
            let g = ((rgb >> 8) & 0xFF) as f32 / 255.0;
            let b = (rgb & 0xFF) as f32 / 255.0;
            badges.push(crate::overlay::AxisPriceBadge {
                id: format!("badge_{i}"),
                value: val,
                color: [r, g, b, 1.0],
            });
        }
        self.engine.overlays.set_axis_badges(badges);
        self.engine.mark_full_dirty();
    }

    pub fn clear_axis_price_badges(&mut self) {
        if !self.engine.overlays.axis_badges().is_empty() {
            self.engine.overlays.clear_axis_badges();
            self.engine.mark_full_dirty();
        }
    }

    /// Computes sub-pane legend `(x, y, maxWidth)` anchors in logical pixels from `rust-charts`.
    pub fn compute_sub_pane_legend_anchors(
        &self,
        pane_ids: Vec<String>,
        script_ids: Vec<String>,
        ys: &[f32],
        heights: &[f32],
        collapsed: &[u8],
    ) -> js_sys::Array {
        let collapsed_bools: Vec<bool> = collapsed.iter().map(|&c| c != 0).collect();
        let anchors = self.engine.compute_sub_pane_legend_anchors(
            &pane_ids,
            &script_ids,
            ys,
            heights,
            &collapsed_bools,
        );
        let arr = js_sys::Array::new();
        for a in anchors {
            let obj = js_sys::Object::new();
            let _ = js_sys::Reflect::set(&obj, &JsValue::from_str("paneId"), &JsValue::from_str(&a.pane_id));
            let _ = js_sys::Reflect::set(&obj, &JsValue::from_str("scriptId"), &JsValue::from_str(&a.script_id));
            let _ = js_sys::Reflect::set(&obj, &JsValue::from_str("x"), &JsValue::from_f64(a.x as f64));
            let _ = js_sys::Reflect::set(&obj, &JsValue::from_str("y"), &JsValue::from_f64(a.y as f64));
            let _ = js_sys::Reflect::set(&obj, &JsValue::from_str("maxWidth"), &JsValue::from_f64(a.max_width as f64));
            arr.push(&obj);
        }
        arr
    }

    /// Capture physical-pixel RGBA without borrowing the chart while readback maps.
    pub fn screenshot_pixels(&mut self) -> Result<js_sys::Promise, JsValue> {
        let shot = self
            .renderer
            .screenshot(&mut self.engine)
            .map_err(|e| JsValue::from_str(&e))?;
        Ok(js_sys::Promise::new(&mut move |resolve, reject| {
            let buffer = shot.buffer.clone();
            let mapped_buffer = buffer.clone();
            let width = shot.width;
            let height = shot.height;
            let stride = shot.padded_bytes_per_row as usize;
            let bgra = matches!(
                shot.format,
                wgpu::TextureFormat::Bgra8Unorm | wgpu::TextureFormat::Bgra8UnormSrgb
            );
            let done = Rc::new(Cell::new(false));
            let map_done = done.clone();
            let map_reject = reject.clone();
            buffer
                .slice(..)
                .map_async(wgpu::MapMode::Read, move |result| {
                    if map_done.replace(true) {
                        return;
                    }
                    let reject = map_reject;
                    if let Err(error) = result {
                        let _ = reject.call1(
                            &JsValue::UNDEFINED,
                            &JsValue::from_str(&format!("screenshot readback failed: {error}")),
                        );
                        return;
                    }
                    let mapped = mapped_buffer.slice(..).get_mapped_range();
                    let mut rgba = vec![0u8; width as usize * height as usize * 4];
                    for row in 0..height as usize {
                        let src = &mapped[row * stride..row * stride + width as usize * 4];
                        let dst =
                            &mut rgba[row * width as usize * 4..(row + 1) * width as usize * 4];
                        dst.copy_from_slice(src);
                        if bgra {
                            for pixel in dst.chunks_exact_mut(4) {
                                pixel.swap(0, 2);
                            }
                        }
                    }
                    drop(mapped);
                    mapped_buffer.unmap();
                    let object = js_sys::Object::new();
                    let _ = js_sys::Reflect::set(
                        &object,
                        &JsValue::from_str("width"),
                        &JsValue::from_f64(width as f64),
                    );
                    let _ = js_sys::Reflect::set(
                        &object,
                        &JsValue::from_str("height"),
                        &JsValue::from_f64(height as f64),
                    );
                    let _ = js_sys::Reflect::set(
                        &object,
                        &JsValue::from_str("pixels"),
                        &js_sys::Uint8Array::from(rgba.as_slice()),
                    );
                    let _ = resolve.call1(&JsValue::UNDEFINED, &object);
                });
            poll_screenshot(shot.device.clone(), done, reject, 1000);
        }))
    }

    /// Renders one frame to the bound `<canvas>`.
    pub fn render(&mut self) {
        match self.renderer.render(&mut self.engine) {
            Ok(()) => {}
            Err(wgpu::SurfaceError::Lost | wgpu::SurfaceError::Outdated) => {
                let w = self.engine.viewport.width.round().max(0.0) as u32;
                let h = self.engine.viewport.height.round().max(0.0) as u32;
                let scale = self.engine.viewport.scale_factor;
                if w > 0 && h > 0 {
                    self.renderer.resize(w, h, scale);
                    self.engine.mark_full_dirty();
                    let _ = self.renderer.render(&mut self.engine);
                }
            }
            Err(err) => {
                web_sys::console::warn_1(&JsValue::from_str(&format!(
                    "rust-charts render error: {err:?}"
                )));
            }
        }
    }

    /// Whether at least one display bar is visible. Use this to distinguish an empty
    /// viewport from a legitimate Unix timestamp of zero.
    pub fn has_visible_data(&self) -> bool {
        self.engine.visible_data_times().is_some()
    }

    /// Returns the Unix timestamp (seconds) of the leftmost currently visible bar, or `0.0` if none.
    pub fn visible_from_time(&self) -> f64 {
        self.engine
            .visible_data_times()
            .map(|range| range.0)
            .unwrap_or(0.0)
    }

    /// Returns the Unix timestamp (seconds) of the rightmost currently visible bar, or `0.0` if none.
    pub fn visible_to_time(&self) -> f64 {
        self.engine
            .visible_data_times()
            .map(|range| range.1)
            .unwrap_or(0.0)
    }

    /// Maps a Unix timestamp (seconds) to a physical X pixel coordinate inside `chart_rect`,
    /// or `NaN` when the series is empty or `time_sec` is non-finite.
    pub fn time_to_x(&self, time_sec: f64) -> f64 {
        self.engine.time_to_x(time_sec)
    }

    /// Maps a physical X pixel coordinate to a Unix timestamp in seconds (extrapolating past edges),
    /// or `NaN` when the series is empty or `x_px` is non-finite.
    pub fn x_to_time(&self, x_px: f64) -> f64 {
        self.engine.x_to_time(x_px)
    }

    /// Display candle nearest a physical X coordinate. Returns an empty array outside the
    /// plot or in unoccupied time-scale slots; never clamps blank space to an edge candle.
    /// A result is [display index, time (seconds), open, high, low, close, volume].
    /// Aggregate volume is NaN because the close-sample builders do not allocate volume.
    pub fn display_candle_at_x(&self, x_px: f64) -> Vec<f64> {
        let chart = self.engine.viewport.chart_rect();
        let len = self.engine.display_len();
        if !x_px.is_finite() || x_px < chart.x as f64 || x_px >= (chart.x + chart.width) as f64 || len == 0 {
            return Vec::new();
        }
        let x_media = (x_px - chart.x as f64) / self.engine.viewport.pixel_ratio_f64();
        let index = self.engine.time_scale.x_to_index_f64(x_media, len, self.engine.viewport.chart_media_width()).round();
        if !index.is_finite() || index < 0.0 || index >= len as f64 { return Vec::new(); }
        display_candle_fields(&self.engine, index as usize)
    }

    /// The current last display candle in the same format as `display_candle_at_x`.
    pub fn last_display_candle(&self) -> Vec<f64> {
        self.engine.display_len().checked_sub(1).map_or_else(Vec::new, |index| display_candle_fields(&self.engine, index))
    }

    /// Maps a price to a physical Y pixel coordinate inside `chart_rect`, or `NaN` if invalid.
    pub fn price_to_y(&self, price: f64) -> f64 {
        self.engine.price_to_y(price)
    }

    /// Maps a physical Y pixel coordinate inside `chart_rect` to a price, or `NaN` if invalid.
    pub fn y_to_price(&self, y_px: f64) -> f64 {
        self.engine.y_to_price(y_px)
    }

    /// Returns `[chart_rect.x, chart_rect.y, chart_rect.width, chart_rect.height, scale_factor]`.
    pub fn chart_bounds(&self) -> Vec<f32> {
        let chart = self.engine.viewport.chart_rect();
        vec![
            chart.x,
            chart.y,
            chart.width,
            chart.height,
            self.engine.viewport.scale_factor,
        ]
    }

    /// Returns `[price_scale.min, price_scale.max]`.
    pub fn visible_price_range(&self) -> Vec<f64> {
        vec![self.engine.price_scale.min, self.engine.price_scale.max]
    }
}
