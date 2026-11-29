//! TradingView v29.4.0 Series Parity Integration Tests (`SER05`, `SER06`, `STYLE11/14/16/17/18`).

use rust_charts::data::{
    compute_volume_candle_widths, kagi_atr, kagi_segments_from_lines, kagi_with_config,
    latest_atr, line_break_with_config, max_visible_volume, point_and_figure_high_low,
    point_and_figure_with_box_size, point_and_figure_with_config, resolve_pnf_box_size,
    volume_candle_width, AggregateError, Candle, Direction, KagiConfig, KagiDisplay, KagiSizing,
    KagiThickness, KagiTurnKind, Line, LineBreakConfig, LineBreakDisplay, OhlcSample,
    PnfBoxSizing, PnfConfig, PnfDisplay, PnfSource, PriceSource, VolumeCandleWidthKind,
    VolumeColorMode, VolumeOverlayState, VolumeValueState, DEFAULT_VOLUME_HEIGHT_RATIO,
    TV_VOLUME_DOWN_COLOR, TV_VOLUME_UP_COLOR,
};

fn candle(time: i64, open: f64, high: f64, low: f64, close: f64, volume: f64) -> Candle {
    Candle {
        time,
        open,
        high,
        low,
        close,
        volume,
    }
}

fn ohlc(rows: &[(f64, f64, f64, f64)]) -> Vec<OhlcSample> {
    rows.iter()
        .enumerate()
        .map(|(i, &(open, high, low, close))| OhlcSample {
            time: (i as i64 + 1) * 60,
            open,
            high,
            low,
            close,
        })
        .collect()
}

// ============================================================================
// SER06: PriceSource parity (TradingView StudyAvailableConstSources)
// ============================================================================

#[test]
fn ser06_price_source_exact_tv_formulas_and_string_roundtrip() {
    let c = candle(1_700_000_000, 100.0, 120.0, 90.0, 110.0, 5_000.0);

    let expected = [
        ("open", PriceSource::Open, 100.0),
        ("high", PriceSource::High, 120.0),
        ("low", PriceSource::Low, 90.0),
        ("close", PriceSource::Close, 110.0),
        ("hl2", PriceSource::Hl2, 105.0),
        ("hlc3", PriceSource::Hlc3, 320.0 / 3.0),
        ("ohlc4", PriceSource::Ohlc4, 105.0),
        ("hlcc4", PriceSource::Hlcc4, (120.0 + 90.0 + 220.0) / 4.0),
    ];

    assert_eq!(PriceSource::ALL.len(), 8);
    assert_eq!(PriceSource::default(), PriceSource::Close);

    for (tv_id, variant, val) in expected {
        assert_eq!(PriceSource::parse(tv_id), Some(variant));
        assert_eq!(tv_id.to_uppercase().parse::<PriceSource>().unwrap(), variant);
        assert_eq!(variant.as_str(), tv_id);
        assert_eq!(variant.to_string(), tv_id);
        let got = c.source_price(variant);
        assert!(
            (got - val).abs() < 1e-12,
            "source {tv_id}: expected {val}, got {got}"
        );
        assert_eq!(c.source_price_checked(variant), Some(got));
    }

    assert_eq!(PriceSource::parse("vwap"), None);
    assert!("invalid".parse::<PriceSource>().is_err());
}

#[test]
fn ser06_price_source_nan_inf_and_overflow_safety() {
    let nan_high = candle(1, 10.0, f64::NAN, 8.0, 9.0, 1.0);
    assert_eq!(nan_high.source_price(PriceSource::Open), 10.0);
    assert_eq!(nan_high.source_price(PriceSource::Low), 8.0);
    assert_eq!(nan_high.source_price(PriceSource::Close), 9.0);
    for src in [
        PriceSource::High,
        PriceSource::Hl2,
        PriceSource::Hlc3,
        PriceSource::Ohlc4,
        PriceSource::Hlcc4,
    ] {
        assert!(nan_high.source_price(src).is_nan());
        assert_eq!(nan_high.source_price_checked(src), None);
    }

    let inf_close = candle(2, 10.0, 12.0, 8.0, f64::INFINITY, 1.0);
    assert!(inf_close.source_price(PriceSource::Close).is_nan());
    assert!(inf_close.source_price(PriceSource::Hlc3).is_nan());
    assert!(inf_close.source_price(PriceSource::Ohlc4).is_nan());
    assert!(inf_close.source_price(PriceSource::Hlcc4).is_nan());
    assert_eq!(inf_close.source_price(PriceSource::Hl2), 10.0);

    // Extreme finite values must not overflow to +inf when averaging.
    let huge = candle(3, 1e308, 1e308, 1e308, 1e308, 1.0);
    for src in PriceSource::ALL {
        let v = huge.source_price(src);
        assert!(v.is_finite(), "overflow for {src:?}: {v}");
        assert!((v - 1e308).abs() / 1e308 < 1e-12);
    }
}

