use std::mem::size_of;

use crate::core::{
    base_stroke_px, pixel_ratio, positions_box_bitmap, positions_line_bitmap, ChartEngine, Rect,
};

use super::buffers::{create_uniform_binding, GrowableBuffer};
use super::gpu::color_for_target;

/// Logical height of price-axis crosshair & last-price highlight badges (`12 + 2.5 + 2.5 + 4 = 21`).
pub const CROSSHAIR_BADGE_HEIGHT_LOGICAL: f32 = 21.0;
/// Logical horizontal padding inside the time-axis crosshair badge (`9px` each side, TV `@1540700`).
pub const CROSSHAIR_TIME_BADGE_PAD_X_LOGICAL: f32 = 9.0;
/// Fallback logical width of the crosshair time-axis badge when text width is unmeasured.
pub const CROSSHAIR_TIME_BADGE_WIDTH_LOGICAL: f32 = 92.0;
/// Logical corner radius for TradingView axis highlight badges (`2px * dpr`).
pub const BADGE_CORNER_RADIUS_LOGICAL: f32 = 2.0;

/// Per-vertex payload for `lines.wgsl` (24 bytes).
#[repr(C)]
#[derive(Clone, Copy, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct LineVertex {
    pub position: [f32; 2],
    pub color: [f32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, Debug, bytemuck::Pod, bytemuck::Zeroable)]
struct LineUniforms {
    screen_size: [f32; 2],
    _pad: [f32; 2],
}

const LINE_ATTRIBUTES: [wgpu::VertexAttribute; 2] =
    wgpu::vertex_attr_array![0 => Float32x2, 1 => Float32x4];

/// TradingView `TickMarkWeight` levels (`me()` `@397700`), descending priority.
pub const WEIGHT_YEAR: u8 = 70;
pub const WEIGHT_MONTH: u8 = 60;
pub const WEIGHT_DAY: u8 = 50;
pub const WEIGHT_HOUR_12: u8 = 33;
pub const WEIGHT_HOUR_6: u8 = 32;
pub const WEIGHT_HOUR_3: u8 = 31;
pub const WEIGHT_HOUR_1: u8 = 30;
pub const WEIGHT_MIN_30: u8 = 22;
pub const WEIGHT_MIN_5: u8 = 21;
pub const WEIGHT_MIN_1: u8 = 20;
pub const WEIGHT_SEC_1: u8 = 19;
pub const WEIGHT_MS: u8 = 18;

const WEIGHT_LEVELS_DESC: [u8; 12] = [
    WEIGHT_YEAR,
    WEIGHT_MONTH,
    WEIGHT_DAY,
    WEIGHT_HOUR_12,
    WEIGHT_HOUR_6,
    WEIGHT_HOUR_3,
    WEIGHT_HOUR_1,
    WEIGHT_MIN_30,
    WEIGHT_MIN_5,
    WEIGHT_MIN_1,
    WEIGHT_SEC_1,
    WEIGHT_MS,
];

/// TradingView `TimeScale.marks()` minimum logical pixel spacing between time ticks:
/// `5 * (fontSize + 4) = 80` logical px at `fontSize = 12`.
pub const TIME_TICK_MAX_WIDTH_LOGICAL: f64 = 80.0;

/// Decomposed UTC calendar date/time (zero allocation).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct UtcDateTime {
    pub year: i64,
    pub month: u32,
    pub day: u32,
    pub hour: u32,
    pub minute: u32,
    pub second: u32,
}

/// Converts a UTC unix timestamp in seconds into [`UtcDateTime`] using Howard Hinnant's algorithm.
#[inline]
pub fn utc_from_unix(unix_secs: i64) -> UtcDateTime {
    let days = unix_secs.div_euclid(86_400);
    let sod = unix_secs.rem_euclid(86_400) as u32;
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let month = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let year = if month <= 2 { y + 1 } else { y };
    UtcDateTime {
        year,
        month,
        day,
        hour: sod / 3600,
        minute: (sod % 3600) / 60,
        second: sod % 60,
    }
}

/// Convert an absolute timestamp to local wall time using the zone rules at that instant.
#[inline]
pub fn timezone_from_unix(unix_secs: i64, timezone: chrono_tz::Tz) -> UtcDateTime {
    use chrono::Offset;
    let Some(instant) = chrono::DateTime::from_timestamp(unix_secs, 0) else { return utc_from_unix(unix_secs); };
    let offset = instant.with_timezone(&timezone).offset().fix().local_minus_utc() as i64;
    utc_from_unix(unix_secs.saturating_add(offset))
}

/// Computes TradingView's hierarchical `TickMarkWeight` (`@397700`) between consecutive bars.
#[inline]
pub fn tick_mark_weight(prev_unix: i64, curr_unix: i64) -> u8 {
    tick_mark_weight_in_timezone(prev_unix, curr_unix, chrono_tz::UTC)
}

pub fn tick_mark_weight_in_timezone(prev_unix: i64, curr_unix: i64, timezone: chrono_tz::Tz) -> u8 {
    let prev = timezone_from_unix(prev_unix, timezone);
    let curr = timezone_from_unix(curr_unix, timezone);
    let weight = tick_mark_weight_between(prev, curr);
    // At a backward offset transition, wall time can repeat or move backwards.
    // Compare the previous instant using the current offset as well, retaining
    // the new hour boundary even when both wall-clock hours are the same.
    let fields = |d: UtcDateTime| (d.year, d.month, d.day, d.hour, d.minute, d.second);
    if curr_unix <= prev_unix || fields(curr) > fields(prev) { return weight; }
    use chrono::Offset;
    let Some(instant) = chrono::DateTime::from_timestamp(curr_unix, 0) else { return weight; };
    let offset = instant.with_timezone(&timezone).offset().fix().local_minus_utc() as i64;
    let previous_at_current_offset = utc_from_unix(prev_unix.saturating_add(offset));
    weight.max(tick_mark_weight_between(previous_at_current_offset, curr))
}

fn tick_mark_weight_between(prev: UtcDateTime, curr: UtcDateTime) -> u8 {
    if curr.year != prev.year {
        WEIGHT_YEAR
    } else if curr.month != prev.month {
        WEIGHT_MONTH
    } else if curr.day != prev.day {
        WEIGHT_DAY
    } else if curr.hour != prev.hour {
        if (curr.hour / 12) != (prev.hour / 12) {
            WEIGHT_HOUR_12
        } else if (curr.hour / 6) != (prev.hour / 6) {
            WEIGHT_HOUR_6
        } else if (curr.hour / 3) != (prev.hour / 3) {
            WEIGHT_HOUR_3
        } else {
            WEIGHT_HOUR_1
        }
    } else if curr.minute != prev.minute {
        if (curr.minute / 30) != (prev.minute / 30) {
            WEIGHT_MIN_30
        } else if (curr.minute / 5) != (prev.minute / 5) {
            WEIGHT_MIN_5
        } else {
            WEIGHT_MIN_1
        }
    } else if curr.second != prev.second {
        WEIGHT_SEC_1
    } else {
        WEIGHT_MS
    }
}

/// Axis tick positions shared by `GridPass` (lines) and `AxisTextRenderer` (labels).
/// All vectors (including internal weight-merge cache & scratch) are reused frame to frame.
#[derive(Debug, Default)]
pub struct AxisTicks {
    /// Nice price tick values (from `PriceScale::compute_ticks_with_spacing`).
    pub prices: Vec<f64>,
    /// Screen Y (physical px) for each entry in `prices`.
    pub price_ys: Vec<f32>,
    /// Distance between consecutive price ticks (0 if fewer than 2 ticks).
    pub price_step: f64,
    /// Candle indices that carry a time tick (sorted ascending).
    pub time_indices: Vec<usize>,
    /// Screen X (physical px) for each entry in `time_indices`.
    pub time_xs: Vec<f32>,
    /// TradingView `TickMarkWeight` for each entry in `time_indices`.
    pub time_weights: Vec<u8>,
    /// Whether each time tick renders in bold (`weight >= clamped_max_span`).
    pub time_bold: Vec<bool>,
    /// Tick spacing in seconds (0 when derived purely from indices).
    pub time_step_secs: i64,
    /// Cache key for series-wide invariant greedy time marks (prevents edge-clip jitter while panning).
    cached_total: usize,
    cached_first_time: i64,
    cached_last_time: i64,
    cached_min_bar_dist: usize,
    cached_timezone: chrono_tz::Tz,
    /// Reusable per-bar hierarchical weights across the entire series.
    cached_all_weights: Vec<u8>,
    /// Reusable O(N) occupancy scratch for greedy descending-weight placement (0=free, 1=blocked, 2=placed).
    blocked_scratch: Vec<u8>,
    /// Reusable sorted bar indices of series-wide greedy marks.
    cached_placed_indices: Vec<usize>,
}

impl AxisTicks {
    pub fn new() -> Self {
        Self {
            prices: Vec::with_capacity(64),
            price_ys: Vec::with_capacity(64),
            price_step: 0.0,
            time_indices: Vec::with_capacity(64),
            time_xs: Vec::with_capacity(64),
            time_weights: Vec::with_capacity(64),
            time_bold: Vec::with_capacity(64),
            time_step_secs: 0,
            cached_total: 0,
            cached_first_time: 0,
            cached_last_time: 0,
            cached_min_bar_dist: 0,
            cached_timezone: chrono_tz::UTC,
            cached_all_weights: Vec::with_capacity(4096),
            blocked_scratch: Vec::with_capacity(4096),
            cached_placed_indices: Vec::with_capacity(512),
        }
    }

