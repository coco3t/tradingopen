use std::mem::size_of;
use std::ops::Range;

use crate::core::chart::ChartType;
use crate::core::{
    base_stroke_px, pixel_ratio, positions_line, positions_line_bitmap, snap_parity_width,
    ChartEngine, PriceScale, Rect, TimeScale,
};
use crate::data::{Candle, CandleInstance, CandleStyle};

use super::buffers::{create_uniform_binding, GrowableBuffer};
use super::gpu::color_for_target;

/// Bitflag in `CandleInstance::is_up` indicating bullish/up color (`1u` = up, `0u` = down).
pub const CANDLE_FLAG_UP: u32 = 1 << 0;
/// Bitflag in `CandleInstance::is_up` indicating a hollow (border-only) body (`HollowCandles` when `close > open`).
pub const CANDLE_FLAG_HOLLOW: u32 = 1 << 1;

/// Uniform block mirrored by `candle.wgsl` (128 bytes, 16-byte aligned members).
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, bytemuck::Pod, bytemuck::Zeroable)]
pub(crate) struct CandleUniforms {
    screen_size: [f32; 2],
    _pad: [f32; 2],
    up_body: [f32; 4],
    down_body: [f32; 4],
    up_wick: [f32; 4],
    down_wick: [f32; 4],
    up_border: [f32; 4],
    down_border: [f32; 4],
    options: [f32; 4],
}

/// Resolves the effective [`CandleStyle`] for the active chart type.
///
/// Both `Candles` and `HollowCandles` honor independent up/down body, border, and wick colors
/// plus visibility toggles (`draw_body`, `draw_border`, `draw_wick`) per TradingView v29.4.0
/// `SeriesCandlesPaneView` / `SeriesHollowCandlesPaneView`.
#[inline]
pub fn resolve_candle_style(engine: &ChartEngine) -> CandleStyle {
    match engine.chart_type {
        ChartType::Candles => engine.candle_style,
        ChartType::HollowCandles => engine
            .series_styles
            .hollow_candle
            .unwrap_or(engine.candle_style),
        ChartType::HeikenAshi => engine.series_styles.heiken_ashi,
        ChartType::VolCandle => engine.series_styles.vol_candle,
        _ => {
            let theme = &engine.theme;
            CandleStyle {
                up_body: theme.up_candle,
                down_body: theme.down_candle,
                up_border: theme.up_candle,
                down_border: theme.down_candle,
                up_wick: theme.up_wick,
                down_wick: theme.down_wick,
                draw_body: true,
                draw_border: true,
                draw_wick: true,
            }
        }
    }
}

/// Builds the GPU uniform payload for `candle.wgsl`.
#[inline]
pub(crate) fn build_candle_uniforms(
    engine: &ChartEngine,
    screen: [f32; 2],
    scale_factor: f32,
    srgb: bool,
) -> CandleUniforms {
    let style = resolve_candle_style(engine);
    CandleUniforms {
        screen_size: screen,
        _pad: [0.0; 2],
        up_body: color_for_target(style.up_body, srgb),
        down_body: color_for_target(style.down_body, srgb),
        up_wick: color_for_target(style.up_wick, srgb),
        down_wick: color_for_target(style.down_wick, srgb),
        up_border: color_for_target(style.up_border, srgb),
        down_border: color_for_target(style.down_border, srgb),
        options: [
            style.draw_body as u8 as f32,
            style.draw_border as u8 as f32,
            style.draw_wick as u8 as f32,
            base_stroke_px(pixel_ratio(scale_factor)) as f32,
        ],
    }
}

/// Computes the packed `CandleInstance::is_up` bitflags for `chart_type`.
///
/// - For `ChartType::HollowCandles` (TradingView `_applyHollowCandleStyle` / `_isUp`):
///   - Color (`CANDLE_FLAG_UP`): `close >= prev_close` when a finite previous bar close exists,
///     falling back to `close >= open` on the first bar.
///   - Fill (`CANDLE_FLAG_HOLLOW`): hollow (border-only) when `close > open`, solid when
///     `close <= open`.
/// - For `ChartType::Candles` and other solid candle types:
///   - Color (`CANDLE_FLAG_UP`): `close >= open`; always solid (`CANDLE_FLAG_HOLLOW` unset).
#[inline]
pub fn candle_flags(chart_type: ChartType, c: &Candle, prev_close: Option<f64>) -> u32 {
    let is_up = match chart_type {
        ChartType::HollowCandles => match prev_close {
            Some(pc) if pc.is_finite() => c.close >= pc,
            _ => c.close >= c.open,
        },
        _ => c.close >= c.open,
    };
    let is_hollow = chart_type == ChartType::HollowCandles && c.close > c.open;
    (if is_up { CANDLE_FLAG_UP } else { 0 }) | (if is_hollow { CANDLE_FLAG_HOLLOW } else { 0 })
}

const CANDLE_ATTRIBUTES: [wgpu::VertexAttribute; 8] = wgpu::vertex_attr_array![
    0 => Float32, // x_center
    1 => Float32, // body_top
    2 => Float32, // body_bottom
    3 => Float32, // high_y
    4 => Float32, // low_y
    5 => Float32, // body_width
    6 => Float32, // wick_width
    7 => Uint32,  // is_up
];

