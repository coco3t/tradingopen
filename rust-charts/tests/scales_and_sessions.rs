use chrono::{TimeZone, Utc};
use chrono_tz::Tz;
use rust_charts::core::multi_axis::{
    AxisSide, MultiPriceScaleManager, DEFAULT_LEFT_AXIS_ID, DEFAULT_RIGHT_AXIS_ID,
    MAX_PRICE_SCALES_PER_PANE,
};
use rust_charts::core::price_scale::{LogFormula, PriceScale, PriceScaleMode, RelativeScaleMode};
use rust_charts::core::session::{InactivityGapMap, SessionError, TradingSession};
use rust_charts::core::time_scale::{LogicalRange, TimeScale};
use rust_charts::core::Viewport;
use rust_charts::data::Candle;

fn candle(time: i64, low: f64, high: f64, close: f64) -> Candle {
    Candle {
        time,
        open: low,
        high,
        low,
        close,
        volume: 10.0,
    }
}

fn utc_ts(y: i32, m: u32, d: u32, h: u32, min: u32) -> i64 {
    Utc.with_ymd_and_hms(y, m, d, h, min, 0).unwrap().timestamp()
}

fn ny_ts(y: i32, m: u32, d: u32, h: u32, min: u32) -> i64 {
    Tz::America__New_York
        .with_ymd_and_hms(y, m, d, h, min, 0)
        .single()
        .unwrap()
        .timestamp()
}

// ============================================================================
// AXIS01: Price Scale Modes (Linear, TV Logical Log, Percentage, IndexedTo100,
//         Inverted, Extreme Float Overflow Guards)
// ============================================================================

#[test]
fn axis01_tv_logical_log_formula_handles_zero_negative_and_extremes() {
    let default = LogFormula::DEFAULT;
    assert_eq!(default.logical_offset, 4.0);
    assert_eq!(default.coord_offset, 1e-4);

    // Exact TV module 49256 formula:
    // to_log(0) = 0, to_log(1) = log10(1.0001) + 4, to_log(-1) = -to_log(1)
    assert_eq!(default.to_log(0.0), 0.0);
    assert_eq!(default.from_log(0.0), 0.0);
    assert_eq!(default.to_log(1e-30), 0.0);
    assert_eq!(default.from_log(1e-20), 0.0);

    let pos = default.to_log(100.0);
    let neg = default.to_log(-100.0);
    assert!((pos + neg).abs() < 1e-12);
    assert!((default.from_log(pos) - 100.0).abs() < 1e-9);
    assert!((default.from_log(neg) + 100.0).abs() < 1e-9);

    // Strict monotonicity across negative -> zero -> positive
    let samples = [-10_000.0, -100.0, -1.0, -0.001, 0.0, 0.001, 1.0, 100.0, 10_000.0];
    let logs: Vec<f64> = samples.iter().map(|&p| default.to_log(p)).collect();
    for w in logs.windows(2) {
        assert!(w[1] > w[0], "non-monotonic log transform: {} <= {}", w[1], w[0]);
    }
    for &p in &samples {
        let round = default.from_log(default.to_log(p));
        let tol = p.abs() * 1e-10 + 1e-10;
        assert!((round - p).abs() <= tol, "p={p}, round={round}");
    }

    // Extreme float overflow clamping at 10^305 (no Inf/NaN)
    let huge = default.to_log(f64::MAX);
    assert!(huge.is_finite());
    assert!(default.from_log(huge).is_finite());
    let huge_neg = default.to_log(-f64::MAX);
    assert!(huge_neg.is_finite());
    assert!((huge + huge_neg).abs() < 1e-12);

    // logFormulaForBase parity (base = 100 -> default; base = 1e6 -> offset 6, coord 1e-6)
    assert_eq!(LogFormula::for_base(None), LogFormula::DEFAULT);
    assert_eq!(LogFormula::for_base(Some(100.0)), LogFormula::DEFAULT);
    let micro_base = LogFormula::for_base(Some(1_000_000.0));
    assert!((micro_base.logical_offset - 6.0).abs() < 1e-12);
    assert!((micro_base.coord_offset - 1e-6).abs() < 1e-18);
}

