use std::fmt::Write as _;

use glyphon::{
    Attrs, Buffer, Cache, Color, ColorMode, Family, FontSystem, Metrics, PrepareError, RenderError,
    Resolution, Shaping, SwashCache, TextArea, TextAtlas, TextBounds, TextRenderer, Viewport,
    Weight, Wrap,
};

use crate::core::{pixel_ratio, ChartEngine, Viewport as ChartViewport};

use super::grid_pass::{
    crosshair_price_badge_rect, crosshair_time_badge_rect, last_price_badge_rect,
    layout_main_axis_badges, utc_from_unix, timezone_from_unix,
    AxisTicks, WEIGHT_DAY, WEIGHT_MIN_1, WEIGHT_MONTH, WEIGHT_YEAR,
};

const DEFAULT_FONT_SIZE_LOGICAL: f32 = 12.0;
const LINE_HEIGHT_RATIO: f32 = 16.0 / 12.0;
const LABEL_BOX_WIDTH_LOGICAL: f32 = 160.0;
/// TradingView `TimeAxisWidget` label center Y from time-axis top:
/// `borderSize(1) + offsetSize(5) + paddingTop(3) + fontSize(12) / 2 = 15.0` logical px.
const TIME_LABEL_CENTER_Y_LOGICAL: f32 = 15.0;
/// Minimum horizontal gap between adjacent rendered time labels (logical px).
const TIME_LABEL_MIN_GAP_LOGICAL: f32 = 4.0;
/// TradingView preferred sans-serif font stack (`@691554`) checked once against the system font DB.
const PREFERRED_TV_FONTS: [&str; 4] = ["Trebuchet MS", "Roboto", "Ubuntu", "Segoe UI"];

#[cfg(target_arch = "wasm32")]
const EMBEDDED_FONT_REGULAR: &[u8] = include_bytes!("../../assets/fonts/Inter-Regular.ttf");
#[cfg(target_arch = "wasm32")]
const EMBEDDED_FONT_BOLD: &[u8] = include_bytes!("../../assets/fonts/Inter-Bold.ttf");

const SHORT_MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/// One pooled, reusable glyphon buffer plus the text and weight it currently holds.
/// The buffer is only re-shaped when the label text or bold weight actually changes.
///
/// Note on `glyphon` vs Canvas 2D equivalence: `Weight::BOLD` with `Shaping::Basic` mirrors
/// TradingView's `baseBoldFont()` (`bold 12px ...`) on major time boundaries without allocating.
struct LabelSlot {
    buffer: Buffer,
    text: String,
    bold: bool,
    width: f32,
    left: f32,
    top: f32,
}

impl LabelSlot {
    fn new(font_system: &mut FontSystem, metrics: Metrics, box_w: f32) -> Self {
        let mut buffer = Buffer::new(font_system, metrics);
        buffer.set_wrap(font_system, Wrap::None);
        buffer.set_size(font_system, Some(box_w), Some(metrics.line_height));
        Self {
            buffer,
            text: String::with_capacity(24),
            bold: false,
            width: 0.0,
            left: 0.0,
            top: 0.0,
        }
    }

    /// Sets the label text & weight, re-shaping only when either differs from the cached state.
    fn set(
        &mut self,
        font_system: &mut FontSystem,
        family: Family<'_>,
        text: &str,
        bold: bool,
    ) {
        if self.text == text && self.bold == bold {
            return;
        }
        self.text.clear();
        self.text.push_str(text);
        self.bold = bold;
        let weight = if bold { Weight::BOLD } else { Weight::NORMAL };
        self.buffer.set_text(
            font_system,
            text,
            &Attrs::new().family(family).weight(weight),
            Shaping::Basic,
        );
        self.buffer.shape_until_scroll(font_system, false);
        self.width = self
            .buffer
            .layout_runs()
            .fold(0.0_f32, |w, run| w.max(run.line_w));
    }

    fn rescale(&mut self, font_system: &mut FontSystem, metrics: Metrics, box_w: f32) {
        self.buffer
            .set_metrics_and_size(font_system, metrics, Some(box_w), Some(metrics.line_height));
        // Force a re-shape on next `set`.
        self.text.clear();
        self.width = 0.0;
    }
}

/// Renders right price-axis, bottom time-axis, last-price badge, and crosshair badge labels via `glyphon`.
///
/// Uses a grow-only pool of `glyphon::Buffer`s (one per label slot) that is reused every frame;
/// label strings are formatted into a reusable scratch `String`.
pub struct AxisTextRenderer {
    font_system: FontSystem,
    swash_cache: SwashCache,
    viewport: Viewport,
    atlas: TextAtlas,
    renderer: TextRenderer,
    preferred_font: Option<&'static str>,
    price_slots: Vec<LabelSlot>,
    time_slots: Vec<LabelSlot>,
    last_price_slot: LabelSlot,
    countdown_slot: LabelSlot,
    watermark_slots: Vec<LabelSlot>,
    drawing_slots: Vec<(LabelSlot, Color)>,
    axis_badge_slots: Vec<(LabelSlot, TextBounds)>,
    crosshair_price_slot: LabelSlot,
    crosshair_time_slot: LabelSlot,
    /// Scratch slot for measuring worst-case price width (prevents hover jitter on axis resize).
    measure_price_slot: LabelSlot,
    /// Reusable scratch storing `(left, right)` bounds of accepted time labels for overlap culling.
    placed_time_bounds: Vec<(f32, f32)>,
    /// Reusable scratch storing tick indices sorted by descending weight for overlap culling.
    time_order: Vec<usize>,
    active_price: usize,
    active_time: usize,
    active_watermark: usize,
    active_drawing_labels: usize,
    last_price_active: bool,
    countdown_active: bool,
    crosshair_price_active: bool,
    crosshair_time_active: bool,
    optimal_price_axis_width: f32,
    scratch: String,
    scale_factor: f32,
    font_size_logical: f32,
    _cache: Cache,
}

impl AxisTextRenderer {
    const INITIAL_PRICE_SLOTS: usize = 32;
    const INITIAL_TIME_SLOTS: usize = 32;