    /// Recomputes price and time ticks for the current engine state without allocating
    /// (once the vectors have warmed up to their working capacity).
    pub fn compute(&mut self, engine: &ChartEngine, scale_factor: f32) {
        let pr = pixel_ratio(scale_factor) as f64;
        let chart = engine.viewport.chart_rect();

        // ---- price ticks (`PriceTickMarkBuilder` 30 logical px min spacing) ----
        self.price_ys.clear();
        self.price_step = 0.0;
        if chart.height > 0.0 {
            let pane_h_media = chart.height as f64 / pr;
            self.price_step = engine.price_scale.compute_ticks_with_spacing(
                pane_h_media,
                crate::core::PriceScale::DEFAULT_TICK_MARK_HEIGHT_MEDIA,
                &mut self.prices,
            );
            let pane_h = chart.height as f64;
            self.prices.retain(|&p| {
                let y = engine.price_scale.price_to_y(p, pane_h) as f32 + chart.y;
                if y.is_finite() {
                    self.price_ys.push(y);
                    true
                } else {
                    false
                }
            });
        } else {
            self.prices.clear();
        }

        // ---- time ticks (`Gh.build` greedy descending-weight merge, zero alloc) ----
        self.time_indices.clear();
        self.time_xs.clear();
        self.time_weights.clear();
        self.time_bold.clear();
        self.time_step_secs = 0;
        if chart.width <= 0.0 {
            return;
        }
        let ts = &engine.time_scale;
        if ts.bar_spacing <= 0.0 {
            return;
        }
        let candles = engine.display_candles();
        let total = candles.len();
        let (range, visible) = engine.visible_candles();
        if visible.is_empty() {
            return;
        }

        let avg_interval = if total >= 2 {
            (candles[total - 1].time - candles[total - 2].time).max(1)
        } else {
            60
        };
        let min_bar_dist = (TIME_TICK_MAX_WIDTH_LOGICAL / ts.bar_spacing)
            .ceil()
            .max(1.0) as usize;
        self.time_step_secs = avg_interval.saturating_mul(min_bar_dist as i64);

        // Series-wide deterministic greedy tick placement (`Gh.build`), cached by
        // `(total, first_time, last_time, min_bar_dist)` so horizontal panning NEVER shifts
        // grid lines or time ticks as bars enter/leave the viewport edges.
        let first_time = candles[0].time;
        let last_time = candles[total - 1].time;
        let cache_valid = !matches!(engine.chart_type, crate::core::chart::ChartType::Renko | crate::core::chart::ChartType::Kagi | crate::core::chart::ChartType::LineBreak | crate::core::chart::ChartType::PointAndFigure) && self.cached_total == total
            && self.cached_first_time == first_time
            && self.cached_last_time == last_time
            && self.cached_min_bar_dist == min_bar_dist
            && self.cached_timezone == engine.timezone;

        if !cache_valid {
            self.cached_total = total;
            self.cached_first_time = first_time;
            self.cached_last_time = last_time;
            self.cached_min_bar_dist = min_bar_dist;
            self.cached_timezone = engine.timezone;

            self.cached_all_weights.clear();
            let mut present_mask: u16 = 0;
            for (idx, c) in candles.iter().enumerate() {
                let prev_time = if idx > 0 {
                    candles[idx - 1].time
                } else {
                    c.time.saturating_sub(avg_interval)
                };
                let w = tick_mark_weight_in_timezone(prev_time, c.time, engine.timezone);
                self.cached_all_weights.push(w);
                if let Some(bit) = weight_bit(w) {
                    present_mask |= 1u16 << bit;
                }
            }

            // O(total) greedy descending-weight placement enforcing `>= min_bar_dist` bars.
            self.blocked_scratch.clear();
            self.blocked_scratch.resize(total, 0);
            let span_radius = min_bar_dist.saturating_sub(1);
            for (bit, &target_w) in WEIGHT_LEVELS_DESC.iter().enumerate() {
                if (present_mask & (1u16 << bit)) == 0 {
                    continue;
                }
                for idx in 0..total {
                    if self.cached_all_weights[idx] != target_w || self.blocked_scratch[idx] != 0 {
                        continue;
                    }
                    let lo = idx.saturating_sub(span_radius);
                    let hi = (idx + min_bar_dist).min(total);
                    for cell in &mut self.blocked_scratch[lo..hi] {
                        if *cell == 0 {
                            *cell = 1;
                        }
                    }
                    self.blocked_scratch[idx] = 2;
                }
            }

            self.cached_placed_indices.clear();
            for (idx, &flag) in self.blocked_scratch.iter().enumerate() {
                if flag == 2 {
                    self.cached_placed_indices.push(idx);
                }
            }
        }

        // Binary-search cached series-wide marks for the visible index range.
        let pane_w_media = chart.width as f64 / pr;
        let start_pos = self
            .cached_placed_indices
            .partition_point(|&idx| idx < range.start);
        let end_pos = self
            .cached_placed_indices
            .partition_point(|&idx| idx < range.end);

        // Step 3: TV `TimeAxisWidget.drawTickMarks` bold rule (`@1815800`):
        // clamp `max_span` in `(30, 40)` down to `30` so 1h/3h/6h/12h share hour tier.
        let mut max_span: u8 = 0;
        for &idx in &self.cached_placed_indices[start_pos..end_pos] {
            let x = (ts.index_to_x(idx, total, pane_w_media) * pr) as f32 + chart.x;
            if x >= chart.x && x <= chart.right() {
                max_span = max_span.max(self.cached_all_weights[idx]);
            }
        }
        if max_span > WEIGHT_HOUR_1 && max_span < 40 {
            max_span = WEIGHT_HOUR_1;
        }

        for &idx in &self.cached_placed_indices[start_pos..end_pos] {
            let x = (ts.index_to_x(idx, total, pane_w_media) * pr) as f32 + chart.x;
            if x < chart.x || x > chart.right() {
                continue;
            }
            let w = self.cached_all_weights[idx];
            self.time_indices.push(idx);
            self.time_xs.push(x);
            self.time_weights.push(w);
            self.time_bold.push(max_span > 0 && w >= max_span);
        }
    }
}

#[inline]
fn weight_bit(w: u8) -> Option<usize> {
    match w {
        WEIGHT_YEAR => Some(0),
        WEIGHT_MONTH => Some(1),
        WEIGHT_DAY => Some(2),
        WEIGHT_HOUR_12 => Some(3),
        WEIGHT_HOUR_6 => Some(4),
        WEIGHT_HOUR_3 => Some(5),
        WEIGHT_HOUR_1 => Some(6),
        WEIGHT_MIN_30 => Some(7),
        WEIGHT_MIN_5 => Some(8),
        WEIGHT_MIN_1 => Some(9),
        WEIGHT_SEC_1 => Some(10),
        WEIGHT_MS => Some(11),
        _ => None,
    }
}

/// Batched line & badge renderer partitioned into three contiguous Z-order sub-ranges inside a
/// single reused vertex buffer (one GPU upload per frame, zero per-frame heap allocation):
/// 1. `0..bg_vertex_count`: grid lines, time-axis tick notches, axis separators (drawn BEFORE candles).
/// 2. `bg_vertex_count..chart_overlay_end`: last-price dotted line + crosshair dashed lines (drawn AFTER candles, scissored to `chart_rect`).
/// 3. `chart_overlay_end..vertex_count`: last-price badge + crosshair price/time badges (drawn AFTER candles, full viewport).
pub struct GridPass {
    pipeline: wgpu::RenderPipeline,
    uniform_buffer: wgpu::Buffer,
    bind_group: wgpu::BindGroup,
    vertex_buffer: GrowableBuffer,
    /// Reusable CPU vertex scratch.
    vertices: Vec<LineVertex>,
    bg_vertex_count: u32,
    chart_overlay_end: u32,
    vertex_count: u32,
}

impl GridPass {
    /// Generous initial capacity so grid lines + last-price dotted line + dashed crosshair +
    /// rounded axis badges fit with zero per-frame reallocation from frame 1.
    const INITIAL_LINES: usize = 1024;

    pub fn new(device: &wgpu::Device, format: wgpu::TextureFormat) -> Self {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("lines.wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/lines.wgsl").into()),
        });

        let (uniform_buffer, bgl, bind_group) = create_uniform_binding(
            device,
            "grid-uniforms",
            size_of::<LineUniforms>() as u64,
            wgpu::ShaderStages::VERTEX,
        );

        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("grid-pipeline-layout"),
            bind_group_layouts: &[&bgl],
            push_constant_ranges: &[],
        });

        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("grid-pipeline"),
            layout: Some(&layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[wgpu::VertexBufferLayout {
                    array_stride: size_of::<LineVertex>() as wgpu::BufferAddress,
                    step_mode: wgpu::VertexStepMode::Vertex,
                    attributes: &LINE_ATTRIBUTES,
                }],
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_main"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: Some(wgpu::BlendState::ALPHA_BLENDING),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            primitive: wgpu::PrimitiveState {
                topology: wgpu::PrimitiveTopology::TriangleList,
                cull_mode: None,
                ..Default::default()
            },
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            multiview: None,
            cache: None,
        });

        let vertex_buffer = GrowableBuffer::new(
            device,
            "grid-vertices",
            wgpu::BufferUsages::VERTEX,
            (Self::INITIAL_LINES * 6 * size_of::<LineVertex>()) as u64,
        );

        Self {
            pipeline,
            uniform_buffer,
            bind_group,
            vertex_buffer,
            vertices: Vec::with_capacity(Self::INITIAL_LINES * 6),
            bg_vertex_count: 0,
            chart_overlay_end: 0,
            vertex_count: 0,
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn prepare(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        engine: &ChartEngine,
        ticks: &AxisTicks,
        screen: [f32; 2],
        scale_factor: f32,
        srgb: bool,
        crosshair_time_text_w_phys: f32,
    ) {
        let uniforms = LineUniforms {
            screen_size: screen,
            _pad: [0.0; 2],
        };
        queue.write_buffer(&self.uniform_buffer, 0, bytemuck::bytes_of(&uniforms));

        let (bg_end, overlay_end, total) = build_grid_and_overlay_vertices(
            &mut self.vertices,
            engine,
            ticks,
            scale_factor,
            srgb,
            crosshair_time_text_w_phys,
        );
        self.bg_vertex_count = bg_end;
        self.chart_overlay_end = overlay_end;
        self.vertex_count = total;
        if self.vertex_count > 0 {
            self.vertex_buffer
                .write(device, queue, bytemuck::cast_slice(&self.vertices));
        }
    }

    fn draw_range<'a>(&'a self, pass: &mut wgpu::RenderPass<'a>, start: u32, end: u32) {
        if end <= start || self.vertex_count == 0 {
            return;
        }
        let bytes = self.vertex_count as u64 * size_of::<LineVertex>() as u64;
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &self.bind_group, &[]);
        pass.set_vertex_buffer(0, self.vertex_buffer.buffer().slice(..bytes));
        pass.draw(start..end, 0..1);
    }

    /// Z-Order Layer 2: draws background grid lines, time-axis ticks, and axis separators (before candles).
    pub fn draw_background<'a>(&'a self, pass: &mut wgpu::RenderPass<'a>) {
        self.draw_range(pass, 0, self.bg_vertex_count);
    }

    /// Z-Order Layers 4-5: draws last-price dotted line and crosshair dashed lines (after candles, scissored to chart).
    pub fn draw_chart_overlay<'a>(&'a self, pass: &mut wgpu::RenderPass<'a>) {
        self.draw_range(pass, self.bg_vertex_count, self.chart_overlay_end);
    }

    /// Z-Order Layer 6: draws last-price right-axis badge and crosshair price/time badges (after candles).
    pub fn draw_axis_badges<'a>(&'a self, pass: &mut wgpu::RenderPass<'a>) {
        self.draw_range(pass, self.chart_overlay_end, self.vertex_count);
    }
}