#[test]
fn axis01_price_scale_non_positive_log_mode_roundtrip_and_autofit() {
    let mut ps = PriceScale::new();
    ps.set_allow_non_positive_log(true);
    ps.mode = PriceScaleMode::Logarithmic;
    assert!(ps.is_log());
    assert_eq!(ps.tv_mode_id(), 1);

    // Accepts <= 0 ranges when TV logical log is enabled
    assert!(ps.set_range(-50.0, 100.0));
    for inverted in [false, true] {
        ps.inverted = inverted;
        for &p in &[-50.0, -5.0, 0.0, 0.5, 10.0, 100.0] {
            let y = ps.price_to_y(p, 500.0);
            assert!(y.is_finite(), "price={p} y={y}");
            let recovered = ps.y_to_price(y, 500.0);
            let tol = p.abs() * 1e-8 + 1e-8;
            assert!((recovered - p).abs() <= tol, "p={p}, recovered={recovered}");
        }
    }

    // Auto-fits negative and zero candles cleanly
    let bars = [candle(0, -25.0, -5.0, -10.0), candle(60, 0.0, 40.0, 20.0)];
    ps.auto_fit_candles(&bars);
    assert!(ps.min < -25.0 && ps.max > 40.0);

    // Zoom across zero works and disables auto_scale
    assert!(ps.zoom_range(-10.0, 10.0, 2.0));
    assert!(!ps.auto_scale);
    assert!(ps.min < -10.0 && ps.max > 10.0);

    // Tick computation works across negative->positive logical log range
    let mut ticks = Vec::new();
    let step = ps.compute_ticks_with_spacing(600.0, 30.0, &mut ticks);
    assert!(step > 0.0);
    assert!(!ticks.is_empty());
}

#[test]
fn axis01_percentage_indexed100_inverted_and_overflow_guards() {
    let mut ps = PriceScale::new();
    assert!(ps.set_relative_base(200.0));

    // Percentage: (p - base) / base * 100
    assert!(ps.set_tv_mode_id(2));
    assert!(ps.is_percentage());
    assert_eq!(ps.relative_mode, Some(RelativeScaleMode::Percentage));
    assert!((ps.display_value(200.0) - 0.0).abs() < 1e-12);
    assert!((ps.display_value(250.0) - 25.0).abs() < 1e-12);
    assert!((ps.display_value(150.0) + 25.0).abs() < 1e-12);
    assert!((ps.price_from_display_value(25.0) - 250.0).abs() < 1e-12);

    // IndexedTo100: p / base * 100
    assert!(ps.set_tv_mode_id(3));
    assert!(ps.is_indexed_to_100());
    assert_eq!(ps.relative_mode, Some(RelativeScaleMode::IndexedTo100));
    assert!((ps.display_value(200.0) - 100.0).abs() < 1e-12);
    assert!((ps.display_value(250.0) - 125.0).abs() < 1e-12);
    assert!((ps.display_value(100.0) - 50.0).abs() < 1e-12);
    assert!((ps.price_from_display_value(125.0) - 250.0).abs() < 1e-12);

    // Inverted roundtrip in IndexedTo100
    ps.set_range(100.0, 300.0);
    ps.inverted = true;
    assert!((ps.price_to_y(100.0, 400.0) - 0.0).abs() < 1e-9);
    assert!((ps.price_to_y(300.0, 400.0) - 400.0).abs() < 1e-9);
    let y = ps.price_to_y(225.0, 400.0);
    assert!((ps.y_to_price(y, 400.0) - 225.0).abs() < 1e-9);

    // Extreme float overflow guard in Percentage mode with huge base/price
    let mut big = PriceScale::new();
    big.set_relative_base(f64::MAX * 0.5);
    big.relative_mode = Some(RelativeScaleMode::Percentage);
    let val = big.display_value(-f64::MAX * 0.5);
    assert!(val.is_finite());
    assert!((val + 200.0).abs() < 1e-9);
}

