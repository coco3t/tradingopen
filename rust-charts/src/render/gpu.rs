use std::fmt;

#[cfg(not(target_arch = "wasm32"))]
use std::sync::Arc;

#[cfg(not(target_arch = "wasm32"))]
use winit::window::Window;

/// Classified GPU initialization, configuration, and surface recovery errors (`GPU03`/`GPU04`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum GpuError {
    AdapterUnavailable(String),
    SurfaceCreationFailed(String),
    DeviceRequestFailed(String),
    SurfaceLost,
    SurfaceOutdated,
    OutOfMemory,
    InvalidDimensions { width: u32, height: u32 },
}

impl GpuError {
    /// Stable machine-readable error code for telemetry and frontend fallback routing.
    #[inline]
    pub const fn code(&self) -> &'static str {
        match self {
            Self::AdapterUnavailable(_) => "ADAPTER_UNAVAILABLE",
            Self::SurfaceCreationFailed(_) => "SURFACE_CREATION_FAILED",
            Self::DeviceRequestFailed(_) => "DEVICE_REQUEST_FAILED",
            Self::SurfaceLost => "SURFACE_LOST",
            Self::SurfaceOutdated => "SURFACE_OUTDATED",
            Self::OutOfMemory => "OUT_OF_MEMORY",
            Self::InvalidDimensions { .. } => "INVALID_DIMENSIONS",
        }
    }

    /// Returns `true` when the caller can recover by reconfiguring the swapchain or waiting for
    /// valid non-zero dimensions without discarding `ChartEngine` state.
    #[inline]
    pub const fn is_recoverable(&self) -> bool {
        matches!(
            self,
            Self::SurfaceLost | Self::SurfaceOutdated | Self::InvalidDimensions { .. }
        )
    }

    /// Classifies a `wgpu::SurfaceError` into a [`GpuError`].
    #[inline]
    pub fn from_surface_error(err: &wgpu::SurfaceError) -> Self {
        classify_surface_recovery(err).0
    }
}

impl fmt::Display for GpuError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::AdapterUnavailable(detail) => {
                write!(f, "[{}] adapter unavailable: {detail}", self.code())
            }
            Self::SurfaceCreationFailed(detail) => {
                write!(f, "[{}] surface creation failed: {detail}", self.code())
            }
            Self::DeviceRequestFailed(detail) => {
                write!(f, "[{}] device request failed: {detail}", self.code())
            }
            Self::SurfaceLost => write!(f, "[{}] surface lost", self.code()),
            Self::SurfaceOutdated => write!(f, "[{}] surface outdated", self.code()),
            Self::OutOfMemory => write!(f, "[{}] GPU out of memory", self.code()),
            Self::InvalidDimensions { width, height } => {
                write!(
                    f,
                    "[{}] invalid surface dimensions: {width}x{height}",
                    self.code()
                )
            }
        }
    }
}

impl std::error::Error for GpuError {}

impl From<GpuError> for String {
    fn from(err: GpuError) -> Self {
        err.to_string()
    }
}

/// Recommended recovery step after a `wgpu::SurfaceError` while preserving engine state.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GpuRecoveryAction {
    /// Swapchain should be (or was) reconfigured; caller may retry rendering without resetting engine state.
    Reconfigured,
    /// Transient acquire miss (e.g., `Timeout`); skip this frame and continue on the next tick.
    SkipFrame,
    /// Fatal GPU error (e.g., `OutOfMemory`); cannot recover by reconfiguring the surface.
    Fatal,
}