    pub fn new(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        format: wgpu::TextureFormat,
        srgb_target: bool,
    ) -> Self {
        let mut font_system = FontSystem::new();
        #[cfg(target_arch = "wasm32")]
        {
            let db = font_system.db_mut();
            db.load_font_data(EMBEDDED_FONT_REGULAR.to_vec());
            db.load_font_data(EMBEDDED_FONT_BOLD.to_vec());
            db.set_sans_serif_family("Inter");
        }
        let preferred_font = select_tv_font(&font_system);
        let swash_cache = SwashCache::new();
        let cache = Cache::new(device);
        let viewport = Viewport::new(device, &cache);
        // UNORM targets take sRGB colors as-is (web semantics); sRGB targets need linearization.
        let color_mode = if srgb_target {
            ColorMode::Accurate
        } else {
            ColorMode::Web
        };
        let mut atlas = TextAtlas::with_color_mode(device, queue, &cache, format, color_mode);
        let renderer =
            TextRenderer::new(&mut atlas, device, wgpu::MultisampleState::default(), None);

        let scale_factor = 1.0;
        let font_size_logical = DEFAULT_FONT_SIZE_LOGICAL;
        let metrics = metrics_for(scale_factor, font_size_logical);
        let box_w = LABEL_BOX_WIDTH_LOGICAL * scale_factor;
        let price_slots = (0..Self::INITIAL_PRICE_SLOTS)
            .map(|_| LabelSlot::new(&mut font_system, metrics, box_w))
            .collect();
        let time_slots = (0..Self::INITIAL_TIME_SLOTS)
            .map(|_| LabelSlot::new(&mut font_system, metrics, box_w))
            .collect();
        let last_price_slot = LabelSlot::new(&mut font_system, metrics, box_w);
        let countdown_slot = LabelSlot::new(&mut font_system, metrics, box_w);
        let crosshair_price_slot = LabelSlot::new(&mut font_system, metrics, box_w);
        let crosshair_time_slot = LabelSlot::new(&mut font_system, metrics, box_w);
        let measure_price_slot = LabelSlot::new(&mut font_system, metrics, box_w);

        Self {
            font_system,
            swash_cache,
            viewport,
            atlas,
            renderer,
            preferred_font,
            price_slots,
            time_slots,
            last_price_slot,
            countdown_slot,
            watermark_slots: Vec::new(),
            drawing_slots: Vec::new(),
            axis_badge_slots: Vec::new(),
            crosshair_price_slot,
            crosshair_time_slot,
            measure_price_slot,
            placed_time_bounds: Vec::with_capacity(64),
            time_order: Vec::with_capacity(64),
            active_price: 0,
            active_time: 0,
            active_watermark: 0,
            active_drawing_labels: 0,
            last_price_active: false,
            countdown_active: false,
            crosshair_price_active: false,
            crosshair_time_active: false,
            optimal_price_axis_width: ChartViewport::DEFAULT_PRICE_AXIS_WIDTH,
            scratch: String::with_capacity(32),
            scale_factor,
            font_size_logical,
            _cache: cache,
        }
    }

    /// Loads TTF/OTF font bytes into `fontdb`, updates the default sans-serif family, and
    /// invalidates cached label slots so subsequent frames shape with the newly loaded font.
    pub fn load_font_bytes(&mut self, bytes: Vec<u8>) {
        if bytes.is_empty() {
            return;
        }
        let prev_count = self.font_system.db().faces().count();
        self.font_system.db_mut().load_font_data(bytes);
        if self.font_system.db().faces().count() > prev_count {
            let new_family = self
                .font_system
                .db()
                .faces()
                .skip(prev_count)
                .find_map(|face| face.families.first().map(|(name, _)| name.clone()));
            if let Some(family) = new_family {
                self.font_system.db_mut().set_sans_serif_family(family);
            }
            self.preferred_font = select_tv_font(&self.font_system);
            for slot in self
                .price_slots
                .iter_mut()
                .chain(self.time_slots.iter_mut())
                .chain(std::iter::once(&mut self.last_price_slot))
                .chain(std::iter::once(&mut self.crosshair_price_slot))
                .chain(std::iter::once(&mut self.crosshair_time_slot))
                .chain(std::iter::once(&mut self.measure_price_slot))
            {
                slot.text.clear();
                slot.width = 0.0;
            }
        }
    }