// ============================================================================
// AXIS02: Price-to-Bar Ratio Lock (TradingView module 59769 + IChartWidgetApi)
// ============================================================================

#[test]
fn axis02_price_to_bar_ratio_lock_matches_tv_formula() {
    let mut ps = PriceScale::new();
    assert!(ps.set_range(100.0, 200.0)); // span = 100
    let pane_h = 500.0; // px_per_price = 5.0
    let bar_spacing = 10.0;

    // ratio = bar_spacing / (pane_h / span) = 10 / 5 = 2.0 price units per bar
    let ratio = ps.compute_price_to_bar_ratio(bar_spacing, pane_h).unwrap();
    assert!((ratio - 2.0).abs() < 1e-12);

    // Lock captures current ratio and disables auto_scale
    ps.auto_scale = true;
    assert!(ps.set_price_to_bar_ratio_locked(true, bar_spacing, pane_h));
    assert!(ps.is_price_to_bar_ratio_locked());
    assert!(!ps.auto_scale);
    assert!((ps.get_price_to_bar_ratio().unwrap() - 2.0).abs() < 1e-12);

    // Zooming time axis in (bar_spacing 10 -> 20) shrinks price span symmetrically (100 -> 50)
    // new_span = 500 / (20 / 2) = 50 -> [125, 175]
    assert!(ps.apply_ratio_lock(20.0, pane_h));
    assert!((ps.min - 125.0).abs() < 1e-12);
    assert!((ps.max - 175.0).abs() < 1e-12);
    let check_ratio = ps.compute_price_to_bar_ratio(20.0, pane_h).unwrap();
    assert!((check_ratio - 2.0).abs() < 1e-12);

    // Resizing pane height (500 -> 1000) doubles price span (50 -> 100) around midpoint 150 -> [100, 200]
    assert!(ps.apply_ratio_lock(20.0, 1000.0));
    assert!((ps.min - 100.0).abs() < 1e-12);
    assert!((ps.max - 200.0).abs() < 1e-12);

    // Inverse bar_spacing_for_ratio_lock recovers exact 20.0
    let derived_bs = ps.bar_spacing_for_ratio_lock(1000.0).unwrap();
    assert!((derived_bs - 20.0).abs() < 1e-12);

    // Explicit set_price_to_bar_ratio rejects invalid values
    assert!(!ps.set_price_to_bar_ratio(Some(0.0)));
    assert!(!ps.set_price_to_bar_ratio(Some(-1.5)));
    assert!(!ps.set_price_to_bar_ratio(Some(f64::NAN)));
    assert!(ps.set_price_to_bar_ratio(Some(4.0)));
    assert!(ps.apply_ratio_lock(20.0, 1000.0));
    // new_span = 1000 / (20 / 4) = 200 -> [50, 250]
    assert!((ps.min - 50.0).abs() < 1e-12);
    assert!((ps.max - 250.0).abs() < 1e-12);

    // Switching to Log mode unlocks and rejects ratio locking (matching TV)
    assert!(ps.set_tv_mode_id(1));
    assert!(!ps.is_price_to_bar_ratio_locked());
    assert!(!ps.set_price_to_bar_ratio_locked(true, 10.0, 500.0));
    assert_eq!(ps.compute_price_to_bar_ratio(10.0, 500.0), None);
}

// ============================================================================
// AXIS03: Multi-Price-Scale Manager (Left + Right Axes, Binding, Auto-Hide, Layout)
// ============================================================================