/// Vertices per candle: two wick quads and one body quad.
pub const VERTICES_PER_CANDLE: u32 = 18;

/// Single-draw-call instanced candlestick pipeline.
pub struct CandlePass {
    pipeline: wgpu::RenderPipeline,
    uniform_buffer: wgpu::Buffer,
    bind_group: wgpu::BindGroup,
    instance_buffer: GrowableBuffer,
    /// Reusable CPU scratch; cleared (not freed) each frame.
    scratch: Vec<CandleInstance>,
    /// Last uploaded visible candle index range in `engine.series`.
    last_range: Range<usize>,
    /// True when the final uploaded instance merged multiple sub-pixel bars (disabling 1-bar partial upload).
    last_bar_merged: bool,
    /// Whether the final series candle has its own uploaded instance.
    last_candle_uploaded: bool,
    /// Scale factor captured on the last full `prepare`, reused by `update_last_candle`.
    last_scale_factor: f32,
    visible_count: u32,
}

impl CandlePass {
    const INITIAL_INSTANCES: usize = 4096;

    pub fn new(device: &wgpu::Device, format: wgpu::TextureFormat) -> Self {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("candle.wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/candle.wgsl").into()),
        });

        let (uniform_buffer, bgl, bind_group) = create_uniform_binding(
            device,
            "candle-uniforms",
            size_of::<CandleUniforms>() as u64,
            wgpu::ShaderStages::VERTEX | wgpu::ShaderStages::FRAGMENT,
        );

        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("candle-pipeline-layout"),
            bind_group_layouts: &[&bgl],
            push_constant_ranges: &[],
        });

        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("candle-pipeline"),
            layout: Some(&layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[wgpu::VertexBufferLayout {
                    array_stride: size_of::<CandleInstance>() as wgpu::BufferAddress,
                    step_mode: wgpu::VertexStepMode::Instance,
                    attributes: &CANDLE_ATTRIBUTES,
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

        let instance_buffer = GrowableBuffer::new(
            device,
            "candle-instances",
            wgpu::BufferUsages::VERTEX,
            (Self::INITIAL_INSTANCES * size_of::<CandleInstance>()) as u64,
        );

        Self {
            pipeline,
            uniform_buffer,
            bind_group,
            instance_buffer,
            scratch: Vec::with_capacity(Self::INITIAL_INSTANCES),
            last_range: 0..0,
            last_bar_merged: false,
            last_candle_uploaded: false,
            last_scale_factor: 1.0,
            visible_count: 0,
        }
    }

    /// Builds `CandleInstance`s for the visible range into the reusable scratch Vec and uploads
    /// them (plus uniforms) to the GPU.
    pub fn prepare(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        engine: &ChartEngine,
        screen: [f32; 2],
        scale_factor: f32,
        srgb: bool,
    ) {
        let uniforms = build_candle_uniforms(engine, screen, scale_factor, srgb);
        queue.write_buffer(&self.uniform_buffer, 0, bytemuck::bytes_of(&uniforms));

        self.last_scale_factor = scale_factor;
        let (range, last_bar_merged) = build_instances_inner(engine, scale_factor, &mut self.scratch);
        self.last_range = range.clone();
        self.last_bar_merged = last_bar_merged;
        self.last_candle_uploaded = range.end == engine.display_len()
            && engine.display_candles().last().is_some_and(|c| candle_coordinates_valid(c, &engine.price_scale, engine.viewport.chart_rect()));
        self.visible_count = self.scratch.len() as u32;
        if self.visible_count > 0 {
            self.instance_buffer
                .write(device, queue, bytemuck::cast_slice(&self.scratch));
        }
    }

    /// Partially updates ONLY the last candle's 32-byte `CandleInstance` in the GPU instance
    /// buffer when the last uploaded range already ends at `engine.display_len()` and the final
    /// pixel column was not merged from multiple sub-pixel bars.
    ///
    /// Returns `true` if the 32-byte partial write succeeded, or `false` if the caller must fall
    /// back to a full `prepare(...)`.
    pub fn update_last_candle(&mut self, queue: &wgpu::Queue, engine: &ChartEngine) -> bool {
        let total = engine.display_len();
        if total == 0
            || self.visible_count == 0
            || self.scratch.len() != self.visible_count as usize
            || self.last_range.end != total
            || self.last_bar_merged
            || !self.last_candle_uploaded
        {
            return false;
        }
        let chart = engine.viewport.chart_rect();
        if chart.width <= 0.0 || chart.height <= 0.0 {
            return false;
        }
        let bars = engine.display_candles();
        let Some(candle) = bars.last() else {
            return false;
        };

        if !candle_coordinates_valid(candle, &engine.price_scale, chart) {
            return false;
        }

        let prev_close = total.checked_sub(2).and_then(|pi| bars.get(pi)).map(|p| p.close);
        let pr = pixel_ratio(self.last_scale_factor);
        let (body_w, wick_w) = candle_widths(engine.time_scale.bar_spacing, pr);
        let mut instance = build_candle_instance(
            candle,
            total - 1,
            total,
            chart,
            &engine.time_scale,
            &engine.price_scale,
            pr,
            body_w,
            wick_w,
            candle_flags(engine.chart_type, candle, prev_close),
        );

        // Preserve any horizontal anti-overlap adjustment computed during the last full `prepare`
        // so the partial tick update never shifts X or overlaps the previous bar.
        let last_idx = self.scratch.len() - 1;
        let prev = self.scratch[last_idx];
        instance.x_center = prev.x_center;
        instance.body_width = prev.body_width;
        instance.wick_width = prev.wick_width;

        self.scratch[last_idx] = instance;
        let byte_offset = (last_idx * size_of::<CandleInstance>()) as u64;
        queue.write_buffer(
            self.instance_buffer.buffer(),
            byte_offset,
            bytemuck::bytes_of(&instance),
        );
        true
    }

    /// Records the single instanced draw call for all visible candles.
    pub fn draw<'a>(&'a self, pass: &mut wgpu::RenderPass<'a>) {
        if self.visible_count == 0 {
            return;
        }
        let bytes = self.visible_count as u64 * size_of::<CandleInstance>() as u64;
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &self.bind_group, &[]);
        pass.set_vertex_buffer(0, self.instance_buffer.buffer().slice(..bytes));
        pass.draw(0..VERTICES_PER_CANDLE, 0..self.visible_count);
    }

    #[inline]
    pub fn visible_count(&self) -> u32 {
        self.visible_count
    }

    #[inline]
    pub fn last_range(&self) -> Range<usize> {
        self.last_range.clone()
    }
}