/// Populates `out` (cleared, capacity retained) in strict TradingView Z-order and returns
/// `(bg_vertex_count, chart_overlay_end, total_vertex_count)`.
pub fn build_grid_and_overlay_vertices(
    out: &mut Vec<LineVertex>,
    engine: &ChartEngine,
    ticks: &AxisTicks,
    scale_factor: f32,
    srgb: bool,
    crosshair_time_text_w_phys: f32,
) -> (u32, u32, u32) {
    out.clear();
    let vp = &engine.viewport;
    let chart = vp.chart_rect();
    let time_axis = vp.time_axis_rect();
    let grid = color_for_target(engine.theme.grid, srgb);
    let border = color_for_target(engine.theme.border, srgb);
    let pr = pixel_ratio(scale_factor);
    let thick = base_stroke_px(pr) as f32;
    let tick_len = (5.0 * pr).round();

    // ---- Layer 2: Background grid lines, session breaks & axis separators ----
    if engine.grid_lines_mode.show_horz() {
        for &y in &ticks.price_ys {
            if y < chart.y || y > chart.bottom() {
                continue;
            }
            push_hline(out, chart.x, chart.right(), y, thick, grid);
        }
    }
    for &x in &ticks.time_xs {
        if engine.grid_lines_mode.show_vert() {
            push_vline(out, x, chart.y, chart.bottom(), thick, grid);
        }
        push_vline(
            out,
            x,
            time_axis.y,
            time_axis.y + tick_len,
            thick,
            border,
        );
    }
    if engine.extended_hours.visible {
        append_extended_hours_shading(out, engine, pr, srgb);
    }
    if engine.session_breaks.visible {
        append_session_breaks(out, engine, pr, srgb);
    }

    // The time axis remains at the canvas bottom when subpanes reserve space.
    let sep_x = chart.right().round();
    let sep_y = time_axis.y.round();
    push_quad(out, sep_x, 0.0, sep_x + thick, vp.height.round(), border);
    push_quad(out, 0.0, sep_y, vp.width.round(), sep_y + thick, border);
    let bg_end = out.len() as u32;

    // ---- Layers 4-5: Reference & last-price lines -> Rust GPU Drawings & Overlays -> Crosshair dashed lines (ABOVE candles) ----
    append_reference_price_lines(out, engine, pr, srgb);
    append_last_price_line(out, engine, pr, srgb);
    append_drawings_and_overlays(out, engine, pr, srgb);
    append_crosshair_lines(out, engine, pr, srgb);
    let overlay_end = out.len() as u32;

    // ---- Layer 6: Last-price badge -> Crosshair price & time badges ----
    append_axis_badges(out, engine, pr, srgb, crosshair_time_text_w_phys);
    let total = out.len() as u32;

    (bg_end, overlay_end, total)
}

/// Computes the last-price right-axis badge rect, price, and bullish direction, or `None` when
/// the series is empty or the last close lies outside the visible vertical chart bounds.
pub fn last_price_badge_rect(engine: &ChartEngine, scale_factor: f32) -> Option<(Rect, f64, bool)> {
    let last = engine.display_candles().last()?;
    let price = engine.plotted_price(last);
    let chart = engine.viewport.chart_rect();
    let price_axis = engine.viewport.price_axis_rect();
    if chart.height <= 0.0 || price_axis.width <= 0.0 || price_axis.height <= 0.0 {
        return None;
    }
    if !price.is_finite() {
        return None;
    }
    let y_last = engine.price_scale.price_to_y(price, chart.height as f64) as f32 + chart.y;
    if !y_last.is_finite() || y_last < chart.y || y_last > chart.bottom() {
        return None;
    }
    let pr = pixel_ratio(scale_factor);
    let h = price_badge_height_phys(pr).min(price_axis.height);
    let y = (y_last - h * 0.5)
        .round()
        .clamp(price_axis.y, (price_axis.bottom() - h).max(price_axis.y));
    let rect = Rect {
        x: price_axis.x,
        y,
        width: price_axis.width,
        height: h,
    };
    Some((rect, price, last.close >= last.open))
}

#[inline]
fn price_badge_height_phys(pr: f32) -> f32 {
    let base_w = base_stroke_px(pr);
    let mut h = (CROSSHAIR_BADGE_HEIGHT_LOGICAL * pr).round().max(1.0) as i32;
    if h >= 2 && (h & 1) != (base_w & 1) {
        h += 1;
    }
    h as f32
}

/// Computes the price-axis crosshair highlight badge rect in physical pixels, or `None` when
/// the crosshair is hidden or outside the chart Y span.
pub fn crosshair_price_badge_rect(engine: &ChartEngine, scale_factor: f32) -> Option<Rect> {
    let ch = &engine.crosshair;
    if !ch.visible {
        return None;
    }
    let chart = engine.viewport.chart_rect();
    let price_axis = engine.viewport.price_axis_rect();
    if price_axis.width <= 0.0 || price_axis.height <= 0.0 {
        return None;
    }
    if !ch.y.is_finite() || ch.y < chart.y || ch.y > chart.bottom() {
        return None;
    }
    let pr = pixel_ratio(scale_factor);
    let h = price_badge_height_phys(pr).min(price_axis.height);
    let y = (ch.y - h * 0.5)
        .round()
        .clamp(price_axis.y, (price_axis.bottom() - h).max(price_axis.y));
    Some(Rect {
        x: price_axis.x,
        y,
        width: price_axis.width,
        height: h,
    })
}

/// Computes the dynamic-width time-axis crosshair highlight badge rect in physical pixels, or
/// `None` when the crosshair is hidden, has no snapped timestamp, or falls outside `chart_rect`.
///
/// Matches TradingView's `TimeAxisView` (`@1540700`): `width = measured_text_w + 2 * 9 * pr`
/// (falling back to `CROSSHAIR_TIME_BADGE_WIDTH_LOGICAL * pr` when `measured_text_w_phys <= 0`).
pub fn crosshair_time_badge_rect(
    engine: &ChartEngine,
    scale_factor: f32,
    measured_text_w_phys: f32,
) -> Option<Rect> {
    let ch = &engine.crosshair;
    if !ch.visible || ch.time.is_none() {
        return None;
    }
    let chart = engine.viewport.chart_rect();
    let time_axis = engine.viewport.time_axis_rect();
    if time_axis.width <= 0.0 || time_axis.height <= 0.0 {
        return None;
    }
    if !ch.snapped_x.is_finite() || ch.snapped_x < chart.x || ch.snapped_x > chart.right() {
        return None;
    }
    let pr = pixel_ratio(scale_factor);
    let pad_h = CROSSHAIR_TIME_BADGE_PAD_X_LOGICAL * pr;
    let raw_w = if measured_text_w_phys.is_finite() && measured_text_w_phys > 0.0 {
        (measured_text_w_phys + 2.0 * pad_h).ceil()
    } else {
        (CROSSHAIR_TIME_BADGE_WIDTH_LOGICAL * pr).round()
    };
    let w = raw_w.min(time_axis.width);
    let h = price_badge_height_phys(pr).min(time_axis.height);
    let x = (ch.snapped_x - w * 0.5)
        .round()
        .clamp(time_axis.x, (time_axis.right() - w).max(time_axis.x));
    let y = (time_axis.y + (time_axis.height - h) * 0.5).round();
    Some(Rect {
        x,
        y,
        width: w,
        height: h,
    })
}

/// Appends TradingView's horizontal dotted last-price line (`LINESTYLE_DOTTED`: `[1, 2]` scaled
/// by `pr`) colored up/down at `last_candle.close`.
fn append_last_price_line(
    out: &mut Vec<LineVertex>,
    engine: &ChartEngine,
    pr: f32,
    srgb: bool,
) {
    if !engine.price_lines.show_price_line {
        return;
    }
    let Some(last) = engine.display_candles().last() else {
        return;
    };
    let price = engine.plotted_price(last);
    let chart = engine.viewport.chart_rect();
    if chart.width <= 0.0 || chart.height <= 0.0 || !price.is_finite() {
        return;
    }
    let y_last = engine.price_scale.price_to_y(price, chart.height as f64) as f32 + chart.y;
    if !y_last.is_finite() || y_last < chart.y || y_last > chart.bottom() {
        return;
    }
    let thick = base_stroke_px(pr) as f32;
    let [dash_l, gap_l] = engine.theme.last_price_dash;
    let dash = (dash_l * pr).round().max(thick);
    let gap = (gap_l * pr).round().max(thick);
    let raw_color = if last.close >= last.open {
        engine.theme.last_price_up
    } else {
        engine.theme.last_price_down
    };
    let color = color_for_target(raw_color, srgb);
    push_dashed_hline(out, chart.x, chart.right(), y_last, thick, dash, gap, color);
}