/// Classifies a `wgpu::SurfaceError` into `(GpuError, GpuRecoveryAction)`.
#[inline]
pub fn classify_surface_recovery(err: &wgpu::SurfaceError) -> (GpuError, GpuRecoveryAction) {
    match err {
        wgpu::SurfaceError::Lost => (GpuError::SurfaceLost, GpuRecoveryAction::Reconfigured),
        wgpu::SurfaceError::Outdated => {
            (GpuError::SurfaceOutdated, GpuRecoveryAction::Reconfigured)
        }
        wgpu::SurfaceError::Timeout => (GpuError::SurfaceOutdated, GpuRecoveryAction::SkipFrame),
        wgpu::SurfaceError::OutOfMemory => (GpuError::OutOfMemory, GpuRecoveryAction::Fatal),
        wgpu::SurfaceError::Other => (GpuError::SurfaceLost, GpuRecoveryAction::Reconfigured),
    }
}

/// Validates and clamps physical framebuffer dimensions to `[1, max_texture_dimension_2d]`.
///
/// Returns `Err(GpuError::InvalidDimensions { width, height })` if either dimension is zero.
#[inline]
pub fn clamp_surface_dimensions(
    width: u32,
    height: u32,
    max_texture_dimension_2d: u32,
) -> Result<(u32, u32), GpuError> {
    if width == 0 || height == 0 {
        return Err(GpuError::InvalidDimensions { width, height });
    }
    let cap = max_texture_dimension_2d.max(1);
    Ok((width.min(cap), height.min(cap)))
}

/// Owns the `wgpu` instance/surface/device/queue and the swapchain configuration.
///
/// On native targets, `window` is declared last so the surface is dropped before the window it
/// references.
pub struct GpuContext {
    pub surface: wgpu::Surface<'static>,
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    pub config: wgpu::SurfaceConfiguration,
    pub scale_factor: f32,
    backend: wgpu::Backend,
    configured: bool,
    _instance: wgpu::Instance,
    #[cfg(not(target_arch = "wasm32"))]
    window: Arc<Window>,
}

impl GpuContext {
    #[cfg(not(target_arch = "wasm32"))]
    pub async fn new(window: Arc<Window>) -> Result<Self, GpuError> {
        let size = window.inner_size();
        let scale_factor = window.scale_factor() as f32;

        let instance = wgpu::Instance::new(&wgpu::InstanceDescriptor::default());
        let surface = instance
            .create_surface(Arc::clone(&window))
            .map_err(|e| GpuError::SurfaceCreationFailed(e.to_string()))?;

        // Try high-performance hardware adapter first, then fall back to software/fallback adapter.
        let adapter = match instance
            .request_adapter(&wgpu::RequestAdapterOptions {
                power_preference: wgpu::PowerPreference::HighPerformance,
                force_fallback_adapter: false,
                compatible_surface: Some(&surface),
            })
            .await
        {
            Ok(adapter) => adapter,
            Err(primary_err) => {
                log::warn!(
                    "Primary GPU adapter unavailable ({primary_err}); attempting fallback adapter"
                );
                instance
                    .request_adapter(&wgpu::RequestAdapterOptions {
                        power_preference: wgpu::PowerPreference::LowPower,
                        force_fallback_adapter: true,
                        compatible_surface: Some(&surface),
                    })
                    .await
                    .map_err(|fallback_err| {
                        GpuError::AdapterUnavailable(format!(
                            "primary: {primary_err}; fallback: {fallback_err}"
                        ))
                    })?
            }
        };

        let backend = adapter.get_info().backend;
        let (device, queue) = request_device_for_adapter(&adapter).await?;
        let (config, configured) =
            configure_surface(&surface, &adapter, &device, size.width, size.height)?;

        log::info!(
            "wgpu initialized: backend={backend:?}, adapter={:?}, format={:?}, size={}x{}, scale={scale_factor}",
            adapter.get_info().name,
            config.format,
            config.width,
            config.height
        );

        Ok(Self {
            surface,
            device,
            queue,
            config,
            scale_factor: sanitize_scale(scale_factor, 1.0),
            backend,
            configured,
            _instance: instance,
            window,
        })
    }