/// TradingView's `optimalCandlestickWidth(barSpacing, hpr)` (`@999980`) combined with
/// `PaneRendererCandles` parity alignment (`@1238740`).
///
/// - For `2.5 <= bar_spacing <= 4.0`: pins raw width to `floor(3.0 * hpr)`.
/// - Otherwise: uses `coeff = 1.0 - 0.2 * atan(max(4.0, bar_spacing) - 4.0) / (PI / 2)`
///   (`1.0` below `4.0`, asymptotically approaching `0.8` at large spacings), computing
///   `max(floor(hpr), min(floor(bar_spacing * coeff * hpr), floor(bar_spacing * hpr)))`.
/// - Decrements by `1` when `width >= 2` and parity disagrees with `floor(hpr)` so centered wicks
///   split bodies symmetrically across integer physical pixels.
#[inline]
pub fn optimal_candlestick_width(bar_spacing_media: f64, pr: f32) -> i32 {
    let hpr = pixel_ratio(pr) as f64;
    let base_w = base_stroke_px(pr);
    let bs = bar_spacing_media.max(0.0);

    let raw = if (2.5..=4.0).contains(&bs) {
        (3.0 * hpr).floor() as i32
    } else {
        let coeff = 1.0 - 0.2 * (bs.max(4.0) - 4.0).atan() / std::f64::consts::FRAC_PI_2;
        let scaled = (bs * coeff * hpr).floor();
        let cap = (bs * hpr).floor();
        scaled.min(cap).max(base_w as f64) as i32
    };

    snap_parity_width(raw.max(base_w), base_w)
}

/// Computes TradingView-parity integer bitmap `(body_width, wick_width)` from logical
/// `bar_spacing_media` and `pixel_ratio`.
///
/// Note on `wgpu` vs Canvas 2D border rendering: `ChartPane.tsx` sets `borderUpColor == upColor`
/// (`#089981`) and `borderDownColor == downColor` (`#f23645`), so opaque filled bodies + wicks in
/// a single instanced draw (`draw(0..12, 0..visible_count)`) are visually equivalent to separate
/// Canvas 2D body + border fills without extra draw calls or instance fields.
#[inline]
pub fn candle_widths(bar_spacing_media: f64, pr: f32) -> (i32, i32) {
    let base_w = base_stroke_px(pr);
    let body_w = optimal_candlestick_width(bar_spacing_media, pr);
    let wick_w = ((body_w as f32 * pixel_ratio(pr)).floor() as i32)
        .min(base_w)
        .min(body_w)
        .max(base_w);
    (body_w, wick_w)
}

/// Reject a whole candle if any OHLC coordinate cannot be represented on the GPU.
fn candle_coordinates_valid(c: &Candle, ps: &PriceScale, chart: Rect) -> bool {
    [c.open, c.high, c.low, c.close].into_iter().all(|price| {
        (ps.price_to_y(price, chart.height as f64) as f32 + chart.y).is_finite()
    })
}

