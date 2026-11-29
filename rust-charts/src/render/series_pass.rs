use super::buffers::{create_uniform_binding, GrowableBuffer};
use super::candle_pass::optimal_candlestick_width;
use super::gpu::color_for_target;
use super::grid_pass::LineVertex;
use crate::core::chart::{heiken_ashi, ChartType};
use crate::core::{base_stroke_px, pixel_ratio, positions_line, ChartEngine};
use std::mem::size_of;
use std::ops::Range;

/// Default TradingView Volume bullish bar color (`#08998180`, 50% translucent minty green).
pub const VOLUME_UP_COLOR_DEFAULT: [f32; 4] = [
    0x08 as f32 / 255.0,
    0x99 as f32 / 255.0,
    0x81 as f32 / 255.0,
    0x80 as f32 / 255.0,
];

/// Default TradingView Volume bearish bar color (`#F2364580`, 50% translucent ripe red).
pub const VOLUME_DOWN_COLOR_DEFAULT: [f32; 4] = [
    0xF2 as f32 / 255.0,
    0x36 as f32 / 255.0,
    0x45 as f32 / 255.0,
    0x80 as f32 / 255.0,
];

/// Configuration for [`VolumeHistogramPass`] (`SER05` bottom-overlay instanced volume histogram).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VolumeHistogramConfig {
    /// Whether the volume histogram overlay is rendered.
    pub visible: bool,
    /// Fraction of `chart_rect.height` occupied by the tallest visible volume bar (default `0.20`).
    pub height_fraction: f32,
    /// Bullish volume bar RGBA (default `#08998180`).
    pub up_color: [f32; 4],
    /// Bearish volume bar RGBA (default `#F2364580`).
    pub down_color: [f32; 4],
    /// When `true`, bar direction compares `close >= prev_close`; when `false` (TV Volume default),
    /// compares `close >= open`.
    pub color_on_prev_close: bool,
    /// When `true` (TV `PaneRendererColumns` default), true `volume == 0.0` draws a crisp
    /// `base_stroke_px(pr)` base tick at `chart_rect` bottom; when `false`, zero volume draws 0px.
    /// Missing (`NaN` or negative) volume is always skipped regardless of this flag.
    pub zero_volume_base_tick: bool,
}

impl Default for VolumeHistogramConfig {
    fn default() -> Self {
        Self {
            visible: true,
            height_fraction: 0.20,
            up_color: VOLUME_UP_COLOR_DEFAULT,
            down_color: VOLUME_DOWN_COLOR_DEFAULT,
            color_on_prev_close: false,
            zero_volume_base_tick: true,
        }
    }
}

impl VolumeHistogramConfig {
    #[inline]
    pub fn sanitized_height_fraction(&self) -> f32 {
        if self.height_fraction.is_finite() && self.height_fraction > 0.0 {
            self.height_fraction.clamp(0.01, 1.0)
        } else {
            0.20
        }
    }
}

/// GPU-ready instanced volume bar payload (20 bytes, 4-byte aligned).
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, bytemuck::Pod, bytemuck::Zeroable)]
pub struct VolumeInstance {
    pub left: f32,
    pub right: f32,
    pub top: f32,
    pub bottom: f32,
    pub is_up: u32,
}

/// Uniform block mirrored by `volume.wgsl` (48 bytes, 16-byte aligned members).
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, bytemuck::Pod, bytemuck::Zeroable)]
struct VolumeUniforms {
    screen_size: [f32; 2],
    _pad: [f32; 2],
    up_color: [f32; 4],
    down_color: [f32; 4],
}

const VOLUME_ATTRIBUTES: [wgpu::VertexAttribute; 5] = wgpu::vertex_attr_array![
    0 => Float32, // left
    1 => Float32, // right
    2 => Float32, // top
    3 => Float32, // bottom
    4 => Uint32,  // is_up
];

/// Vertices per instanced volume bar quad (two triangles).
pub const VERTICES_PER_VOLUME_BAR: u32 = 6;

/// Single-draw-call instanced volume histogram overlay rendered in the bottom fraction of
/// `chart_rect` with zero per-frame heap allocations (`SER05`).
pub struct VolumeHistogramPass {
    pipeline: wgpu::RenderPipeline,
    uniform_buffer: wgpu::Buffer,
    bind_group: wgpu::BindGroup,
    instance_buffer: GrowableBuffer,
    /// Reusable CPU scratch; cleared (not freed) each frame.
    scratch: Vec<VolumeInstance>,
    config: VolumeHistogramConfig,
    visible_count: u32,
}

impl VolumeHistogramPass {
    const INITIAL_INSTANCES: usize = 4096;

    pub fn new(device: &wgpu::Device, format: wgpu::TextureFormat) -> Self {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("volume.wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/volume.wgsl").into()),
        });

        let (uniform_buffer, bgl, bind_group) = create_uniform_binding(
            device,
            "volume-uniforms",
            size_of::<VolumeUniforms>() as u64,
            wgpu::ShaderStages::VERTEX,
        );

        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("volume-pipeline-layout"),
            bind_group_layouts: &[&bgl],
            push_constant_ranges: &[],
        });

        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("volume-pipeline"),
            layout: Some(&layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                compilation_options: wgpu::PipelineCompilationOptions::default(),
                buffers: &[wgpu::VertexBufferLayout {
                    array_stride: size_of::<VolumeInstance>() as wgpu::BufferAddress,
                    step_mode: wgpu::VertexStepMode::Instance,
                    attributes: &VOLUME_ATTRIBUTES,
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
            "volume-instances",
            wgpu::BufferUsages::VERTEX,
            (Self::INITIAL_INSTANCES * size_of::<VolumeInstance>()) as u64,
        );

        Self {
            pipeline,
            uniform_buffer,
            bind_group,
            instance_buffer,
            scratch: Vec::with_capacity(Self::INITIAL_INSTANCES),
            config: VolumeHistogramConfig::default(),
            visible_count: 0,
        }
    }

    #[inline]
    pub fn config(&self) -> VolumeHistogramConfig {
        self.config
    }

    #[inline]
    pub fn set_config(&mut self, config: VolumeHistogramConfig) {
        self.config = config;
    }

    #[inline]
    pub fn visible_count(&self) -> u32 {
        self.visible_count
    }

    /// Builds `VolumeInstance`s for the visible range into the reusable scratch buffer and uploads
    /// them (plus uniforms) to the GPU with zero steady-state allocations.
    pub fn prepare(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        engine: &ChartEngine,
        screen: [f32; 2],
        scale_factor: f32,
        srgb: bool,
    ) {
        let uniforms = VolumeUniforms {
            screen_size: screen,
            _pad: [0.0; 2],
            up_color: color_for_target(self.config.up_color, srgb),
            down_color: color_for_target(self.config.down_color, srgb),
        };
        queue.write_buffer(&self.uniform_buffer, 0, bytemuck::bytes_of(&uniforms));

        build_volume_instances(engine, scale_factor, &self.config, &mut self.scratch);
        self.visible_count = self.scratch.len() as u32;
        if self.visible_count > 0 {
            self.instance_buffer
                .write(device, queue, bytemuck::cast_slice(&self.scratch));
        }
    }

    /// Records the single instanced draw call for all visible volume bars.
    pub fn draw<'a>(&'a self, pass: &mut wgpu::RenderPass<'a>) {
        if self.visible_count == 0 || !self.config.visible {
            return;
        }
        let bytes = self.visible_count as u64 * size_of::<VolumeInstance>() as u64;
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &self.bind_group, &[]);
        pass.set_vertex_buffer(0, self.instance_buffer.buffer().slice(..bytes));
        pass.draw(0..VERTICES_PER_VOLUME_BAR, 0..self.visible_count);
    }
}