// ============================================================================
// STYLE16: Kagi parity (ATR reversal + Yin/Yang shoulder/waist transitions)
// ============================================================================

#[test]
fn style16_kagi_equality_at_shoulder_or_waist_never_switches_thickness() {
    // 100 -> 104 (Up, Yang), 104 -> 100 (Down, Yang, shoulder=104),
    // 100 -> 104 (Up, equals shoulder 104, stays Yang),
    // 104 -> 100 (Down, equals prior waist 100 -> MUST stay Yang!).
    let lines = vec![
        Line { open: 100.0, close: 104.0, direction: Direction::Up, time: 1, source_index: 1 },
        Line { open: 104.0, close: 100.0, direction: Direction::Down, time: 2, source_index: 2 },
        Line { open: 100.0, close: 104.0, direction: Direction::Up, time: 3, source_index: 3 },
        Line { open: 104.0, close: 100.0, direction: Direction::Down, time: 4, source_index: 4 },
    ];
    let segs = kagi_segments_from_lines(&lines);
    assert!(segs.iter().all(|s| s.start_thickness == KagiThickness::Yang
        && s.end_thickness == KagiThickness::Yang
        && s.transition_price.is_none()));
    assert_eq!(segs[0].turn_kind, None);
    assert_eq!(segs[1].turn_kind, Some(KagiTurnKind::Shoulder));
    assert_eq!(segs[2].turn_kind, Some(KagiTurnKind::Waist));
    assert_eq!(segs[3].turn_kind, Some(KagiTurnKind::Shoulder));
}

#[test]
fn style16_kagi_starting_down_switches_yin_to_yang_at_prior_shoulder() {
    // Start Down: 100 -> 96 (Yin), Up 96 -> 99 (Yin, waist=96),
    // Down 99 -> 97 (Yin, shoulder=99), Up 97 -> 101 (breaks shoulder 99 -> Yin->Yang at 99).
    let bars = ohlc(&[
        (100.0, 100.0, 100.0, 100.0),
        (100.0, 100.0, 96.0, 96.0),
        (96.0, 99.0, 96.0, 99.0),
        (99.0, 99.0, 97.0, 97.0),
        (97.0, 101.0, 97.0, 101.0),
    ]);
    let segs = kagi_with_config(&bars, KagiConfig::fixed(2.0)).unwrap();
    assert_eq!(segs.len(), 4);
    assert_eq!(segs[0].start_thickness, KagiThickness::Yin);
    assert_eq!(segs[0].end_thickness, KagiThickness::Yin);
    assert_eq!(segs[1].end_thickness, KagiThickness::Yin);
    assert_eq!(segs[2].end_thickness, KagiThickness::Yin);
    assert_eq!(segs[3].start_thickness, KagiThickness::Yin);
    assert_eq!(segs[3].end_thickness, KagiThickness::Yang);
    assert_eq!(segs[3].transition_price, Some(99.0));
}