/// Appends vertical dashed session break dividers at trading-day boundaries in `engine.timezone`.
/// Renders TradingView-style pre-market and post-market translucent background tint bands
/// (`sessions.properties.graphics.backgrounds.preMarket` / `postMarket`), coalescing adjacent
/// bars in the same extended-hours phase into minimal GPU quads.
fn append_extended_hours_shading(
    out: &mut Vec<LineVertex>,
    engine: &ChartEngine,
    pr: f32,
    srgb: bool,
) {
    let Some(schedule) = &engine.extended_hours.schedule else {
        return;
    };
    let candles = engine.display_candles();
    if candles.is_empty() || !engine.chart_type.uses_source_bar_times() {
        return;
    }
    let chart = engine.viewport.chart_rect();
    if chart.width <= 0.0 || chart.height <= 0.0 {
        return;
    }
    let (range, _) = engine.visible_candles();
    if range.is_empty() {
        return;
    }
    let total = candles.len();
    let pane_w_media = chart.width as f64 / pr as f64;
    let half_step = (engine.time_scale.bar_spacing as f32 * pr * 0.5).max(1.0);
    let pre_col = color_for_target(engine.extended_hours.pre_market_color, srgb);
    let post_col = color_for_target(engine.extended_hours.post_market_color, srgb);

    let mut active_phase: Option<crate::core::SessionPhase> = None;
    let mut run_left = 0.0_f32;
    let mut run_right = 0.0_f32;

    let flush = |out: &mut Vec<LineVertex>,
                 phase: Option<crate::core::SessionPhase>,
                 left: f32,
                 right: f32| {
        let col = match phase {
            Some(crate::core::SessionPhase::PreMarket) if engine.extended_hours.pre_market_visible => pre_col,
            Some(crate::core::SessionPhase::PostMarket) if engine.extended_hours.post_market_visible => post_col,
            _ => return,
        };
        let x0 = left.clamp(chart.x, chart.right());
        let x1 = right.clamp(chart.x, chart.right());
        if x1 > x0 {
            push_quad(out, x0, chart.y, x1, chart.bottom(), col);
        }
    };

    for idx in range {
        let phase = schedule.classify_timestamp(candles[idx].time);
        let is_shaded = matches!(
            phase,
            crate::core::SessionPhase::PreMarket | crate::core::SessionPhase::PostMarket
        );
        let cx = chart.x + engine.time_scale.index_to_x(idx, total, pane_w_media) as f32 * pr;
        let left = cx - half_step;
        let right = cx + half_step;
        if is_shaded {
            if active_phase == Some(phase) {
                run_right = right;
            } else {
                flush(out, active_phase, run_left, run_right);
                active_phase = Some(phase);
                run_left = left;
                run_right = right;
            }
        } else if active_phase.is_some() {
            flush(out, active_phase, run_left, run_right);
            active_phase = None;
        }
    }
    flush(out, active_phase, run_left, run_right);
}

fn append_session_breaks(
    out: &mut Vec<LineVertex>,
    engine: &ChartEngine,
    pr: f32,
    srgb: bool,
) {
    let candles = engine.display_candles();
    if candles.len() < 2 {
        return;
    }
    let chart = engine.viewport.chart_rect();
    if chart.width <= 0.0 || chart.height <= 0.0 {
        return;
    }
    let (range, _) = engine.visible_candles();
    if range.len() < 2 {
        return;
    }
    let thick = base_stroke_px(pr) as f32;
    let dash = (4.0 * pr).round().max(thick);
    let gap = (4.0 * pr).round().max(thick);
    let color = color_for_target(engine.session_breaks.color, srgb);
    let start = range.start.max(1);
    let mut prev_day = {
        let dt = timezone_from_unix(candles[start - 1].time, engine.timezone);
        (dt.year, dt.month, dt.day)
    };
    for idx in start..range.end {
        let dt = timezone_from_unix(candles[idx].time, engine.timezone);
        let day = (dt.year, dt.month, dt.day);
        if day != prev_day {
            let x = engine.time_to_x(candles[idx].time as f64) as f32;
            if x.is_finite() && x >= chart.x && x <= chart.right() {
                push_dashed_vline(out, x, chart.y, chart.bottom(), thick, dash, gap, color);
            }
            prev_day = day;
        }
    }
}

/// Appends TradingView `mainSeriesProperties` reference price lines:
/// Previous Close, Visible High/Low, Visible Average Close, and Bid/Ask lines.
fn append_reference_price_lines(
    out: &mut Vec<LineVertex>,
    engine: &ChartEngine,
    pr: f32,
    srgb: bool,
) {
    let cfg = &engine.price_lines;
    if !cfg.show_prev_close_line
        && !cfg.show_high_low_lines
        && !cfg.show_avg_close_line
        && !cfg.show_bid_ask_lines
    {
        return;
    }
    let chart = engine.viewport.chart_rect();
    if chart.width <= 0.0 || chart.height <= 0.0 {
        return;
    }
    let thick = base_stroke_px(pr) as f32;
    let dash = (4.0 * pr).round().max(thick);
    let gap = (4.0 * pr).round().max(thick);
    let dot = (1.5 * pr).round().max(thick);
    let dot_gap = (2.5 * pr).round().max(thick);

    let emit_line = |out: &mut Vec<LineVertex>, price: f64, color: [f32; 4], dotted: bool| {
        if !price.is_finite() {
            return;
        }
        let y = engine.price_scale.price_to_y(price, chart.height as f64) as f32 + chart.y;
        if y.is_finite() && y >= chart.y && y <= chart.bottom() {
            let c = color_for_target(color, srgb);
            if dotted {
                push_dashed_hline(out, chart.x, chart.right(), y, thick, dot, dot_gap, c);
            } else {
                push_dashed_hline(out, chart.x, chart.right(), y, thick, dash, gap, c);
            }
        }
    };

    if cfg.show_prev_close_line {
        let prev = cfg.prev_close_price.or_else(|| {
            let cs = engine.display_candles();
            (cs.len() >= 2).then(|| cs[cs.len() - 2].close)
        });
        if let Some(p) = prev {
            emit_line(out, p, cfg.prev_close_color, false);
        }
    }
    if cfg.show_high_low_lines || cfg.show_avg_close_line {
        if let Some((hi, lo, avg)) = engine.visible_high_low_avg_close() {
            if cfg.show_high_low_lines {
                emit_line(out, hi, cfg.high_low_color, false);
                emit_line(out, lo, cfg.high_low_color, false);
            }
            if cfg.show_avg_close_line {
                emit_line(out, avg, cfg.avg_close_color, false);
            }
        }
    }
    if cfg.show_bid_ask_lines {
        if let Some(bid) = cfg.bid_price {
            emit_line(out, bid, cfg.bid_color, true);
        }
        if let Some(ask) = cfg.ask_price {
            emit_line(out, ask, cfg.ask_color, true);
        }
    }
}

fn push_dashed_segment_quad(
    out: &mut Vec<LineVertex>,
    x0: f32,
    y0: f32,
    x1: f32,
    y1: f32,
    thickness: f32,
    dash: f32,
    gap: f32,
    color: [f32; 4],
) {
    let dx = x1 - x0;
    let dy = y1 - y0;
    let len = dx.hypot(dy);
    if !len.is_finite() || len < 0.5 {
        return;
    }
    let step = (dash + gap).max(1.0);
    let ux = dx / len;
    let uy = dy / len;
    let mut dist = 0.0_f32;
    let mut guard = 0usize;
    while dist < len && guard < 2048 {
        let seg_end = (dist + dash).min(len);
        push_segment_quad(
            out,
            x0 + ux * dist,
            y0 + uy * dist,
            x0 + ux * seg_end,
            y0 + uy * seg_end,
            thickness,
            color,
        );
        dist += step;
        guard += 1;
    }
}

/// Emits an angled line segment as a 2-triangle quad in physical pixels.
fn push_segment_quad(
    out: &mut Vec<LineVertex>,
    x0: f32,
    y0: f32,
    x1: f32,
    y1: f32,
    thickness: f32,
    color: [f32; 4],
) {
    let dx = x1 - x0;
    let dy = y1 - y0;
    let len = dx.hypot(dy);
    if !len.is_finite() || len < 0.25 {
        return;
    }
    let half = (thickness * 0.5).max(0.5);
    let nx = -dy / len * half;
    let ny = dx / len * half;
    let p0 = [x0 + nx, y0 + ny];
    let p1 = [x0 - nx, y0 - ny];
    let p2 = [x1 - nx, y1 - ny];
    let p3 = [x1 + nx, y1 + ny];
    out.push(LineVertex { position: p0, color });
    out.push(LineVertex { position: p1, color });
    out.push(LineVertex { position: p2, color });
    out.push(LineVertex { position: p0, color });
    out.push(LineVertex { position: p2, color });
    out.push(LineVertex { position: p3, color });
}