/// Fills `out` (cleared, capacity retained) with pixel-snapped, non-overlapping volume bar
/// instances inside the bottom `config.height_fraction` of `chart_rect`.
///
/// - Skips `NaN`, infinite, or negative volume values (missing volume never fabricates bars).
/// - Renders true `volume == 0.0` as a crisp `base_stroke_px(pr)` base tick at `chart_rect` bottom
///   when `config.zero_volume_base_tick` is enabled, or skips it (0px) when disabled.
/// - Skips aggregated chart types whose synthetic bars do not carry observed source volume.
/// - Clamps partial horizontal overlaps and merges sub-pixel column collisions (keeping the tallest
///   bar) so translucent bars never double-blend or overdraw.
pub fn build_volume_instances(
    engine: &ChartEngine,
    scale_factor: f32,
    config: &VolumeHistogramConfig,
    out: &mut Vec<VolumeInstance>,
) -> Range<usize> {
    out.clear();
    if !config.visible || !engine.chart_type.uses_source_bar_times() {
        return 0..0;
    }
    let chart = engine.viewport.chart_rect();
    if chart.width <= 0.0 || chart.height <= 0.0 {
        return 0..0;
    }
    let (range, visible) = engine.visible_candles();
    if visible.is_empty() {
        return 0..0;
    }

    let max_volume = visible
        .iter()
        .map(|c| c.volume)
        .filter(|v| v.is_finite() && *v > 0.0)
        .fold(0.0_f64, f64::max);

    let all_bars = engine.display_candles();
    let total = all_bars.len();
    let ts = &engine.time_scale;
    let pr = pixel_ratio(scale_factor);
    let pr_f64 = pr as f64;
    let pane_w_media = chart.width as f64 / pr_f64;
    let base_px = base_stroke_px(pr) as f32;
    let bar_w = optimal_candlestick_width(ts.bar_spacing, pr);

    let chart_top_px = chart.y.round();
    let bottom_px = (chart.y + chart.height).round();
    let avail_h = (bottom_px - chart_top_px).max(0.0);
    if avail_h <= 0.0 {
        return range;
    }
    let overlay_h = (chart.height * config.sanitized_height_fraction())
        .floor()
        .max(base_px)
        .min(avail_h);

    let chart_x_px = chart.x.round() as i32;
    let mut prev_right_excl: Option<i32> = None;

    for (offset, c) in visible.iter().enumerate() {
        if !c.volume.is_finite() || c.volume < 0.0 {
            continue;
        }
        let bar_h = if c.volume == 0.0 {
            if config.zero_volume_base_tick {
                base_px
            } else {
                continue;
            }
        } else {
            let ratio = if max_volume > 0.0 {
                (c.volume / max_volume).clamp(0.0, 1.0) as f32
            } else {
                0.0
            };
            (ratio * overlay_h).round().max(base_px)
        };
        let top = (bottom_px - bar_h).max(chart_top_px);

        let idx = range.start + offset;
        let is_up = if config.color_on_prev_close {
            match idx.checked_sub(1).and_then(|pi| all_bars.get(pi)) {
                Some(prev) if prev.close.is_finite() => c.close >= prev.close,
                _ => c.close >= c.open,
            }
        } else {
            c.close >= c.open
        };

        let x_media = ts.index_to_x(idx, total, pane_w_media) as f32;
        let span = positions_line(x_media, pr, bar_w as f32);
        let mut left = chart_x_px + span.start;
        let right_excl = left + span.length;

        if let Some(prev_end) = prev_right_excl {
            if left < prev_end {
                if right_excl <= prev_end {
                    if let Some(prev) = out.last_mut() {
                        if top <= prev.top {
                            prev.top = top;
                            prev.is_up = is_up as u32;
                        }
                    }
                    continue;
                }
                left = prev_end;
            }
        }

        prev_right_excl = Some(right_excl);
        out.push(VolumeInstance {
            left: left as f32,
            right: right_excl as f32,
            top,
            bottom: bottom_px,
            is_up: is_up as u32,
        });
    }

    range
}
#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
struct LineUniforms {
    screen_size: [f32; 2],
    _pad: [f32; 2],
}
const LINE_ATTRIBUTES: [wgpu::VertexAttribute; 2] =
    wgpu::vertex_attr_array![0 => Float32x2, 1 => Float32x4];