#[test]
fn style16_kagi_atr_matches_wilder_atr_and_display_is_transactional() {
    // True ranges: [2, 2, 2, 2, 2, 2] -> Wilder ATR(3) == 2.0 exactly.
    let candles = vec![
        candle(1, 100.0, 101.0, 99.0, 100.0, 10.0),
        candle(2, 100.0, 102.0, 100.0, 102.0, 10.0),
        candle(3, 102.0, 104.0, 102.0, 104.0, 10.0),
        candle(4, 104.0, 104.0, 102.0, 102.0, 10.0), // drop 2.0 == ATR(3) -> reverses Down!
        candle(5, 102.0, 102.0, 100.0, 100.0, 10.0), // extends Down to 100
        candle(6, 100.0, 102.0, 100.0, 102.0, 10.0), // rise 2.0 == ATR(3) -> reverses Up!
    ];
    let ohlc_bars: Vec<OhlcSample> = candles
        .iter()
        .map(|c| OhlcSample {
            time: c.time,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
        })
        .collect();
    let atr = latest_atr(ohlc_bars.iter().map(|b| (b.high, b.low, b.close)), 3)
        .unwrap()
        .unwrap();
    assert!((atr - 2.0).abs() < 1e-12);

    let segs_atr = kagi_atr(&ohlc_bars, 3, PriceSource::Close).unwrap();
    let segs_fixed = kagi_with_config(&ohlc_bars, KagiConfig::fixed(2.0)).unwrap();
    assert_eq!(segs_atr, segs_fixed);
    assert_eq!(segs_atr.len(), 3);

    // KagiDisplay transactional rebuild keeps old data on error
    let mut disp = KagiDisplay::default();
    disp.rebuild(&candles, KagiConfig::atr(3)).unwrap();
    assert_eq!(disp.segments().len(), 3);
    assert_eq!(
        disp.rebuild(&candles, KagiConfig::fixed(0.0)),
        Err(AggregateError::InvalidParameter)
    );
    assert_eq!(disp.segments().len(), 3);

    // TV default config uses ATR(14) & Close
    let tv_cfg = KagiConfig::tv_default();
    assert_eq!(tv_cfg.source, PriceSource::Close);
    assert_eq!(tv_cfg.sizing, KagiSizing::Atr(14));
}

// ============================================================================
// STYLE17: Line Break parity (configurable N-line lookback + PriceSource)
// ============================================================================

#[test]
fn style17_line_break_configurable_n_and_price_source_parity() {
    // 5-bar sequence where Hlc3 vs Close diverge on bar 4.
    let candles = vec![
        candle(10, 100.0, 100.0, 100.0, 100.0, 100.0),
        candle(20, 100.0, 102.0, 100.0, 101.0, 100.0), // close=101, hlc3=101
        candle(30, 101.0, 103.0, 101.0, 102.0, 100.0), // close=102, hlc3=102
        candle(40, 102.0, 104.0, 102.0, 103.0, 100.0), // close=103, hlc3=103
        // Close=100.5 does NOT break 3-line low (100.0), but with 2-line lookback low is 101.0 -> breaks!
        // Meanwhile Hlc3 = (100.5 + 98.0 + 100.5)/3 = 99.6667 < 100.0 -> breaks even 3-line lookback!
        candle(50, 103.0, 100.5_f64.max(103.0), 98.0, 100.5, 100.0),
    ];
    // Adjust bar 4 high=103.0, low=98.0, close=100.5 -> hlc3 = (103+98+100.5)/3 = 100.5,
    // let's use high=101.0, low=97.0, close=100.5, open=101.0 -> hlc3 = 99.5 < 100.0!
    let mut candles = candles;
    candles[4] = candle(50, 101.0, 101.0, 97.0, 100.5, 100.0);

    let samples: Vec<OhlcSample> = candles
        .iter()
        .map(|c| OhlcSample {
            time: c.time,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
        })
        .collect();

    // 3-line Close: no reversal on bar 4 (100.5 > 100.0)
    let lb3_close = line_break_with_config(&samples, LineBreakConfig::default()).unwrap();
    assert_eq!(lb3_close.len(), 3);

    // 2-line Close: window is [(101,102), (102,103)], low = 101.0 -> 100.5 < 101.0 reverses!
    let lb2_close =
        line_break_with_config(&samples, LineBreakConfig::new(2, PriceSource::Close)).unwrap();
    assert_eq!(lb2_close.len(), 4);
    assert_eq!(lb2_close[3].direction, Direction::Down);
    assert_eq!(lb2_close[3].open, 102.0);
    assert_eq!(lb2_close[3].close, 100.5);

    // 3-line Hlc3: bar 4 hlc3 = 99.5 < 100.0 -> reverses even with 3-line lookback!
    let lb3_hlc3 =
        line_break_with_config(&samples, LineBreakConfig::new(3, PriceSource::Hlc3)).unwrap();
    assert_eq!(lb3_hlc3.len(), 4);
    assert_eq!(lb3_hlc3[3].direction, Direction::Down);
    assert!((lb3_hlc3[3].close - 99.5).abs() < 1e-12);

    // LineBreakDisplay transactional rebuild
    let mut disp = LineBreakDisplay::default();
    disp.rebuild(&candles, LineBreakConfig::new(2, PriceSource::Close))
        .unwrap();
    assert_eq!(disp.lines().len(), 4);
    assert_eq!(disp.positions_at_time(50), 3..4);
    assert_eq!(
        disp.rebuild(&candles, LineBreakConfig::new(0, PriceSource::Close)),
        Err(AggregateError::InvalidParameter)
    );
    assert_eq!(disp.lines().len(), 4);
}

