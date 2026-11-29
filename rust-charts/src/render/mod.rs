//! GPU rendering layer (`wgpu` + `glyphon`).
//!
//! Frame layout (one render pass, three batched draws + text):
//! 1. `GridPass`   – every grid line / axis separator in ONE `draw` from a single vertex buffer.
//! 2. `CandlePass` – every visible candle in ONE instanced `draw(0..12, 0..visible_count)`.
//! 3. `AxisTextRenderer` – price / time tick labels through `glyphon` with a pooled `Buffer` set.
//!
//! All per-frame CPU scratch (`Vec<CandleInstance>`, line vertices, tick vectors, label strings)
//! is owned by the passes and reused, so the steady-state render loop performs no heap allocation.

pub mod buffers;
pub mod candle_pass;
pub mod gpu;
pub mod grid_pass;
pub mod series_pass;
pub mod text;

#[cfg(not(target_arch = "wasm32"))]
use std::sync::Arc;

#[cfg(not(target_arch = "wasm32"))]
use winit::window::Window;

use crate::core::chart::{ChartType, RenderDirty};
use crate::core::ChartEngine;
use crate::data::VolumeOverlayState;

pub use buffers::GrowableBuffer;
pub use candle_pass::CandlePass;
pub use gpu::{GpuContext, GpuError, GpuRecoveryAction};
pub use grid_pass::{AxisTicks, GridPass};
pub use series_pass::{VolumeHistogramConfig, VolumeHistogramPass};
pub use text::AxisTextRenderer;

#[inline]
fn uses_candle_pass(chart_type: ChartType) -> bool {
    matches!(
        chart_type,
        ChartType::Candles | ChartType::Renko | ChartType::HollowCandles
    )
}

#[inline]
fn histogram_config_from_overlay(overlay: VolumeOverlayState) -> VolumeHistogramConfig {
    VolumeHistogramConfig {
        visible: overlay.visible,
        height_fraction: overlay.height_ratio,
        up_color: overlay.up_color,
        down_color: overlay.down_color,
        color_on_prev_close: matches!(
            overlay.volume_color_mode,
            crate::data::VolumeColorMode::PreviousClose
        ),
        zero_volume_base_tick: true,
    }
}

#[cfg(target_arch = "wasm32")]
pub struct ScreenshotReadback {
    pub buffer: wgpu::Buffer,
    pub device: wgpu::Device,
    pub width: u32,
    pub height: u32,
    pub padded_bytes_per_row: u32,
    pub format: wgpu::TextureFormat,
}

/// Top-level renderer owning the GPU context and all render passes.
///
/// Field order matters for drop order: passes (GPU resources) drop before the context, and the
/// context drops its surface before releasing its `Arc<Window>`.
pub struct ChartRenderer {
    ticks: AxisTicks,
    text: AxisTextRenderer,
    volume: VolumeHistogramPass,
    candles: CandlePass,
    series: series_pass::SeriesPass,
    grid: GridPass,
    gpu: GpuContext,
    last_engine_volume: VolumeOverlayState,
    force_full_upload: bool,
}

impl ChartRenderer {
    fn from_gpu(gpu: GpuContext) -> Self {
        let grid = GridPass::new(&gpu.device, gpu.config.format);
        let volume = VolumeHistogramPass::new(&gpu.device, gpu.config.format);
        let candles = CandlePass::new(&gpu.device, gpu.config.format);
        let series = series_pass::SeriesPass::new(&gpu.device, gpu.config.format);
        let text = AxisTextRenderer::new(&gpu.device, &gpu.queue, gpu.config.format, gpu.is_srgb());
        Self {
            ticks: AxisTicks::new(),
            text,
            volume,
            candles,
            series,
            grid,
            gpu,
            last_engine_volume: VolumeOverlayState::default(),
            force_full_upload: true,
        }
    }