    #[cfg(target_arch = "wasm32")]
    pub async fn new_from_canvas(
        canvas: web_sys::HtmlCanvasElement,
        width: u32,
        height: u32,
        scale_factor: f32,
    ) -> Result<Self, GpuError> {
        // Probe WebGPU adapter AND device BEFORE touching the canvas context so WebGL2 fallback
        // stays completely clean on browsers that expose `navigator.gpu` without a usable WebGPU
        // adapter/device.
        let (instance, surface, adapter, device, queue) = {
            let webgpu_instance = wgpu::Instance::new(&wgpu::InstanceDescriptor {
                backends: wgpu::Backends::BROWSER_WEBGPU,
                ..Default::default()
            });
            let webgpu_ready = match webgpu_instance
                .request_adapter(&wgpu::RequestAdapterOptions {
                    power_preference: wgpu::PowerPreference::HighPerformance,
                    force_fallback_adapter: false,
                    compatible_surface: None,
                })
                .await
            {
                Ok(adapter) => match request_device_for_adapter(&adapter).await {
                    Ok((device, queue)) => Some((adapter, device, queue)),
                    Err(err) => {
                        log::warn!("WebGPU device request failed ({err}); falling back to WebGL2");
                        None
                    }
                },
                Err(err) => {
                    log::info!("WebGPU adapter unavailable ({err}); falling back to WebGL2");
                    None
                }
            };

            if let Some((adapter, device, queue)) = webgpu_ready {
                let surface = webgpu_instance
                    .create_surface(wgpu::SurfaceTarget::Canvas(canvas.clone()))
                    .map_err(|e| {
                        GpuError::SurfaceCreationFailed(format!("WebGPU surface: {e}"))
                    })?;
                (webgpu_instance, surface, adapter, device, queue)
            } else {
                let gl_instance = wgpu::Instance::new(&wgpu::InstanceDescriptor {
                    backends: wgpu::Backends::GL,
                    ..Default::default()
                });
                let surface = gl_instance
                    .create_surface(wgpu::SurfaceTarget::Canvas(canvas))
                    .map_err(|e| {
                        GpuError::SurfaceCreationFailed(format!("WebGL2 surface: {e}"))
                    })?;
                let adapter = gl_instance
                    .request_adapter(&wgpu::RequestAdapterOptions {
                        power_preference: wgpu::PowerPreference::HighPerformance,
                        force_fallback_adapter: false,
                        compatible_surface: Some(&surface),
                    })
                    .await
                    .map_err(|e| GpuError::AdapterUnavailable(format!("WebGL2 adapter: {e}")))?;
                let (device, queue) = request_device_for_adapter(&adapter).await?;
                (gl_instance, surface, adapter, device, queue)
            }
        };

        let backend = adapter.get_info().backend;
        let (config, configured) =
            configure_surface(&surface, &adapter, &device, width, height)?;

        log::info!(
            "wgpu wasm initialized: backend={backend:?}, adapter={:?}, format={:?}, size={}x{}, scale={scale_factor}",
            adapter.get_info().name,
            config.format,
            config.width,
            config.height
        );

        Ok(Self {
            surface,
            device,
            queue,
            config,
            scale_factor: sanitize_scale(scale_factor, 1.0),
            backend,
            configured,
            _instance: instance,
        })
    }

    /// Resizes and reconfigures the swapchain, clamping dimensions to `max_texture_dimension_2d`.
    ///
    /// When `width == 0 || height == 0`, marks the surface unconfigured (minimized/hidden) without
    /// panicking or discarding engine state.
    pub fn resize(&mut self, width: u32, height: u32, scale_factor: f32) {
        let _ = self.try_resize(width, height, scale_factor);
    }

    /// Fallible resize that validates non-zero dimensions, clamps oversized dimensions to
    /// `device.limits().max_texture_dimension_2d`, and reconfigures the swapchain.
    pub fn try_resize(
        &mut self,
        width: u32,
        height: u32,
        scale_factor: f32,
    ) -> Result<(u32, u32), GpuError> {
        self.scale_factor = sanitize_scale(scale_factor, self.scale_factor);
        let max_dim = self.max_texture_dimension_2d();
        match clamp_surface_dimensions(width, height, max_dim) {
            Ok((clamped_w, clamped_h)) => {
                self.config.width = clamped_w;
                self.config.height = clamped_h;
                self.surface.configure(&self.device, &self.config);
                self.configured = true;
                Ok((clamped_w, clamped_h))
            }
            Err(err) => {
                self.configured = false;
                Err(err)
            }
        }
    }

