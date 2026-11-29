/* tslint:disable */
/* eslint-disable */

/**
 * WebAssembly chart handle bridging browser `<canvas>` events and market data to `rust-charts`.
 */
export class WasmChart {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Adds or updates a native Rust built-in technical indicator (`sma`, `ema`, `wma`, `rma`, `vwma`,
     * `vwap`, `bb`, `kc`, `dc`, `supertrend`, `psar`, `ichimoku`, `rsi`, `macd`, `stoch`, `atr`,
     * `cci`, `willr`, `obv`, `mom`, `roc`, `mfi`, `adx`).
     */
    add_builtin_indicator(id: string, kind_name: string, params: Float64Array | number[]): boolean;
    /**
     * Applies a TradingView v29.4.0 `applyOverrides` key-value pair directly inside `rust-charts`.
     */
    apply_override(key: string, value: string): boolean;
    baseline_base_level_percentage(): number;
    bring_drawing_to_front(id: string): boolean;
    /**
     * Builds localized TradingView v29.4.0 context menu items inside `rust-charts` for the given zone.
     */
    build_context_menu_items(zone: string, locale: string, formatted_price: string | null | undefined, has_price: boolean, magnet_mode: number, can_paste_drawings: boolean, has_drawings: boolean, has_indicators: boolean, timezone: string | null | undefined, drawing_locked: boolean, drawing_hidden: boolean): Array<any>;
    can_redo_drawing(): boolean;
    can_undo_drawing(): boolean;
    /**
     * Returns `[chart_rect.x, chart_rect.y, chart_rect.width, chart_rect.height, scale_factor]`.
     */
    chart_bounds(): Float32Array;
    chart_type(): number;
    clear_axis_price_badges(): void;
    clear_drawings(): boolean;
    clear_execution_markers(): void;
    clear_extra_price_range(): void;
    clear_watermark(): void;
    clone_drawing(id: string, new_id: string): boolean;
    /**
     * Computes sub-pane legend `(x, y, maxWidth)` anchors in logical pixels from `rust-charts`.
     */
    compute_sub_pane_legend_anchors(pane_ids: string[], script_ids: string[], ys: Float32Array | number[], heights: Float32Array | number[], collapsed: Uint8Array | number[]): Array<any>;
    /**
     * Returns the localized ARIA label for a context menu zone from `rust-charts`.
     */
    context_menu_aria_label(zone: string, locale: string): string;
    /**
     * Initializes a `wgpu` (WebGPU with automatic WebGL2 fallback) chart renderer bound to `canvas`.
     */
    static create(canvas: HTMLCanvasElement, width: number, height: number, dpr: number): Promise<WasmChart>;
    /**
     * Returns a 10-element crosshair payload `[visible, x, y, snapped_x, bar_index, time, price, snap_mode, ohlc_open, ohlc_close]`
     * (see `CrosshairPayload::to_f64_array`).
     */
    crosshair_payload(): Float64Array;
    /**
     * Cycles `Normal (0) -> WeakMagnet (1) -> StrongMagnet (2) -> Normal (0)` and returns the new code.
     */
    cycle_magnet_mode(): number;
    /**
     * Display candle nearest a physical X coordinate. Returns an empty array outside the
     * plot or in unoccupied time-scale slots; never clamps blank space to an edge candle.
     * A result is [display index, time (seconds), open, high, low, close, volume].
     * Aggregate volume is NaN because the close-sample builders do not allocate volume.
     */
    display_candle_at_x(x_px: number): Float64Array;
    drawing_count(): number;
    /**
     * Executes a TradingView right-click context action inside `rust-charts`.
     */
    execute_context_action(action: string, drawing_id?: string | null): boolean;
    execution_marker_count(): number;
    exit_replay(): boolean;
    export_bars_csv(visible_only: boolean): string;
    export_drawings_json(): string;
    fit_content(): boolean;
    get_bar_spacing(): number;
    get_price_auto_scale(): boolean;
    get_price_inverted(): boolean;
    /**
     * Price scale mode: 0 linear, 1 logarithmic, 2 percentage, 3 indexed to 100.
     */
    get_price_scale_mode(): number;
    /**
     * Returns the locked or current live Price-to-Bar ratio, or `NaN` if unavailable.
     */
    get_price_to_bar_ratio(): number;
    get_right_offset(): number;
    get_timezone(): string;
    grid_lines_mode(): string;
    /**
     * Whether at least one display bar is visible. Use this to distinguish an empty
     * viewport from a legitimate Unix timestamp of zero.
     */
    has_visible_data(): boolean;
    /**
     * Hit-tests TradingView's 4 right-click context zones (`price-axis`, `time-axis`, `drawing`, `pane`)
     * inside `rust-charts` and returns a JS object with zone, price, timeSec, drawing metadata, and scale flags.
     */
    hit_test_context_menu(x_px: number, y_px: number, tolerance_logical: number): object;
    /**
     * Returns `""` on miss, `"<id>:body"` on body hit, or `"<id>:anchor:<index>"` on anchor hit.
     */
    hit_test_drawing(x_px: number, y_px: number, tolerance_logical: number): string;
    is_left_price_scale_visible(): boolean;
    /**
     * Returns `true` while a two-finger pinch gesture is actively zooming the time scale.
     */
    is_pinching(): boolean;
    is_price_to_bar_ratio_locked(): boolean;
    is_volume_visible(): boolean;
    kagi_atr(): number;
    kagi_reversal(): number;
    /**
     * The current last display candle in the same format as `display_candle_at_x`.
     */
    last_display_candle(): Float64Array;
    line_break_lines(): number;
    /**
     * Returns comma-separated IDs of all supported native Rust built-in technical indicators.
     */
    list_builtin_indicators(): string;
    /**
     * Loads additional TTF/OTF font bytes into `glyphon`'s font database.
     */
    load_font(bytes: Uint8Array | number[]): void;
    /**
     * Returns the active 3-state magnet mode: `0 = Normal`, `1 = WeakMagnet`, `2 = StrongMagnet`.
     */
    magnet_mode(): number;
    min_bar_spacing(): number;
    move_drawing_by_px(id: string, anchor_index: number, dx_px: number, dy_px: number): boolean;
    /**
     * Clears active drags, double-click holds, wheel gesture state, and pinches on window blur/hide.
     */
    on_blur(): boolean;
    /**
     * Tracks a touch/pointer cancel for two-finger pinch-to-zoom. Returns `true` if pinch state changed.
     */
    on_pinch_pointer_cancel(pointer_id: number): boolean;
    /**
     * Tracks a touch/pointer down for two-finger pinch-to-zoom. Returns `true` if pinch state changed.
     */
    on_pinch_pointer_down(pointer_id: number, x: number, y: number): boolean;
    /**
     * Tracks a touch/pointer move for two-finger pinch-to-zoom. Returns `true` if view changed.
     */
    on_pinch_pointer_move(pointer_id: number, x: number, y: number): boolean;
    /**
     * Tracks a touch/pointer up for two-finger pinch-to-zoom. Returns `true` if pinch state changed.
     */
    on_pinch_pointer_up(pointer_id: number): boolean;
    on_pointer_down(x: number, y: number, is_left: boolean): boolean;
    on_pointer_leave(): boolean;
    on_pointer_move(x: number, y: number): boolean;
    on_pointer_up(is_left: boolean): boolean;
    on_study_pan_move(x: number): boolean;
    on_study_pan_start(x: number): boolean;
    on_study_wheel(x: number, delta_x: number, delta_y: number): boolean;
    on_wheel(delta_x: number, delta_y: number): boolean;
    pnf_atr(): number;
    pnf_source(): string;
    point_figure_box_size(): number;
    point_figure_reversal(): number;
    price_source(): string;
    /**
     * Maps a price to a physical Y pixel coordinate inside `chart_rect`, or `NaN` if invalid.
     */
    price_to_y(price: number): number;
    redo_drawing(): boolean;
    /**
     * Removes a native Rust built-in technical indicator by ID.
     */
    remove_builtin_indicator(id: string): boolean;
    remove_comparison_series(id: string): boolean;
    remove_drawing(id: string): boolean;
    remove_study_pane(pane_id: string): boolean;
    remove_trading_line(id: string): boolean;
    /**
     * Renders one frame to the bound `<canvas>`.
     */
    render(): void;
    renko_atr_length(): number;
    renko_brick_size(): number;
    /**
     * Returns the active Renko price source (`"close"` or `"high_low"`).
     */
    renko_source(): string;
    replay_cutoff_time(): number;
    replay_step_backward(): boolean;
    replay_step_forward(): boolean;
    reset_main_pane_height(): void;
    reset_view(): void;
    /**
     * Resizes the chart viewport and GPU swapchain to physical pixel dimensions `(width, height)`.
     */
    resize(width: number, height: number, dpr: number): void;
    /**
     * Capture physical-pixel RGBA without borrowing the chart while readback maps.
     */
    screenshot_pixels(): Promise<any>;
    scroll_to_realtime(): void;
    scroll_to_time(time_sec: number): boolean;
    send_drawing_to_back(id: string): boolean;
    set_avg_close_line(visible: boolean, color_hex: string): void;
    /**
     * Sets indicator/overlay last-value badges rendered on the main right price axis in Rust.
     */
    set_axis_price_badges(values: Float64Array | number[], rgb_colors: Uint32Array | number[]): void;
    set_bar_spacing(spacing: number): boolean;
    /**
     * Replaces the entire historical candle series from parallel `Float64Array` columns.
     */
    set_bars(times_sec: Float64Array | number[], opens: Float64Array | number[], highs: Float64Array | number[], lows: Float64Array | number[], closes: Float64Array | number[], volumes: Float64Array | number[]): void;
    set_bars_preserving_view(times_sec: Float64Array | number[], opens: Float64Array | number[], highs: Float64Array | number[], lows: Float64Array | number[], closes: Float64Array | number[], volumes: Float64Array | number[]): void;
    /**
     * Sets Baseline's waterline position as a pane-height percentage (0..=100).
     */
    set_baseline_base_level_percentage(percentage: number): boolean;
    set_bid_ask_lines(visible: boolean, bid: number, ask: number, bid_hex: string, ask_hex: string): void;
    /**
     * Atomically replace ordinary candlestick colors (RGB) and visibility.
     */
    set_candle_style(colors: Uint32Array | number[], draw_body: boolean, draw_border: boolean, draw_wick: boolean): boolean;
    /**
     * Sets a supported TradingView series type; returns false for unsupported IDs.
     */
    set_chart_type(chart_type: number): boolean;
    /**
     * Applies custom RGB (`0xRRGGBB`) theme colors:
     * `[background, grid, border, text_muted, up_candle, down_candle, crosshair_line, crosshair_badge_bg]`
     * (with an optional 9th element for `crosshair_badge_text`).
     */
    set_custom_theme_colors(colors: Uint32Array | number[]): boolean;
    /**
     * Configures custom per-level Fib coefficients, colors (comma-separated `#RRGGBB`), and visibility flags (`1`/`0`).
     */
    set_drawing_fib_levels(id: string, coeffs: Float64Array | number[], colors_csv: string, visible_flags: Uint8Array | number[]): boolean;
    set_drawing_fill_color(id: string, fill_color_hex: string, fill_opacity: number): boolean;
    set_drawing_style_flags(id: string, extend_left: boolean, extend_right: boolean, reverse: boolean): boolean;
    /**
     * Updates the text annotation on an existing drawing (Note, Callout, Text, PriceLabel, Table, etc.).
     */
    set_drawing_text(id: string, text: string): boolean;
    /**
     * Installs a built-in exchange holiday calendar (`US`/`NYSE`/`NASDAQ`, `HKEX`, `CN`, `LSE`, `TSE`, `CME`, `CRYPTO`).
     */
    set_exchange_calendar(exchange_name: string): boolean;
    /**
     * Enables or disables TradingView-style pre-market / post-market background tinting.
     */
    set_extended_hours_shading(visible: boolean, pre_color_hex: string, post_color_hex: string): void;
    set_extra_price_range(min: number, max: number): boolean;
    /**
     * Sets TradingView `paneProperties.gridLinesMode` (`"both" | "vert" | "horz" | "none"`).
     */
    set_grid_lines_mode(mode: string): boolean;
    set_high_low_lines(visible: boolean, color_hex: string): void;
    set_interval_seconds(seconds: number): boolean;
    /**
     * Zero selects fixed Kagi reversal; positive values select Wilder ATR period.
     */
    set_kagi_atr(length: number): boolean;
    /**
     * Absolute close-sample Kagi reversal; defaults to 1.0.
     */
    set_kagi_reversal(reversal: number): boolean;
    set_left_price_scale_visible(visible: boolean): void;
    /**
     * Positive close-based line-break reversal window; defaults to 3.
     */
    set_line_break_lines(count: number): boolean;
    /**
     * Alias for `set_line_break_lines` for Wave 2 settings callers.
     */
    set_linebreak_lines(count: number): boolean;
    /**
     * Sets 3-state magnet snapping mode: `0 = Normal (Off)`, `1 = WeakMagnet`, `2 = StrongMagnet`.
     */
    set_magnet_mode(mode: number): boolean;
    /**
     * Reserve space below the main plot, leaving the time axis at the canvas bottom.
     */
    set_main_pane_height(height: number): boolean;
    set_min_bar_spacing(min_spacing: number): boolean;
    /**
     * Zero selects fixed P&F box size; positive values select Wilder ATR period.
     */
    set_pnf_atr(length: number): boolean;
    /**
     * Selects P&F price source: `"close"` (default) or `"high_low"` (aliases: `"hl"`, `"highlow"`).
     */
    set_pnf_source(source: string): boolean;
    /**
     * Fixed absolute box size and positive integer reversal. Defaults to 1 and 3.
     */
    set_point_figure_parameters(size: number, reversal: number): boolean;
    set_prev_close_line(visible: boolean, price: number, color_hex: string): void;
    set_price_auto_scale(enabled: boolean): void;
    set_price_inverted(inverted: boolean): void;
    set_price_range(min: number, max: number): boolean;
    set_price_scale_margins(top_pct: number, bottom_pct: number): boolean;
    set_price_scale_mode(mode: number): boolean;
    /**
     * Selects the active bar price source (`"open"`, `"high"`, `"low"`, `"close"`, `"hl2"`, `"hlc3"`, `"ohlc4"`, `"hlcc4"`).
     */
    set_price_source(source: string): boolean;
    /**
     * Sets an explicit Price-to-Bar ratio (`NaN` clears); positive finite values lock and apply immediately.
     */
    set_price_to_bar_ratio(ratio: number): boolean;
    /**
     * Locks or unlocks TradingView Price-to-Bar Ratio scaling on the main price axis.
     */
    set_price_to_bar_ratio_locked(locked: boolean): boolean;
    /**
     * Zero selects fixed mode; positive values select approximate Wilder ATR mode.
     */
    set_renko_atr_length(length: number): boolean;
    /**
     * Absolute close-sample Renko brick size; defaults to 1.0.
     */
    set_renko_brick_size(size: number): boolean;
    /**
     * Selects Renko price source: `"close"` (default) or `"high_low"` (aliases: `"hl"`, `"highlow"`, `"wick"`).
     */
    set_renko_source(source: string): boolean;
    /**
     * Native Bar Replay cutoff (`NaN` exits replay).
     */
    set_replay_cutoff(cutoff_sec: number): boolean;
    set_right_offset(offset: number): boolean;
    /**
     * Parses and installs a TradingView session specification (empty string clears).
     */
    set_session(spec: string): boolean;
    set_show_countdown(visible: boolean): void;
    set_show_price_line(visible: boolean): void;
    set_show_session_breaks(visible: boolean, color_hex: string): void;
    set_symbol_fractional_format(minmov: number, pricescale: number, minmove2: number): boolean;
    /**
     * Set resolved decimal metadata; invalid or unsupported input clears it.
     */
    set_symbol_price_format(minmov: number, pricescale: number, decimal: boolean): boolean;
    /**
     * Switches between TradingView dark (`is_dark = true`) and light (`is_dark = false`) themes.
     */
    set_theme(is_dark: boolean): void;
    /**
     * Set the IANA display timezone without changing source timestamps.
     */
    set_timezone(timezone: string): boolean;
    set_variable_tick_size(raw: string): boolean;
    set_visible_range(from_sec: number, to_sec: number): boolean;
    /**
     * Sets the bottom volume overlay height fraction in `(0.0, 1.0]` (default `0.2`).
     */
    set_volume_height_ratio(ratio: number): boolean;
    /**
     * Shows or hides the GPU bottom-overlay volume histogram.
     */
    set_volume_visible(visible: boolean): void;
    /**
     * Sets a multi-line chart watermark (`IWatermarkApi`).
     */
    set_watermark(visible: boolean, color_hex: string, primary_text: string, secondary_text: string): void;
    set_watermark_visible(visible: boolean): void;
    /**
     * Lists all 98 TradingView v29.4.0 drawing tool identifiers supported by `rust-charts`.
     */
    supported_drawing_tools(): string[];
    /**
     * Returns the curated list of supported IANA display timezones for major global financial hubs.
     */
    static supported_timezones(): string[];
    /**
     * Maps a Unix timestamp (seconds) to a physical X pixel coordinate inside `chart_rect`,
     * or `NaN` when the series is empty or `time_sec` is non-finite.
     */
    time_to_x(time_sec: number): number;
    /**
     * Toggles Magnet crosshair snapping and returns `true` when Magnet mode is active.
     */
    toggle_magnet(): boolean;
    trading_line_count(): number;
    undo_drawing(): boolean;
    /**
     * Updates the latest candle in-place when `time_sec == last.time` (using the fast 32-byte
     * partial GPU buffer path when within current price bounds) or appends a new bar when
     * `time_sec > last.time`.
     */
    update_bar(time_sec: number, open: number, high: number, low: number, close: number, volume: number): void;
    update_countdown_at(now_sec: number): string;
    upsert_comparison_series(id: string, symbol: string, times: Float64Array | number[], values: Float64Array | number[], color_hex: string, independent_scale: boolean): boolean;
    upsert_drawing(id: string, tool_id: string, times: Float64Array | number[], prices: Float64Array | number[], color_hex: string, line_width: number, line_style: number, text: string, locked: boolean, hidden: boolean): boolean;
    upsert_execution_marker(id: string, time_sec: number, price: number, is_buy: boolean, text: string, color_hex: string): boolean;
    upsert_study_plot(pane_id: string, title: string, overlay_main_pane: boolean, plot_id: string, times: Float64Array | number[], values: Float64Array | number[], color_hex: string, style_code: number): boolean;
    upsert_trading_line(id: string, is_position: boolean, price: number, text: string, quantity: string, color_hex: string, line_style: number, line_width: number): boolean;
    /**
     * Returns the Unix timestamp (seconds) of the leftmost currently visible bar, or `0.0` if none.
     */
    visible_from_time(): number;
    /**
     * Returns `[price_scale.min, price_scale.max]`.
     */
    visible_price_range(): Float64Array;
    /**
     * Returns the Unix timestamp (seconds) of the rightmost currently visible bar, or `0.0` if none.
     */
    visible_to_time(): number;
    /**
     * Maps a physical X pixel coordinate to a Unix timestamp in seconds (extrapolating past edges),
     * or `NaN` when the series is empty or `x_px` is non-finite.
     */
    x_to_time(x_px: number): number;
    /**
     * Maps a physical Y pixel coordinate inside `chart_rect` to a price, or `NaN` if invalid.
     */
    y_to_price(y_px: number): number;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_wasmchart_free: (a: number, b: number) => void;
    readonly wasmchart_add_builtin_indicator: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => number;
    readonly wasmchart_apply_override: (a: number, b: number, c: number, d: number, e: number) => number;
    readonly wasmchart_baseline_base_level_percentage: (a: number) => number;
    readonly wasmchart_bring_drawing_to_front: (a: number, b: number, c: number) => number;
    readonly wasmchart_build_context_menu_items: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number, n: number, o: number, p: number) => any;
    readonly wasmchart_can_redo_drawing: (a: number) => number;
    readonly wasmchart_can_undo_drawing: (a: number) => number;
    readonly wasmchart_chart_bounds: (a: number, b: number) => void;
    readonly wasmchart_chart_type: (a: number) => number;
    readonly wasmchart_clear_axis_price_badges: (a: number) => void;
    readonly wasmchart_clear_drawings: (a: number) => number;
    readonly wasmchart_clear_execution_markers: (a: number) => void;
    readonly wasmchart_clear_extra_price_range: (a: number) => void;
    readonly wasmchart_clear_watermark: (a: number) => void;
    readonly wasmchart_clone_drawing: (a: number, b: number, c: number, d: number, e: number) => number;
    readonly wasmchart_compute_sub_pane_legend_anchors: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number) => any;
    readonly wasmchart_context_menu_aria_label: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly wasmchart_create: (a: any, b: number, c: number, d: number) => any;
    readonly wasmchart_crosshair_payload: (a: number, b: number) => void;
    readonly wasmchart_cycle_magnet_mode: (a: number) => number;
    readonly wasmchart_display_candle_at_x: (a: number, b: number, c: number) => void;
    readonly wasmchart_drawing_count: (a: number) => number;
    readonly wasmchart_execute_context_action: (a: number, b: number, c: number, d: number, e: number) => number;
    readonly wasmchart_execution_marker_count: (a: number) => number;
    readonly wasmchart_exit_replay: (a: number) => number;
    readonly wasmchart_export_bars_csv: (a: number, b: number, c: number) => void;
    readonly wasmchart_export_drawings_json: (a: number, b: number) => void;
    readonly wasmchart_fit_content: (a: number) => number;
    readonly wasmchart_get_bar_spacing: (a: number) => number;
    readonly wasmchart_get_price_auto_scale: (a: number) => number;
    readonly wasmchart_get_price_inverted: (a: number) => number;
    readonly wasmchart_get_price_scale_mode: (a: number) => number;
    readonly wasmchart_get_price_to_bar_ratio: (a: number) => number;
    readonly wasmchart_get_right_offset: (a: number) => number;
    readonly wasmchart_get_timezone: (a: number, b: number) => void;
    readonly wasmchart_grid_lines_mode: (a: number, b: number) => void;
    readonly wasmchart_has_visible_data: (a: number) => number;
    readonly wasmchart_hit_test_context_menu: (a: number, b: number, c: number, d: number) => any;
    readonly wasmchart_hit_test_drawing: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly wasmchart_is_left_price_scale_visible: (a: number) => number;
    readonly wasmchart_is_pinching: (a: number) => number;
    readonly wasmchart_is_price_to_bar_ratio_locked: (a: number) => number;
    readonly wasmchart_is_volume_visible: (a: number) => number;
    readonly wasmchart_kagi_atr: (a: number) => number;
    readonly wasmchart_kagi_reversal: (a: number) => number;
    readonly wasmchart_last_display_candle: (a: number, b: number) => void;
    readonly wasmchart_line_break_lines: (a: number) => number;
    readonly wasmchart_list_builtin_indicators: (a: number, b: number) => void;
    readonly wasmchart_load_font: (a: number, b: number, c: number) => void;
    readonly wasmchart_magnet_mode: (a: number) => number;
    readonly wasmchart_min_bar_spacing: (a: number) => number;
    readonly wasmchart_move_drawing_by_px: (a: number, b: number, c: number, d: number, e: number, f: number) => number;
    readonly wasmchart_on_blur: (a: number) => number;
    readonly wasmchart_on_pinch_pointer_cancel: (a: number, b: number) => number;
    readonly wasmchart_on_pinch_pointer_down: (a: number, b: number, c: number, d: number) => number;
    readonly wasmchart_on_pinch_pointer_move: (a: number, b: number, c: number, d: number) => number;
    readonly wasmchart_on_pinch_pointer_up: (a: number, b: number) => number;
    readonly wasmchart_on_pointer_down: (a: number, b: number, c: number, d: number) => number;
    readonly wasmchart_on_pointer_leave: (a: number) => number;
    readonly wasmchart_on_pointer_move: (a: number, b: number, c: number) => number;
    readonly wasmchart_on_pointer_up: (a: number, b: number) => number;
    readonly wasmchart_on_study_pan_move: (a: number, b: number) => number;
    readonly wasmchart_on_study_pan_start: (a: number, b: number) => number;
    readonly wasmchart_on_study_wheel: (a: number, b: number, c: number, d: number) => number;
    readonly wasmchart_on_wheel: (a: number, b: number, c: number) => number;
    readonly wasmchart_pnf_atr: (a: number) => number;
    readonly wasmchart_pnf_source: (a: number, b: number) => void;
    readonly wasmchart_point_figure_box_size: (a: number) => number;
    readonly wasmchart_point_figure_reversal: (a: number) => number;
    readonly wasmchart_price_source: (a: number, b: number) => void;
    readonly wasmchart_price_to_y: (a: number, b: number) => number;
    readonly wasmchart_redo_drawing: (a: number) => number;
    readonly wasmchart_remove_builtin_indicator: (a: number, b: number, c: number) => number;
    readonly wasmchart_remove_comparison_series: (a: number, b: number, c: number) => number;
    readonly wasmchart_remove_drawing: (a: number, b: number, c: number) => number;
    readonly wasmchart_remove_study_pane: (a: number, b: number, c: number) => number;
    readonly wasmchart_remove_trading_line: (a: number, b: number, c: number) => number;
    readonly wasmchart_render: (a: number) => void;
    readonly wasmchart_renko_atr_length: (a: number) => number;
    readonly wasmchart_renko_brick_size: (a: number) => number;
    readonly wasmchart_renko_source: (a: number, b: number) => void;
    readonly wasmchart_replay_cutoff_time: (a: number) => number;
    readonly wasmchart_replay_step_backward: (a: number) => number;
    readonly wasmchart_replay_step_forward: (a: number) => number;
    readonly wasmchart_reset_main_pane_height: (a: number) => void;
    readonly wasmchart_reset_view: (a: number) => void;
    readonly wasmchart_resize: (a: number, b: number, c: number, d: number) => void;
    readonly wasmchart_screenshot_pixels: (a: number, b: number) => void;
    readonly wasmchart_scroll_to_realtime: (a: number) => void;
    readonly wasmchart_scroll_to_time: (a: number, b: number) => number;
    readonly wasmchart_send_drawing_to_back: (a: number, b: number, c: number) => number;
    readonly wasmchart_set_avg_close_line: (a: number, b: number, c: number, d: number) => void;
    readonly wasmchart_set_axis_price_badges: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly wasmchart_set_bar_spacing: (a: number, b: number) => number;
    readonly wasmchart_set_bars: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number, n: number) => void;
    readonly wasmchart_set_bars_preserving_view: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number, n: number) => void;
    readonly wasmchart_set_baseline_base_level_percentage: (a: number, b: number) => number;
    readonly wasmchart_set_bid_ask_lines: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => void;
    readonly wasmchart_set_candle_style: (a: number, b: number, c: number, d: number, e: number, f: number) => number;
    readonly wasmchart_set_chart_type: (a: number, b: number) => number;
    readonly wasmchart_set_custom_theme_colors: (a: number, b: number, c: number) => number;
    readonly wasmchart_set_drawing_fib_levels: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => number;
    readonly wasmchart_set_drawing_fill_color: (a: number, b: number, c: number, d: number, e: number, f: number) => number;
    readonly wasmchart_set_drawing_style_flags: (a: number, b: number, c: number, d: number, e: number, f: number) => number;
    readonly wasmchart_set_drawing_text: (a: number, b: number, c: number, d: number, e: number) => number;
    readonly wasmchart_set_exchange_calendar: (a: number, b: number, c: number) => number;
    readonly wasmchart_set_extended_hours_shading: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly wasmchart_set_extra_price_range: (a: number, b: number, c: number) => number;
    readonly wasmchart_set_grid_lines_mode: (a: number, b: number, c: number) => number;
    readonly wasmchart_set_high_low_lines: (a: number, b: number, c: number, d: number) => void;
    readonly wasmchart_set_interval_seconds: (a: number, b: number) => number;
    readonly wasmchart_set_kagi_atr: (a: number, b: number) => number;
    readonly wasmchart_set_kagi_reversal: (a: number, b: number) => number;
    readonly wasmchart_set_left_price_scale_visible: (a: number, b: number) => void;
    readonly wasmchart_set_line_break_lines: (a: number, b: number) => number;
    readonly wasmchart_set_linebreak_lines: (a: number, b: number) => number;
    readonly wasmchart_set_magnet_mode: (a: number, b: number) => number;
    readonly wasmchart_set_main_pane_height: (a: number, b: number) => number;
    readonly wasmchart_set_min_bar_spacing: (a: number, b: number) => number;
    readonly wasmchart_set_pnf_atr: (a: number, b: number) => number;
    readonly wasmchart_set_pnf_source: (a: number, b: number, c: number) => number;
    readonly wasmchart_set_point_figure_parameters: (a: number, b: number, c: number) => number;
    readonly wasmchart_set_prev_close_line: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly wasmchart_set_price_auto_scale: (a: number, b: number) => void;
    readonly wasmchart_set_price_inverted: (a: number, b: number) => void;
    readonly wasmchart_set_price_range: (a: number, b: number, c: number) => number;
    readonly wasmchart_set_price_scale_margins: (a: number, b: number, c: number) => number;
    readonly wasmchart_set_price_scale_mode: (a: number, b: number) => number;
    readonly wasmchart_set_price_source: (a: number, b: number, c: number) => number;
    readonly wasmchart_set_price_to_bar_ratio: (a: number, b: number) => number;
    readonly wasmchart_set_price_to_bar_ratio_locked: (a: number, b: number) => number;
    readonly wasmchart_set_renko_atr_length: (a: number, b: number) => number;
    readonly wasmchart_set_renko_brick_size: (a: number, b: number) => number;
    readonly wasmchart_set_renko_source: (a: number, b: number, c: number) => number;
    readonly wasmchart_set_replay_cutoff: (a: number, b: number) => number;
    readonly wasmchart_set_right_offset: (a: number, b: number) => number;
    readonly wasmchart_set_session: (a: number, b: number, c: number) => number;
    readonly wasmchart_set_show_countdown: (a: number, b: number) => void;
    readonly wasmchart_set_show_price_line: (a: number, b: number) => void;
    readonly wasmchart_set_show_session_breaks: (a: number, b: number, c: number, d: number) => void;
    readonly wasmchart_set_symbol_fractional_format: (a: number, b: number, c: number, d: number) => number;
    readonly wasmchart_set_symbol_price_format: (a: number, b: number, c: number, d: number) => number;
    readonly wasmchart_set_theme: (a: number, b: number) => void;
    readonly wasmchart_set_timezone: (a: number, b: number, c: number) => number;
    readonly wasmchart_set_variable_tick_size: (a: number, b: number, c: number) => number;
    readonly wasmchart_set_visible_range: (a: number, b: number, c: number) => number;
    readonly wasmchart_set_volume_height_ratio: (a: number, b: number) => number;
    readonly wasmchart_set_volume_visible: (a: number, b: number) => void;
    readonly wasmchart_set_watermark: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => void;
    readonly wasmchart_set_watermark_visible: (a: number, b: number) => void;
    readonly wasmchart_supported_drawing_tools: (a: number, b: number) => void;
    readonly wasmchart_supported_timezones: (a: number) => void;
    readonly wasmchart_time_to_x: (a: number, b: number) => number;
    readonly wasmchart_toggle_magnet: (a: number) => number;
    readonly wasmchart_trading_line_count: (a: number) => number;
    readonly wasmchart_undo_drawing: (a: number) => number;
    readonly wasmchart_update_bar: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => void;
    readonly wasmchart_update_countdown_at: (a: number, b: number, c: number) => void;
    readonly wasmchart_upsert_comparison_series: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number) => number;
    readonly wasmchart_upsert_drawing: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number, n: number, o: number, p: number, q: number) => number;
    readonly wasmchart_upsert_execution_marker: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number) => number;
    readonly wasmchart_upsert_study_plot: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number, n: number, o: number) => number;
    readonly wasmchart_upsert_trading_line: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number) => number;
    readonly wasmchart_visible_from_time: (a: number) => number;
    readonly wasmchart_visible_price_range: (a: number, b: number) => void;
    readonly wasmchart_visible_to_time: (a: number) => number;
    readonly wasmchart_x_to_time: (a: number, b: number) => number;
    readonly wasmchart_y_to_price: (a: number, b: number) => number;
    readonly __wasm_bindgen_func_elem_11207: (a: number, b: number, c: number, d: any) => void;
    readonly __wasm_bindgen_func_elem_11215: (a: number, b: number, c: any, d: any) => void;
    readonly __wasm_bindgen_func_elem_4480: (a: number, b: number, c: any) => void;
    readonly __wasm_bindgen_func_elem_1315: (a: number, b: number) => void;
    readonly __wbindgen_export: (a: number, b: number) => number;
    readonly __wbindgen_export2: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_export3: (a: number, b: number, c: number) => void;
    readonly __wbindgen_export4: (a: number) => void;
    readonly __wbindgen_export5: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_export6: (a: number, b: number) => void;
    readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
    readonly __wbindgen_export7: (a: number, b: number) => void;
    readonly __wbindgen_export8: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