#[test]
fn axis03_multi_price_scale_binding_autohide_and_layout() {
    let mut mgr = MultiPriceScaleManager::new();
    assert_eq!(mgr.slots().len(), 1);
    assert!(mgr.axis(DEFAULT_RIGHT_AXIS_ID).unwrap().visible);

    // Add a left axis -> hidden until a series binds to it (auto_hide_when_empty = true)
    assert!(mgr.add_axis(DEFAULT_LEFT_AXIS_ID, AxisSide::Left));
    assert!(!mgr.axis(DEFAULT_LEFT_AXIS_ID).unwrap().visible);
    assert_eq!(mgr.total_width_media(AxisSide::Left), 0.0);

    // Bind main series to right, indicator to left -> left becomes visible
    assert!(mgr.bind_series("main", DEFAULT_RIGHT_AXIS_ID));
    assert!(mgr.bind_series("volume_osc", DEFAULT_LEFT_AXIS_ID));
    assert!(mgr.axis(DEFAULT_LEFT_AXIS_ID).unwrap().visible);
    assert_eq!(mgr.bound_series_count(DEFAULT_LEFT_AXIS_ID), 1);
    assert_eq!(mgr.axis_id_for_series("volume_osc"), Some(DEFAULT_LEFT_AXIS_ID));

    // Per-axis TV optimal width calculation (ceil(max(w, 34) + 17) rounded up to even)
    assert!(mgr.set_axis_optimal_width_media(DEFAULT_LEFT_AXIS_ID, 30.0));
    assert_eq!(mgr.axis(DEFAULT_LEFT_AXIS_ID).unwrap().width_media, 52.0);
    assert!(mgr.set_axis_optimal_width_media(DEFAULT_RIGHT_AXIS_ID, 68.2));
    assert_eq!(mgr.axis(DEFAULT_RIGHT_AXIS_ID).unwrap().width_media, 86.0);

    // Compute layout at 1.5x DPR -> non-overlapping, integer-snapped, fills full width
    let layout = mgr.compute_layout(1500.0, 0.0, 900.0, 1.5);
    assert_eq!(layout.left_axes.len(), 1);
    assert_eq!(layout.right_axes.len(), 1);
    assert_eq!(layout.left_axes[0].rect.x, 0.0);
    assert_eq!(layout.left_axes[0].rect.width, (52.0_f32 * 1.5).round());
    assert_eq!(layout.chart_rect.x, layout.left_axes[0].rect.right());
    assert_eq!(layout.right_axes[0].rect.x, layout.chart_rect.right());
    assert_eq!(layout.right_axes[0].rect.width, (86.0_f32 * 1.5).round());
    assert_eq!(layout.right_axes[0].rect.right(), 1500.0);

    // Rebinding series off left onto right auto-hides left axis
    assert!(mgr.bind_series("volume_osc", DEFAULT_RIGHT_AXIS_ID));
    assert!(!mgr.axis(DEFAULT_LEFT_AXIS_ID).unwrap().visible);
    assert_eq!(mgr.total_width_media(AxisSide::Left), 0.0);
    let layout2 = mgr.compute_layout(1500.0, 0.0, 900.0, 1.0);
    assert!(layout2.left_axes.is_empty());
    assert_eq!(layout2.chart_rect.x, 0.0);

    // Hysteresis prevents shrink oscillation while allowing immediate growth
    assert!(!mgr.update_axis_width_media(DEFAULT_RIGHT_AXIS_ID, 60.0, true)); // 86 -> 78 is < 12px hysteresis
    assert!(mgr.update_axis_width_media(DEFAULT_RIGHT_AXIS_ID, 30.0, true)); // 86 -> 52 is >= 12px
    assert_eq!(mgr.axis(DEFAULT_RIGHT_AXIS_ID).unwrap().width_media, 52.0);
    assert!(mgr.update_axis_width_media(DEFAULT_RIGHT_AXIS_ID, 70.0, false)); // immediate grow even when !allow_shrink
    assert_eq!(
        mgr.axis(DEFAULT_RIGHT_AXIS_ID).unwrap().width_media,
        Viewport::optimal_price_axis_width_media(70.0)
    );

    // Pane cap enforcement (MAX_PRICE_SCALES_PER_PANE = 8)
    for i in 0..10 {
        let added = mgr.add_axis(format!("extra-{i}"), AxisSide::Right);
        if mgr.slots().len() < MAX_PRICE_SCALES_PER_PANE {
            assert!(added);
        }
    }
    assert_eq!(mgr.slots().len(), MAX_PRICE_SCALES_PER_PANE);
    assert!(!mgr.add_axis("overflow", AxisSide::Left));
}