    #[inline]
    fn font_family(&self) -> Family<'static> {
        match self.preferred_font {
            Some(name) => Family::Name(name),
            None => Family::SansSerif,
        }
    }

    /// Optimal logical price-axis width measured from the latest prepared labels.
    #[inline]
    pub fn optimal_price_axis_width_media(&self) -> f32 {
        self.optimal_price_axis_width
    }

    fn apply_scale(&mut self, scale_factor: f32, font_size_logical: f32) {
        let font_size = if font_size_logical.is_finite() && font_size_logical > 0.0 {
            font_size_logical
        } else {
            DEFAULT_FONT_SIZE_LOGICAL
        };
        if (scale_factor - self.scale_factor).abs() < f32::EPSILON
            && (font_size - self.font_size_logical).abs() < f32::EPSILON
        {
            return;
        }
        self.scale_factor = scale_factor;
        self.font_size_logical = font_size;
        let metrics = metrics_for(scale_factor, font_size);
        let box_w = LABEL_BOX_WIDTH_LOGICAL * scale_factor;
        for slot in self
            .price_slots
            .iter_mut()
            .chain(self.time_slots.iter_mut())
            .chain(std::iter::once(&mut self.last_price_slot))
            .chain(std::iter::once(&mut self.crosshair_price_slot))
            .chain(std::iter::once(&mut self.crosshair_time_slot))
            .chain(std::iter::once(&mut self.measure_price_slot))
        {
            slot.rescale(&mut self.font_system, metrics, box_w);
        }
    }

    /// Measures the crosshair time badge text width in physical pixels (zero allocation, cached in
    /// `crosshair_time_slot`) so `GridPass` and `AxisTextRenderer` share the exact dynamic badge width.
    pub fn measure_crosshair_time_width(&mut self, engine: &ChartEngine, scale_factor: f32) -> f32 {
        if !engine.crosshair.visible {
            return 0.0;
        }
        let Some(ts) = engine.crosshair.time else {
            return 0.0;
        };
        let sf = pixel_ratio(scale_factor);
        self.apply_scale(sf, engine.theme.font_size);
        let family = self.font_family();
        self.scratch.clear();
        format_crosshair_time_in_timezone(&mut self.scratch, ts, engine.timezone);
        self.crosshair_time_slot
            .set(&mut self.font_system, family, &self.scratch, false);
        self.crosshair_time_slot.width
    }

    /// Lays out all axis labels (regular ticks, last-price badge, and crosshair badges) for this
    /// frame and uploads glyphs to the atlas.
    #[allow(clippy::too_many_arguments)]
    pub fn prepare(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        engine: &ChartEngine,
        ticks: &AxisTicks,
        width: u32,
        height: u32,
        scale_factor: f32,
    ) -> Result<(), PrepareError> {
        let sf = pixel_ratio(scale_factor);
        self.apply_scale(sf, engine.theme.font_size);
        self.viewport.update(queue, Resolution { width, height });

        let family = self.font_family();
        let metrics = metrics_for(sf, self.font_size_logical);
        let box_w = LABEL_BOX_WIDTH_LOGICAL * sf;
        let line_h = metrics.line_height;
        let vp = &engine.viewport;
        let chart = vp.chart_rect();
        let price_axis = vp.price_axis_rect();
        let time_axis = vp.time_axis_rect();

        let last_price_info = last_price_badge_rect(engine, sf);
        let last_price_badge = last_price_info.map(|(r, _, _)| r);
        let price_badge = crosshair_price_badge_rect(engine, sf);
        let placed_axis_badges = layout_main_axis_badges(engine, sf);
        let ch_time_w = if engine.crosshair.visible && engine.crosshair.time.is_some() {
            self.measure_crosshair_time_width(engine, sf)
        } else {
            0.0
        };
        let time_badge = crosshair_time_badge_rect(engine, sf, ch_time_w);
        let price_left_pad = ChartViewport::PRICE_AXIS_TEXT_LEFT_LOGICAL * sf;

        // ---- regular price labels (suppressed where overlapping last-price, countdown, or crosshair badge) ----
        let countdown_band = if engine.countdown.visible && engine.countdown.text.is_some() {
            last_price_badge.map(|b| (b.bottom() + 1.0 * sf, b.bottom() + 1.0 * sf + line_h))
        } else {
            None
        };
        let decimals = axis_precision(engine, decimals_for_step(ticks.price_step));
        let mut max_price_w_phys = 0.0_f32;
        let mut np = 0;
        for (&price, &y) in ticks.prices.iter().zip(ticks.price_ys.iter()) {
            if y < chart.y || y > chart.bottom() || price_axis.width <= 0.0 {
                continue;
            }
            let top = (y - line_h * 0.5)
                .clamp(price_axis.y, (price_axis.bottom() - line_h).max(price_axis.y));
            if let Some(badge) = price_badge {
                if top < badge.bottom() && top + line_h > badge.y {
                    continue;
                }
            }
            if let Some(badge) = last_price_badge {
                if top < badge.bottom() && top + line_h > badge.y {
                    continue;
                }
            }
            if let Some((cd_top, cd_bot)) = countdown_band {
                if top < cd_bot && top + line_h > cd_top {
                    continue;
                }
            }
            if placed_axis_badges.iter().any(|b| top < b.rect.bottom() && top + line_h > b.rect.y) {
                continue;
            }
            if np == self.price_slots.len() {
                self.price_slots
                    .push(LabelSlot::new(&mut self.font_system, metrics, box_w));
            }
            self.scratch.clear();
            format_engine_price(&mut self.scratch, engine, price, decimals);
            let slot = &mut self.price_slots[np];
            slot.set(&mut self.font_system, family, &self.scratch, false);
            max_price_w_phys = max_price_w_phys.max(slot.width);
            slot.left = price_axis.x + price_left_pad;
            slot.top = top;
            np += 1;
        }
        self.active_price = np;

        // Measure digit-normalized worst-case width (replacing all ASCII digits with `'8'` and `'0'`)
        // so proportional fonts (such as Inter) never oscillate `price_axis_width` as digits change
        // during panning, live ticks, or crosshair movement.
        let sample_price = axis_display_value(&engine.price_scale, engine.price_scale.max).abs()
            .max(axis_display_value(&engine.price_scale, engine.price_scale.min).abs());
        if sample_price.is_finite() {
            let full_dec = axis_precision(engine, crosshair_price_decimals(sample_price, ticks.price_step));
            self.scratch.clear();
            format_engine_display_value(&mut self.scratch, engine, sample_price, full_dec);
            // Safety: replacing ASCII '0'..='9' with ASCII '8'/'0' preserves valid UTF-8.
            unsafe {
                for b in self.scratch.as_bytes_mut() {
                    if b.is_ascii_digit() {
                        *b = b'8';
                    }
                }
            }
            self.measure_price_slot
                .set(&mut self.font_system, family, &self.scratch, false);
            max_price_w_phys = max_price_w_phys.max(self.measure_price_slot.width);
            unsafe {
                for b in self.scratch.as_bytes_mut() {
                    if *b == b'8' {
                        *b = b'0';
                    }
                }
            }
            self.measure_price_slot
                .set(&mut self.font_system, family, &self.scratch, false);
            max_price_w_phys = max_price_w_phys.max(self.measure_price_slot.width);
        }

        // ---- last-price badge label (suppressed if crosshair price badge overlaps it) ----
        self.last_price_active = false;
        let last_price_bounds = if let Some((badge, last_close, _)) = last_price_info {
            let occluded_by_crosshair = price_badge
                .is_some_and(|ch_b| badge.y < ch_b.bottom() && badge.bottom() > ch_b.y);
            if !occluded_by_crosshair {
                let lp_dec = axis_precision(engine, crosshair_price_decimals(axis_display_value(&engine.price_scale, last_close), ticks.price_step));
                self.scratch.clear();
                format_engine_price(&mut self.scratch, engine, last_close, lp_dec);
                self.last_price_slot
                    .set(&mut self.font_system, family, &self.scratch, false);
                max_price_w_phys = max_price_w_phys.max(self.last_price_slot.width);
                self.last_price_slot.left = badge.x + price_left_pad;
                self.last_price_slot.top = badge.y + ((badge.height - line_h) * 0.5).max(0.0);
                self.last_price_active = true;
                Some(TextBounds {
                    left: badge.x.floor() as i32,
                    top: badge.y.floor() as i32,
                    right: badge.right().ceil() as i32,
                    bottom: badge.bottom().ceil() as i32,
                })
            } else {
                None
            }
        } else {
            None
        };

        // ---- crosshair price badge label (full series precision, TV `Bd` @2031700) ----
        self.crosshair_price_active = false;
        let crosshair_price_bounds = if let Some(badge) = price_badge {
            if engine.crosshair.price.is_finite() {
                let ch_dec = axis_precision(engine, crosshair_price_decimals(axis_display_value(&engine.price_scale, engine.crosshair.price), ticks.price_step));
                self.scratch.clear();
                format_engine_price(&mut self.scratch, engine, engine.crosshair.price, ch_dec);
                self.crosshair_price_slot
                    .set(&mut self.font_system, family, &self.scratch, false);
                max_price_w_phys = max_price_w_phys.max(self.crosshair_price_slot.width);
                self.crosshair_price_slot.left = badge.x + price_left_pad;
                self.crosshair_price_slot.top =
                    badge.y + ((badge.height - line_h) * 0.5).max(0.0);
                self.crosshair_price_active = true;
                Some(TextBounds {
                    left: badge.x.floor() as i32,
                    top: badge.y.floor() as i32,
                    right: badge.right().ceil() as i32,
                    bottom: badge.bottom().ceil() as i32,
                })
            } else {
                None
            }
        } else {
            None
        };

        self.optimal_price_axis_width =
            ChartViewport::optimal_price_axis_width_media(max_price_w_phys / sf);

        // ---- time labels (hierarchical format, bold major boundaries, descending-weight culling) ----
        let candles = engine.display_candles();
        let mut nt = 0;
        self.placed_time_bounds.clear();
        self.time_order.clear();
        if time_axis.height > 0.0 && !ticks.time_indices.is_empty() {
            let count = ticks.time_indices.len();
            self.time_order.extend(0..count);
            // Sort by descending weight (ties left-to-right) so major boundaries always win culling.
            self.time_order.sort_unstable_by(|&a, &b| {
                ticks.time_weights[b]
                    .cmp(&ticks.time_weights[a])
                    .then_with(|| a.cmp(&b))
            });
            let min_gap = TIME_LABEL_MIN_GAP_LOGICAL * sf;
            let time_top = (time_axis.y + TIME_LABEL_CENTER_Y_LOGICAL * sf - line_h * 0.5)
                .clamp(time_axis.y, (time_axis.bottom() - line_h).max(time_axis.y));

            for i in 0..self.time_order.len() {
                let ti = self.time_order[i];
                let idx = ticks.time_indices[ti];
                let x = ticks.time_xs[ti];
                let weight = ticks.time_weights[ti];
                let bold = ticks.time_bold[ti];
                let Some(candle) = candles.get(idx) else {
                    continue;
                };
                if nt == self.time_slots.len() {
                    self.time_slots
                        .push(LabelSlot::new(&mut self.font_system, metrics, box_w));
                }
                self.scratch.clear();
                format_time_label_for_weight_in_timezone(&mut self.scratch, candle.time, weight, engine.timezone);
                let slot = &mut self.time_slots[nt];
                slot.set(&mut self.font_system, family, &self.scratch, bold);
                let left = (x - slot.width * 0.5).round();
                let right = left + slot.width;
                if let Some(badge) = time_badge {
                    if left < badge.right() && right > badge.x {
                        continue;
                    }
                }
                if self
                    .placed_time_bounds
                    .iter()
                    .any(|&(pl, pr)| left < pr + min_gap && right + min_gap > pl)
                {
                    continue;
                }
                slot.left = left;
                slot.top = time_top;
                self.placed_time_bounds.push((left, right));
                nt += 1;
            }
        }
        self.active_time = nt;

        // ---- crosshair time badge label ----
        self.crosshair_time_active = false;
        let crosshair_time_bounds = if let (Some(badge), Some(ts)) = (time_badge, engine.crosshair.time)
        {
            self.scratch.clear();
            format_crosshair_time_in_timezone(&mut self.scratch, ts, engine.timezone);
            self.crosshair_time_slot
                .set(&mut self.font_system, family, &self.scratch, false);
            self.crosshair_time_slot.left =
                (badge.x + (badge.width - self.crosshair_time_slot.width) * 0.5).round();
            self.crosshair_time_slot.top = badge.y + ((badge.height - line_h) * 0.5).max(0.0);
            self.crosshair_time_active = true;
            Some(TextBounds {
                left: badge.x.floor() as i32,
                top: badge.y.floor() as i32,
                right: badge.right().ceil() as i32,
                bottom: badge.bottom().ceil() as i32,
            })
        } else {
            None
        };

        // ---- bar-close countdown label under last-price badge (suppressed if crosshair overlaps it) ----
        self.countdown_active = false;
        let countdown_bounds = if engine.countdown.visible {
            if let (Some(badge), Some(cd_text)) = (last_price_badge, engine.countdown.text.as_deref()) {
                let cd_top = badge.bottom() + 1.0 * sf;
                let occluded_by_crosshair = price_badge
                    .is_some_and(|ch_b| cd_top < ch_b.bottom() && cd_top + line_h > ch_b.y);
                if !occluded_by_crosshair && cd_top + line_h <= price_axis.bottom() {
                    self.countdown_slot
                        .set(&mut self.font_system, family, cd_text, false);
                    self.countdown_slot.left = badge.x + price_left_pad;
                    self.countdown_slot.top = cd_top;
                    self.countdown_active = true;
                    Some(TextBounds {
                        left: price_axis.x.floor() as i32,
                        top: cd_top.floor() as i32,
                        right: price_axis.right().ceil() as i32,
                        bottom: price_axis.bottom().ceil() as i32,
                    })
                } else {
                    None
                }
            } else {
                None
            }
        } else {
            None
        };

        // ---- centered chart watermark lines (IWatermarkApi) ----
        let chart = engine.viewport.chart_rect();
        let mut nw = 0usize;
        if engine.watermark.visible && !engine.watermark.lines.is_empty() && chart.width > 0.0 && chart.height > 0.0 {
            let total_h: f32 = engine
                .watermark
                .lines
                .iter()
                .map(|l| (l.line_height.max(l.font_size).max(12.0) + l.vert_offset) * sf)
                .sum();
            let mut cur_y = chart.y + (chart.height - total_h) * 0.5;
            for line in &engine.watermark.lines {
                if line.text.is_empty() {
                    continue;
                }
                let wm_fs = (line.font_size.max(12.0) * sf).round();
                let wm_lh = (line.line_height.max(line.font_size).max(12.0) * sf).round();
                let wm_metrics = Metrics::new(wm_fs, wm_lh);
                if nw == self.watermark_slots.len() {
                    self.watermark_slots
                        .push(LabelSlot::new(&mut self.font_system, wm_metrics, chart.width));
                } else {
                    self.watermark_slots[nw].rescale(&mut self.font_system, wm_metrics, chart.width);
                }
                let slot = &mut self.watermark_slots[nw];
                slot.set(&mut self.font_system, family, &line.text, true);
                slot.left = (chart.x + (chart.width - slot.width) * 0.5).round();
                slot.top = (cur_y + line.vert_offset * sf).round();
                cur_y += wm_lh + line.vert_offset * sf;
                nw += 1;
            }
        }
        self.active_watermark = nw;

        // ---- on-canvas drawing text annotations (Fib levels, Risk/Reward stats, Measure, Notes/Callouts/Tables) ----
        let mut nd = 0usize;
        if !engine.drawings.is_empty() && chart.width > 0.0 && chart.height > 0.0 {
            let dpr = (sf as f64).max(1.0);
            for drawing in engine.drawings.drawings() {
                if !engine.drawings.is_effectively_visible(drawing) {
                    continue;
                }
                let prim = crate::drawing::compute_drawing_primitives(drawing, engine, dpr);
                for ann in prim.annotations {
                    if ann.text.is_empty() || !ann.x.is_finite() || !ann.y.is_finite() {
                        continue;
                    }
                    let ax = ann.x as f32;
                    let ay = ann.y as f32;
                    if ax > chart.right() || ay > chart.bottom() || ay < chart.y - 32.0 * sf {
                        continue;
                    }
                    let ann_metrics = metrics_for(sf, ann.font_size.max(9.0));
                    let ann_box_w = (chart.width * 0.8).max(180.0 * sf);
                    if nd == self.drawing_slots.len() {
                        self.drawing_slots.push((
                            LabelSlot::new(&mut self.font_system, ann_metrics, ann_box_w),
                            to_glyph_color(ann.color),
                        ));
                    } else {
                        self.drawing_slots[nd].1 = to_glyph_color(ann.color);
                    }
                    let slot = &mut self.drawing_slots[nd].0;
                    slot.set(&mut self.font_system, family, &ann.text, ann.bold);
                    slot.left = ax.clamp(chart.x + 2.0 * sf, (chart.right() - 24.0 * sf).max(chart.x));
                    slot.top = ay.clamp(chart.y + 2.0 * sf, (chart.bottom() - ann_metrics.line_height).max(chart.y));
                    nd += 1;
                }
            }
        }
        self.active_drawing_labels = nd;

        let color = to_glyph_color(engine.theme.text_muted);
        let last_price_text_color = to_glyph_color(engine.theme.last_price_badge_text);
        let badge_text_color = to_glyph_color(engine.theme.crosshair_badge_text);
        let watermark_color = to_glyph_color(engine.watermark.color);
        let chart_bounds = TextBounds {
            left: chart.x as i32,
            top: chart.y as i32,
            right: chart.right().ceil() as i32,
            bottom: chart.bottom().ceil() as i32,
        };
        let price_bounds = TextBounds {
            left: price_axis.x as i32,
            top: price_axis.y as i32,
            right: price_axis.right().ceil() as i32,
            bottom: price_axis.bottom().ceil() as i32,
        };
        let time_bounds = TextBounds {
            left: time_axis.x as i32,
            top: time_axis.y as i32,
            right: time_axis.right().ceil() as i32,
            bottom: time_axis.bottom().ceil() as i32,
        };

        let watermark_areas = self.watermark_slots[..nw].iter().map(|s| TextArea {
            buffer: &s.buffer,
            left: s.left,
            top: s.top,
            scale: 1.0,
            bounds: chart_bounds,
            default_color: watermark_color,
            custom_glyphs: &[],
        });
        let drawing_areas = self.drawing_slots[..nd].iter().map(|(s, col)| TextArea {
            buffer: &s.buffer,
            left: s.left,
            top: s.top,
            scale: 1.0,
            bounds: chart_bounds,
            default_color: *col,
            custom_glyphs: &[],
        });
        let price_areas = self.price_slots[..np].iter().map(|s| TextArea {
            buffer: &s.buffer,
            left: s.left,
            top: s.top,
            scale: 1.0,
            bounds: price_bounds,
            default_color: color,
            custom_glyphs: &[],
        });
        let time_areas = self.time_slots[..nt].iter().map(|s| TextArea {
            buffer: &s.buffer,
            left: s.left,
            top: s.top,
            scale: 1.0,
            bounds: time_bounds,
            default_color: color,
            custom_glyphs: &[],
        });
        let nb = placed_axis_badges.len();
        for (i, b) in placed_axis_badges.iter().enumerate() {
            if i == self.axis_badge_slots.len() {
                self.axis_badge_slots.push((
                    LabelSlot::new(&mut self.font_system, metrics, box_w),
                    price_bounds,
                ));
            }
            let b_dec = axis_precision(engine, crosshair_price_decimals(axis_display_value(&engine.price_scale, b.value), ticks.price_step));
            self.scratch.clear();
            format_engine_price(&mut self.scratch, engine, b.value, b_dec);
            let (slot, bounds) = &mut self.axis_badge_slots[i];
            slot.set(&mut self.font_system, family, &self.scratch, false);
            max_price_w_phys = max_price_w_phys.max(slot.width);
            slot.left = b.rect.x + price_left_pad;
            slot.top = b.rect.y + ((b.rect.height - line_h) * 0.5).max(0.0);
            *bounds = TextBounds {
                left: b.rect.x.floor() as i32,
                top: b.rect.y.floor() as i32,
                right: b.rect.right().ceil() as i32,
                bottom: b.rect.bottom().ceil() as i32,
            };
        }

        let last_price_area = last_price_bounds.map(|bounds| TextArea {
            buffer: &self.last_price_slot.buffer,
            left: self.last_price_slot.left,
            top: self.last_price_slot.top,
            scale: 1.0,
            bounds,
            default_color: last_price_text_color,
            custom_glyphs: &[],
        });
        let countdown_area = countdown_bounds.map(|bounds| TextArea {
            buffer: &self.countdown_slot.buffer,
            left: self.countdown_slot.left,
            top: self.countdown_slot.top,
            scale: 1.0,
            bounds,
            default_color: color,
            custom_glyphs: &[],
        });
        let crosshair_price_area = crosshair_price_bounds.map(|bounds| TextArea {
            buffer: &self.crosshair_price_slot.buffer,
            left: self.crosshair_price_slot.left,
            top: self.crosshair_price_slot.top,
            scale: 1.0,
            bounds,
            default_color: badge_text_color,
            custom_glyphs: &[],
        });
        let crosshair_time_area = crosshair_time_bounds.map(|bounds| TextArea {
            buffer: &self.crosshair_time_slot.buffer,
            left: self.crosshair_time_slot.left,
            top: self.crosshair_time_slot.top,
            scale: 1.0,
            bounds,
            default_color: badge_text_color,
            custom_glyphs: &[],
        });

        let axis_badge_areas = self.axis_badge_slots[..nb].iter().map(|(s, bounds)| TextArea {
            buffer: &s.buffer,
            left: s.left,
            top: s.top,
            scale: 1.0,
            bounds: *bounds,
            default_color: badge_text_color,
            custom_glyphs: &[],
        });

        self.renderer.prepare(
            device,
            queue,
            &mut self.font_system,
            &mut self.atlas,
            &self.viewport,
            watermark_areas
                .chain(drawing_areas)
                .chain(price_areas)
                .chain(time_areas)
                .chain(axis_badge_areas)
                .chain(last_price_area)
                .chain(countdown_area)
                .chain(crosshair_price_area)
                .chain(crosshair_time_area),
            &mut self.swash_cache,
        )
    }

    /// Draws the prepared labels into `pass`.
    pub fn draw(&self, pass: &mut wgpu::RenderPass<'_>) -> Result<(), RenderError> {
        self.renderer.render(&self.atlas, &self.viewport, pass)
    }

    /// Evicts glyphs not used in the last frame from the atlas.
    pub fn trim(&mut self) {
        self.atlas.trim();
    }

    /// Number of labels prepared in the last frame `(price, time)` (including badges).
    pub fn active_labels(&self) -> (usize, usize) {
        (
            self.active_price
                + usize::from(self.last_price_active)
                + usize::from(self.crosshair_price_active),
            self.active_time + usize::from(self.crosshair_time_active),
        )
    }
}