// ============================================================================
// STYLE18: Point & Figure parity (ATR box size + HighLow vs Close)
// ============================================================================

#[test]
fn style18_pnf_defaults_atr_and_high_low_parity() {
    // Backwards-compatible default: Close, Fixed(1.0), reversal 3
    let def = PnfConfig::default();
    assert_eq!(def.source, PnfSource::Close);
    assert_eq!(def.sizing, PnfBoxSizing::Fixed(1.0));
    assert_eq!(def.reversal_boxes, 3);

    // TradingView default: Close, Atr(14), reversal 3
    let tv = PnfConfig::tv_default();
    assert_eq!(tv.source, PnfSource::Close);
    assert_eq!(tv.sizing, PnfBoxSizing::Atr(14));
    assert_eq!(tv.reversal_boxes, 3);

    // Bars with exact TR = 1.0 on every bar -> Wilder ATR(3) = 1.0
    let candles = vec![
        candle(1, 100.0, 100.5, 99.5, 100.0, 10.0),
        candle(2, 100.0, 101.0, 100.0, 101.0, 10.0),
        candle(3, 101.0, 102.0, 101.0, 102.0, 10.0),
        candle(4, 102.0, 103.0, 102.0, 103.0, 10.0),
        candle(5, 103.0, 103.0, 102.0, 102.0, 10.0),
        candle(6, 102.0, 102.0, 101.0, 101.0, 10.0),
        candle(7, 101.0, 101.0, 100.0, 100.0, 10.0), // 3-box reversal down (103 -> 100)
    ];
    let samples: Vec<OhlcSample> = candles
        .iter()
        .map(|c| OhlcSample {
            time: c.time,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
        })
        .collect();

    assert_eq!(resolve_pnf_box_size(&samples, PnfBoxSizing::Atr(3)), Ok(Some(1.0)));
    let (resolved, cols_atr) =
        point_and_figure_with_box_size(&samples, PnfConfig::atr(3, 3)).unwrap();
    assert_eq!(resolved, Some(1.0));
    let cols_fixed = point_and_figure_with_config(&samples, PnfConfig::fixed(1.0, 3)).unwrap();
    assert_eq!(cols_atr, cols_fixed);
    assert_eq!(
        cols_atr
            .iter()
            .map(|c| (c.first, c.last, c.direction))
            .collect::<Vec<_>>(),
        vec![
            (101.0, 103.0, Direction::Up),
            (102.0, 100.0, Direction::Down),
        ]
    );

    // PnfDisplay stores resolved box_size and rebuilds transactionally
    let mut disp = PnfDisplay::default();
    disp.rebuild(&candles, PnfConfig::atr(3, 3)).unwrap();
    assert_eq!(disp.box_size(), Some(1.0));
    assert_eq!(disp.columns().len(), 2);
    assert_eq!(
        disp.rebuild(&candles, PnfConfig::fixed(1.0, 0)),
        Err(AggregateError::InvalidParameter)
    );
    assert_eq!(disp.columns().len(), 2);

    // Insufficient ATR history yields empty columns & box_size None
    let (none_box, empty_cols) =
        point_and_figure_with_box_size(&samples, PnfConfig::atr(50, 3)).unwrap();
    assert_eq!(none_box, None);
    assert!(empty_cols.is_empty());

    // HighLow reversal in Down column checks low continuation before high reversal
    let down_bars = ohlc(&[
        (100.0, 100.0, 100.0, 100.0),
        (100.0, 100.0, 96.5, 99.0), // O column: 99, 98, 97
        (98.0, 101.5, 95.8, 100.0), // low hits 96 (continues O), ignores high 101.5!
        (97.0, 99.2, 96.5, 98.0),   // no new O (> 95), high 99.2 >= 96 + 3 = 99 -> X column 97..99
    ]);
    let down_cols = point_and_figure_high_low(&down_bars, 1.0, 3).unwrap();
    assert_eq!(
        down_cols
            .iter()
            .map(|c| (c.first, c.last, c.direction, c.source_index))
            .collect::<Vec<_>>(),
        vec![
            (99.0, 96.0, Direction::Down, 2),
            (97.0, 99.0, Direction::Up, 3),
        ]
    );
}