// ============================================================================
// AXIS07 / AXIS08: TimeScale Strict vs Prefetch Range, Percentage Right Offset,
//                  Single-Bar & Future Coordinate Mapping
// ============================================================================

#[test]
fn axis07_strict_logical_range_vs_padded_render_prefetch() {
    let mut ts = TimeScale::new();
    ts.bar_spacing = 10.0;
    ts.right_offset = 5.0;
    let total = 100;
    let pane_w = 200.0; // 20 bars wide

    let logical = ts.strict_visible_logical_range(total, pane_w).unwrap();
    // At x = pane_w: index = 99 + 5 + 0.5 = 104.5
    // At x = 0:      index = 104.5 - 20.0 = 84.5
    assert_eq!(logical, LogicalRange::new(84.5, 104.5));
    assert!((logical.length() - 20.0).abs() < 1e-12);
    assert_eq!(logical.strict_bar_bounds(), Some((85, 104)));

    // Strict in-bounds data range: bar centers inside [0, 200] -> 85..100
    let strict = ts.visible_strict_data_range(total, pane_w);
    assert_eq!(strict, 85..100);

    // Padded render prefetch range adds pad_bars on left (and right if available)
    let pad1 = ts.render_prefetch_range(total, pane_w, 1);
    let pad3 = ts.render_prefetch_range(total, pane_w, 3);
    assert!(pad1.start < strict.start);
    assert!(pad3.start < pad1.start);
    assert_eq!(pad1.end, total);

    // Scrolled into middle so both sides have padding room
    ts.right_offset = -30.0;
    let strict_mid = ts.visible_strict_data_range(total, pane_w);
    let pad2_mid = ts.render_prefetch_range(total, pane_w, 2);
    assert!(pad2_mid.start < strict_mid.start);
    assert!(pad2_mid.end > strict_mid.end);
}

#[test]
fn axis08_percentage_right_offset_and_single_bar_future_mapping() {
    let mut ts = TimeScale::new();
    assert_eq!(ts.default_right_offset, 10.0);
    assert_eq!(ts.default_right_offset_percentage, 5.0);
    assert!(!ts.use_percentage_right_offset);

    let pane_w = 1000.0;
    ts.bar_spacing = 10.0;

    // Setting percentage clamps to [0, 99] and enables percentage mode
    assert!(ts.set_default_right_offset_percentage(120.0));
    assert_eq!(ts.default_right_offset_percentage, 99.0);
    assert!(ts.use_percentage_right_offset);

    assert!(ts.set_default_right_offset_percentage(20.0));
    assert_eq!(ts.default_right_offset_percentage, 20.0);
    // 20% of 1000px / 10px per bar = 20.0 bars
    assert!((ts.target_default_right_offset(pane_w) - 20.0).abs() < 1e-12);
    assert!((ts.bar_index_length_to_percents(20.0, pane_w) - 20.0).abs() < 1e-12);

    ts.reset_with_width(pane_w);
    assert_eq!(ts.bar_spacing, TimeScale::DEFAULT_BAR_SPACING);
    // 20% of 1000 / 6.0 = 33.3333...
    assert!((ts.right_offset - (200.0 / 6.0)).abs() < 1e-12);

    // Switching back to fixed default_right_offset disables percentage mode
    assert!(ts.set_default_right_offset(12.0));
    assert!(!ts.use_percentage_right_offset);
    assert_eq!(ts.target_default_right_offset(pane_w), 12.0);

    // Single-bar series with future & past coordinate roundtrips
    ts.bar_spacing = 10.0;
    ts.right_offset = 10.0;
    let t0 = 1_700_000_000_i64;
    let single = [t0];
    let iv = Some(300_i64); // 5m bars

    let x0 = ts.time_to_x(t0, &single, iv, pane_w).unwrap();
    assert!((x0 - ts.base_x(pane_w)).abs() < 1e-9);
    assert_eq!(ts.x_to_time(x0, &single, iv, pane_w), Some(t0));

    // 4 bars into the future (+1200s -> x0 + 40px)
    let future_t = t0 + 4 * 300;
    let x_future = ts.time_to_x(future_t, &single, iv, pane_w).unwrap();
    assert!((x_future - (x0 + 40.0)).abs() < 1e-9);
    assert_eq!(ts.x_to_time(x_future, &single, iv, pane_w), Some(future_t));

    // 3 bars into the past (-900s -> x0 - 30px)
    let past_t = t0 - 3 * 300;
    let x_past = ts.time_to_x(past_t, &single, iv, pane_w).unwrap();
    assert!((x_past - (x0 - 30.0)).abs() < 1e-9);
    assert_eq!(ts.x_to_time(x_past, &single, iv, pane_w), Some(past_t));

    // Single bar without interval still resolves bar 0, returns None for future extrapolation
    assert_eq!(ts.x_to_time(x0, &single, None, pane_w), Some(t0));
    assert_eq!(ts.x_to_time(x0 + 40.0, &single, None, pane_w), None);
}