    /// Reconfigures the swapchain in-place using the current dimensions (clamped to device limits),
    /// preserving all chart engine and pass state.
    pub fn reconfigure(&mut self) -> Result<(), GpuError> {
        let max_dim = self.max_texture_dimension_2d();
        let (clamped_w, clamped_h) =
            clamp_surface_dimensions(self.config.width, self.config.height, max_dim)?;
        self.config.width = clamped_w;
        self.config.height = clamped_h;
        self.surface.configure(&self.device, &self.config);
        self.configured = true;
        Ok(())
    }

    /// Handles a `wgpu::SurfaceError` by reconfiguring the swapchain when recoverable (`Lost`,
    /// `Outdated`), skipping transient `Timeout` frames, or returning `Err(GpuError::OutOfMemory)`
    /// for fatal errors — always preserving `ChartEngine` state.
    pub fn recover_surface_error(
        &mut self,
        err: &wgpu::SurfaceError,
    ) -> Result<GpuRecoveryAction, GpuError> {
        let (classified, action) = classify_surface_recovery(err);
        match action {
            GpuRecoveryAction::Reconfigured => {
                self.reconfigure()?;
                Ok(GpuRecoveryAction::Reconfigured)
            }
            GpuRecoveryAction::SkipFrame => Ok(GpuRecoveryAction::SkipFrame),
            GpuRecoveryAction::Fatal => Err(classified),
        }
    }

    /// Acquires the next swapchain frame, automatically recovering once from `Lost`/`Outdated`
    /// surfaces by reconfiguring the swapchain in-place.
    ///
    /// Returns `Ok(None)` when the surface is unconfigured (e.g., 0x0 minimized) or when a
    /// transient `Timeout` occurs so the caller can skip the frame cleanly.
    pub fn acquire_frame(&mut self) -> Result<Option<wgpu::SurfaceTexture>, GpuError> {
        if !self.configured {
            return Ok(None);
        }
        match self.surface.get_current_texture() {
            Ok(frame) => Ok(Some(frame)),
            Err(err) => match self.recover_surface_error(&err)? {
                GpuRecoveryAction::Reconfigured => match self.surface.get_current_texture() {
                    Ok(frame) => Ok(Some(frame)),
                    Err(retry_err) => {
                        let (classified, action) = classify_surface_recovery(&retry_err);
                        if action == GpuRecoveryAction::SkipFrame {
                            Ok(None)
                        } else {
                            Err(classified)
                        }
                    }
                },
                GpuRecoveryAction::SkipFrame => Ok(None),
                GpuRecoveryAction::Fatal => Err(GpuError::from_surface_error(&err)),
            },
        }
    }

    #[inline]
    pub fn is_configured(&self) -> bool {
        self.configured
    }

    #[inline]
    pub fn is_srgb(&self) -> bool {
        self.config.format.is_srgb()
    }

    #[inline]
    pub fn backend(&self) -> wgpu::Backend {
        self.backend
    }

    #[inline]
    pub fn max_texture_dimension_2d(&self) -> u32 {
        self.device.limits().max_texture_dimension_2d.max(1)
    }

    #[cfg(not(target_arch = "wasm32"))]
    #[inline]
    pub fn window(&self) -> &Arc<Window> {
        &self.window
    }
}

async fn request_device_for_adapter(
    adapter: &wgpu::Adapter,
) -> Result<(wgpu::Device, wgpu::Queue), GpuError> {
    adapter
        .request_device(&wgpu::DeviceDescriptor {
            label: Some("rust-charts-device"),
            required_features: wgpu::Features::empty(),
            required_limits: wgpu::Limits::downlevel_webgl2_defaults()
                .using_resolution(adapter.limits()),
            memory_hints: wgpu::MemoryHints::Performance,
            trace: wgpu::Trace::Off,
        })
        .await
        .map_err(|e| GpuError::DeviceRequestFailed(e.to_string()))
}