fn select_tv_font(font_system: &FontSystem) -> Option<&'static str> {
    let db = font_system.db();
    PREFERRED_TV_FONTS.iter().copied().find(|&candidate| {
        db.faces()
            .any(|face| face.families.iter().any(|(name, _)| name.eq_ignore_ascii_case(candidate)))
    })
}

#[inline]
fn metrics_for(scale_factor: f32, font_size_logical: f32) -> Metrics {
    let fs = font_size_logical * scale_factor;
    Metrics::new(fs, (fs * LINE_HEIGHT_RATIO).ceil())
}

#[inline]
fn to_glyph_color(c: [f32; 4]) -> Color {
    let q = |v: f32| (v.clamp(0.0, 1.0) * 255.0).round() as u8;
    Color::rgba(q(c[0]), q(c[1]), q(c[2]), q(c[3]))
}

/// Number of decimals needed to display ticks spaced `step` apart exactly.
fn axis_display_value(scale: &crate::core::PriceScale, price: f64) -> f64 {
    if scale.relative_mode.is_some() { scale.display_value(price) } else { price }
}

// Relative axes format transformed values using their own percentage/index precision.
fn axis_precision(engine: &crate::core::ChartEngine, fallback: usize) -> usize {
    if engine.price_scale.relative_mode.is_some() { fallback } else { engine.symbol_price_precision.unwrap_or(fallback) }
}