#[inline]
#[allow(clippy::too_many_arguments)]
fn build_candle_instance(
    c: &Candle,
    idx: usize,
    total: usize,
    chart: Rect,
    ts: &TimeScale,
    ps: &PriceScale,
    pr: f32,
    body_w: i32,
    wick_w: i32,
    flags: u32,
) -> CandleInstance {
    let pr_f64 = pr as f64;
    let pane_w_media = chart.width as f64 / pr_f64;
    let pane_h = chart.height as f64;
    let x_media = ts.index_to_x(idx, total, pane_w_media) as f32;

    // `positions_line` yields integer bitmap edges `[start, start + body_w)`.
    // Its `center_f32()` is `N + 0.5` for odd widths and `N.0` for even widths (matching Canvas 2D
    // stroke parity), so `candle.wgsl`'s `x_center ± width/2` lands on exact integer pixels for
    // both the body and the parity-matched wick.
    let body_span = positions_line(x_media, pr, body_w as f32);
    let x_center = chart.x.round() + body_span.center_f32();

    let y_open = ps.price_to_y(c.open, pane_h) as f32 + chart.y;
    let y_close = ps.price_to_y(c.close, pane_h) as f32 + chart.y;
    let y_high = ps.price_to_y(c.high, pane_h) as f32 + chart.y;
    let y_low = ps.price_to_y(c.low, pane_h) as f32 + chart.y;

    let min_body_h = base_stroke_px(pr) as f32;
    let raw_top = y_open.min(y_close);
    let raw_bottom = y_open.max(y_close);
    let high_y = y_high.min(y_low).round();
    let low_y = y_high.max(y_low).round();

    // Doji / sub-1px body (`@1241250`, `@1242350`): center a `min_body_h` bar around the midpoint
    // rather than biasing downward, and clamp inside `[high_y, low_y]` whenever the wick is tall
    // enough so the doji bar never protrudes past the candle's high/low extrema.
    let (body_top, body_bottom) = if (raw_bottom - raw_top) <= min_body_h {
        let span = positions_line_bitmap((raw_top + raw_bottom) * 0.5, min_body_h);
        let mut top = span.start_f32();
        if low_y - high_y >= min_body_h {
            top = top.clamp(high_y, low_y - min_body_h);
        }
        (top, top + min_body_h)
    } else {
        let top = raw_top.round();
        let bottom = raw_bottom.round().max(top + min_body_h);
        (top, bottom)
    };

    CandleInstance {
        x_center,
        body_top,
        body_bottom,
        high_y,
        low_y,
        body_width: body_w as f32,
        wick_width: wick_w as f32,
        is_up: flags,
    }
}

/// Fills `out` (cleared, capacity retained) with pixel-snapped, non-overlapping candle instances
/// for the visible range and returns `(visible_range, last_bar_merged)`.
///
/// At extreme zoom-out (`bar_spacing < 2.5` or sub-pixel `< 1.0`):
/// - Partial horizontal overlaps clamp `left >= prev_right_excl` while preserving wick/body parity
///   so every emitted quad edge stays on exact integer physical pixels.
/// - Complete sub-pixel column collisions (`right_excl <= prev_right_excl`) merge OHLC extrema
///   (`high_y`, `low_y`, `body_top`, `body_bottom`, latest `is_up`) into `out.last_mut()` in-place
///   with zero heap allocation and zero overdraw.
fn build_instances_inner(
    engine: &ChartEngine,
    scale_factor: f32,
    out: &mut Vec<CandleInstance>,
) -> (Range<usize>, bool) {
    out.clear();

    let chart = engine.viewport.chart_rect();
    if chart.width <= 0.0 || chart.height <= 0.0 {
        return (0..0, false);
    }
    let (range, visible) = engine.visible_candles();
    if visible.is_empty() {
        return (0..0, false);
    }

    let all_bars = engine.display_candles();
    let total = all_bars.len();
    let ts = &engine.time_scale;
    let ps = &engine.price_scale;
    let pr = pixel_ratio(scale_factor);
    let (body_w, wick_w) = candle_widths(ts.bar_spacing, pr);

    let mut prev_right_excl: Option<i32> = None;
    let mut last_bar_merged = false;

    for (offset, c) in visible.iter().enumerate() {
        let idx = range.start + offset;
        if !candle_coordinates_valid(c, ps, chart) {
            continue;
        }
        let prev_close = idx.checked_sub(1).and_then(|pi| all_bars.get(pi)).map(|p| p.close);
        let flags = candle_flags(engine.chart_type, c, prev_close);
        let mut inst = build_candle_instance(c, idx, total, chart, ts, ps, pr, body_w, wick_w, flags);

        let left = (inst.x_center - inst.body_width * 0.5).round() as i32;
        let right_excl = (inst.x_center + inst.body_width * 0.5).round() as i32;

        if let Some(prev_end) = prev_right_excl {
            if left < prev_end {
                if right_excl <= prev_end {
                    // Complete sub-pixel column collision: merge OHLC extrema into previous bar.
                    if let Some(prev) = out.last_mut() {
                        prev.high_y = prev.high_y.min(inst.high_y);
                        prev.low_y = prev.low_y.max(inst.low_y);
                        prev.body_top = prev.body_top.min(inst.body_top);
                        prev.body_bottom = prev.body_bottom.max(inst.body_bottom);
                        prev.is_up = inst.is_up;
                    }
                    last_bar_merged = true;
                    continue;
                }
                // Partial overlap (e.g. `bar_spacing` in `2.5..3.0` with 3px plateau): clamp left
                // edge to `prev_end` and preserve wick/body parity so every edge stays integer.
                let avail_w = right_excl - prev_end;
                let adj_w = snap_parity_width(avail_w, wick_w);
                let adj_wick = wick_w.min(adj_w).max(1);
                inst.body_width = adj_w as f32;
                inst.wick_width = adj_wick as f32;
                inst.x_center = prev_end as f32 + (adj_w as f32) * 0.5;
                prev_right_excl = Some(prev_end + adj_w);
                last_bar_merged = false;
                out.push(inst);
                continue;
            }
        }

        prev_right_excl = Some(right_excl);
        last_bar_merged = false;
        out.push(inst);
    }
    (range, last_bar_merged)
}