    /// Creates the surface, device, pipelines, and text system for `window`.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn new(window: Arc<Window>) -> Result<Self, String> {
        let gpu = pollster::block_on(GpuContext::new(window)).map_err(String::from)?;
        Ok(Self::from_gpu(gpu))
    }

    /// Creates the surface, device, pipelines, and text system for an HTML `<canvas>`.
    #[cfg(target_arch = "wasm32")]
    pub async fn new_from_canvas(
        canvas: web_sys::HtmlCanvasElement,
        width: u32,
        height: u32,
        scale_factor: f32,
    ) -> Result<Self, String> {
        let gpu = GpuContext::new_from_canvas(canvas, width, height, scale_factor)
            .await
            .map_err(String::from)?;
        Ok(Self::from_gpu(gpu))
    }

    /// Returns the active GPU volume histogram pass configuration.
    #[inline]
    pub fn volume_config(&self) -> VolumeHistogramConfig {
        self.volume.config()
    }

    /// Updates the GPU volume histogram pass configuration and marks the next frame for full upload.
    pub fn set_volume_config(&mut self, config: VolumeHistogramConfig) {
        self.volume.set_config(config);
        self.force_full_upload = true;
    }

    /// Loads additional TTF/OTF font bytes into `glyphon`'s font database (essential on `wasm32`
    /// when overriding or supplementing the embedded fallback font).
    pub fn load_font_bytes(&mut self, bytes: Vec<u8>) {
        self.text.load_font_bytes(bytes);
        self.force_full_upload = true;
    }

    /// Reconfigures the swapchain to the new physical size and DPI scale factor.
    pub fn resize(&mut self, width: u32, height: u32, scale_factor: f32) {
        self.gpu.resize(width, height, scale_factor);
        self.force_full_upload = true;
    }

    /// Renders one frame of `engine`, automatically recovering in-place from `SurfaceLost` /
    /// `SurfaceOutdated` while preserving `ChartEngine` state.
    pub fn render(&mut self, engine: &mut ChartEngine) -> Result<(), wgpu::SurfaceError> {
        let Some(frame) = (match self.gpu.acquire_frame() {
            Ok(frame) => frame,
            Err(GpuError::OutOfMemory) => return Err(wgpu::SurfaceError::OutOfMemory),
            Err(GpuError::SurfaceLost) => return Err(wgpu::SurfaceError::Lost),
            Err(GpuError::SurfaceOutdated) => return Err(wgpu::SurfaceError::Outdated),
            Err(_) => return Err(wgpu::SurfaceError::Other),
        }) else {
            return Ok(());
        };
        let view = frame
            .texture
            .create_view(&wgpu::TextureViewDescriptor::default());
        self.render_view(engine, &view, None);
        frame.present();
        Ok(())
    }

    #[cfg(target_arch = "wasm32")]
    pub fn screenshot(&mut self, engine: &mut ChartEngine) -> Result<ScreenshotReadback, String> {
        if !self.gpu.is_configured() {
            return Err("chart surface is not configured".into());
        }
        let width = self.gpu.config.width;
        let height = self.gpu.config.height;
        let format = self.gpu.config.format;
        if !matches!(
            format,
            wgpu::TextureFormat::Rgba8Unorm
                | wgpu::TextureFormat::Rgba8UnormSrgb
                | wgpu::TextureFormat::Bgra8Unorm
                | wgpu::TextureFormat::Bgra8UnormSrgb
        ) {
            return Err(format!("unsupported screenshot texture format: {format:?}"));
        }
        let padded_bytes_per_row = (width * 4).div_ceil(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT)
            * wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
        let texture = self.gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("chart-screenshot-texture"),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let buffer = self.gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("chart-screenshot-readback"),
            size: u64::from(padded_bytes_per_row) * u64::from(height),
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
        self.render_view(
            engine,
            &view,
            Some((&texture, &buffer, padded_bytes_per_row)),
        );
        Ok(ScreenshotReadback {
            buffer,
            device: self.gpu.device.clone(),
            width,
            height,
            padded_bytes_per_row,
            format,
        })
    }

    fn render_view(
        &mut self,
        engine: &mut ChartEngine,
        view: &wgpu::TextureView,
        readback: Option<(&wgpu::Texture, &wgpu::Buffer, u32)>,
    ) {
        if engine.volume_overlay != self.last_engine_volume {
            self.volume
                .set_config(histogram_config_from_overlay(engine.volume_overlay));
            self.last_engine_volume = engine.volume_overlay;
            self.force_full_upload = true;
        }

        let dirty = if self.force_full_upload {
            self.force_full_upload = false;
            let _ = engine.take_render_dirty();
            RenderDirty::Full
        } else {
            engine.take_render_dirty()
        };

        let screen = [self.gpu.config.width as f32, self.gpu.config.height as f32];
        let scale = self.gpu.scale_factor;
        let srgb = self.gpu.is_srgb();

        match dirty {
            RenderDirty::Full => {
                engine.fit_visible_price_scale();
                self.candles.prepare(
                    &self.gpu.device,
                    &self.gpu.queue,
                    engine,
                    screen,
                    scale,
                    srgb,
                );
            }
            RenderDirty::LastCandleOnly => {
                if !self.candles.update_last_candle(&self.gpu.queue, engine) {
                    engine.fit_visible_price_scale();
                    self.candles.prepare(
                        &self.gpu.device,
                        &self.gpu.queue,
                        engine,
                        screen,
                        scale,
                        srgb,
                    );
                }
            }
            RenderDirty::None => {
                // Candle GPU buffer is already up to date; reuse it directly.
            }
        }

        if dirty != RenderDirty::None {
            self.volume.prepare(
                &self.gpu.device,
                &self.gpu.queue,
                engine,
                screen,
                scale,
                srgb,
            );
            if !uses_candle_pass(engine.chart_type) {
                self.series.prepare(
                    &self.gpu.device,
                    &self.gpu.queue,
                    engine,
                    screen,
                    scale,
                    srgb,
                );
            }
        }

        self.ticks.compute(engine, scale);
        let ch_time_w = self.text.measure_crosshair_time_width(engine, scale);
        self.grid.prepare(
            &self.gpu.device,
            &self.gpu.queue,
            engine,
            &self.ticks,
            screen,
            scale,
            srgb,
            ch_time_w,
        );
        let mut text_ok = match self.text.prepare(
            &self.gpu.device,
            &self.gpu.queue,
            engine,
            &self.ticks,
            self.gpu.config.width,
            self.gpu.config.height,
            scale,
        ) {
            Ok(()) => true,
            Err(err) => {
                log::warn!("glyphon prepare failed: {err}");
                false
            }
        };

        // Adaptive price-axis width (`PriceAxisWidget.optimalWidth()`) with high-water-mark
        // hysteresis: grow immediately when labels widen, never shrink during active panning/scaling,
        // and require a clear margin before shrinking so `chart_rect.width` never oscillates.
        let optimal_price_w = self.text.optimal_price_axis_width_media();
        if engine
            .viewport
            .update_price_axis_width_stabilized(optimal_price_w, !engine.is_interacting)
        {
            engine.fit_visible_price_scale();
            self.candles.prepare(
                &self.gpu.device,
                &self.gpu.queue,
                engine,
                screen,
                scale,
                srgb,
            );
            self.volume.prepare(
                &self.gpu.device,
                &self.gpu.queue,
                engine,
                screen,
                scale,
                srgb,
            );
            if !uses_candle_pass(engine.chart_type) {
                self.series.prepare(
                    &self.gpu.device,
                    &self.gpu.queue,
                    engine,
                    screen,
                    scale,
                    srgb,
                );
            }
            self.ticks.compute(engine, scale);
            let ch_time_w = self.text.measure_crosshair_time_width(engine, scale);
            self.grid.prepare(
                &self.gpu.device,
                &self.gpu.queue,
                engine,
                &self.ticks,
                screen,
                scale,
                srgb,
                ch_time_w,
            );
            text_ok = match self.text.prepare(
                &self.gpu.device,
                &self.gpu.queue,
                engine,
                &self.ticks,
                self.gpu.config.width,
                self.gpu.config.height,
                scale,
            ) {
                Ok(()) => true,
                Err(err) => {
                    log::warn!("glyphon prepare failed after axis resize: {err}");
                    false
                }
            };
        }

        let mut encoder = self
            .gpu
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("chart-frame-encoder"),
            });

        {
            let bg = gpu::color_for_target(engine.theme.background, srgb);
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("chart-main-pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color {
                            r: bg[0] as f64,
                            g: bg[1] as f64,
                            b: bg[2] as f64,
                            a: bg[3] as f64,
                        }),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
            });

            // TradingView Z-Order:
            // 1. Background clear -> 2. Grid lines & axis separators
            self.grid.draw_background(&mut pass);

            // 3. Candlesticks -> 4. Last-price dotted line -> 5. Crosshair dashed lines
            //    (all scissored to `chart_rect`, with last-price & crosshair ABOVE candles!)
            let chart = engine.viewport.chart_rect();
            if let Some((x, y, w, h)) = gpu::scissor_for(
                chart.x,
                chart.y,
                chart.width,
                chart.height,
                self.gpu.config.width,
                self.gpu.config.height,
            ) {
                pass.set_scissor_rect(x, y, w, h);
                self.volume.draw(&mut pass);
                if uses_candle_pass(engine.chart_type) {
                    self.candles.draw(&mut pass);
                } else {
                    self.series.draw(&mut pass);
                }
                self.grid.draw_chart_overlay(&mut pass);
                pass.set_scissor_rect(0, 0, self.gpu.config.width, self.gpu.config.height);
            }

            // 6. Axis highlight badges (last-price badge, then crosshair price & time badges)
            self.grid.draw_axis_badges(&mut pass);

            // 7. Regular axis ticks + last-price badge text + crosshair badge text
            if text_ok {
                if let Err(err) = self.text.draw(&mut pass) {
                    log::warn!("glyphon render failed: {err}");
                }
            }
        }

        if let Some((texture, buffer, bytes_per_row)) = readback {
            encoder.copy_texture_to_buffer(
                wgpu::TexelCopyTextureInfo {
                    texture,
                    mip_level: 0,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                wgpu::TexelCopyBufferInfo {
                    buffer,
                    layout: wgpu::TexelCopyBufferLayout {
                        offset: 0,
                        bytes_per_row: Some(bytes_per_row),
                        rows_per_image: Some(self.gpu.config.height),
                    },
                },
                wgpu::Extent3d {
                    width: self.gpu.config.width,
                    height: self.gpu.config.height,
                    depth_or_array_layers: 1,
                },
            );
        }
        self.gpu.queue.submit(std::iter::once(encoder.finish()));
        self.text.trim();
    }
}