fn format_engine_price(out: &mut String, engine: &crate::core::ChartEngine, price: f64, decimals: usize) {
    format_engine_display_value(out, engine, axis_display_value(&engine.price_scale, price), decimals);
}

fn format_engine_display_value(out: &mut String, engine: &crate::core::ChartEngine, value: f64, decimals: usize) {
    if engine.price_scale.relative_mode.is_none() {
        if let Some(rule) = engine.price_scale.variable_tick_format_rule(value) {
            let tick = rule.minmov as f64 / rule.pricescale as f64;
            let rounded = (value.abs() * rule.pricescale as f64 / rule.minmov as f64).round() * tick;
            if rounded.is_finite() {
                if engine.symbol_fractional_format.is_none() {
                    if value < 0.0 { out.push('−'); }
                    let precision = (rule.pricescale as f64).log10().ceil().max(0.0) as usize;
                    format_axis_display_value(out, &engine.price_scale, rounded, precision);
                    return;
                }
            }
        }
        if let Some(mut format) = engine.symbol_fractional_format {
            if let Some(rule) = engine.price_scale.variable_tick_format_rule(value) {
                format.minmov = rule.minmov;
                format.pricescale = rule.pricescale;
                format.minmove2 = rule.minmove2;
                format.increments_per_unit = rule.pricescale / rule.minmov;
                if format.increments_per_unit == 0 { return; }
            }
            let scaled = value.abs() * format.increments_per_unit as f64;
            if scaled.is_finite() && scaled <= 9_007_199_254_740_991.0 {
                let ticks = scaled.round() as u64;
                let whole = ticks / format.increments_per_unit;
                let remainder = ticks % format.increments_per_unit;
                let denominator = format.pricescale / format.minmove2.max(1);
                let width = (denominator as f64).log10().ceil() as usize;
                let sign = if value < 0.0 { "−" } else { "" };
                if let Some(fraction) = remainder.checked_div(format.minmove2) {
                    let sub = (remainder % format.minmove2) * 10 / format.minmove2;
                    let _ = write!(out, "{sign}{whole}'{fraction:0width$}'{sub}");
                } else {
                    let mapped = match format.pricescale {
                        2 => [0, 5][remainder as usize],
                        4 => [0, 2, 5, 7][remainder as usize],
                        _ => remainder,
                    } * format.minmov;
                    let _ = write!(out, "{sign}{whole}'{mapped:0width$}");
                }
                return;
            }
            let _ = write!(out, "{value}");
            return;
        }
        if engine.symbol_price_precision.is_some() {
            if let Some((minmov, pricescale)) = engine.price_scale.decimal_tick() {
                let tick = minmov as f64 / pricescale as f64;
                let rounded = (value.abs() / tick).round() * tick;
                if rounded.is_finite() {
                    if value < 0.0 { out.push('−'); }
                    format_axis_display_value(out, &engine.price_scale, rounded, decimals);
                    return;
                }
            }
        }
    }
    format_axis_display_value(out, &engine.price_scale, value, decimals);
}