/// Fills `out` (cleared, capacity retained) with pixel-snapped candle instances for the visible
/// range and returns the visible index range.
pub fn build_instances(
    engine: &ChartEngine,
    scale_factor: f32,
    out: &mut Vec<CandleInstance>,
) -> Range<usize> {
    build_instances_inner(engine, scale_factor, out).0
}

#[cfg(test)]
mod tests {
    #[test]
    fn candle_shader_validates() {
        let module = naga::front::wgsl::parse_str(include_str!("../shaders/candle.wgsl")).expect("WGSL parses");
        naga::valid::Validator::new(naga::valid::ValidationFlags::all(), naga::valid::Capabilities::all()).validate(&module).expect("WGSL validates");
    }

    use super::*;
    use crate::core::Viewport;
    use crate::data::{generate_mock_candles, CandleSeries, ChartTheme};

    #[test]
    fn missing_volume_keeps_price_range_and_gpu_instance_finite() {
        let bar = Candle { time: 1, open: 10., high: 20., low: 5., close: 12., volume: f64::NAN };
        let engine = ChartEngine::new(CandleSeries::with_candles(vec![bar]), Viewport::new(800., 600., 1.), ChartTheme::dark());
        assert!(engine.price_scale.min <= 5. && engine.price_scale.max >= 20.);
        let mut instances = Vec::new();
        build_instances(&engine, 1., &mut instances);
        assert_eq!(instances.len(), 1);
        let c = instances[0];
        assert!([c.x_center, c.body_top, c.body_bottom, c.high_y, c.low_y, c.body_width, c.wick_width].iter().all(|v| v.is_finite()));
    }

    #[test]
    fn optimal_candlestick_width_matches_tv_formula_and_parity() {
        // Exact TV values at DPR 1.0 (base_w = 1, odd parity)
        let cases_1x: &[(f64, i32)] = &[
            (0.5, 1),
            (1.0, 1),
            (2.0, 1),
            (2.5, 3),
            (3.5, 3),
            (4.0, 3),
            (6.0, 5),
            (10.0, 7),
            (20.0, 15),
            (50.0, 39),
        ];
        for &(bs, expected) in cases_1x {
            let (bw, ww) = candle_widths(bs, 1.0);
            assert_eq!(bw, expected, "1.0x bar_spacing={bs}");
            assert_eq!(ww, 1, "1.0x wick bar_spacing={bs}");
            assert_eq!(bw & 1, ww & 1, "1.0x parity bar_spacing={bs}");
        }

        // Exact TV values at DPR 1.5 (floor(1.5) = 1, odd parity)
        let cases_15x: &[(f64, i32)] = &[
            (0.5, 1),
            (1.0, 1),
            (2.0, 3),
            (3.5, 3),
            (4.0, 3),
            (6.0, 7),
            (10.0, 11),
            (20.0, 23),
            (50.0, 59),
        ];
        for &(bs, expected) in cases_15x {
            let (bw, ww) = candle_widths(bs, 1.5);
            assert_eq!(bw, expected, "1.5x bar_spacing={bs}");
            assert_eq!(ww, 1, "1.5x wick bar_spacing={bs}");
            assert_eq!(bw & 1, ww & 1, "1.5x parity bar_spacing={bs}");
        }

        // Exact TV values at DPR 2.0 (floor(2.0) = 2, even parity)
        let cases_2x: &[(f64, i32)] = &[
            (0.5, 2),
            (1.0, 2),
            (2.0, 4),
            (3.5, 6),
            (4.0, 6),
            (6.0, 10),
            (10.0, 16),
            (20.0, 32),
            (50.0, 80),
        ];
        for &(bs, expected) in cases_2x {
            let (bw, ww) = candle_widths(bs, 2.0);
            assert_eq!(bw, expected, "2.0x bar_spacing={bs}");
            assert_eq!(ww, 2, "2.0x wick bar_spacing={bs}");
            assert_eq!(bw & 1, ww & 1, "2.0x parity bar_spacing={bs}");
        }
    }