fn configure_surface(
    surface: &wgpu::Surface<'static>,
    adapter: &wgpu::Adapter,
    device: &wgpu::Device,
    width: u32,
    height: u32,
) -> Result<(wgpu::SurfaceConfiguration, bool), GpuError> {
    let caps = surface.get_capabilities(adapter);
    // Prefer a non-sRGB (UNORM) target so theme hex colors map 1:1 like Canvas 2D.
    let format = caps
        .formats
        .iter()
        .copied()
        .find(|f| !f.is_srgb())
        .or_else(|| caps.formats.first().copied())
        .ok_or_else(|| {
            GpuError::SurfaceCreationFailed("surface reports no supported formats".to_string())
        })?;
    let present_mode = if caps.present_modes.contains(&wgpu::PresentMode::Fifo) {
        wgpu::PresentMode::Fifo
    } else {
        caps.present_modes
            .first()
            .copied()
            .unwrap_or(wgpu::PresentMode::Fifo)
    };
    let alpha_mode = caps
        .alpha_modes
        .first()
        .copied()
        .unwrap_or(wgpu::CompositeAlphaMode::Auto);

    let max_dim = device.limits().max_texture_dimension_2d.max(1);
    let (clamped_w, clamped_h, configured) = match clamp_surface_dimensions(width, height, max_dim)
    {
        Ok((w, h)) => (w, h, true),
        Err(_) => (1, 1, false),
    };

    let config = wgpu::SurfaceConfiguration {
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        format,
        width: clamped_w,
        height: clamped_h,
        present_mode,
        alpha_mode,
        view_formats: Vec::new(),
        desired_maximum_frame_latency: 2,
    };

    if configured {
        surface.configure(device, &config);
    }

    Ok((config, configured))
}

#[inline]
fn sanitize_scale(scale: f32, fallback: f32) -> f32 {
    if scale.is_finite() && scale > 0.0 {
        scale
    } else {
        fallback
    }
}

/// Converts an sRGB-encoded theme color into what the render target expects.
/// UNORM targets take the value as-is; sRGB targets need linear input (hardware re-encodes).
#[inline]
pub fn color_for_target(c: [f32; 4], srgb_target: bool) -> [f32; 4] {
    if !srgb_target {
        return c;
    }
    #[inline]
    fn lin(v: f32) -> f32 {
        if v <= 0.04045 {
            v / 12.92
        } else {
            ((v + 0.055) / 1.055).powf(2.4)
        }
    }
    [lin(c[0]), lin(c[1]), lin(c[2]), c[3]]
}