#[cfg(test)]
fn format_axis_price(out: &mut String, scale: &crate::core::PriceScale, price: f64, decimals: usize) {
    format_axis_display_value(out, scale, axis_display_value(scale, price), decimals);
}

fn format_axis_display_value(out: &mut String, scale: &crate::core::PriceScale, value: f64, decimals: usize) {
    use crate::core::price_scale::RelativeScaleMode;
    let decimals = if scale.relative_mode.is_some() { decimals.max(2) } else { decimals };
    // Avoid a negative zero when the displayed value rounds to zero.
    let value = if value.abs() < 0.5 * 10.0_f64.powi(-(decimals as i32)) { 0.0 } else { value };
    let _ = write!(out, "{value:.decimals$}");
    if scale.relative_mode == Some(RelativeScaleMode::Percentage) { out.push('%'); }
}

pub fn decimals_for_step(step: f64) -> usize {
    if !step.is_finite() || step <= 0.0 {
        return 2;
    }
    let mut s = step;
    let mut d = 0;
    while d < 12 {
        let r = s.round();
        if r >= 1.0 && (s - r).abs() <= 1e-6 * s {
            break;
        }
        s *= 10.0;
        d += 1;
    }
    d
}

/// Full series display precision for crosshair & last-price badges (`Bd` `@2031700`), ensuring
/// coarse grid steps (e.g. BTC `step = 500`) never truncate decimal digits on active price badges.
pub fn crosshair_price_decimals(price: f64, price_step: f64) -> usize {
    let step_dec = decimals_for_step(price_step);
    let abs_p = price.abs();
    if !abs_p.is_finite() || abs_p == 0.0 {
        return step_dec.max(2);
    }
    if abs_p >= 1.0 {
        step_dec.max(2)
    } else {
        let mag_dec = (-abs_p.log10().floor()).max(0.0) as usize + 3;
        step_dec.max(mag_dec.min(8))
    }
}