    #[test]
    fn extreme_zoom_out_degenerates_without_overlap_or_allocation() {
        let candles = generate_mock_candles(4000, 1_700_000_000, 60, 65_000.0);
        let mut engine = ChartEngine::new(
            CandleSeries::with_candles(candles),
            Viewport::new(1280.0, 720.0, 1.0),
            ChartTheme::dark(),
        );
        let mut scratch = Vec::with_capacity(4096);
        let cap_before = scratch.capacity();

        for &bs in &[0.5_f64, 1.0, 2.5] {
            engine.time_scale.bar_spacing = bs;
            let range = build_instances(&engine, 1.0, &mut scratch);
            assert!(!scratch.is_empty(), "bs={bs}");
            assert_eq!(scratch.capacity(), cap_before, "no scratch realloc at bs={bs}");

            // At bs = 0.5, sub-pixel merging collapses redundant pixel columns so instance count < bars
            if bs < 1.0 {
                assert!(scratch.len() < range.len(), "expected sub-pixel merge at bs={bs}");
            }

            // Every emitted candle has integer edges and strictly non-overlapping left >= prev right
            let mut prev_right = f32::NEG_INFINITY;
            for inst in &scratch {
                let body_l = inst.x_center - inst.body_width * 0.5;
                let body_r = inst.x_center + inst.body_width * 0.5;
                let wick_l = inst.x_center - inst.wick_width * 0.5;
                let wick_r = inst.x_center + inst.wick_width * 0.5;
                assert_eq!(body_l.fract(), 0.0, "bs={bs}");
                assert_eq!(body_r.fract(), 0.0, "bs={bs}");
                assert_eq!(wick_l.fract(), 0.0, "bs={bs}");
                assert_eq!(wick_r.fract(), 0.0, "bs={bs}");
                assert!(
                    body_l >= prev_right,
                    "overlap at bs={bs}: body_l={body_l} < prev_right={prev_right}"
                );
                prev_right = body_r;
            }
        }
    }

    #[test]
    fn doji_centers_and_clamps_within_wick_bounds() {
        let mut ps = PriceScale::new();
        ps.min = 0.0;
        ps.max = 100.0;
        let ts = TimeScale::new();
        let chart = Rect::new(0.0, 0.0, 800.0, 200.0);

        // Exact mid-price doji with upper and lower wicks at 2.0x DPR (`min_body_h = 2`)
        let mid_doji = Candle {
            time: 0,
            open: 50.0,
            high: 75.0,
            low: 25.0,
            close: 50.0,
            volume: 1.0,
        };
        let inst = build_candle_instance(
            &mid_doji,
            0,
            1,
            chart,
            &ts,
            &ps,
            2.0,
            10,
            2,
            CANDLE_FLAG_UP,
        );
        // price 50 -> y = 100.0 -> centered 2px bar is [99, 101)
        assert_eq!(inst.body_top, 99.0);
        assert_eq!(inst.body_bottom, 101.0);
        assert!(inst.body_top >= inst.high_y && inst.body_bottom <= inst.low_y);

        // Gravestone doji (open == close == low) must not protrude past `low_y`
        let gravestone = Candle {
            time: 0,
            open: 25.0,
            high: 75.0,
            low: 25.0,
            close: 25.0,
            volume: 1.0,
        };
        let inst_g = build_candle_instance(
            &gravestone,
            0,
            1,
            chart,
            &ts,
            &ps,
            2.0,
            10,
            2,
            CANDLE_FLAG_UP,
        );
        assert_eq!(inst_g.body_bottom, inst_g.low_y);
        assert_eq!(inst_g.body_bottom - inst_g.body_top, 2.0);
    }

    #[test]
    fn partial_candle_instance_matches_full_build_and_reuses_scratch() {
        let candles = generate_mock_candles(200, 1_700_000_000, 60, 65_000.0);
        let engine = ChartEngine::new(
            CandleSeries::with_candles(candles),
            Viewport::new(1280.0, 720.0, 1.5),
            ChartTheme::dark(),
        );

        let mut scratch = Vec::with_capacity(512);
        let cap_before = scratch.capacity();
        let range = build_instances(&engine, 1.5, &mut scratch);
        assert_eq!(range.end, engine.display_len());
        assert_eq!(range.len(), scratch.len());
        assert_eq!(scratch.capacity(), cap_before);

        let bars = engine.display_candles();
        let total = bars.len();
        let last = bars.last().unwrap();
        let prev_close = total.checked_sub(2).and_then(|pi| bars.get(pi)).map(|p| p.close);
        let pr = pixel_ratio(1.5);
        let (body_w, wick_w) = candle_widths(engine.time_scale.bar_spacing, pr);
        let single = build_candle_instance(
            last,
            total - 1,
            total,
            engine.viewport.chart_rect(),
            &engine.time_scale,
            &engine.price_scale,
            pr,
            body_w,
            wick_w,
            candle_flags(engine.chart_type, last, prev_close),
        );
        assert_eq!(size_of::<CandleInstance>(), 32);
        assert_eq!(
            bytemuck::bytes_of(&single),
            bytemuck::bytes_of(scratch.last().unwrap())
        );
    }

    #[test]
    fn renko_renders_each_brick_at_distinct_x() {
        let candle = |time, price| Candle { time, open: price, high: price, low: price, close: price, volume: 1.0 };
        let mut engine = ChartEngine::new(CandleSeries::with_candles(vec![candle(1, 100.), candle(2, 103.)]), Viewport::new(800., 600., 1.), ChartTheme::dark());
        assert!(engine.set_chart_type(4));
        let mut vertices = Vec::new();
        let range = build_instances(&engine, 1., &mut vertices);
        assert_eq!(range, 0..3);
        assert_eq!(vertices.len(), 3);
        assert!(vertices.windows(2).all(|p| p[0].x_center < p[1].x_center));
    }