// ============================================================================
// AXIS09 / AXIS10: Trading Sessions, Holidays, Corrections, Inactivity Gaps
// ============================================================================

#[test]
fn axis09_session_parsing_regular_multisegment_cross_midnight_and_holidays() {
    // 1. 24x7
    let s24 = TradingSession::parse("24x7").unwrap();
    assert!(s24.is_24x7());
    assert_eq!(s24.segments().len(), 7);
    let sun_noon = utc_ts(2025, 1, 5, 12, 0);
    assert!(s24.is_in_session(sun_noon));
    assert_eq!(s24.bar_session_end(sun_noon), Some(utc_ts(2025, 1, 6, 0, 0)));

    // 2. US Equities regular hours 0930-1600:23456 in America/New_York with holiday
    let nyse = TradingSession::parse_full(
        "0930-1600:23456",
        "America/New_York",
        "20250704",
        "0930-1300:20250703",
    )
    .unwrap();
    assert!(nyse.is_holiday_date(2025, 7, 4));
    assert!(!nyse.is_holiday_date(2025, 7, 3));

    // Wednesday 2025-07-02 10:00 EDT -> in session, ends 16:00 EDT
    assert!(nyse.is_in_session(ny_ts(2025, 7, 2, 10, 0)));
    assert!(!nyse.is_in_session(ny_ts(2025, 7, 2, 9, 29)));
    assert!(!nyse.is_in_session(ny_ts(2025, 7, 2, 16, 0))); // exclusive end
    assert_eq!(
        nyse.bar_session_end(ny_ts(2025, 7, 2, 10, 0)),
        Some(ny_ts(2025, 7, 2, 16, 0))
    );

    // Early close correction on 2025-07-03 (0930-1300)
    assert!(nyse.is_in_session(ny_ts(2025, 7, 3, 12, 59)));
    assert!(!nyse.is_in_session(ny_ts(2025, 7, 3, 13, 0)));
    assert_eq!(
        nyse.bar_session_end(ny_ts(2025, 7, 3, 10, 0)),
        Some(ny_ts(2025, 7, 3, 13, 0))
    );

    // Holiday 2025-07-04 closed all day
    assert!(!nyse.is_in_session(ny_ts(2025, 7, 4, 11, 0)));
    assert_eq!(nyse.bar_session_end(ny_ts(2025, 7, 4, 11, 0)), None);

    // Weekend closed
    assert!(!nyse.is_in_session(ny_ts(2025, 7, 5, 11, 0)));

    // 3. Cross-midnight CME Globex: "1800-1700" (default Mon-Fri trading days)
    let globex = TradingSession::parse("1800-1700").unwrap();
    // Sunday 2025-01-05 18:30 belongs to Monday 2025-01-06 trading day -> ends Mon 17:00
    assert!(globex.is_in_session(utc_ts(2025, 1, 5, 18, 30)));
    assert!(!globex.is_in_session(utc_ts(2025, 1, 5, 17, 30)));
    assert_eq!(
        globex.bar_session_end(utc_ts(2025, 1, 5, 18, 30)),
        Some(utc_ts(2025, 1, 6, 17, 0))
    );
    // Monday 17:30 is the daily 1-hour maintenance break (outside session)
    assert!(!globex.is_in_session(utc_ts(2025, 1, 6, 17, 30)));
    // Monday 18:00 opens Tuesday's trading day
    assert!(globex.is_in_session(utc_ts(2025, 1, 6, 18, 0)));

    // 4. Multi-segment Asian equity session: "0900-1130,1300-1500"
    let tse = TradingSession::parse("0900-1130,1300-1500").unwrap();
    // Monday 2025-01-06
    assert!(tse.is_in_session(utc_ts(2025, 1, 6, 9, 30)));
    assert_eq!(
        tse.bar_session_end(utc_ts(2025, 1, 6, 9, 30)),
        Some(utc_ts(2025, 1, 6, 11, 30))
    );
    assert!(!tse.is_in_session(utc_ts(2025, 1, 6, 12, 0))); // lunch break
    assert!(tse.is_in_session(utc_ts(2025, 1, 6, 13, 0)));
    assert_eq!(
        tse.bar_session_end(utc_ts(2025, 1, 6, 13, 0)),
        Some(utc_ts(2025, 1, 6, 15, 0))
    );

    // 5. Validation errors
    assert_eq!(TradingSession::parse(""), Err(SessionError::EmptySpec));
    assert!(matches!(
        TradingSession::parse("0960-1600"),
        Err(SessionError::InvalidTime(_))
    ));
    assert!(matches!(
        TradingSession::parse("0930-1600:8"),
        Err(SessionError::InvalidDayOfWeek(_))
    ));
    assert!(matches!(
        TradingSession::parse_full("0930-1600", "Etc/UTC", "20250230", ""),
        Err(SessionError::InvalidDate(_))
    ));
}