/// Formats a UTC unix timestamp according to TradingView's hierarchical `TickMarkWeight`
/// (`formatLabelImpl` `@2010460`):
/// - `>= 70` (Year): `"YYYY"`
/// - `>= 60` (Month): short month (`"Jan"`..`"Dec"`)
/// - `>= 40` (Day): day of month (`"1"`..`"31"`)
/// - `>= 20` (Hour/Min): `"HH:MM"`
/// - `< 20` (Second/ms): `"HH:MM:SS"`
pub fn format_time_label_for_weight(out: &mut String, unix_secs: i64, weight: u8) {
    format_time_label_for_weight_in_timezone(out, unix_secs, weight, chrono_tz::UTC);
}

pub fn format_time_label_for_weight_in_timezone(out: &mut String, unix_secs: i64, weight: u8, timezone: chrono_tz::Tz) {
    let dt = timezone_from_unix(unix_secs, timezone);
    if weight >= WEIGHT_YEAR {
        let _ = write!(out, "{}", dt.year);
    } else if weight >= WEIGHT_MONTH {
        let m_idx = (dt.month.saturating_sub(1) as usize).min(11);
        out.push_str(SHORT_MONTHS[m_idx]);
    } else if weight >= WEIGHT_DAY - 10 {
        let _ = write!(out, "{}", dt.day);
    } else if weight >= WEIGHT_MIN_1 {
        let _ = write!(out, "{:02}:{:02}", dt.hour, dt.minute);
    } else {
        let _ = write!(out, "{:02}:{:02}:{:02}", dt.hour, dt.minute, dt.second);
    }
}

/// Formats a UTC unix timestamp as `HH:MM`, or `MM-DD` at day boundaries / for daily+ steps.
pub fn format_time_label(out: &mut String, unix_secs: i64, step_secs: i64) {
    let dt = utc_from_unix(unix_secs);
    let sod = unix_secs.rem_euclid(86_400);
    if sod == 0 || step_secs >= 86_400 {
        let _ = write!(out, "{:02}-{:02}", dt.month, dt.day);
    } else {
        let _ = write!(out, "{:02}:{:02}", dt.hour, dt.minute);
    }
}

/// Formats a UTC unix timestamp for the crosshair time-axis badge as `MM-DD HH:MM`.
pub fn format_crosshair_time(out: &mut String, unix_secs: i64) {
    format_crosshair_time_in_timezone(out, unix_secs, chrono_tz::UTC);
}