// ============================================================================
// STYLE14: Volume Candles relative width computation
// ============================================================================

#[test]
fn style14_volume_candle_widths_and_fallbacks() {
    let bars = [
        candle(1, 100.0, 102.0, 99.0, 101.0, 1_000.0), // max outside sub-slice
        candle(2, 101.0, 103.0, 100.0, 102.0, 400.0),  // max in visible 1..5
        candle(3, 102.0, 104.0, 101.0, 103.0, 100.0),  // 0.25 ratio
        candle(4, 103.0, 105.0, 102.0, 104.0, 0.0),    // true zero fallback
        candle(5, 104.0, 106.0, 103.0, 105.0, f64::NAN), // missing NaN fallback
    ];

    assert_eq!(max_visible_volume(&bars[1..5]), 400.0);
    let widths = compute_volume_candle_widths(&bars[1..5], 10.0, 1.0);
    assert_eq!(widths.len(), 4);

    assert_eq!(widths[0].kind, VolumeCandleWidthKind::Scaled);
    assert!((widths[0].width_ratio - 1.0).abs() < 1e-12);
    assert_eq!(widths[0].half_width, 10.0);

    assert_eq!(widths[1].kind, VolumeCandleWidthKind::Scaled);
    assert!((widths[1].width_ratio - 0.25).abs() < 1e-12);
    assert_eq!(widths[1].half_width, 2.5);

    // Very tiny volume clamps cleanly to min_half_width
    let tiny = volume_candle_width(1.0, 1_000.0, 10.0, 1.5);
    assert_eq!(tiny.kind, VolumeCandleWidthKind::Scaled);
    assert!((tiny.width_ratio - 0.001).abs() < 1e-12);
    assert_eq!(tiny.half_width, 1.5);

    // Zero and missing NaN volumes do NOT disappear or produce NaN width
    assert_eq!(widths[2].kind, VolumeCandleWidthKind::ZeroVolumeFallback);
    assert_eq!(widths[2].width_ratio, 0.0);
    assert_eq!(widths[2].half_width, 1.0);

    assert_eq!(widths[3].kind, VolumeCandleWidthKind::MissingVolumeFallback);
    assert_eq!(widths[3].width_ratio, 0.0);
    assert_eq!(widths[3].half_width, 1.0);

    // Entire visible slice missing/zero volume degrades uniformly to full candle width
    let all_missing = [
        candle(1, 10.0, 11.0, 9.0, 10.5, f64::NAN),
        candle(2, 10.5, 11.5, 10.0, 11.0, f64::INFINITY),
        candle(3, 11.0, 12.0, 10.5, 11.5, 0.0),
    ];
    let deg = compute_volume_candle_widths(&all_missing, 6.0, 1.0);
    for m in &deg {
        assert_eq!(m.width_ratio, 1.0);
        assert_eq!(m.half_width, 6.0);
    }
    assert_eq!(deg[0].kind, VolumeCandleWidthKind::MissingVolumeFallback);
    assert_eq!(deg[1].kind, VolumeCandleWidthKind::MissingVolumeFallback);
    assert_eq!(deg[2].kind, VolumeCandleWidthKind::ZeroVolumeFallback);
}

// ============================================================================
// SER05: Default VolumeOverlay model
// ============================================================================