/// Clamps a float rect to the framebuffer, returning a valid integer scissor rect or `None` if empty.
///
/// Uses `.round()` so integer-aligned `Viewport` rects never bleed 1px across the axis border due
/// to floating-point noise.
pub fn scissor_for(
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    fb_width: u32,
    fb_height: u32,
) -> Option<(u32, u32, u32, u32)> {
    let x0 = (x.round().max(0.0) as u32).min(fb_width);
    let y0 = (y.round().max(0.0) as u32).min(fb_height);
    let x1 = ((x + w).round().max(0.0) as u32).min(fb_width);
    let y1 = ((y + h).round().max(0.0) as u32).min(fb_height);
    if x1 <= x0 || y1 <= y0 {
        return None;
    }
    Some((x0, y0, x1 - x0, y1 - y0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gpu_errors_have_distinct_codes_and_recoverability() {
        let cases: &[(GpuError, &str, bool)] = &[
            (
                GpuError::AdapterUnavailable("no webgpu".into()),
                "ADAPTER_UNAVAILABLE",
                false,
            ),
            (
                GpuError::SurfaceCreationFailed("canvas locked".into()),
                "SURFACE_CREATION_FAILED",
                false,
            ),
            (
                GpuError::DeviceRequestFailed("limits rejected".into()),
                "DEVICE_REQUEST_FAILED",
                false,
            ),
            (GpuError::SurfaceLost, "SURFACE_LOST", true),
            (GpuError::SurfaceOutdated, "SURFACE_OUTDATED", true),
            (GpuError::OutOfMemory, "OUT_OF_MEMORY", false),
            (
                GpuError::InvalidDimensions {
                    width: 0,
                    height: 600,
                },
                "INVALID_DIMENSIONS",
                true,
            ),
        ];

        for (err, expected_code, expected_recoverable) in cases {
            assert_eq!(err.code(), *expected_code);
            assert_eq!(err.is_recoverable(), *expected_recoverable);
            let msg: String = err.clone().into();
            assert!(msg.contains(expected_code), "display missing code: {msg}");
        }
    }

    #[test]
    fn clamp_surface_dimensions_rejects_zero_and_clamps_oversized() {
        assert_eq!(
            clamp_surface_dimensions(0, 720, 4096),
            Err(GpuError::InvalidDimensions {
                width: 0,
                height: 720
            })
        );
        assert_eq!(
            clamp_surface_dimensions(1280, 0, 4096),
            Err(GpuError::InvalidDimensions {
                width: 1280,
                height: 0
            })
        );
        assert_eq!(
            clamp_surface_dimensions(0, 0, 4096),
            Err(GpuError::InvalidDimensions {
                width: 0,
                height: 0
            })
        );
        assert_eq!(clamp_surface_dimensions(1280, 720, 4096), Ok((1280, 720)));
        assert_eq!(clamp_surface_dimensions(16384, 9000, 4096), Ok((4096, 4096)));
        assert_eq!(clamp_surface_dimensions(8192, 512, 2048), Ok((2048, 512)));
        // Guard against pathological 0 limit
        assert_eq!(clamp_surface_dimensions(100, 100, 0), Ok((1, 1)));
    }

    #[test]
    fn classify_surface_recovery_maps_every_wgpu_surface_error() {
        assert_eq!(
            classify_surface_recovery(&wgpu::SurfaceError::Lost),
            (GpuError::SurfaceLost, GpuRecoveryAction::Reconfigured)
        );
        assert_eq!(
            classify_surface_recovery(&wgpu::SurfaceError::Outdated),
            (GpuError::SurfaceOutdated, GpuRecoveryAction::Reconfigured)
        );
        assert_eq!(
            classify_surface_recovery(&wgpu::SurfaceError::Timeout),
            (GpuError::SurfaceOutdated, GpuRecoveryAction::SkipFrame)
        );
        assert_eq!(
            classify_surface_recovery(&wgpu::SurfaceError::OutOfMemory),
            (GpuError::OutOfMemory, GpuRecoveryAction::Fatal)
        );
        assert_eq!(
            classify_surface_recovery(&wgpu::SurfaceError::Other),
            (GpuError::SurfaceLost, GpuRecoveryAction::Reconfigured)
        );
    }

    #[test]
    fn sanitize_scale_and_scissor_clamping_handle_edge_cases() {
        assert_eq!(sanitize_scale(2.0, 1.0), 2.0);
        assert_eq!(sanitize_scale(0.0, 1.5), 1.5);
        assert_eq!(sanitize_scale(-1.0, 1.5), 1.5);
        assert_eq!(sanitize_scale(f32::NAN, 1.25), 1.25);
        assert_eq!(sanitize_scale(f32::INFINITY, 1.0), 1.0);

        assert_eq!(scissor_for(0.0, 0.0, 100.0, 50.0, 80, 40), Some((0, 0, 80, 40)));
        assert_eq!(scissor_for(80.0, 0.0, 10.0, 10.0, 80, 40), None);
        assert_eq!(scissor_for(-10.0, -5.0, 5.0, 10.0, 80, 40), None);
    }
}