pub fn format_crosshair_time_in_timezone(out: &mut String, unix_secs: i64, timezone: chrono_tz::Tz) {
    let dt = timezone_from_unix(unix_secs, timezone);
    let _ = write!(
        out,
        "{:02}-{:02} {:02}:{:02}",
        dt.month, dt.day, dt.hour, dt.minute
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fractional_symbol_format_and_relative_axes() {
        use crate::core::{ChartEngine, Viewport};
        use crate::core::price_scale::RelativeScaleMode;
        use crate::data::{CandleSeries, ChartTheme};
        let mut engine = ChartEngine::new(CandleSeries::new(), Viewport::new(800., 600., 1.), ChartTheme::dark());
        for (minmov, scale, sub, price, expected) in [
            (1., 32., 0., 123.5, "123'16"),
            (1., 32., 0., -123.999, "−124'00"),
            (1., 128., 4., 100.0390625, "100'01'2"),
            (1., 4., 0., 2.75, "2'7"),
            (2., 32., 0., 1.5, "1'16"),
        ] {
            assert!(engine.set_symbol_fractional_format(minmov, scale, sub));
            let mut text = String::new();
            format_engine_price(&mut text, &engine, price, 2);
            assert_eq!(text, expected);
        }
        engine.price_scale.relative_mode = Some(RelativeScaleMode::Percentage);
        engine.price_scale.set_relative_base(100.);
        let mut text = String::new();
        format_engine_price(&mut text, &engine, 110., 2);
        assert_eq!(text, "10.00%");
        engine.price_scale.relative_mode = None;
        for (m, s, sub) in [(1., 10., 0.), (1., 32., 3.), (0., 32., 0.), (1., 32., -1.)] {
            assert!(!engine.set_symbol_fractional_format(m, s, sub));
            assert!(engine.symbol_fractional_format.is_none());
            assert_eq!(engine.price_scale.decimal_tick(), None);
        }
    }

    #[test]
    fn resolved_symbol_precision_applies_to_price_labels_but_not_relative_axes() {
        use crate::core::{ChartEngine, Viewport};
        use crate::core::price_scale::RelativeScaleMode;
        use crate::data::{CandleSeries, ChartTheme};
        let mut engine = ChartEngine::new(CandleSeries::new(), Viewport::new(800., 600., 1.), ChartTheme::dark());
        assert!(engine.set_symbol_price_format(25., 100., true));
        for (price, expected) in [(12.37, "12.25"), (12.38, "12.50"), (-12.38, "−12.50"), (-0.01, "−0.00"), (12.99, "13.00")] {
            let mut label = String::new();
            format_engine_price(&mut label, &engine, price, 2);
            assert_eq!(label, expected);
        }
        assert_eq!(axis_precision(&engine, 0), 2);
        assert_eq!(engine.price_scale.decimal_tick(), Some((25, 100)));
        assert!(engine.price_scale.set_range(12.0, 13.0));
        let mut ticks = vec![];
        engine.price_scale.compute_ticks_with_spacing(600.0, 30.0, &mut ticks);
        let mut labels = Vec::new();
        for price in ticks {
            let mut label = String::new();
            format_axis_price(&mut label, &engine.price_scale, price, axis_precision(&engine, 0));
            labels.push(label);
        }
        assert_eq!(labels, ["13.00", "12.75", "12.50", "12.25", "12.00"]);
        let mut text = String::new();
        format_axis_price(&mut text, &engine.price_scale, 12.5, axis_precision(&engine, 0));
        assert_eq!(text, "12.50");
        assert!(engine.set_symbol_price_format(1., 100_000_000., true));
        assert_eq!(axis_precision(&engine, 2), 8);
        assert!(engine.set_symbol_price_format(10., 100., true));
        assert_eq!(axis_precision(&engine, 0), 2);
        engine.price_scale.relative_mode = Some(RelativeScaleMode::Percentage);
        engine.price_scale.set_relative_base(100.);
        assert_eq!(axis_precision(&engine, 3), 3);
        text.clear();
        format_axis_price(&mut text, &engine.price_scale, 110., axis_precision(&engine, 0));
        assert_eq!(text, "10.00%");
        engine.price_scale.relative_mode = Some(RelativeScaleMode::IndexedTo100);
        text.clear();
        format_axis_price(&mut text, &engine.price_scale, 110., axis_precision(&engine, 0));
        assert_eq!(text, "110.00");
        engine.price_scale.relative_mode = None;
        for (minmov, scale, decimal) in [(0., 100., true), (1., 3., true), (1., 100., false), (f64::NAN, 100., true)] {
            assert!(!engine.set_symbol_price_format(minmov, scale, decimal));
            assert_eq!(axis_precision(&engine, 4), 4);
            assert_eq!(engine.price_scale.decimal_tick(), None);
        }
    }

    #[test]
    fn variable_tick_prices_follow_each_segment() {
        use crate::core::{ChartEngine, Viewport};
        use crate::data::{CandleSeries, ChartTheme};
        let mut engine = ChartEngine::new(CandleSeries::new(), Viewport::new(800., 600., 1.), ChartTheme::dark());
        assert!(engine.set_symbol_price_format(1., 100., true));
        assert!(engine.set_variable_tick_size("0.01 10 0.02 25 0.05"));
        for (price, expected) in [(9.994, "9.99"), (10.031, "10.04"), (25.03, "25.05"), (-25.03, "−25.05")] {
            let mut label = String::new();
            format_engine_price(&mut label, &engine, price, 2);
            assert_eq!(label, expected);
        }
        assert!(engine.set_variable_tick_size("0.001 10 0.1"));
        for mode in [crate::core::price_scale::PriceScaleMode::Linear, crate::core::price_scale::PriceScaleMode::Logarithmic] {
            engine.price_scale.mode = mode;
            for (price, expected) in [(10.0, "10.000"), (-10.0, "−10.000"), (10.01, "10.0")] {
                let mut label = String::new();
                format_engine_price(&mut label, &engine, price, 2);
                assert_eq!(label, expected);
            }
        }
        engine.price_scale.mode = crate::core::price_scale::PriceScaleMode::Linear;
        assert!(engine.set_symbol_fractional_format(1., 32., 0.));
        assert!(engine.set_variable_tick_size("1/32 10 1/128/4"));
        for (price, expected) in [(9.5, "9'16"), (10.5, "10'16'0")] {
            let mut label = String::new();
            format_engine_price(&mut label, &engine, price, 2);
            assert_eq!(label, expected);
        }
    }

    #[test]
    fn relative_axis_labels_use_display_values_and_units() {
        use crate::core::price_scale::{PriceScale, RelativeScaleMode};
        let mut scale = PriceScale::new();
        scale.set_relative_base(100.0);
        let mut label = String::new();
        scale.relative_mode = Some(RelativeScaleMode::Percentage);
        format_axis_price(&mut label, &scale, 110.0, 0);
        assert_eq!(label, "10.00%");
        label.clear();
        format_axis_price(&mut label, &scale, 99.9999, 2);
        assert_eq!(label, "0.00%");
        label.clear();
        scale.relative_mode = Some(RelativeScaleMode::IndexedTo100);
        format_axis_price(&mut label, &scale, 110.0, 0);
        assert_eq!(label, "110.00");
    }

    #[test]
    fn decimals_cover_btc_and_micro_caps() {
        assert_eq!(decimals_for_step(500.0), 0);
        assert_eq!(decimals_for_step(2.5), 1);
        assert_eq!(decimals_for_step(0.25), 2);
        assert_eq!(decimals_for_step(0.000_001), 6);
        assert_eq!(decimals_for_step(0.000_002_5), 7);
        // Crosshair badge keeps full precision even when grid step is coarse
        assert_eq!(crosshair_price_decimals(65_123.45, 500.0), 2);
        assert!(crosshair_price_decimals(0.000_123_4, 0.000_005) >= 7);
    }

    #[test]
    fn timezone_labels_follow_dst_at_each_instant() {
        let zone = chrono_tz::America::New_York;
        let mut text = String::new();
        // 2024-03-10 06:30 and 07:30 UTC straddle the spring change.
        format_crosshair_time_in_timezone(&mut text, 1_710_052_200, zone);
        assert_eq!(text, "03-10 01:30");
        text.clear();
        format_crosshair_time_in_timezone(&mut text, 1_710_055_800, zone);
        assert_eq!(text, "03-10 03:30");
        text.clear();
        format_time_label_for_weight_in_timezone(&mut text, 1_710_055_800, WEIGHT_MIN_1, zone);
        assert_eq!(text, "03:30");
    }

    #[test]
    fn time_labels_format_utc() {
        let mut s = String::new();
        format_time_label(&mut s, 1_700_000_000, 900); // 2023-11-14 22:13:20 UTC
        assert_eq!(s, "22:13");
        s.clear();
        format_time_label(&mut s, 1_699_920_000, 900); // 2023-11-14 00:00:00 UTC
        assert_eq!(s, "11-14");
        s.clear();
        format_crosshair_time(&mut s, 1_700_000_000);
        assert_eq!(s, "11-14 22:13");

        // Hierarchical weight formatting
        s.clear();
        format_time_label_for_weight(&mut s, 1_700_000_000, WEIGHT_YEAR);
        assert_eq!(s, "2023");
        s.clear();
        format_time_label_for_weight(&mut s, 1_700_000_000, WEIGHT_MONTH);
        assert_eq!(s, "Nov");
        s.clear();
        format_time_label_for_weight(&mut s, 1_700_000_000, WEIGHT_DAY);
        assert_eq!(s, "14");
        s.clear();
        format_time_label_for_weight(&mut s, 1_700_000_000, WEIGHT_MIN_1);
        assert_eq!(s, "22:13");
        s.clear();
        format_time_label_for_weight(&mut s, 1_700_000_000, 19);
        assert_eq!(s, "22:13:20");

        let epoch = utc_from_unix(0);
        assert_eq!((epoch.year, epoch.month, epoch.day), (1970, 1, 1));
    }
}
