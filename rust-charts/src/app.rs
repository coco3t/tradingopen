use std::sync::Arc;
use std::time::{Duration, Instant};

use winit::application::ApplicationHandler;
use winit::dpi::LogicalSize;
use winit::event::{ElementState, MouseButton, MouseScrollDelta, WindowEvent};
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop};
use winit::keyboard::{KeyCode, PhysicalKey};
use winit::window::{Window, WindowId};

use crate::core::{ChartEngine, Viewport};
use crate::data::{generate_mock_candles, CandleSeries, ChartTheme};
use crate::input::InteractionController;
use crate::render::ChartRenderer;

const INITIAL_WIDTH: f32 = 1280.0;
const INITIAL_HEIGHT: f32 = 720.0;
const WINDOW_TITLE: &str = "Rust Charts - wgpu Instanced MVP";
const TICK_INTERVAL: Duration = Duration::from_millis(33);
const SIM_INTERVAL_SECS: i64 = 60;
const SIM_TIME_STEP_SECS: i64 = 2;

pub struct ChartApp {
    engine: ChartEngine,
    interaction: InteractionController,
    window: Option<Arc<Window>>,
    renderer: Option<ChartRenderer>,
    init_error: Option<String>,
    live_ticks_enabled: bool,
    last_tick_at: Instant,
    tick_rng: u64,
    sim_time: i64,
    sim_price: f64,
}

impl ChartApp {
    pub fn new(engine: ChartEngine) -> Self {
        let (sim_time, sim_price) = engine
            .series
            .last()
            .map(|c| (c.time, c.close))
            .unwrap_or((1_700_000_040, 65_000.0));

        Self {
            engine,
            interaction: InteractionController::new(),
            window: None,
            renderer: None,
            init_error: None,
            live_ticks_enabled: true,
            last_tick_at: Instant::now(),
            tick_rng: 0xD1B5_4A32_D192_ED03,
            sim_time,
            sim_price,
        }
    }

    pub fn take_error(&mut self) -> Option<String> {
        self.init_error.take()
    }

    #[inline]
    fn next_unit(&mut self) -> f64 {
        self.tick_rng = self.tick_rng.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.tick_rng;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^= z >> 31;
        ((z >> 11) as f64) * (1.0 / ((1u64 << 53) as f64))
    }

    fn emit_simulated_tick(&mut self) {
        let step = (self.next_unit() - 0.5) * (self.sim_price * 0.0012);
        self.sim_price = (self.sim_price + step).max(1.0);
        let volume = 0.5 + self.next_unit() * 15.0;
        self.sim_time += SIM_TIME_STEP_SECS;
        self.engine
            .push_live_tick(self.sim_time, self.sim_price, volume, SIM_INTERVAL_SECS);
    }

    #[inline]
    fn request_redraw(&self) {
        if let Some(window) = self.window.as_ref() {
            window.request_redraw();
        }
    }

    fn sync_viewport_and_renderer(&mut self, width: u32, height: u32, scale_factor: f32) {
        if width == 0 || height == 0 {
            return;
        }
        self.engine
            .viewport
            .resize(width as f32, height as f32, scale_factor);
        self.engine.fit_visible_price_scale();
        self.engine.mark_full_dirty();
        if let Some(renderer) = self.renderer.as_mut() {
            renderer.resize(width, height, scale_factor);
        }
        self.request_redraw();
    }
}

impl ApplicationHandler for ChartApp {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.window.is_some() {
            return;
        }

        let attrs = Window::default_attributes()
            .with_title(WINDOW_TITLE)
            .with_inner_size(LogicalSize::new(INITIAL_WIDTH as f64, INITIAL_HEIGHT as f64));

        let window = match event_loop.create_window(attrs) {
            Ok(w) => Arc::new(w),
            Err(err) => {
                let msg = format!("Failed to create window: {err}");
                log::error!("{msg}");
                self.init_error = Some(msg);
                event_loop.exit();
                return;
            }
        };

        let size = window.inner_size();
        let scale_factor = window.scale_factor() as f32;
        if size.width > 0 && size.height > 0 {
            self.engine
                .viewport
                .resize(size.width as f32, size.height as f32, scale_factor);
        } else {
            self.engine
                .viewport
                .resize(INITIAL_WIDTH, INITIAL_HEIGHT, scale_factor);
        }
        self.engine.fit_visible_price_scale();
        self.engine.mark_full_dirty();

        let renderer = match ChartRenderer::new(Arc::clone(&window)) {
            Ok(r) => r,
            Err(err) => {
                let msg = format!("Failed to initialize ChartRenderer: {err}");
                log::error!("{msg}");
                self.init_error = Some(msg);
                event_loop.exit();
                return;
            }
        };