pub struct SeriesPass {
    pipeline: wgpu::RenderPipeline,
    uniform_buffer: wgpu::Buffer,
    bind_group: wgpu::BindGroup,
    vertex_buffer: GrowableBuffer,
    vertices: Vec<LineVertex>,
    vertex_count: u32,
}
impl SeriesPass {
    pub fn new(device: &wgpu::Device, format: wgpu::TextureFormat) -> Self {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("lines.wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/lines.wgsl").into()),
        });

        let (uniform_buffer, bgl, bind_group) = create_uniform_binding(
            device,
            "series-uniforms",
            size_of::<LineUniforms>() as u64,
            wgpu::ShaderStages::VERTEX,
        );

        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("series-pipeline-layout"),
            bind_group_layouts: &[&bgl],
            push_constant_ranges: &[],
        });

        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("series-pipeline"),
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
            "series-vertices",
            wgpu::BufferUsages::VERTEX,
            (4096 * size_of::<LineVertex>()) as u64,
        );

        Self {
            pipeline,
            uniform_buffer,
            bind_group,
            vertex_buffer,
            vertices: Vec::with_capacity(4096),
            vertex_count: 0,
        }
    }

    pub fn prepare(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        engine: &ChartEngine,
        screen: [f32; 2],
        scale: f32,
        srgb: bool,
    ) {
        queue.write_buffer(
            &self.uniform_buffer,
            0,
            bytemuck::bytes_of(&LineUniforms {
                screen_size: screen,
                _pad: [0.0; 2],
            }),
        );
        build_vertices(&mut self.vertices, engine, scale, srgb);
        self.vertex_count = self.vertices.len() as u32;
        if self.vertex_count > 0 {
            self.vertex_buffer
                .write(device, queue, bytemuck::cast_slice(&self.vertices));
        }
    }
    pub fn draw<'a>(&'a self, pass: &mut wgpu::RenderPass<'a>) {
        if self.vertex_count == 0 {
            return;
        }
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &self.bind_group, &[]);
        pass.set_vertex_buffer(
            0,
            self.vertex_buffer
                .buffer()
                .slice(..self.vertex_count as u64 * size_of::<LineVertex>() as u64),
        );
        pass.draw(0..self.vertex_count, 0..1);
    }
}
fn tri(out: &mut Vec<LineVertex>, a: [f32; 2], b: [f32; 2], c: [f32; 2], color: [f32; 4]) {
    if ![a, b, c].iter().flatten().all(|v| v.is_finite()) {
        return;
    }
    out.extend([
        LineVertex { position: a, color },
        LineVertex { position: b, color },
        LineVertex { position: c, color },
    ]);
}
fn quad(
    out: &mut Vec<LineVertex>,
    a: [f32; 2],
    b: [f32; 2],
    c: [f32; 2],
    d: [f32; 2],
    color: [f32; 4],
) {
    tri(out, a, b, c, color);
    tri(out, a, c, d, color);
}
fn quad_gradient(
    out: &mut Vec<LineVertex>,
    a: [f32; 2],
    b: [f32; 2],
    c: [f32; 2],
    d: [f32; 2],
    top_color: [f32; 4],
    bottom_color: [f32; 4],
) {
    if ![a, b, c, d].iter().flatten().all(|v| v.is_finite()) {
        return;
    }
    out.extend([
        LineVertex { position: a, color: top_color },
        LineVertex { position: b, color: top_color },
        LineVertex { position: c, color: bottom_color },
        LineVertex { position: a, color: top_color },
        LineVertex { position: c, color: bottom_color },
        LineVertex { position: d, color: bottom_color },
    ]);
}
fn line(out: &mut Vec<LineVertex>, a: [f32; 2], b: [f32; 2], width: f32, color: [f32; 4]) {
    let dx = b[0] - a[0];
    let dy = b[1] - a[1];
    let len = (dx * dx + dy * dy).sqrt();
    if !len.is_finite() || len < 0.001 {
        return;
    }
    let n = [-dy / len * width / 2.0, dx / len * width / 2.0];
    quad(
        out,
        [a[0] + n[0], a[1] + n[1]],
        [b[0] + n[0], b[1] + n[1]],
        [b[0] - n[0], b[1] - n[1]],
        [a[0] - n[0], a[1] - n[1]],
        color,
    );
}
fn build_vertices(out: &mut Vec<LineVertex>, engine: &ChartEngine, scale: f32, srgb: bool) {
    out.clear();
    let kind = engine.chart_type;
    if kind == ChartType::Candles {
        return;
    }
    let source = engine.display_candles();
    let synthetic = if kind == ChartType::HeikenAshi { heiken_ashi(source) } else { Vec::new() };
    let bars = if kind == ChartType::HeikenAshi { synthetic.as_slice() } else { source };
    let (range, _) = engine.visible_candles();
    if bars.is_empty() || range.is_empty() {
        return;
    }
    let chart = engine.viewport.chart_rect();
    let pr = scale.max(0.01);
    let x = |i: usize| {
        chart.x
            + engine
                .time_scale
                .index_to_x(i, bars.len(), chart.width as f64 / pr as f64) as f32
                * pr
    };
    let y = |price: f64| chart.y + engine.price_scale.price_to_y(price, chart.height as f64) as f32;
    let up = color_for_target(engine.theme.up_candle, srgb);
    let down = color_for_target(engine.theme.down_candle, srgb);
    let styles = &engine.series_styles;
    let stroke = pr.max(1.0);
    let half = (engine.time_scale.bar_spacing as f32 * pr * 0.35).max(stroke);
    if kind == ChartType::PointAndFigure {
        let pnf_up = color_for_target(styles.pnf.up_color, srgb);
        let pnf_down = color_for_target(styles.pnf.down_color, srgb);
        let size = engine.point_figure_box_size();
        for i in range.clone() {
            let b = &bars[i];
            let rising = b.close > b.open;
            let sign = if rising { 1.0 } else { -1.0 };
            let count = ((b.close - b.open).abs() / size).round() as usize;
            let first = b.open + sign * size;
            let a = (engine.price_scale.min - first) / (sign * size);
            let z = (engine.price_scale.max - first) / (sign * size);
            let start = a.min(z).floor().max(0.0) as usize;
            let end = (a.max(z).ceil().max(0.0) as usize).saturating_add(1).min(count);
            let xx = x(i);
            for j in start..end {
                let center = first + sign * size * j as f64;
                let yy = y(center);
                let h = (y(center - size * 0.5) - y(center + size * 0.5)).abs() * 0.38;
                let w = half.min(h.max(stroke));
                if !h.is_finite() || h <= 0.0 { continue; }
                if rising {
                    line(out, [xx-w, yy-h], [xx+w, yy+h], stroke, pnf_up);
                    line(out, [xx-w, yy+h], [xx+w, yy-h], stroke, pnf_up);
                } else {
                    let segments = 12;
                    for k in 0..segments {
                        let a = std::f32::consts::TAU * k as f32 / segments as f32;
                        let b = std::f32::consts::TAU * (k + 1) as f32 / segments as f32;
                        line(out, [xx+w*a.cos(), yy+h*a.sin()], [xx+w*b.cos(), yy+h*b.sin()], stroke, pnf_down);
                    }
                }
            }
        }
        return;
    }
    if kind == ChartType::Kagi {
        // Yang persists until a prior waist is broken; yin until a shoulder is broken.
        // Equality does not cross a level. The first direction sets the initial state.
        let kagi_up = color_for_target(styles.kagi.up_color, srgb);
        let kagi_down = color_for_target(styles.kagi.down_color, srgb);
        let kagi_up_w = stroke * styles.kagi.up_width.max(0.5);
        let kagi_down_w = stroke * styles.kagi.down_width.max(0.5);
        let mut yang = bars[0].close > bars[0].open;
        for i in 0..bars.len() {
            let b = &bars[i];
            let initial_yang = yang;
            let crossing = if i >= 2 {
                let level = bars[i - 2].close;
                if (!yang && b.close > b.open && b.open <= level && b.close > level)
                    || (yang && b.close < b.open && b.open >= level && b.close < level) {
                    yang = !yang;
                    Some(level)
                } else { None }
            } else { None };
            if i + 1 < range.start || i > range.end { continue; }
            let width = |thick| if thick { kagi_up_w } else { kagi_down_w };
            let color = |thick| if thick { kagi_up } else { kagi_down };
            let xx = x(i);
            if i > 0 {
                line(out, [x(i - 1), y(b.open)], [xx, y(b.open)], width(initial_yang), color(initial_yang));
            }
            if let Some(level) = crossing {
                line(out, [xx, y(b.open)], [xx, y(level)], width(initial_yang), color(initial_yang));
                line(out, [xx, y(level)], [xx, y(b.close)], width(yang), color(yang));
            } else {
                line(out, [xx, y(b.open)], [xx, y(b.close)], width(yang), color(yang));
            }
        }
        return;
    }
    if kind == ChartType::HiLo || kind == ChartType::Column || kind == ChartType::VolCandle {
        let max_volume = bars[range.clone()].iter().map(|b| b.volume)
            .filter(|v| v.is_finite() && *v > 0.0).fold(0.0_f64, f64::max);
        let col_up = color_for_target(styles.column.up_color, srgb);
        let col_down = color_for_target(styles.column.down_color, srgb);
        let hilo_col = color_for_target(styles.hilo.color, srgb);
        let vc = &styles.vol_candle;
        let vc_up_body = color_for_target(vc.up_body, srgb);
        let vc_down_body = color_for_target(vc.down_body, srgb);
        let vc_up_wick = color_for_target(vc.up_wick, srgb);
        let vc_down_wick = color_for_target(vc.down_wick, srgb);
        for i in range.clone() {
            let b = &bars[i];
            let xx = x(i);
            if kind == ChartType::Column {
                let close = y(engine.plotted_price(b));
                if !close.is_finite() { continue; }
                let is_up = if styles.column.color_on_prev_close {
                    i == 0 || !bars[i - 1].close.is_finite() || b.close >= bars[i - 1].close
                } else {
                    b.close >= b.open
                };
                let color = if is_up { col_up } else { col_down };
                let bottom = chart.y + chart.height;
                quad(out, [xx-half, close], [xx+half, close], [xx+half, bottom], [xx-half, bottom], color);
            } else if kind == ChartType::HiLo {
                let (high, low) = (y(b.high), y(b.low));
                if !high.is_finite() || !low.is_finite() { continue; }
                let top = high.min(low); let bottom = high.max(low).max(top + stroke);
                quad(out, [xx-half, top], [xx+half, top], [xx+half, bottom], [xx-half, bottom], hilo_col);
            } else {
                if !b.volume.is_finite() || b.volume <= 0.0 || max_volume <= 0.0 { continue; }
                let (open, close, high, low) = (y(b.open), y(b.close), y(b.high), y(b.low));
                if ![open, close, high, low].iter().all(|v| v.is_finite()) { continue; }
                let width = (half * (b.volume / max_volume) as f32).max(stroke * 0.5);
                let is_up = b.close >= b.open;
                let body_col = if is_up { vc_up_body } else { vc_down_body };
                let wick_col = if is_up { vc_up_wick } else { vc_down_wick };
                let top = open.min(close); let bottom = open.max(close).max(top + stroke);
                if vc.draw_wick {
                    line(out, [xx, high], [xx, top], stroke, wick_col);
                    line(out, [xx, bottom], [xx, low], stroke, wick_col);
                }
                if vc.draw_body {
                    quad(out, [xx-width, top], [xx+width, top], [xx+width, bottom], [xx-width, bottom], body_col);
                }
            }
        }
        return;
    }
    if kind == ChartType::HLCArea {
        let hlc = &styles.hlc_area;
        let high_col = color_for_target(hlc.high_line_color, srgb);
        let low_col = color_for_target(hlc.low_line_color, srgb);
        let close_col = color_for_target(hlc.close_line_color, srgb);
        let upper = color_for_target(hlc.high_close_fill_color, srgb);
        let lower = color_for_target(hlc.close_low_fill_color, srgb);
        let start = range.start.saturating_sub(1);
        let end = (range.end + 1).min(bars.len());
        for i in start + 1..end {
            let a = &bars[i-1]; let b = &bars[i];
            let (x0, x1) = (x(i-1), x(i));
            let (ah, ac, al) = (y(a.high), y(a.close), y(a.low));
            let (bh, bc, bl) = (y(b.high), y(b.close), y(b.low));
            if ![ah, ac, al, bh, bc, bl].iter().all(|v| v.is_finite()) { continue; }
            quad(out, [x0, ah], [x1, bh], [x1, bc], [x0, ac], upper);
            quad(out, [x0, ac], [x1, bc], [x1, bl], [x0, al], lower);
            line(out, [x0, ah], [x1, bh], stroke * hlc.high_line_width.max(0.5), high_col);
            line(out, [x0, ac], [x1, bc], stroke * hlc.close_line_width.max(0.5), close_col);
            line(out, [x0, al], [x1, bl], stroke * hlc.low_line_width.max(0.5), low_col);
        }
        return;
    }
    if matches!(kind, ChartType::Bars | ChartType::HLCBars | ChartType::HollowCandles | ChartType::HeikenAshi) {
        let border_px = base_stroke_px(pixel_ratio(scale)) as f32;
        let bar_up = color_for_target(styles.bar.up_color, srgb);
        let bar_down = color_for_target(styles.bar.down_color, srgb);
        let bar_stroke = if styles.bar.thin_bars { stroke } else { stroke * 2.0 };
        let style = match kind {
            ChartType::HollowCandles => styles.hollow_candle.unwrap_or(engine.candle_style),
            ChartType::HeikenAshi => styles.heiken_ashi,
            _ => engine.candle_style,
        };
        let body_up = color_for_target(style.up_body, srgb);
        let body_down = color_for_target(style.down_body, srgb);
        let border_up = color_for_target(style.up_border, srgb);
        let border_down = color_for_target(style.down_border, srgb);
        let wick_up = color_for_target(style.up_wick, srgb);
        let wick_down = color_for_target(style.down_wick, srgb);
        for i in range.clone() {
            let b = &bars[i];
            let xx = x(i);
            let o = y(b.open);
            let c = y(b.close);
            // OHLC glyphs require all four prices; never let f32::min/max hide NaNs.
            if ![xx, o, c, y(b.high), y(b.low)].iter().all(|v| v.is_finite()) {
                continue;
            }
            let is_up = if (kind == ChartType::HollowCandles
                || (matches!(kind, ChartType::Bars | ChartType::HLCBars) && styles.bar.bar_colors_on_prev_close))
                && i > 0
                && bars[i - 1].close.is_finite()
            {
                b.close >= bars[i - 1].close
            } else {
                b.close >= b.open
            };
            if matches!(kind, ChartType::Bars | ChartType::HLCBars) {
                let color = if is_up { bar_up } else { bar_down };
                line(out, [xx, y(b.high)], [xx, y(b.low)], bar_stroke, color);
                if kind == ChartType::Bars && !styles.bar.dont_draw_open {
                    line(out, [xx - half, o], [xx, o], bar_stroke, color);
                }
                line(out, [xx, c], [xx + half, c], bar_stroke, color);
            } else if kind == ChartType::HollowCandles {
                let top = o.min(c);
                let bottom = o.max(c).max(top + border_px);
                let body_col = if is_up { body_up } else { body_down };
                let border_col = if is_up { border_up } else { border_down };
                let wick_col = if is_up { wick_up } else { wick_down };
                if style.draw_wick {
                    line(out, [xx, y(b.high)], [xx, top], border_px, wick_col);
                    line(out, [xx, bottom], [xx, y(b.low)], border_px, wick_col);
                }
                if b.close > b.open {
                    // Hollow body: border-only perimeter (transparent interior).
                    let ring_col = if style.draw_border {
                        Some(border_col)
                    } else if style.draw_body {
                        Some(body_col)
                    } else {
                        None
                    };
                    if let Some(rc) = ring_col {
                        line(out, [xx - half, top], [xx + half, top], border_px, rc);
                        line(out, [xx - half, bottom], [xx + half, bottom], border_px, rc);
                        line(out, [xx - half, top], [xx - half, bottom], border_px, rc);
                        line(out, [xx + half, top], [xx + half, bottom], border_px, rc);
                    }
                } else {
                    if style.draw_body {
                        quad(
                            out,
                            [xx - half, top],
                            [xx + half, top],
                            [xx + half, bottom],
                            [xx - half, bottom],
                            body_col,
                        );
                    }
                    if style.draw_border {
                        line(out, [xx - half, top], [xx + half, top], border_px, border_col);
                        line(out, [xx - half, bottom], [xx + half, bottom], border_px, border_col);
                        line(out, [xx - half, top], [xx - half, bottom], border_px, border_col);
                        line(out, [xx + half, top], [xx + half, bottom], border_px, border_col);
                    }
                }
            } else {
                // HeikenAshi with independent body/border/wick style preferences
                let top = o.min(c);
                let bottom = o.max(c).max(top + stroke);
                let body_col = if is_up { body_up } else { body_down };
                let border_col = if is_up { border_up } else { border_down };
                let wick_col = if is_up { wick_up } else { wick_down };
                if style.draw_wick {
                    line(out, [xx, y(b.high)], [xx, top], stroke, wick_col);
                    line(out, [xx, bottom], [xx, y(b.low)], stroke, wick_col);
                }
                if style.draw_body {
                    quad(
                        out,
                        [xx - half, top],
                        [xx + half, top],
                        [xx + half, bottom],
                        [xx - half, bottom],
                        body_col,
                    );
                }
                if style.draw_border && border_col != body_col {
                    line(out, [xx - half, top], [xx + half, top], border_px, border_col);
                    line(out, [xx - half, bottom], [xx + half, bottom], border_px, border_col);
                    line(out, [xx - half, top], [xx - half, bottom], border_px, border_col);
                    line(out, [xx + half, top], [xx + half, bottom], border_px, border_col);
                }
            }
        }
        return;
    }
    let start = range.start.saturating_sub(1);
    let end = (range.end + 1).min(bars.len());
    // TradingView stores Baseline's waterline as a pane-height percentage.
    // 0% is the bottom and 100% is the top; 50% preserves the legacy midpoint.
    let base = if kind == ChartType::Baseline {
        chart.y + chart.height * ((100.0 - engine.baseline_base_level_percentage()) as f32 / 100.0)
    } else {
        y((engine.price_scale.min + engine.price_scale.max) * 0.5)
    };
    let area_top = color_for_target(styles.area.top_color, srgb);
    let area_bottom = color_for_target(styles.area.bottom_color, srgb);
    let area_line = color_for_target(styles.area.line_color, srgb);
    let area_w = stroke * styles.area.line_width.max(0.5);

    let bl_top_fill1 = color_for_target(styles.baseline.top_fill_color1, srgb);
    let bl_top_fill2 = color_for_target(styles.baseline.top_fill_color2, srgb);
    let bl_bot_fill1 = color_for_target(styles.baseline.bottom_fill_color1, srgb);
    let bl_bot_fill2 = color_for_target(styles.baseline.bottom_fill_color2, srgb);
    let bl_top_line = color_for_target(styles.baseline.top_line_color, srgb);
    let bl_bot_line = color_for_target(styles.baseline.bottom_line_color, srgb);
    let bl_top_w = stroke * styles.baseline.top_line_width.max(0.5);
    let bl_bot_w = stroke * styles.baseline.bottom_line_width.max(0.5);

    let (line_col, line_w) = match kind {
        ChartType::Stepline => (
            color_for_target(styles.stepline.color, srgb),
            stroke * styles.stepline.line_width.max(0.5),
        ),
        ChartType::LineWithMarkers => (
            color_for_target(styles.line_with_markers.color, srgb),
            stroke * styles.line_with_markers.line_width.max(0.5),
        ),
        ChartType::Area => (area_line, area_w),
        _ => (
            color_for_target(styles.line.color, srgb),
            stroke * styles.line.line_width.max(0.5),
        ),
    };
    let _ = (up, down);
    let bl_div = color_for_target(styles.baseline.baseline_color, srgb);
    for i in start + 1..end {
        let a = [x(i - 1), y(engine.plotted_price(&bars[i - 1]))];
        let b = [x(i), y(engine.plotted_price(&bars[i]))];
        if !a[1].is_finite() || !b[1].is_finite() {
            continue;
        }
        if kind == ChartType::Baseline {
            line(out, [a[0], base], [b[0], base], stroke, bl_div);
        }
        if kind == ChartType::Baseline && (a[1] - base) * (b[1] - base) < 0.0 {
            let t = (base - a[1]) / (b[1] - a[1]);
            let cross = [a[0] + t * (b[0] - a[0]), base];
            for (p, q) in [(a, cross), (cross, b)] {
                let is_above = (p[1] + q[1]) * 0.5 <= base;
                if is_above {
                    quad_gradient(out, p, q, [q[0], base], [p[0], base], bl_top_fill1, bl_top_fill2);
                    line(out, p, q, bl_top_w, bl_top_line);
                } else {
                    quad_gradient(out, [p[0], base], [q[0], base], q, p, bl_bot_fill1, bl_bot_fill2);
                    line(out, p, q, bl_bot_w, bl_bot_line);
                }
            }
        } else if kind == ChartType::Baseline {
            let is_above = (a[1] + b[1]) * 0.5 <= base;
            if is_above {
                quad_gradient(out, a, b, [b[0], base], [a[0], base], bl_top_fill1, bl_top_fill2);
                line(out, a, b, bl_top_w, bl_top_line);
            } else {
                quad_gradient(out, [a[0], base], [b[0], base], b, a, bl_bot_fill1, bl_bot_fill2);
                line(out, a, b, bl_bot_w, bl_bot_line);
            }
        } else {
            if kind == ChartType::Area {
                let bottom = chart.y + chart.height;
                quad_gradient(out, a, b, [b[0], bottom], [a[0], bottom], area_top, area_bottom);
            }
            if kind == ChartType::Stepline {
                let corner = [b[0], a[1]];
                line(out, a, corner, line_w, line_col);
                line(out, corner, b, line_w, line_col);
            } else {
                line(out, a, b, line_w, line_col);
            }
        }
    }
    if kind == ChartType::LineWithMarkers {
        let radius = 3.0 * pr;
        for i in range {
            let center = [x(i), y(engine.plotted_price(&bars[i]))];
            if !center[1].is_finite() { continue; }
            for segment in 0..12 {
                let a = segment as f32 * std::f32::consts::TAU / 12.0;
                let b = (segment + 1) as f32 * std::f32::consts::TAU / 12.0;
                tri(out, center, [center[0] + radius * a.cos(), center[1] + radius * a.sin()],
                    [center[0] + radius * b.cos(), center[1] + radius * b.sin()], line_col);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::Viewport;
    use crate::data::{Candle, CandleSeries, ChartTheme};
    #[test]
    fn line_vertices_follow_selected_price_source() {
        let bars = vec![Candle { time: 1, open: 10., high: 20., low: 5., close: 12., volume: 1. }, Candle { time: 2, open: 11., high: 30., low: 6., close: 13., volume: 1. }];
        let mut e = ChartEngine::new(CandleSeries::with_candles(bars), Viewport::new(800., 600., 1.), ChartTheme::dark());
        assert!(e.set_chart_type(2));
        assert!(e.price_scale.set_range(0., 40.));
        e.price_scale.auto_scale = false;
        let mut close = Vec::new(); build_vertices(&mut close, &e, 1., false);
        assert!(e.set_price_source(crate::data::PriceSource::High));
        let mut high = Vec::new(); build_vertices(&mut high, &e, 1., false);
        assert!(!close.is_empty());
        assert_ne!(close[0].position[1], high[0].position[1]);
        assert_eq!(crate::render::grid_pass::last_price_badge_rect(&e, 1.).unwrap().1, 30.);
    }
    #[test]
    fn point_figure_draws_x_and_o_for_each_box() {
        let bars = [100., 103., 100.].into_iter().enumerate().map(|(i, p)| Candle { time: i as i64, open: p, high: p, low: p, close: p, volume: 1. }).collect();
        let mut e = ChartEngine::new(CandleSeries::with_candles(bars), Viewport::new(800., 600., 1.), ChartTheme::dark());
        assert!(e.set_chart_type(6));
        let mut vertices = Vec::new();
        build_vertices(&mut vertices, &e, 1., false);
        assert_eq!(vertices.iter().filter(|v| v.color == e.theme.up_candle).count(), 3 * 2 * 6);
        assert_eq!(vertices.iter().filter(|v| v.color == e.theme.down_candle).count(), 3 * 12 * 6);
    }

    #[test]
    fn kagi_draws_turns_and_switches_width_at_shoulders_and_waists() {
        use crate::data::{Candle, CandleSeries, ChartTheme};
        use crate::core::Viewport;
        let prices = [100., 103., 101., 104., 99.];
        let bars = prices.iter().enumerate().map(|(i, &p)| Candle { time: i as i64 * 60, open: p, high: p, low: p, close: p, volume: 1. }).collect();
        let mut e = ChartEngine::new(CandleSeries::with_candles(bars), Viewport::new(800., 600., 1.), ChartTheme::dark());
        assert!(e.set_kagi_reversal(2.));
        assert!(e.set_chart_type(5));
        let mut vertices = Vec::new();
        build_vertices(&mut vertices, &e, 1., false);
        // Four vertical legs, three horizontal turns, and a split at the prior waist.
        assert_eq!(vertices.len(), 8 * 6);
        assert!(vertices.iter().any(|v| v.color == e.theme.down_candle));
        assert!(vertices.iter().any(|v| v.color == e.theme.up_candle));
        assert!(vertices.chunks_exact(6).any(|q| (q[0].position[0] - q[2].position[0]).abs() >= 2.9));
    }

    #[test]
    fn chart_types_produce_distinct_geometry_and_crossing_baseline_colors() {
        let bars = vec![
            Candle {
                time: 1,
                open: 10.,
                high: 12.,
                low: 8.,
                close: 9.,
                volume: 1.,
            },
            Candle {
                time: 2,
                open: 9.,
                high: 15.,
                low: 8.,
                close: 14.,
                volume: 1.,
            },
            Candle {
                time: 3,
                open: 14.,
                high: 15.,
                low: 7.,
                close: 8.,
                volume: 1.,
            },
        ];
        let mut engine = ChartEngine::new(
            CandleSeries::with_candles(bars),
            Viewport::new(800., 600., 1.),
            ChartTheme::dark(),
        );
        let mut out = Vec::new();
        let mut counts = Vec::new();
        for id in [0, 2, 3, 9, 10] {
            assert!(engine.set_chart_type(id));
            build_vertices(&mut out, &engine, 1., false);
            assert!(!out.is_empty());
            counts.push(out.len());
        }
        assert!(counts[2] > counts[1]);
        assert!(counts[4] > counts[1]);
        assert!(out
            .iter()
            .any(|v| v.color == color_for_target(engine.theme.up_candle, false)));
        assert!(out
            .iter()
            .any(|v| v.color == color_for_target(engine.theme.down_candle, false)));
        assert!(!engine.set_chart_type(99));
        assert_eq!(engine.chart_type, ChartType::Baseline);
    }
    #[test]
    fn additional_styles_have_distinct_geometry() {
        let bars = vec![
            Candle { time: 60, open: 10., high: 15., low: 9., close: 14., volume: 1. },
            Candle { time: 120, open: 14., high: 16., low: 12., close: 13., volume: 1. },
        ];
        let mut engine = ChartEngine::new(CandleSeries::with_candles(bars), Viewport::new(800., 600., 1.), ChartTheme::dark());
        let mut out = Vec::new();
        let mut counts = Vec::new();
        for id in [0, 21, 2, 14, 15, 8] {
            assert!(engine.set_chart_type(id));
            build_vertices(&mut out, &engine, 1., false);
            assert!(!out.is_empty());
            counts.push(out.len());
        }
        assert!(counts[0] > counts[1]);
        assert!(counts[3] > counts[2]);
        assert!(counts[4] > counts[2]);
        assert!(engine.set_chart_type(12));
    }

    #[test]
    fn financial_styles_use_their_own_data_and_geometry() {
        let bars = vec![
            Candle { time: 1, open: 10., high: 20., low: 5., close: 12., volume: 1. },
            Candle { time: 2, open: 12., high: 30., low: 8., close: 14., volume: 4. },
            Candle { time: 3, open: 14., high: 24., low: 7., close: 11., volume: 0. },
            Candle { time: 4, open: 11., high: 1000., low: 1., close: 13., volume: f64::NAN },
        ];
        let mut e = ChartEngine::new(CandleSeries::with_candles(bars), Viewport::new(800., 600., 1.), ChartTheme::dark());
        let mut out = Vec::new();
        for id in [12, 13, 16, 19] { assert!(e.set_chart_type(id)); build_vertices(&mut out, &e, 1., false); assert!(!out.is_empty()); }
        e.set_chart_type(12); build_vertices(&mut out, &e, 1., false);
        assert_eq!(out.len(), 24); // one filled high-low rectangle per bar
        e.set_chart_type(13); build_vertices(&mut out, &e, 1., false);
        assert!(e.price_scale.min > 5. && e.price_scale.max < 20.); // close only
        assert_eq!(out.len(), 24);
        assert_ne!(out[0].color, out[12].color); // previous-close direction
        e.set_chart_type(16); build_vertices(&mut out, &e, 1., false);
        assert_eq!(out.len(), 90); // two fills and three lines per adjacent pair
        e.set_chart_type(19); build_vertices(&mut out, &e, 1., false);
        let rectangles: Vec<_> = out.chunks_exact(6).filter(|v| {
            let xs = v.iter().map(|p| p.position[0]).fold((f32::INFINITY, f32::NEG_INFINITY), |(a,b),x| (a.min(x),b.max(x)));
            xs.1-xs.0 > 1.0
        }).collect();
        assert_eq!(rectangles.len(), 2); // missing and zero volume are not fabricated
        assert!(e.price_scale.min > 1. && e.price_scale.max < 1000.);
        assert!(out.iter().all(|v| v.position.iter().all(|p| p.is_finite())));
        let width = |v: &[LineVertex]| v.iter().map(|p| p.position[0]).fold((f32::INFINITY, f32::NEG_INFINITY), |(a,b),x| (a.min(x),b.max(x)));
        let a = width(rectangles[0]); let b = width(rectangles[1]);
        assert!(b.1-b.0 > a.1-a.0);
    }

    #[test]
    fn logarithmic_styles_reject_invalid_prices_and_break_lines() {
        use crate::core::price_scale::PriceScaleMode;
        for prices in [vec![], vec![-1.0, 0.0], vec![10.0, -1.0, 20.0], vec![10.0, 20.0, 0.0, 30.0, 40.0]] {
            let bars = prices.iter().enumerate().map(|(i, &p)| Candle { time: i as i64, open: p, high: p, low: p, close: p, volume: 1.0 }).collect();
            let mut engine = ChartEngine::new(CandleSeries::with_candles(bars), Viewport::new(800., 600., 1.), ChartTheme::dark());
            engine.price_scale.mode = PriceScaleMode::Logarithmic;
            engine.price_scale.min = 1.0;
            engine.price_scale.max = 100.0;
            let mut out = Vec::new();
            for id in [0, 2, 3, 9, 10, 12, 13, 16, 19] {
                engine.set_chart_type(id);
                build_vertices(&mut out, &engine, 1., false);
                assert!(out.iter().all(|v| v.position.iter().all(|x| x.is_finite())), "style {id}");
                if prices.len() < 3 || (prices.len() == 3 && [2, 3, 10].contains(&id)) {
                    assert!(out.is_empty(), "style {id}, prices {prices:?}");
                }
                if prices.len() == 5 && [2, 3, 10].contains(&id) {
                    assert!(!out.is_empty());
                    let rect = engine.viewport.chart_rect();
                    let gap = rect.x + engine.time_scale.index_to_x(2, 5, rect.width as f64) as f32;
                    for triangle in out.chunks_exact(3) {
                        let min = triangle.iter().map(|v| v.position[0]).fold(f32::INFINITY, f32::min);
                        let max = triangle.iter().map(|v| v.position[0]).fold(f32::NEG_INFINITY, f32::max);
                        assert!(!(min < gap && max > gap));
                    }
                }
            }
        }
    }

    #[test]
    fn volume_shader_validates() {
        let module = naga::front::wgsl::parse_str(include_str!("../shaders/volume.wgsl"))
            .expect("volume.wgsl parses");
        naga::valid::Validator::new(
            naga::valid::ValidationFlags::all(),
            naga::valid::Capabilities::all(),
        )
        .validate(&module)
        .expect("volume.wgsl validates");
        assert_eq!(size_of::<VolumeInstance>(), 20);
        assert_eq!(size_of::<VolumeUniforms>(), 48);
    }

    #[test]
    fn volume_histogram_handles_nan_zero_height_fraction_and_colors() {
        let bars = vec![
            Candle { time: 1, open: 10.0, high: 15.0, low: 9.0, close: 14.0, volume: 100.0 },
            Candle { time: 2, open: 14.0, high: 16.0, low: 11.0, close: 12.0, volume: 50.0 },
            Candle { time: 3, open: 12.0, high: 13.0, low: 10.0, close: 11.0, volume: 0.0 },
            Candle { time: 4, open: 11.0, high: 14.0, low: 10.0, close: 13.0, volume: f64::NAN },
            Candle { time: 5, open: 13.0, high: 15.0, low: 12.0, close: 14.0, volume: -5.0 },
        ];
        let engine = ChartEngine::new(
            CandleSeries::with_candles(bars),
            Viewport::new(800.0, 600.0, 1.0),
            ChartTheme::dark(),
        );
        let chart = engine.viewport.chart_rect();
        let bottom = (chart.y + chart.height).round();
        let expected_max_h = (chart.height * 0.20).floor();

        let cfg = VolumeHistogramConfig::default();
        assert_eq!(cfg.up_color, VOLUME_UP_COLOR_DEFAULT);
        assert_eq!(cfg.down_color, VOLUME_DOWN_COLOR_DEFAULT);
        assert!((cfg.up_color[3] - (0x80 as f32 / 255.0)).abs() < 1e-6);
        assert!((cfg.down_color[3] - (0x80 as f32 / 255.0)).abs() < 1e-6);

        let mut scratch = Vec::with_capacity(64);
        let cap_before = scratch.capacity();
        build_volume_instances(&engine, 1.0, &cfg, &mut scratch);

        // Bar 0 (100), Bar 1 (50), Bar 2 (0 -> 1px base tick); Bar 3 (NaN) & Bar 4 (-5) skipped!
        assert_eq!(scratch.len(), 3);
        assert_eq!(scratch.capacity(), cap_before, "zero per-frame allocation");
        assert_eq!(scratch[0].is_up, 1);
        assert_eq!(scratch[0].bottom, bottom);
        assert_eq!(scratch[0].bottom - scratch[0].top, expected_max_h);
        assert_eq!(scratch[1].is_up, 0);
        assert_eq!(scratch[1].bottom - scratch[1].top, (expected_max_h * 0.5).round());
        assert_eq!(scratch[2].is_up, 0);
        assert_eq!(scratch[2].bottom - scratch[2].top, 1.0); // 1px base tick at DPR 1.0

        // When zero_volume_base_tick = false, true zero volume emits 0 height (skipped).
        let cfg_zero_skip = VolumeHistogramConfig {
            zero_volume_base_tick: false,
            height_fraction: 0.30,
            ..cfg
        };
        build_volume_instances(&engine, 1.0, &cfg_zero_skip, &mut scratch);
        assert_eq!(scratch.len(), 2);
        assert_eq!(scratch[0].bottom - scratch[0].top, (chart.height * 0.30).floor());

        // When hidden, emits nothing.
        let cfg_hidden = VolumeHistogramConfig {
            visible: false,
            ..cfg
        };
        build_volume_instances(&engine, 1.0, &cfg_hidden, &mut scratch);
        assert!(scratch.is_empty());
    }

    #[test]
    fn volume_histogram_snaps_pixels_and_prevents_overlap_across_dprs_and_zoom() {
        let bars = crate::data::generate_mock_candles(2000, 1_700_000_000, 60, 100.0);
        let mut scratch = Vec::with_capacity(4096);
        let cap_before = scratch.capacity();
        let cfg = VolumeHistogramConfig::default();

        for &dpr in &[1.0_f32, 1.25, 1.5, 2.0, 3.0] {
            let mut engine = ChartEngine::new(
                CandleSeries::with_candles(bars.clone()),
                Viewport::new(1280.0 * dpr, 720.0 * dpr, dpr),
                ChartTheme::dark(),
            );
            let chart = engine.viewport.chart_rect();
            let max_overlay_top = (chart.y + chart.height).round()
                - (chart.height * 0.20).floor().max(base_stroke_px(dpr) as f32);

            for &bs in &[0.5_f64, 2.5, 8.0] {
                engine.time_scale.bar_spacing = bs;
                build_volume_instances(&engine, dpr, &cfg, &mut scratch);
                assert!(!scratch.is_empty(), "dpr={dpr} bs={bs}");
                assert_eq!(scratch.capacity(), cap_before, "zero realloc dpr={dpr} bs={bs}");

                let mut prev_right = f32::NEG_INFINITY;
                for inst in &scratch {
                    assert_eq!(inst.left.fract(), 0.0, "dpr={dpr} bs={bs}");
                    assert_eq!(inst.right.fract(), 0.0, "dpr={dpr} bs={bs}");
                    assert_eq!(inst.top.fract(), 0.0, "dpr={dpr} bs={bs}");
                    assert_eq!(inst.bottom.fract(), 0.0, "dpr={dpr} bs={bs}");
                    assert!(inst.right > inst.left, "dpr={dpr} bs={bs}");
                    assert!(inst.left >= prev_right, "overlap dpr={dpr} bs={bs}");
                    assert!(inst.top >= max_overlay_top, "exceeded bottom 20% dpr={dpr} bs={bs}");
                    assert!(inst.bottom <= (chart.y + chart.height).round(), "below chart");
                    prev_right = inst.right;
                }
            }
        }
    }

    #[test]
    fn volume_histogram_skips_synthetic_aggregate_chart_types() {
        let bars = vec![
            Candle { time: 1, open: 100.0, high: 103.0, low: 99.0, close: 103.0, volume: 10.0 },
            Candle { time: 2, open: 103.0, high: 106.0, low: 102.0, close: 106.0, volume: 20.0 },
        ];
        let mut engine = ChartEngine::new(
            CandleSeries::with_candles(bars),
            Viewport::new(800.0, 600.0, 1.0),
            ChartTheme::dark(),
        );
        let mut scratch = Vec::new();
        let cfg = VolumeHistogramConfig::default();

        for &id in &[ChartType::Renko as u32, ChartType::Kagi as u32, ChartType::PointAndFigure as u32, ChartType::LineBreak as u32] {
            assert!(engine.set_chart_type(id));
            build_volume_instances(&engine, 1.0, &cfg, &mut scratch);
            assert!(scratch.is_empty(), "aggregate style {id} must not plot placeholder zero volume");
        }
    }

}