#[test]
fn axis10_intraday_inactivity_gap_map_inserts_in_session_gaps_only() {
    // Multi-segment session with lunch break 11:30..13:00 (UTC), Mon-Fri
    let session = TradingSession::parse("0900-1130,1300-1500").unwrap();
    let interval = 300_i64; // 5-minute bars

    // Monday 2025-01-06:
    // Bar 0: 09:00
    // Bar 1: 09:05 (adjacent -> 0 gap)
    // Bar 2: 09:20 (missing 09:10, 09:15 -> 2 in-session gap slots!)
    // Bar 3: 11:25 (skipping 09:25..11:20 -> 24 missing 5m slots)
    // Bar 4: 13:00 (across lunch break 11:30..13:00 -> 0 in-session gap slots!)
    // Bar 5: 13:10 (missing 13:05 -> 1 in-session gap slot)
    let timestamps = [
        utc_ts(2025, 1, 6, 9, 0),
        utc_ts(2025, 1, 6, 9, 5),
        utc_ts(2025, 1, 6, 9, 20),
        utc_ts(2025, 1, 6, 11, 25),
        utc_ts(2025, 1, 6, 13, 0),
        utc_ts(2025, 1, 6, 13, 10),
    ];

    let map = InactivityGapMap::build(&timestamps, interval, &session);
    assert_eq!(map.bar_count(), 6);
    assert_eq!(map.bar_to_logical(0), Some(0));
    assert_eq!(map.bar_to_logical(1), Some(1));
    // 2 gap slots at slots 2, 3 -> bar 2 lands at slot 4
    assert_eq!(map.bar_to_logical(2), Some(4));
    assert!(map.is_gap_slot(2));
    assert!(map.is_gap_slot(3));
    assert_eq!(map.logical_to_bar(2), None);
    assert_eq!(map.logical_to_bar(4), Some(2));
    assert_eq!(map.slot_time(2, &timestamps, &session), Some(utc_ts(2025, 1, 6, 9, 10)));
    assert_eq!(map.slot_time(3, &timestamps, &session), Some(utc_ts(2025, 1, 6, 9, 15)));

    // 24 missing bars between 09:20 and 11:25 -> bar 3 at slot 4 + 1 + 24 = 29
    assert_eq!(map.bar_to_logical(3), Some(29));
    // Lunch break 11:30..13:00 collapses cleanly: bar 4 is immediately adjacent at slot 30!
    assert_eq!(map.bar_to_logical(4), Some(30));
    // Missing 13:05 -> 1 gap slot at 31, bar 5 at slot 32
    assert!(map.is_gap_slot(31));
    assert_eq!(map.bar_to_logical(5), Some(32));
    assert_eq!(map.total_slots(), 33);
    assert_eq!(map.gap_count(), 27);
    assert_eq!(map.nearest_bar_left(31), Some(4));
    assert_eq!(map.nearest_bar_right(31), Some(5));

    // Overnight + weekend break also collapses with 0 inactivity gap slots
    let fri_close_to_mon_open = [
        utc_ts(2025, 1, 3, 14, 55), // Friday last 5m bar
        utc_ts(2025, 1, 6, 9, 0),   // Monday first 5m bar
    ];
    let weekend_map = InactivityGapMap::build(&fri_close_to_mon_open, interval, &session);
    assert_eq!(weekend_map.gap_count(), 0);
    assert_eq!(weekend_map.total_slots(), 2);

    // Daily interval (>= 86400s) stays dense
    let daily = InactivityGapMap::build(&[utc_ts(2025, 1, 1, 0, 0), utc_ts(2025, 1, 10, 0, 0)], 86_400, &session);
    assert_eq!(daily.gap_count(), 0);
    assert_eq!(daily.total_slots(), 2);
}