#[test]
fn ser05_volume_overlay_tv_defaults_modes_and_missing_vs_zero() {
    let mut state = VolumeOverlayState::default();
    assert!(state.visible);
    assert_eq!(state.height_ratio, DEFAULT_VOLUME_HEIGHT_RATIO);
    assert_eq!(state.height_ratio, 0.2);
    assert_eq!(state.up_color, TV_VOLUME_UP_COLOR);
    assert_eq!(state.down_color, TV_VOLUME_DOWN_COLOR);
    assert_eq!(state.volume_color_mode, VolumeColorMode::BarDirection);

    // Height ratio validation
    assert!(!state.set_height_ratio(0.0));
    assert!(!state.set_height_ratio(-0.1));
    assert!(!state.set_height_ratio(1.5));
    assert!(!state.set_height_ratio(f32::NAN));
    assert_eq!(state.height_ratio, 0.2);
    assert!(state.set_height_ratio(0.25));
    assert_eq!(state.height_ratio, 0.25);
    assert!(state.set_height_ratio(0.2));

    // Bottom 20% band bounds for pane y=40, height=500 -> [440, 540]
    let (top, bottom) = state.band_bounds(40.0, 500.0);
    assert!((top - 440.0).abs() < 1e-5);
    assert!((bottom - 540.0).abs() < 1e-5);

    let candles = vec![
        candle(1, 100.0, 112.0, 99.0, 110.0, 5_000.0), // bar 0 (off-screen left)
        candle(2, 105.0, 109.0, 104.0, 108.0, 100.0),  // green candle, lower than prev close 110
        candle(3, 112.0, 113.0, 108.0, 109.0, 200.0),  // red candle, higher than prev close 108
        candle(4, 109.0, 109.0, 109.0, 109.0, 0.0),    // doji, true 0 volume
        candle(5, 109.0, 115.0, 108.0, 114.0, f64::NAN), // missing NaN volume
        candle(6, 114.0, 116.0, 110.0, 111.0, -50.0),  // invalid negative treated as Missing
        candle(7, 111.0, 115.0, 110.0, 115.0, 400.0),  // visible max
    ];

    // Auto max volume over visible slice 1..7 excludes off-screen 5_000 and NaN/-50
    assert_eq!(VolumeOverlayState::auto_max_volume(&candles, 1..7), 400.0);

    // BarDirection mode
    let slice_dir = state.build_visible_bars(&candles, 1..7);
    assert_eq!(slice_dir.max_volume, 400.0);
    assert!(slice_dir.has_observed_volume);
    assert!(slice_dir.has_positive_volume);
    assert_eq!(slice_dir.bars.len(), 6);
    assert!(slice_dir.bars[0].is_up); // close 108 >= open 105
    assert!(!slice_dir.bars[1].is_up); // close 109 < open 112
    assert!(slice_dir.bars[2].is_up); // doji 109 == 109 -> Growing in TV
    assert_eq!(slice_dir.bars[2].value_state, VolumeValueState::Zero);
    assert_eq!(slice_dir.bars[2].volume, 0.0);
    assert_eq!(slice_dir.bars[3].value_state, VolumeValueState::Missing);
    assert!(slice_dir.bars[3].volume.is_nan());
    assert_eq!(slice_dir.bars[4].value_state, VolumeValueState::Missing);
    assert_eq!(slice_dir.bars[5].normalized_height, 1.0);
    assert!((slice_dir.bars[0].normalized_height - 0.25).abs() < 1e-6);
    assert!((slice_dir.bars[1].normalized_height - 0.5).abs() < 1e-6);
    assert_eq!(state.bar_pixel_height(500.0, &slice_dir.bars[1]), 50.0);
    assert_eq!(state.bar_pixel_height(500.0, &slice_dir.bars[2]), 0.0);
    assert_eq!(state.bar_pixel_height(500.0, &slice_dir.bars[3]), 0.0);

    // PreviousClose mode
    state.volume_color_mode = VolumeColorMode::PreviousClose;
    let slice_prev = state.build_visible_bars(&candles, 1..7);
    assert!(!slice_prev.bars[0].is_up); // close 108 < prev close 110 (bar 0!) -> Falling
    assert!(slice_prev.bars[1].is_up);  // close 109 >= prev close 108 -> Growing
    assert!(slice_prev.bars[2].is_up);  // close 109 == prev close 109 -> Growing

    // Bar 0 in PreviousClose mode falls back to BarDirection (matches TV ternary)
    let first_only = state.build_visible_bars(&candles, 0..1);
    assert!(first_only.bars[0].is_up); // 110 >= 100

    // All-zero vs all-missing distinction
    let all_zero = vec![candle(1, 10.0, 10.0, 10.0, 10.0, 0.0)];
    let z_slice = state.build_visible_bars(&all_zero, 0..1);
    assert!(z_slice.has_observed_volume);
    assert!(!z_slice.has_positive_volume);
    assert_eq!(z_slice.max_volume, 0.0);

    let all_nan = vec![candle(1, 10.0, 10.0, 10.0, 10.0, f64::NAN)];
    let n_slice = state.build_visible_bars(&all_nan, 0..1);
    assert!(!n_slice.has_observed_volume);
    assert!(!n_slice.has_positive_volume);
    assert_eq!(n_slice.max_volume, 0.0);

    // Hidden overlay yields empty slice
    state.visible = false;
    let hidden = state.build_visible_bars(&candles, 0..candles.len());
    assert!(hidden.bars.is_empty());
    assert_eq!(hidden.max_volume, 0.0);
}