        self.last_tick_at = Instant::now();
        window.request_redraw();
        self.window = Some(window);
        self.renderer = Some(renderer);
    }

    fn window_event(
        &mut self,
        event_loop: &ActiveEventLoop,
        window_id: WindowId,
        event: WindowEvent,
    ) {
        let Some(current_id) = self.window.as_ref().map(|w| w.id()) else {
            return;
        };
        if window_id != current_id {
            return;
        }

        match event {
            WindowEvent::CloseRequested => {
                event_loop.exit();
            }
            WindowEvent::Resized(size) => {
                if size.width > 0 && size.height > 0 {
                    let scale_factor = self
                        .window
                        .as_ref()
                        .map(|w| w.scale_factor() as f32)
                        .unwrap_or(self.engine.viewport.scale_factor);
                    self.sync_viewport_and_renderer(size.width, size.height, scale_factor);
                }
            }
            WindowEvent::ScaleFactorChanged { scale_factor, .. } => {
                if let Some(size) = self.window.as_ref().map(|w| w.inner_size()) {
                    self.sync_viewport_and_renderer(size.width, size.height, scale_factor as f32);
                }
            }
            WindowEvent::CursorMoved { position, .. } => {
                if self.interaction.on_cursor_moved(
                    position.x as f32,
                    position.y as f32,
                    &mut self.engine,
                ) {
                    self.request_redraw();
                }
            }
            WindowEvent::CursorLeft { .. } => {
                if self.interaction.on_cursor_left(&mut self.engine) {
                    self.request_redraw();
                }
            }
            WindowEvent::MouseInput { state, button, .. } => {
                if self.interaction.on_mouse_button(
                    state == ElementState::Pressed,
                    button == MouseButton::Left,
                    &mut self.engine,
                ) {
                    self.request_redraw();
                }
            }
            WindowEvent::MouseWheel { delta, .. } => {
                let (delta_x, delta_y) = match delta {
                    MouseScrollDelta::LineDelta(x, y) => ((x as f64) * 0.32, (y as f64) * 0.32),
                    MouseScrollDelta::PixelDelta(pos) => {
                        let scale = self
                            .window
                            .as_ref()
                            .map(|w| w.scale_factor())
                            .unwrap_or(self.engine.viewport.scale_factor as f64);
                        let logical = pos.to_logical::<f64>(scale);
                        (logical.x / 100.0, logical.y / 100.0)
                    }
                };
                if (delta_x != 0.0 || delta_y != 0.0)
                    && self
                        .interaction
                        .on_mouse_wheel_xy(delta_x, delta_y, &mut self.engine)
                {
                    self.request_redraw();
                }
            }
            WindowEvent::KeyboardInput { event, .. } => {
                if event.state == ElementState::Pressed && !event.repeat {
                    match event.physical_key {
                        PhysicalKey::Code(KeyCode::Space) => {
                            self.live_ticks_enabled = !self.live_ticks_enabled;
                            if self.live_ticks_enabled {
                                let now = Instant::now();
                                self.last_tick_at = now;
                                event_loop
                                    .set_control_flow(ControlFlow::WaitUntil(now + TICK_INTERVAL));
                            } else {
                                event_loop.set_control_flow(ControlFlow::Wait);
                            }
                        }
                        PhysicalKey::Code(KeyCode::KeyR) => {
                            self.interaction.reset_view(&mut self.engine);
                            self.request_redraw();
                        }
                        PhysicalKey::Code(KeyCode::KeyM) => {
                            self.engine.toggle_crosshair_mode();
                            self.interaction.refresh_crosshair(&mut self.engine);
                            self.request_redraw();
                        }
                        _ => {}
                    }
                }
            }
            WindowEvent::RedrawRequested => {
                let result = match self.renderer.as_mut() {
                    Some(renderer) => renderer.render(&mut self.engine),
                    None => return,
                };

                match result {
                    Ok(()) => {}
                    Err(wgpu::SurfaceError::Lost | wgpu::SurfaceError::Outdated) => {
                        if let Some(window) = self.window.as_ref() {
                            let size = window.inner_size();
                            let scale_factor = window.scale_factor() as f32;
                            self.sync_viewport_and_renderer(
                                size.width,
                                size.height,
                                scale_factor,
                            );
                        }
                    }
                    Err(wgpu::SurfaceError::OutOfMemory) => {
                        log::error!("wgpu surface out of memory; exiting");
                        event_loop.exit();
                    }
                    Err(err) => {
                        log::warn!("wgpu surface error: {err:?}");
                    }
                }
            }
            _ => {}
        }
    }

    fn about_to_wait(&mut self, event_loop: &ActiveEventLoop) {
        if self.window.is_none() {
            return;
        }
        if !self.live_ticks_enabled {
            event_loop.set_control_flow(ControlFlow::Wait);
            return;
        }

        let now = Instant::now();
        let mut next_tick = self.last_tick_at + TICK_INTERVAL;
        if now >= next_tick {
            self.emit_simulated_tick();
            self.last_tick_at = now;
            next_tick = now + TICK_INTERVAL;
            self.request_redraw();
        }
        event_loop.set_control_flow(ControlFlow::WaitUntil(next_tick));
    }
}

pub fn run() -> Result<(), String> {
    let candles = generate_mock_candles(10_000, 1_700_000_040, SIM_INTERVAL_SECS, 65_000.0);
    let series = CandleSeries::with_candles(candles);
    let viewport = Viewport::new(INITIAL_WIDTH, INITIAL_HEIGHT, 1.0);
    let engine = ChartEngine::new(series, viewport, ChartTheme::dark());

    let event_loop =
        EventLoop::new().map_err(|e| format!("Failed to create event loop: {e}"))?;
    event_loop.set_control_flow(ControlFlow::WaitUntil(Instant::now() + TICK_INTERVAL));

    let mut app = ChartApp::new(engine);
    event_loop
        .run_app(&mut app)
        .map_err(|e| format!("Event loop failed: {e}"))?;

    if let Some(err) = app.take_error() {
        return Err(err);
    }

    Ok(())
}