/// Renders pure-Rust `DrawingStore` primitives and `OverlayStore` trading lines, execution markers,
/// comparison series, and marks natively on GPU.
fn append_drawings_and_overlays(
    out: &mut Vec<LineVertex>,
    engine: &ChartEngine,
    pr: f32,
    srgb: bool,
) {
    if engine.drawings.is_empty()
        && engine.overlays.trading_lines().is_empty()
        && engine.overlays.executions().is_empty()
        && engine.overlays.comparisons().is_empty()
        && engine.overlays.marks().is_empty()
        && engine.overlays.study_panes().is_empty()
    {
        return;
    }
    let chart = engine.viewport.chart_rect();
    if chart.width <= 0.0 || chart.height <= 0.0 {
        return;
    }
    let dpr = (pr as f64).max(1.0);
    let dash_len = (5.0 * pr).round().max(2.0);
    let gap_len = (4.0 * pr).round().max(2.0);

    // 1. Drawings from pure-Rust DrawingStore
    for drawing in engine.drawings.drawings() {
        if !engine.drawings.is_effectively_visible(drawing) {
            continue;
        }
        let color = color_for_target(drawing.style.color, srgb);
        let width = (drawing.style.line_width * pr).max(1.0);

        // Bar-backed analytical tools: RegressionTrend, AnchoredVwap, FixedRangeVolumeProfile
        if drawing.kind == crate::drawing::DrawingToolKind::RegressionTrend && drawing.points.len() >= 2 {
            let t0 = drawing.points[0].time_sec.round() as i64;
            let t1 = drawing.points[1].time_sec.round() as i64;
            if let Some(reg) = crate::drawing::compute_regression_trend(engine.display_candles(), t0, t1, 2.0) {
                let x0 = engine.time_to_x(reg.start_time as f64) as f32;
                let x1 = engine.time_to_x(reg.end_time as f64) as f32;
                let ym0 = engine.price_to_y(reg.mid_start) as f32;
                let ym1 = engine.price_to_y(reg.mid_end) as f32;
                let yu0 = engine.price_to_y(reg.upper_start) as f32;
                let yu1 = engine.price_to_y(reg.upper_end) as f32;
                let yl0 = engine.price_to_y(reg.lower_start) as f32;
                let yl1 = engine.price_to_y(reg.lower_end) as f32;
                if [x0, x1, ym0, ym1, yu0, yu1, yl0, yl1].iter().all(|v| v.is_finite()) {
                    push_dashed_segment_quad(out, x0, ym0, x1, ym1, width, dash_len, gap_len, color);
                    push_segment_quad(out, x0, yu0, x1, yu1, width, color);
                    push_segment_quad(out, x0, yl0, x1, yl1, width, color);
                    continue;
                }
            }
        } else if drawing.kind == crate::drawing::DrawingToolKind::AnchoredVwap && !drawing.points.is_empty() {
            let t0 = drawing.points[0].time_sec.round() as i64;
            let curve = crate::drawing::compute_anchored_vwap(engine.display_candles(), t0);
            if curve.len() >= 2 {
                let mut prev: Option<(f32, f32)> = None;
                for (t, v) in curve {
                    let x = engine.time_to_x(t as f64) as f32;
                    let y = engine.price_to_y(v) as f32;
                    if x.is_finite() && y.is_finite() {
                        if let Some((px, py)) = prev {
                            push_segment_quad(out, px, py, x, y, width, color);
                        }
                        prev = Some((x, y));
                    }
                }
                continue;
            }
        } else if drawing.kind == crate::drawing::DrawingToolKind::FixedRangeVolumeProfile && drawing.points.len() >= 2 {
            let t0 = drawing.points[0].time_sec.round() as i64;
            let t1 = drawing.points[1].time_sec.round() as i64;
            if let Some(vp) = crate::drawing::compute_fixed_range_volume_profile(engine.display_candles(), t0, t1, 24) {
                let x_left = engine.time_to_x(vp.start_time as f64) as f32;
                let x_right = engine.time_to_x(vp.end_time as f64) as f32;
                let max_bin_vol = vp.bins.iter().map(|b| b.total_volume).fold(0.0_f64, f64::max);
                if x_left.is_finite() && x_right.is_finite() && max_bin_vol > 0.0 {
                    let span_w = (x_right - x_left).abs().max(12.0 * pr);
                    let origin_x = x_left.min(x_right);
                    let bar_fill = color_for_target([drawing.style.color[0], drawing.style.color[1], drawing.style.color[2], 0.35], srgb);
                    for bin in &vp.bins {
                        if bin.total_volume <= 0.0 {
                            continue;
                        }
                        let y_top = engine.price_to_y(bin.price_high) as f32;
                        let y_bot = engine.price_to_y(bin.price_low) as f32;
                        if y_top.is_finite() && y_bot.is_finite() {
                            let bw = ((bin.total_volume / max_bin_vol) as f32) * span_w * 0.65;
                            push_quad(out, origin_x, y_top.min(y_bot), origin_x + bw, y_top.max(y_bot), bar_fill);
                        }
                    }
                    // POC line
                    let poc_y = engine.price_to_y(vp.poc_price) as f32;
                    if poc_y.is_finite() {
                        push_hline(out, origin_x, origin_x + span_w, poc_y, width.max(1.5 * pr), color);
                    }
                    continue;
                }
            }
        }

        let prim = crate::drawing::compute_drawing_primitives(drawing, engine, dpr);
        for (seg_idx, seg) in prim.segments.iter().enumerate() {
            let seg_color = prim
                .segment_colors
                .get(seg_idx)
                .copied()
                .flatten()
                .map(|c| color_for_target(c, srgb))
                .unwrap_or(color);
            let is_dashed = seg.dashed || !matches!(drawing.style.line_style, crate::drawing::LineStyleKind::Solid);
            if is_dashed {
                push_dashed_segment_quad(
                    out,
                    seg.x0 as f32,
                    seg.y0 as f32,
                    seg.x1 as f32,
                    seg.y1 as f32,
                    width,
                    dash_len,
                    gap_len,
                    seg_color,
                );
            } else {
                push_segment_quad(out, seg.x0 as f32, seg.y0 as f32, seg.x1 as f32, seg.y1 as f32, width, seg_color);
            }
        }
        // Subtle GPU pill backgrounds for drawing text annotations (Risk/Reward, Measure, Callout, Table)
        for ann in &prim.annotations {
            if let Some(bg) = ann.bg_color {
                let pad_x = 4.0 * pr;
                let pad_y = 2.0 * pr;
                let est_w = (ann.text.chars().count() as f32 * ann.font_size * 0.62 * pr).max(24.0 * pr);
                let est_h = (ann.font_size * 1.35 * pr).max(14.0 * pr);
                let ax0 = (ann.x as f32 - pad_x).clamp(chart.x, chart.right());
                let ay0 = (ann.y as f32 - pad_y).clamp(chart.y, chart.bottom());
                let ax1 = (ann.x as f32 + est_w + pad_x).clamp(chart.x, chart.right());
                let ay1 = (ann.y as f32 + est_h + pad_y).clamp(chart.y, chart.bottom());
                if ax1 > ax0 && ay1 > ay0 {
                    push_quad(out, ax0, ay0, ax1, ay1, color_for_target(bg, srgb));
                }
            }
        }
        for rect in prim.rects {
            let x0 = rect.x as f32;
            let y0 = rect.y as f32;
            let x1 = (rect.x + rect.width) as f32;
            let y1 = (rect.y + rect.height) as f32;
            let fill = drawing.style.fill_color.unwrap_or([
                drawing.style.color[0],
                drawing.style.color[1],
                drawing.style.color[2],
                drawing.style.color[3] * 0.14,
            ]);
            if fill[3] > 0.0 {
                push_quad(out, x0, y0, x1, y1, color_for_target(fill, srgb));
            }
            push_segment_quad(out, x0, y0, x1, y0, width, color);
            push_segment_quad(out, x1, y0, x1, y1, width, color);
            push_segment_quad(out, x1, y1, x0, y1, width, color);
            push_segment_quad(out, x0, y1, x0, y0, width, color);
        }
        for el in prim.ellipses {
            if el.rx < 0.5 || el.ry < 0.5 {
                continue;
            }
            const STEPS: usize = 32;
            let mut prev_x = (el.cx + el.rx) as f32;
            let mut prev_y = el.cy as f32;
            for i in 1..=STEPS {
                let angle = (i as f64) * std::f64::consts::TAU / (STEPS as f64);
                let nx = (el.cx + el.rx * angle.cos()) as f32;
                let ny = (el.cy + el.ry * angle.sin()) as f32;
                push_segment_quad(out, prev_x, prev_y, nx, ny, width, color);
                prev_x = nx;
                prev_y = ny;
            }
        }
    }

    // 2. Trading lines (Orders & Positions) from pure-Rust OverlayStore
    for line in engine.overlays.trading_lines() {
        let y = engine.price_scale.price_to_y(line.price, chart.height as f64) as f32 + chart.y;
        if !y.is_finite() || y < chart.y || y > chart.bottom() {
            continue;
        }
        let color = color_for_target(line.color, srgb);
        let thick = (line.line_width * pr).max(base_stroke_px(pr) as f32);
        match line.line_style {
            crate::drawing::LineStyleKind::Solid => {
                push_hline(out, chart.x, chart.right(), y, thick, color);
            }
            crate::drawing::LineStyleKind::Dashed => {
                push_dashed_hline(out, chart.x, chart.right(), y, thick, (5.0 * pr).round(), (5.0 * pr).round(), color);
            }
            crate::drawing::LineStyleKind::Dotted => {
                push_dashed_hline(out, chart.x, chart.right(), y, thick, (2.0 * pr).round().max(1.0), (3.0 * pr).round().max(1.0), color);
            }
        }
    }

    // 3. Stacked Trade Execution Markers (buy up-triangle / sell down-triangle)
    if !engine.overlays.executions().is_empty() {
        let half_w = 5.0 * pr;
        let tri_h = 8.0 * pr;
        let stack_step = 11.0 * pr;
        for marker in engine.overlays.stacked_executions() {
            let x = engine.time_to_x(marker.time_sec as f64) as f32;
            let base_y = engine.price_to_y(marker.price) as f32;
            if !x.is_finite() || !base_y.is_finite() || x < chart.x || x > chart.right() {
                continue;
            }
            let raw_color = engine
                .overlays
                .executions()
                .iter()
                .find(|e| e.id == marker.id)
                .map(|e| e.color)
                .unwrap_or(match marker.direction {
                    crate::overlay::ExecutionDirection::Buy => [0.031, 0.6, 0.506, 1.0],
                    crate::overlay::ExecutionDirection::Sell => [0.949, 0.212, 0.271, 1.0],
                });
            let color = color_for_target(raw_color, srgb);
            let offset = (marker.stack_index as f32) * stack_step;
            let (p0, p1, p2) = match marker.direction {
                crate::overlay::ExecutionDirection::Buy => {
                    let tip_y = base_y + 4.0 * pr + offset;
                    ([x, tip_y], [x - half_w, tip_y + tri_h], [x + half_w, tip_y + tri_h])
                }
                crate::overlay::ExecutionDirection::Sell => {
                    let tip_y = base_y - 4.0 * pr - offset;
                    ([x, tip_y], [x - half_w, tip_y - tri_h], [x + half_w, tip_y - tri_h])
                }
            };
            out.push(LineVertex { position: p0, color });
            out.push(LineVertex { position: p1, color });
            out.push(LineVertex { position: p2, color });
        }
    }

    // 4. Comparison Series Polylines
    for cmp in engine.overlays.comparisons() {
        if !cmp.visible || cmp.points.len() < 2 {
            continue;
        }
        let color = color_for_target(cmp.color, srgb);
        let thick = (1.5 * pr).max(1.0);
        let mut prev: Option<(f32, f32)> = None;
        for &(t, v) in &cmp.points {
            if !v.is_finite() {
                prev = None;
                continue;
            }
            let x = engine.time_to_x(t as f64) as f32;
            let y = engine.price_to_y(v) as f32;
            if x.is_finite() && y.is_finite() {
                if let Some((px, py)) = prev {
                    if (px >= chart.x || x >= chart.x) && (px <= chart.right() || x <= chart.right()) {
                        push_segment_quad(out, px, py, x, y, thick, color);
                    }
                }
                prev = Some((x, y));
            } else {
                prev = None;
            }
        }
    }

    // 5. Bar & Timescale Marks
    if !engine.overlays.marks().is_empty() {
        let time_axis = engine.viewport.time_axis_rect();
        for mark in engine.overlays.marks() {
            let x = engine.time_to_x(mark.time_sec as f64) as f32;
            if !x.is_finite() || x < chart.x || x > chart.right() {
                continue;
            }
            let r = (mark.min_size.max(8.0) * 0.4 * pr).clamp(3.0 * pr, 12.0 * pr);
            let cy = match mark.channel {
                crate::overlay::MarkChannelKind::Bar => (chart.bottom() - r - 6.0 * pr).max(chart.y + r),
                crate::overlay::MarkChannelKind::Timescale => time_axis.y + r + 2.0 * pr,
            };
            let color = color_for_target(mark.color, srgb);
            push_quad(out, x - r, cy - r, x + r, cy + r, color);
        }
    }

    // 6. Study Plots (both main-pane overlay studies and independent sub-pane studies)
    if !engine.overlays.study_panes().is_empty() {
        let time_axis = engine.viewport.time_axis_rect();
        let border_col = color_for_target(engine.theme.border, srgb);
        let thick = base_stroke_px(pr) as f32;
        let sub_top = chart.bottom();
        let sub_avail = (time_axis.y - sub_top).max(0.0);
        let sub_panes: Vec<&crate::overlay::StudyPaneOverlay> = engine
            .overlays
            .study_panes()
            .iter()
            .filter(|p| p.visible && !p.collapsed && !p.overlay_main_pane)
            .collect();
        let total_ratio: f64 = sub_panes.iter().map(|p| p.height_ratio.max(0.05)).sum();

        let render_plots = |out: &mut Vec<LineVertex>,
                            pane: &crate::overlay::StudyPaneOverlay,
                            pane_top: f32,
                            pane_h: f32,
                            use_main_scale: bool| {
            let mut scale = pane.scale;
            if !use_main_scale && scale.auto_scale {
                let vals = pane
                    .plots
                    .iter()
                    .filter(|p| p.visible)
                    .flat_map(|p| p.points.iter().map(|&(_, v)| v));
                scale.fit_values(vals);
            }
            let map_y = |v: f64| -> Option<f32> {
                if use_main_scale {
                    let y = engine.price_to_y(v) as f32;
                    y.is_finite().then_some(y)
                } else {
                    scale.value_to_y(v, pane_top as f64, pane_h as f64).map(|y| y as f32)
                }
            };
            for hline in &pane.hlines {
                if let Some(y) = map_y(hline.price) {
                    if y >= pane_top && y <= pane_top + pane_h {
                        let c = color_for_target(hline.color, srgb);
                        match hline.line_style {
                            crate::drawing::LineStyleKind::Solid => push_hline(out, chart.x, chart.right(), y, thick, c),
                            _ => push_dashed_hline(out, chart.x, chart.right(), y, thick, dash_len, gap_len, c),
                        }
                    }
                }
            }
            let zero_y = map_y(0.0).unwrap_or(pane_top + pane_h).clamp(pane_top, pane_top + pane_h);
            for plot in &pane.plots {
                if !plot.visible || plot.points.is_empty() {
                    continue;
                }
                let c = color_for_target(plot.color, srgb);
                let w = (plot.line_width * pr).max(1.0);
                match plot.style {
                    crate::overlay::StudyPlotStyle::Histogram | crate::overlay::StudyPlotStyle::Columns => {
                        let bar_w = ((engine.time_scale.bar_spacing as f32) * pr * 0.6).clamp(1.0, 24.0 * pr);
                        for &(t, v) in &plot.points {
                            let x = engine.time_to_x(t as f64) as f32;
                            if !x.is_finite() || x < chart.x || x > chart.right() {
                                continue;
                            }
                            if let Some(y) = map_y(v) {
                                let yc = y.clamp(pane_top, pane_top + pane_h);
                                push_quad(out, x - bar_w * 0.5, yc.min(zero_y), x + bar_w * 0.5, yc.max(zero_y), c);
                            }
                        }
                    }
                    crate::overlay::StudyPlotStyle::Circles => {
                        let r = (w * 1.5).max(2.0 * pr);
                        for &(t, v) in &plot.points {
                            let x = engine.time_to_x(t as f64) as f32;
                            if !x.is_finite() || x < chart.x || x > chart.right() {
                                continue;
                            }
                            if let Some(y) = map_y(v) {
                                if y >= pane_top && y <= pane_top + pane_h {
                                    push_quad(out, x - r, y - r, x + r, y + r, c);
                                }
                            }
                        }
                    }
                    crate::overlay::StudyPlotStyle::Line | crate::overlay::StudyPlotStyle::Area => {
                        let mut prev: Option<(f32, f32)> = None;
                        for &(t, v) in &plot.points {
                            let x = engine.time_to_x(t as f64) as f32;
                            if let Some(y) = map_y(v) {
                                if x.is_finite() {
                                    if let Some((px, py)) = prev {
                                        if (px >= chart.x || x >= chart.x) && (px <= chart.right() || x <= chart.right()) {
                                            push_segment_quad(out, px, py, x, y, w, c);
                                        }
                                    }
                                    prev = Some((x, y));
                                    continue;
                                }
                            }
                            prev = None;
                        }
                    }
                }
            }
        };

        // Main-pane overlay studies
        for pane in engine.overlays.study_panes().iter().filter(|p| p.visible && p.overlay_main_pane) {
            render_plots(out, pane, chart.y, chart.height, true);
        }
        // Independent sub-panes below main pane
        if sub_avail > 4.0 && total_ratio > 0.0 {
            let mut cur_y = sub_top;
            for pane in sub_panes {
                let h = ((pane.height_ratio.max(0.05) / total_ratio) as f32) * sub_avail;
                push_hline(out, 0.0, engine.viewport.width, cur_y, thick, border_col);
                render_plots(out, pane, cur_y, h, false);
                cur_y += h;
            }
        }
    }
}