    #[test]
    fn line_break_geometry_uses_indexed_positions_across_dprs() {
        let candle = |time, price| Candle { time, open: price, high: price, low: price, close: price, volume: 1.0 };
        for dpr in [1., 1.5, 2.] {
            let mut e = ChartEngine::new(CandleSeries::with_candles(vec![candle(1, 100.), candle(2, 101.), candle(3, 100.5), candle(4, 102.)]), Viewport::new(800. * dpr, 600. * dpr, dpr), ChartTheme::dark());
            assert!(e.set_chart_type(7));
            let mut instances = Vec::new();
            assert_eq!(build_instances(&e, dpr, &mut instances), 0..2);
            assert!(instances[0].x_center < instances[1].x_center);
        }
    }

    #[test]
    fn candle_edges_snap_to_exact_integers_across_dprs() {
        let candles = generate_mock_candles(200, 1_700_000_000, 60, 65_000.0);
        let mut scratch = Vec::with_capacity(512);

        let mut visible_at_1x = 0usize;
        for &dpr in &[1.0_f32, 1.25, 1.5, 2.0] {
            let engine = ChartEngine::new(
                CandleSeries::with_candles(candles.clone()),
                Viewport::new(1280.0 * dpr, 720.0 * dpr, dpr),
                ChartTheme::dark(),
            );
            let range = build_instances(&engine, dpr, &mut scratch);
            assert!(!scratch.is_empty());
            if (dpr - 1.0).abs() < f32::EPSILON {
                visible_at_1x = range.len();
            } else {
                // Media-space bar_spacing keeps the same visible candle count across DPRs
                assert_eq!(range.len(), visible_at_1x, "dpr={dpr}");
            }

            let expected_wick = base_stroke_px(dpr) as f32;
            for inst in &scratch {
                assert_eq!(inst.wick_width, expected_wick, "dpr={dpr}");
                let body_l = inst.x_center - inst.body_width * 0.5;
                let body_r = inst.x_center + inst.body_width * 0.5;
                let wick_l = inst.x_center - inst.wick_width * 0.5;
                let wick_r = inst.x_center + inst.wick_width * 0.5;
                assert_eq!(body_l.fract(), 0.0, "dpr={dpr}");
                assert_eq!(body_r.fract(), 0.0, "dpr={dpr}");
                assert_eq!(wick_l.fract(), 0.0, "dpr={dpr}");
                assert_eq!(wick_r.fract(), 0.0, "dpr={dpr}");
                assert_eq!(inst.body_top.fract(), 0.0);
                assert_eq!(inst.body_bottom.fract(), 0.0);
                assert!(inst.body_bottom - inst.body_top >= expected_wick);
            }
        }
    }
    #[test]
    fn logarithmic_candles_skip_invalid_prices() {
        use crate::core::price_scale::PriceScaleMode;
        for prices in [vec![], vec![-1.0, 0.0], vec![10.0, -1.0, 20.0], vec![10.0, 0.0]] {
            let bars = prices.iter().enumerate().map(|(i, &p)| Candle { time: i as i64, open: p, high: p, low: p, close: p, volume: 1.0 }).collect();
            let mut engine = ChartEngine::new(CandleSeries::with_candles(bars), Viewport::new(800., 600., 1.), ChartTheme::dark());
            engine.price_scale.mode = PriceScaleMode::Logarithmic;
            engine.price_scale.min = 1.0;
            engine.price_scale.max = 100.0;
            let mut out = Vec::new();
            let (range, merged) = build_instances_inner(&engine, 1.0, &mut out);
            assert_eq!(out.len(), prices.iter().filter(|&&p| p > 0.0).count());
            assert!(!merged);
            for inst in &out {
                assert!([inst.x_center, inst.body_top, inst.body_bottom, inst.high_y, inst.low_y].iter().all(|v| v.is_finite()));
            }
            if let Some(last) = engine.display_candles().last() {
                assert_eq!(range.end, prices.len());
                assert_eq!(candle_coordinates_valid(last, &engine.price_scale, engine.viewport.chart_rect()), last.close > 0.0);
            }
        }
    }