#[test]
fn axis09_pipe_override_first_day_and_dst_transition() {
    // Pipe override: Mon-Thu 0930-1600, Fri (6) 0930-1300, first day of week = Sunday (1)
    let session = TradingSession::parse_with_timezone("1;0930-1600|0930-1300:6", "America/New_York").unwrap();
    assert_eq!(session.first_day_of_week(), 1);
    // Thursday 2025-03-06 15:00 EST -> in session, ends 16:00 EST
    assert!(session.is_in_session(ny_ts(2025, 3, 6, 15, 0)));
    assert_eq!(session.bar_session_end(ny_ts(2025, 3, 6, 15, 0)), Some(ny_ts(2025, 3, 6, 16, 0)));
    // Friday 2025-03-07 13:00 EST -> closed (half-day override on day 6)
    assert!(session.is_in_session(ny_ts(2025, 3, 7, 12, 59)));
    assert!(!session.is_in_session(ny_ts(2025, 3, 7, 13, 0)));
    // Monday 2025-03-10 (day after US spring-forward DST) 09:30 EDT -> in session, ends 16:00 EDT
    assert!(session.is_in_session(ny_ts(2025, 3, 10, 9, 30)));
    assert_eq!(
        session.bar_session_end(ny_ts(2025, 3, 10, 9, 30)),
        Some(ny_ts(2025, 3, 10, 16, 0))
    );
}

#[test]
fn axis03_merge_side_into_and_force_visibility() {
    let mut mgr = MultiPriceScaleManager::new();
    assert!(mgr.add_axis("left-a", AxisSide::Left));
    assert!(mgr.add_axis("left-b", AxisSide::Left));
    assert!(mgr.bind_series("s1", "left-a"));
    assert!(mgr.bind_series("s2", "left-b"));
    assert_eq!(mgr.visible_count_on_side(AxisSide::Left), 2);

    // Merge all left scales into right -> both left axes empty and auto-hidden
    assert!(mgr.merge_side_into(AxisSide::Left, DEFAULT_RIGHT_AXIS_ID));
    assert_eq!(mgr.visible_count_on_side(AxisSide::Left), 0);
    assert_eq!(mgr.total_width_media(AxisSide::Left), 0.0);
    assert_eq!(mgr.bound_series_count(DEFAULT_RIGHT_AXIS_ID), 2);

    // Explicit force-hide hides an axis even with bound series
    assert!(mgr.set_axis_visible(DEFAULT_RIGHT_AXIS_ID, false));
    assert_eq!(mgr.total_width_media(AxisSide::Right), 0.0);
    assert!(mgr.set_axis_visible(DEFAULT_RIGHT_AXIS_ID, true));
    assert!(mgr.total_width_media(AxisSide::Right) > 0.0);
}