/// Appends TradingView's dashed crosshair lines (`LINESTYLE_DASHED`: `[5, 6]` scaled by `pr`,
/// full `theme.crosshair_line` color with zero dim) inside `chart_rect`.
fn append_crosshair_lines(
    out: &mut Vec<LineVertex>,
    engine: &ChartEngine,
    pr: f32,
    srgb: bool,
) {
    let ch = &engine.crosshair;
    if !ch.visible {
        return;
    }
    let thick = base_stroke_px(pr) as f32;
    let [dash_l, gap_l] = engine.theme.crosshair_dash;
    let dash = (dash_l * pr).round().max(1.0);
    let gap = (gap_l * pr).round().max(1.0);
    let chart = engine.viewport.chart_rect();
    let crosshair_color = color_for_target(engine.theme.crosshair_line, srgb);

    if ch.snapped_x.is_finite()
        && ch.snapped_x >= chart.x
        && ch.snapped_x <= chart.right()
        && chart.height > 0.0
    {
        push_dashed_vline(
            out,
            ch.snapped_x,
            chart.y,
            chart.bottom(),
            thick,
            dash,
            gap,
            crosshair_color,
        );
    }

    if ch.y.is_finite() && ch.y >= chart.y && ch.y <= chart.bottom() && chart.width > 0.0 {
        push_dashed_hline(
            out,
            chart.x,
            chart.right(),
            ch.y,
            thick,
            dash,
            gap,
            crosshair_color,
        );
    }
}

#[derive(Clone, Copy, Debug)]
pub struct PlacedAxisBadge {
    pub rect: Rect,
    pub value: f64,
    pub color: [f32; 4],
}

/// Lays out indicator/overlay price-axis badges without overlapping each other, the last-price
/// badge, the countdown label, or the crosshair price badge, and deduplicates identical values.
pub fn layout_main_axis_badges(engine: &ChartEngine, scale_factor: f32) -> Vec<PlacedAxisBadge> {
    let badges = engine.overlays.axis_badges();
    if badges.is_empty() {
        return Vec::new();
    }
    let pr = scale_factor.max(1.0);
    let price_axis = engine.viewport.price_axis_rect();
    let chart = engine.viewport.chart_rect();
    if price_axis.width <= 0.0 || price_axis.height <= 0.0 || chart.height <= 0.0 {
        return Vec::new();
    }
    let h = price_badge_height_phys(pr).min(price_axis.height);
    if h <= 0.0 {
        return Vec::new();
    }
    let last_price = last_price_badge_rect(engine, pr).map(|(r, _, _)| r);
    let crosshair = crosshair_price_badge_rect(engine, pr);
    let cd_h = (16.0 * pr).round();
    let countdown_rect = if engine.countdown.visible && engine.countdown.text.is_some() {
        last_price.map(|b| Rect::new(b.x, b.bottom() + 1.0 * pr, b.width, cd_h))
    } else {
        None
    };

    let overlaps = |top: f32, r: Rect| -> bool { top < r.bottom() && top + h > r.y };
    let mut seen_ys: Vec<f32> = Vec::with_capacity(badges.len());
    let mut placed: Vec<PlacedAxisBadge> = Vec::with_capacity(badges.len());
    let max_top = (price_axis.bottom() - h).max(price_axis.y);
    let step = h + 1.0 * pr;
    let offsets = [0.0, step, -step, step * 2.0, -step * 2.0];

    for badge in badges {
        if !badge.value.is_finite() {
            continue;
        }
        let y = engine.price_to_y(badge.value) as f32;
        if !y.is_finite() || y < chart.y || y > chart.bottom() {
            continue;
        }
        if seen_ys.iter().any(|&py| (py - y).abs() < 2.0 * pr) {
            continue;
        }
        seen_ys.push(y);

        let ideal_top = (y - h * 0.5).clamp(price_axis.y, max_top);
        let mut chosen: Option<f32> = None;
        for &off in &offsets {
            let cand = ideal_top + off;
            if cand < price_axis.y || cand > max_top {
                continue;
            }
            if last_price.is_some_and(|r| overlaps(cand, r))
                || crosshair.is_some_and(|r| overlaps(cand, r))
                || countdown_rect.is_some_and(|r| overlaps(cand, r))
                || placed.iter().any(|p| overlaps(cand, p.rect))
            {
                continue;
            }
            chosen = Some(cand);
            break;
        }
        if let Some(top) = chosen {
            placed.push(PlacedAxisBadge {
                rect: Rect::new(price_axis.x, top, price_axis.width, h),
                value: badge.value,
                color: badge.color,
            });
        }
    }
    placed
}