    #[test]
    fn hollow_candles_follow_tv_prev_close_color_and_open_close_hollow_rules() {
        // Bar 0 (first bar, no prev_close): close > open -> UP + HOLLOW
        // Bar 1: close (112) >= prev_close (110) AND close (112) < open (115) -> UP + SOLID
        // Bar 2: close (108) < prev_close (112) AND close (108) > open (105) -> DOWN + HOLLOW
        // Bar 3: close (102) < prev_close (108) AND close (102) < open (106) -> DOWN + SOLID
        // Bar 4 (doji): close (102) >= prev_close (102) AND close == open -> UP + SOLID
        let bars = vec![
            Candle { time: 1, open: 100.0, high: 112.0, low: 98.0, close: 110.0, volume: 10.0 },
            Candle { time: 2, open: 115.0, high: 118.0, low: 110.0, close: 112.0, volume: 12.0 },
            Candle { time: 3, open: 105.0, high: 110.0, low: 104.0, close: 108.0, volume: 8.0 },
            Candle { time: 4, open: 106.0, high: 107.0, low: 100.0, close: 102.0, volume: 15.0 },
            Candle { time: 5, open: 102.0, high: 105.0, low: 100.0, close: 102.0, volume: 5.0 },
        ];
        let mut engine = ChartEngine::new(
            CandleSeries::with_candles(bars),
            Viewport::new(800.0, 600.0, 1.0),
            ChartTheme::dark(),
        );
        assert!(engine.set_chart_type(ChartType::HollowCandles as u32));

        let mut scratch = Vec::with_capacity(16);
        let cap_before = scratch.capacity();
        build_instances(&engine, 1.0, &mut scratch);
        assert_eq!(scratch.len(), 5);
        assert_eq!(scratch.capacity(), cap_before, "zero per-frame allocation");

        // Verify all 4 (up/down x hollow/solid) quadrants + doji
        assert_eq!(scratch[0].is_up, CANDLE_FLAG_UP | CANDLE_FLAG_HOLLOW);
        assert_eq!(scratch[1].is_up, CANDLE_FLAG_UP);
        assert_eq!(scratch[2].is_up, CANDLE_FLAG_HOLLOW);
        assert_eq!(scratch[3].is_up, 0);
        assert_eq!(scratch[4].is_up, CANDLE_FLAG_UP);

        // Switching back to standard Candles never sets CANDLE_FLAG_HOLLOW and uses close >= open.
        assert!(engine.set_chart_type(ChartType::Candles as u32));
        build_instances(&engine, 1.0, &mut scratch);
        assert_eq!(scratch[0].is_up, CANDLE_FLAG_UP);
        assert_eq!(scratch[1].is_up, 0);
        assert_eq!(scratch[2].is_up, CANDLE_FLAG_UP);
        assert_eq!(scratch[3].is_up, 0);
        assert_eq!(scratch[4].is_up, CANDLE_FLAG_UP);
    }

    #[test]
    fn candle_style_colors_toggles_and_border_width_apply_for_candles_and_hollow_across_dprs() {
        let bars = generate_mock_candles(32, 1_700_000_000, 60, 100.0);
        let mut engine = ChartEngine::new(
            CandleSeries::with_candles(bars),
            Viewport::new(1280.0, 720.0, 1.0),
            ChartTheme::dark(),
        );
        let custom = CandleStyle {
            up_body: [0.1, 0.8, 0.2, 1.0],
            down_body: [0.9, 0.1, 0.2, 1.0],
            up_border: [0.0, 1.0, 0.5, 1.0],
            down_border: [1.0, 0.0, 0.5, 1.0],
            up_wick: [0.2, 0.9, 0.9, 1.0],
            down_wick: [0.9, 0.9, 0.2, 1.0],
            draw_body: true,
            draw_border: false,
            draw_wick: true,
        };
        engine.candle_style = custom;

        let dprs: &[(f32, f32)] = &[
            (1.0, 1.0),
            (1.25, 1.0),
            (1.5, 1.0),
            (2.0, 2.0),
            (3.0, 3.0),
        ];

        for chart_type in [ChartType::Candles, ChartType::HollowCandles] {
            assert!(engine.set_chart_type(chart_type as u32));
            for &(dpr, expected_border_px) in dprs {
                let u = build_candle_uniforms(&engine, [1280.0 * dpr, 720.0 * dpr], dpr, false);
                assert_eq!(u.up_body, custom.up_body);
                assert_eq!(u.down_body, custom.down_body);
                assert_eq!(u.up_border, custom.up_border);
                assert_eq!(u.down_border, custom.down_border);
                assert_eq!(u.up_wick, custom.up_wick);
                assert_eq!(u.down_wick, custom.down_wick);
                assert_eq!(u.options, [1.0, 0.0, 1.0, expected_border_px]);

                // Also verify DPR 3.0 pixel snapping & parity
                let mut scratch = Vec::with_capacity(64);
                let eng_dpr = {
                    let mut e = ChartEngine::new(
                        engine.series.clone(),
                        Viewport::new(1280.0 * dpr, 720.0 * dpr, dpr),
                        ChartTheme::dark(),
                    );
                    e.set_chart_type(chart_type as u32);
                    e
                };
                build_instances(&eng_dpr, dpr, &mut scratch);
                assert!(!scratch.is_empty());
                for inst in &scratch {
                    assert_eq!(inst.wick_width, expected_border_px, "dpr={dpr}");
                    assert_eq!((inst.x_center - inst.body_width * 0.5).fract(), 0.0, "dpr={dpr}");
                    assert_eq!((inst.x_center + inst.body_width * 0.5).fract(), 0.0, "dpr={dpr}");
                    assert_eq!((inst.x_center - inst.wick_width * 0.5).fract(), 0.0, "dpr={dpr}");
                    assert_eq!((inst.x_center + inst.wick_width * 0.5).fract(), 0.0, "dpr={dpr}");
                }
            }
        }
    }

}