/// Appends rounded axis highlight badges in strict Z-order:
/// indicator badges first, then last-price badge, then crosshair price & time badges on top.
fn append_axis_badges(
    out: &mut Vec<LineVertex>,
    engine: &ChartEngine,
    pr: f32,
    srgb: bool,
    crosshair_time_text_w_phys: f32,
) {
    let r = (BADGE_CORNER_RADIUS_LOGICAL * pr).round() as i32;

    // 0. Indicator / overlay right-axis badges (non-overlapping, deduplicated).
    for badge in layout_main_axis_badges(engine, pr) {
        let bg = color_for_target(badge.color, srgb);
        push_rounded_rect(out, badge.rect, r, 0, 0, r, bg);
    }

    // 1. Last-price right-axis badge (left-side rounded corners `[r, 0, 0, r]`).
    if let Some((badge, _, is_up)) = last_price_badge_rect(engine, pr) {
        let raw_bg = if is_up {
            engine.theme.last_price_up
        } else {
            engine.theme.last_price_down
        };
        let bg = color_for_target(raw_bg, srgb);
        push_rounded_rect(out, badge, r, 0, 0, r, bg);
    }

    // 2. Crosshair price & time badges drawn on top of last-price badge.
    let badge_bg = color_for_target(engine.theme.crosshair_badge_bg, srgb);
    if let Some(badge) = crosshair_price_badge_rect(engine, pr) {
        push_rounded_rect(out, badge, r, 0, 0, r, badge_bg);
    }
    if let Some(badge) = crosshair_time_badge_rect(engine, pr, crosshair_time_text_w_phys) {
        push_rounded_rect(out, badge, 0, 0, r, r, badge_bg);
    }
}

/// Emits a crisp integer-aligned rounded rectangle as horizontal pixel strips into `out`
/// (zero heap allocations, no extra shader needed).
/// Corners: `(r_tl, r_tr, r_br, r_bl)` in physical pixels.
fn push_rounded_rect(
    out: &mut Vec<LineVertex>,
    rect: Rect,
    r_tl: i32,
    r_tr: i32,
    r_br: i32,
    r_bl: i32,
    color: [f32; 4],
) {
    let x0 = rect.x.round() as i32;
    let y0 = rect.y.round() as i32;
    let x1 = rect.right().round() as i32;
    let y1 = rect.bottom().round() as i32;
    let w = x1 - x0;
    let h = y1 - y0;
    if w <= 0 || h <= 0 {
        return;
    }
    let max_r = (w / 2).min(h / 2);
    let r_tl = r_tl.clamp(0, max_r);
    let r_tr = r_tr.clamp(0, max_r);
    let r_br = r_br.clamp(0, max_r);
    let r_bl = r_bl.clamp(0, max_r);

    let top_cap = r_tl.max(r_tr);
    let bot_cap = r_bl.max(r_br);

    #[inline]
    fn corner_inset(r: i32, row_from_edge: i32) -> i32 {
        if r <= 0 || row_from_edge >= r {
            return 0;
        }
        let rf = r as f32;
        let dy = rf - (row_from_edge as f32 + 0.5);
        let dx = (rf * rf - dy * dy).max(0.0).sqrt();
        (rf - dx).round().max(0.0) as i32
    }

    for row in 0..top_cap {
        let il = corner_inset(r_tl, row);
        let ir = corner_inset(r_tr, row);
        let lx = x0 + il;
        let rx = x1 - ir;
        if rx > lx {
            let py = (y0 + row) as f32;
            push_quad(out, lx as f32, py, rx as f32, py + 1.0, color);
        }
    }

    let mid_y0 = y0 + top_cap;
    let mid_y1 = y1 - bot_cap;
    if mid_y1 > mid_y0 {
        push_quad(out, x0 as f32, mid_y0 as f32, x1 as f32, mid_y1 as f32, color);
    }

    for row in 0..bot_cap {
        let il = corner_inset(r_bl, row);
        let ir = corner_inset(r_br, row);
        let lx = x0 + il;
        let rx = x1 - ir;
        if rx > lx {
            let py = (y1 - 1 - row) as f32;
            push_quad(out, lx as f32, py, rx as f32, py + 1.0, color);
        }
    }
}

#[inline]
fn push_quad(out: &mut Vec<LineVertex>, x0: f32, y0: f32, x1: f32, y1: f32, color: [f32; 4]) {
    let v = |x: f32, y: f32| LineVertex {
        position: [x, y],
        color,
    };
    out.extend_from_slice(&[
        v(x0, y0),
        v(x1, y0),
        v(x0, y1),
        v(x0, y1),
        v(x1, y0),
        v(x1, y1),
    ]);
}

/// Pixel-snapped horizontal line of integer bitmap thickness `thick` centered on `y`.
///
/// Uses [`positions_line_bitmap`] / [`positions_box_bitmap`] so the emitted `wgpu` quad covers
/// exact integer physical pixels (equivalent to Canvas 2D's `lineWidth % 2 ? 0.5 : 0` stroke).
#[inline]
fn push_hline(out: &mut Vec<LineVertex>, x0: f32, x1: f32, y: f32, thick: f32, color: [f32; 4]) {
    let span_y = positions_line_bitmap(y, thick);
    let span_x = positions_box_bitmap(x0, x1);
    if span_x.length <= 0 {
        return;
    }
    push_quad(
        out,
        span_x.start_f32(),
        span_y.start_f32(),
        span_x.end_f32(),
        span_y.end_f32(),
        color,
    );
}

/// Pixel-snapped vertical line of integer bitmap thickness `thick` centered on `x`.
///
/// Uses [`positions_line_bitmap`] / [`positions_box_bitmap`] so the emitted `wgpu` quad covers
/// exact integer physical pixels (equivalent to Canvas 2D's `lineWidth % 2 ? 0.5 : 0` stroke).
#[inline]
fn push_vline(out: &mut Vec<LineVertex>, x: f32, y0: f32, y1: f32, thick: f32, color: [f32; 4]) {
    let span_x = positions_line_bitmap(x, thick);
    let span_y = positions_box_bitmap(y0, y1);
    if span_y.length <= 0 {
        return;
    }
    push_quad(
        out,
        span_x.start_f32(),
        span_y.start_f32(),
        span_x.end_f32(),
        span_y.end_f32(),
        color,
    );
}

#[allow(clippy::too_many_arguments)]
fn push_dashed_hline(
    out: &mut Vec<LineVertex>,
    x0: f32,
    x1: f32,
    y: f32,
    thick: f32,
    dash: f32,
    gap: f32,
    color: [f32; 4],
) {
    let dash = dash.round().max(1.0);
    let gap = gap.round().max(1.0);
    let step = dash + gap;
    let span_y = positions_line_bitmap(y, thick);
    let mut x = x0.round();
    let end_limit = x1.round();
    while x < end_limit {
        let seg_end = (x + dash).min(end_limit);
        push_quad(out, x, span_y.start_f32(), seg_end, span_y.end_f32(), color);
        x += step;
    }
}

#[allow(clippy::too_many_arguments)]
fn push_dashed_vline(
    out: &mut Vec<LineVertex>,
    x: f32,
    y0: f32,
    y1: f32,
    thick: f32,
    dash: f32,
    gap: f32,
    color: [f32; 4],
) {
    let dash = dash.round().max(1.0);
    let gap = gap.round().max(1.0);
    let step = dash + gap;
    let span_x = positions_line_bitmap(x, thick);
    let mut y = y0.round();
    let end_limit = y1.round();
    while y < end_limit {
        let seg_end = (y + dash).min(end_limit);
        push_quad(out, span_x.start_f32(), y, span_x.end_f32(), seg_end, color);
        y += step;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::Viewport;
    use crate::data::{generate_mock_candles, CandleSeries, ChartTheme};
    use crate::input::CrosshairState;

    fn make_engine() -> ChartEngine {
        let candles = generate_mock_candles(100, 1_700_000_000, 60, 65_000.0);
        ChartEngine::new(
            CandleSeries::with_candles(candles),
            Viewport::new(1280.0, 720.0, 1.0),
            ChartTheme::dark(),
        )
    }

    #[test]
    fn z_order_batches_background_overlay_and_badges_without_allocating() {
        let mut engine = make_engine();
        let mut ticks = AxisTicks::new();
        ticks.compute(&engine, 1.0);

        let mut verts = Vec::with_capacity(GridPass::INITIAL_LINES * 6);
        let initial_cap = verts.capacity();

        // Hidden crosshair still emits background grid + last-price dotted line + last-price badge.
        let (bg0, ov0, tot0) =
            build_grid_and_overlay_vertices(&mut verts, &engine, &ticks, 1.0, false, 0.0);
        assert!(bg0 > 0);
        assert!(ov0 > bg0, "last-price dotted line must sit in chart overlay after background");
        assert!(tot0 > ov0, "last-price badge must sit in axis badges after chart overlay");
        assert_eq!(verts.len(), tot0 as usize);
        assert_eq!(verts.capacity(), initial_cap);

        // Visible crosshair adds crosshair dashed lines in overlay + dynamic rounded badges.
        engine.crosshair = CrosshairState {
            visible: true,
            x: 400.0,
            y: 300.0,
            snapped_x: 402.0,
            bar_index: Some(80),
            time: Some(1_700_004_800),
            price: 65_123.45,
        };
        let (bg1, ov1, tot1) =
            build_grid_and_overlay_vertices(&mut verts, &engine, &ticks, 1.0, false, 70.0);
        assert_eq!(bg1, bg0);
        assert!(ov1 > ov0, "crosshair dashed lines must sit in chart overlay above candles");
        assert!(tot1 > tot0, "crosshair badges must sit in axis badges layer");
        assert_eq!(verts.len() % 6, 0);
        assert_eq!(verts.capacity(), initial_cap);
        for v in &verts {
            assert_eq!(v.position[0].fract(), 0.0);
            assert_eq!(v.position[1].fract(), 0.0);
        }

        let p_badge = crosshair_price_badge_rect(&engine, 1.0).unwrap();
        let t_badge = crosshair_time_badge_rect(&engine, 1.0, 70.0).unwrap();
        let price_axis = engine.viewport.price_axis_rect();
        let time_axis = engine.viewport.time_axis_rect();
        assert_eq!(p_badge.x, price_axis.x);
        assert_eq!(p_badge.width, price_axis.width);
        assert_eq!(p_badge.height, CROSSHAIR_BADGE_HEIGHT_LOGICAL);
        assert_eq!(t_badge.width, 70.0 + 2.0 * CROSSHAIR_TIME_BADGE_PAD_X_LOGICAL);
        assert!(t_badge.x >= time_axis.x && t_badge.right() <= time_axis.right());
    }

    #[test]
    fn hierarchical_time_ticks_prioritize_and_bold_major_boundaries() {
        // Year > Month > Day > 12h > 6h > 3h > 1h > 30m > 5m > 1m > 1s
        assert_eq!(tick_mark_weight(1_704_067_140, 1_704_067_200), WEIGHT_YEAR); // 2023-12-31 23:59 -> 2024-01-01 00:00
        assert_eq!(tick_mark_weight(1_706_745_540, 1_706_745_600), WEIGHT_MONTH); // Jan 31 23:59 -> Feb 1 00:00
        assert_eq!(tick_mark_weight(1_704_153_540, 1_704_153_600), WEIGHT_DAY); // Jan 1 23:59 -> Jan 2 00:00
        assert_eq!(tick_mark_weight(1_704_110_340, 1_704_110_400), WEIGHT_HOUR_12); // 11:59 -> 12:00
        assert_eq!(tick_mark_weight(1_704_088_740, 1_704_088_800), WEIGHT_HOUR_6); // 05:59 -> 06:00
        assert_eq!(tick_mark_weight(1_704_077_940, 1_704_078_000), WEIGHT_HOUR_3); // 02:59 -> 03:00
        assert_eq!(tick_mark_weight(1_704_070_740, 1_704_070_800), WEIGHT_HOUR_1); // 00:59 -> 01:00
        assert_eq!(tick_mark_weight(1_704_068_940, 1_704_069_000), WEIGHT_MIN_30); // 00:29 -> 00:30
        assert_eq!(tick_mark_weight(1_704_067_440, 1_704_067_500), WEIGHT_MIN_5); // 00:04 -> 00:05
        assert_eq!(tick_mark_weight(1_704_067_200, 1_704_067_260), WEIGHT_MIN_1); // 00:00 -> 00:01
        assert_eq!(tick_mark_weight(1_704_067_200, 1_704_067_201), WEIGHT_SEC_1);

        // Multi-day 1h series: Day boundary must be kept and bolded, spacing >= 80 logical px
        let candles = generate_mock_candles(120, 1_704_067_200, 3600, 65_000.0);
        let engine = ChartEngine::new(
            CandleSeries::with_candles(candles),
            Viewport::new(1280.0, 720.0, 1.0),
            ChartTheme::dark(),
        );
        let mut ticks = AxisTicks::new();
        ticks.compute(&engine, 1.0);
        assert!(!ticks.time_indices.is_empty());
        assert!(
            ticks
                .time_weights
                .iter()
                .zip(ticks.time_bold.iter())
                .any(|(&w, &b)| w >= WEIGHT_DAY && b),
            "day boundary must be selected and bolded"
        );
        for w in ticks.time_xs.windows(2) {
            assert!(
                w[1] - w[0] >= TIME_TICK_MAX_WIDTH_LOGICAL as f32 - engine.time_scale.bar_spacing as f32,
                "time ticks too close: {} vs {}",
                w[0],
                w[1]
            );
        }
    }

    #[test]
    fn timezone_changes_tick_boundaries_and_invalidates_cache() {
        let candles = generate_mock_candles(72, 1_704_067_200, 3600, 100.0);
        let mut engine = ChartEngine::new(CandleSeries::with_candles(candles), Viewport::new(1280.0, 720.0, 1.0), ChartTheme::dark());
        let mut ticks = AxisTicks::new();
        ticks.compute(&engine, 1.0);
        let utc_weights = ticks.cached_all_weights.clone();
        assert!(engine.set_timezone("Asia/Shanghai"));
        ticks.compute(&engine, 1.0);
        assert_ne!(utc_weights, ticks.cached_all_weights);
        assert!(!engine.set_timezone("invalid/timezone"));
        assert_eq!(engine.timezone, chrono_tz::Asia::Shanghai);
    }

    #[test]
    fn dst_fall_back_retains_hour_boundary_for_hourly_and_minute_bars() {
        let zone = chrono_tz::America::New_York;
        // Both 05:00Z and 06:00Z are 01:00 locally, in different offsets.
        assert_eq!(tick_mark_weight_in_timezone(1_730_610_000, 1_730_613_600, zone), WEIGHT_HOUR_1);
        // 01:59 EDT is followed by 01:00 EST.
        assert_eq!(tick_mark_weight_in_timezone(1_730_613_540, 1_730_613_600, zone), WEIGHT_HOUR_1);
        // A normal local midnight remains a day boundary.
        assert_eq!(tick_mark_weight_in_timezone(1_730_606_340, 1_730_606_400, zone), WEIGHT_DAY);
    }

    #[test]
    fn lines_and_dashed_crosshair_snap_to_integer_pixels_across_dprs() {
        let color = [1.0, 1.0, 1.0, 1.0];
        let mut verts = Vec::with_capacity(GridPass::INITIAL_LINES * 6);
        for &dpr in &[1.0_f32, 1.25, 1.5, 2.0] {
            let thick = base_stroke_px(dpr) as f32;
            verts.clear();
            push_hline(&mut verts, 0.3, 100.7, 50.9, thick, color);
            push_vline(&mut verts, 77.6, 1.2, 200.4, thick, color);
            push_dashed_hline(&mut verts, 0.4, 95.6, 33.3, thick, 4.0 * dpr, 4.0 * dpr, color);
            push_dashed_vline(&mut verts, 42.8, 0.2, 95.8, thick, 4.0 * dpr, 4.0 * dpr, color);
            assert!(!verts.is_empty());
            for v in &verts {
                assert_eq!(v.position[0].fract(), 0.0, "x={} dpr={dpr}", v.position[0]);
                assert_eq!(v.position[1].fract(), 0.0, "y={} dpr={dpr}", v.position[1]);
            }
        }
    }

    #[test]
    fn panning_keeps_time_ticks_locked_to_same_bars_without_jitter() {
        let candles = generate_mock_candles(600, 1_704_067_200, 900, 65_000.0);
        let mut engine = ChartEngine::new(
            CandleSeries::with_candles(candles),
            Viewport::new(1280.0, 720.0, 1.0),
            ChartTheme::dark(),
        );
        let mut ticks = AxisTicks::new();
        ticks.compute(&engine, 1.0);
        let initial_indices = ticks.time_indices.clone();
        assert!(initial_indices.len() >= 3);

        // Pan incrementally by 2 logical px per frame across 40 frames (80px total):
        // every interior tick that stays within [chart.x, chart.right()] must stay locked
        // to the exact same bar index and shift smoothly by +2px per frame.
        let tracked_idx = initial_indices[initial_indices.len() / 2];
        let mut prev_x = ticks.time_xs[initial_indices.len() / 2];
        for _ in 0..40 {
            engine.time_scale.pan_by_px(2.0);
            ticks.compute(&engine, 1.0);
            let pos = ticks
                .time_indices
                .iter()
                .position(|&idx| idx == tracked_idx)
                .expect("interior time tick must never disappear or shift bar index while panning");
            let cur_x = ticks.time_xs[pos];
            assert!(
                (cur_x - (prev_x + 2.0)).abs() < 1e-4,
                "time tick jittered: prev_x={prev_x}, cur_x={cur_x}"
            );
            prev_x = cur_x;
        }
    }

    #[test]
    fn axis_badges_deduplicate_and_avoid_overlap() {
        let candles = generate_mock_candles(100, 1_704_067_200, 900, 60_000.0);
        let last_close = candles.last().unwrap().close;
        let mut engine = ChartEngine::new(
            CandleSeries::with_candles(candles),
            Viewport::new(1280.0, 720.0, 1.0),
            ChartTheme::dark(),
        );
        let mid = (engine.price_scale.min + engine.price_scale.max) * 0.5;
        engine.overlays.set_axis_badges(vec![
            crate::overlay::AxisPriceBadge { id: "a".into(), value: mid, color: [1.0, 0.0, 0.0, 1.0] },
            crate::overlay::AxisPriceBadge { id: "b".into(), value: mid, color: [0.0, 1.0, 0.0, 1.0] },
            crate::overlay::AxisPriceBadge { id: "c".into(), value: last_close, color: [0.0, 0.0, 1.0, 1.0] },
        ]);
        let placed = layout_main_axis_badges(&engine, 1.0);
        // Duplicate `mid` collapses to 1; `last_close` nudges away from last_price_badge_rect.
        assert_eq!(placed.len(), 2);
        let lp = last_price_badge_rect(&engine, 1.0).unwrap().0;
        for b in &placed {
            assert!(
                b.rect.bottom() <= lp.y || b.rect.y >= lp.bottom(),
                "indicator badge overlapped last-price badge"
            );
        }
        assert!(
            placed[0].rect.bottom() <= placed[1].rect.y || placed[0].rect.y >= placed[1].rect.bottom(),
            "indicator badges overlapped each other"
        );
    }
}
