use rust_charts::core::chart::{GridLinesMode, WatermarkLine};
use rust_charts::core::{ChartEngine, Viewport};
use rust_charts::data::{Candle, CandleSeries, ChartTheme};
use rust_charts::drawing::{
    compute_anchored_vwap, compute_drawing_primitives, compute_fixed_range_volume_profile,
    compute_regression_trend, compute_risk_reward_metrics, DrawingAnchor, DrawingObject,
    DrawingToolKind,
};
use rust_charts::overlay::{
    ChartMark, ComparisonSeriesOverlay, ExecutionDirection, ExecutionMarker, MarkChannelKind,
};
use rust_charts::render::grid_pass::{build_grid_and_overlay_vertices, AxisTicks};

fn make_multi_day_engine() -> ChartEngine {
    // 60 hourly bars spanning 2.5 days with deterministic linear trend + volume
    let bars: Vec<Candle> = (0..60)
        .map(|i| {
            let base = 100.0 + (i as f64) * 1.5;
            Candle {
                time: 1_700_000_000 + i * 3600,
                open: base,
                high: base + 3.0,
                low: base - 2.0,
                close: base + 1.0,
                volume: 500.0 + (i as f64) * 25.0,
            }
        })
        .collect();
    let mut engine = ChartEngine::new(
        CandleSeries::with_candles(bars),
        Viewport::new(1000.0, 600.0, 1.0),
        ChartTheme::dark(),
    );
    engine.interval_seconds = 3600.0;
    engine
}

#[test]
fn grid_lines_mode_and_session_breaks_and_reference_price_lines_emit_gpu_vertices() {
    let mut engine = make_multi_day_engine();
    let mut ticks = AxisTicks::new();
    ticks.compute(&engine, 1.0);
    let mut verts = Vec::new();

    // Default: Both
    let (bg_both, ov_base, _) = build_grid_and_overlay_vertices(&mut verts, &engine, &ticks, 1.0, false, 0.0);

    // None: fewer background vertices than Both
    assert!(engine.set_grid_lines_mode("none"));
    assert_eq!(engine.grid_lines_mode, GridLinesMode::None);
    let (bg_none, _, _) = build_grid_and_overlay_vertices(&mut verts, &engine, &ticks, 1.0, false, 0.0);
    assert!(bg_none < bg_both);

    // Vert only & Horz only
    assert!(engine.set_grid_lines_mode("vert"));
    let (bg_vert, _, _) = build_grid_and_overlay_vertices(&mut verts, &engine, &ticks, 1.0, false, 0.0);
    assert!(bg_vert > bg_none && bg_vert < bg_both);

    assert!(engine.set_grid_lines_mode("horz"));
    let (bg_horz, _, _) = build_grid_and_overlay_vertices(&mut verts, &engine, &ticks, 1.0, false, 0.0);
    assert!(bg_horz > bg_none && bg_horz < bg_both);
    assert!(!engine.set_grid_lines_mode("invalid"));

    // Session breaks add background divider vertices across multi-day bars
    assert!(engine.set_grid_lines_mode("none"));
    engine.session_breaks.visible = true;
    let (bg_sess, _, _) = build_grid_and_overlay_vertices(&mut verts, &engine, &ticks, 1.0, false, 0.0);
    assert!(bg_sess > bg_none);

    // Reference price lines (prev close, high/low, avg close, bid/ask) add overlay vertices
    let (hi, lo, avg) = engine.visible_high_low_avg_close().expect("visible stats");
    assert!(hi > lo && avg >= lo && avg <= hi);
    engine.price_lines.show_prev_close_line = true;
    engine.price_lines.show_high_low_lines = true;
    engine.price_lines.show_avg_close_line = true;
    engine.price_lines.show_bid_ask_lines = true;
    engine.price_lines.bid_price = Some(avg - 1.0);
    engine.price_lines.ask_price = Some(avg + 1.0);
    let (_, ov_refs, _) = build_grid_and_overlay_vertices(&mut verts, &engine, &ticks, 1.0, false, 0.0);
    assert!(ov_refs > ov_base);

    // Disabling last price line reduces vertices
    engine.price_lines.show_prev_close_line = false;
    engine.price_lines.show_high_low_lines = false;
    engine.price_lines.show_avg_close_line = false;
    engine.price_lines.show_bid_ask_lines = false;
    engine.price_lines.show_price_line = false;
    let (_, ov_no_last, _) = build_grid_and_overlay_vertices(&mut verts, &engine, &ticks, 1.0, false, 0.0);
    assert!(ov_no_last < ov_base);
}

#[test]
fn watermark_countdown_replay_navigation_multi_axis_and_csv_export() {
    let mut engine = make_multi_day_engine();

    // Watermark
    engine.set_watermark(
        true,
        [1.0, 1.0, 1.0, 0.15],
        vec![WatermarkLine {
            text: "BTCUSDT, 1H".into(),
            font_size: 48.0,
            line_height: 56.0,
            vert_offset: 0.0,
        }],
    );
    assert!(engine.watermark.visible);
    assert_eq!(engine.watermark.lines.len(), 1);
    engine.clear_watermark();
    assert!(!engine.watermark.visible);

    // Countdown (intraday 1H bar)
    engine.set_show_countdown(true);
    let last_time = engine.series.candles().last().unwrap().time as f64;
    let cd = engine.update_countdown_at(last_time + 3535.0);
    assert_eq!(cd, Some("01:05"));
    let cd_hr = engine.update_countdown_at(last_time - 65.0);
    assert_eq!(cd_hr, Some("01:01:05"));

    // Native Bar Replay
    let cutoff = engine.series.candles()[29].time;
    assert!(engine.set_replay_cutoff(Some(cutoff)));
    assert_eq!(engine.replay_cutoff_time(), Some(cutoff));
    assert_eq!(engine.display_len(), 30);
    // Countdown suppressed during replay
    assert_eq!(engine.update_countdown_at(cutoff as f64 + 10.0), None);
    assert!(engine.replay_step_forward());
    assert_eq!(engine.display_len(), 31);
    assert!(engine.replay_step_backward());
    assert_eq!(engine.display_len(), 30);
    assert!(engine.exit_replay());
    assert_eq!(engine.display_len(), 60);
    assert_eq!(engine.replay_cutoff_time(), None);

    // TimeScale navigation & min_bar_spacing
    assert!(engine.set_min_bar_spacing(1.5));
    assert_eq!(engine.min_bar_spacing(), 1.5);
    assert!(!engine.set_min_bar_spacing(0.0));
    assert!(engine.fit_content());
    let target_t = engine.series.candles()[10].time as f64;
    assert!(engine.scroll_to_time(target_t));
    engine.scroll_to_realtime();

    // Left price scale visibility
    assert!(!engine.is_left_price_scale_visible());
    engine.set_left_price_scale_visible(true);
    assert!(engine.is_left_price_scale_visible());

    // CSV export
    let csv_all = engine.export_bars_csv(false);
    let lines: Vec<&str> = csv_all.lines().collect();
    assert_eq!(lines[0], "time,open,high,low,close,volume");
    assert_eq!(lines.len(), 61);
}

#[test]
fn upgraded_drawing_geometries_analytics_and_gpu_overlays() {
    let mut engine = make_multi_day_engine();
    let t0 = engine.series.candles()[5].time as f64;
    let t1 = engine.series.candles()[25].time as f64;
    let t2 = engine.series.candles()[35].time as f64;

    // 1. Upgraded geometry tools produce rich primitives
    let cases = vec![
        (DrawingToolKind::FibChannel, vec![(t0, 120.0), (t1, 140.0), (t0, 130.0)], 9, 0),
        (DrawingToolKind::FibTrendTime, vec![(t0, 120.0), (t1, 140.0), (t2, 135.0)], 10, 0),
        (DrawingToolKind::FibSpeedResistFan, vec![(t0, 110.0), (t1, 160.0)], 20, 0),
        (DrawingToolKind::FibWedge, vec![(t0, 120.0), (t1, 150.0), (t2, 115.0)], 50, 0),
        (DrawingToolKind::FibSpiral, vec![(t1, 140.0), (t1 + 7200.0, 142.0)], 10, 0),
        (DrawingToolKind::GannBoxSquare, vec![(t0, 110.0), (t1, 160.0)], 12, 1),
        (DrawingToolKind::LongPosition, vec![(t0, 130.0), (t1, 150.0), (t1, 120.0)], 1, 2),
        (DrawingToolKind::SineLine, vec![(t0, 130.0), (t1, 150.0)], 10, 0),
        (DrawingToolKind::Arc, vec![(t0, 120.0), (t1, 120.0), (t0 + 36000.0, 155.0)], 20, 0),
    ];
    for (kind, pts, min_segs, min_rects) in cases {
        let obj = DrawingObject::new(
            format!("d_{}", kind.tv_id()),
            kind,
            pts.into_iter().map(|(time_sec, price)| DrawingAnchor { time_sec, price }).collect(),
        );
        let prim = compute_drawing_primitives(&obj, &engine, 1.0);
        assert!(
            prim.segments.len() >= min_segs && prim.rects.len() >= min_rects,
            "tool {:?} expected >= {} segs & >= {} rects, got {} segs & {} rects",
            kind,
            min_segs,
            min_rects,
            prim.segments.len(),
            prim.rects.len()
        );
    }

    // 2. Clone & JSON export
    assert!(engine.drawings.upsert(DrawingObject::new(
        "orig",
        DrawingToolKind::TrendLine,
        vec![
            DrawingAnchor { time_sec: t0, price: 120.0 },
            DrawingAnchor { time_sec: t1, price: 150.0 },
        ],
    )));
    assert!(engine.drawings.clone_drawing("orig", "copy_1"));
    assert_eq!(engine.drawings.len(), 2);
    let json = engine.drawings.export_json();
    assert!(json.contains("\"id\":\"orig\"") && json.contains("\"id\":\"copy_1\""));

    // 3. Analytical tools: RegressionTrend, AnchoredVWAP, FixedRangeVolumeProfile, RiskReward
    let reg = compute_regression_trend(engine.display_candles(), t0 as i64, t1 as i64, 2.0)
        .expect("regression trend");
    assert_eq!(reg.bar_count, 21);
    assert!((reg.slope - 1.5).abs() < 1e-6);
    assert!(reg.pearson_r > 0.999);

    let vwap = compute_anchored_vwap(engine.display_candles(), t0 as i64);
    assert_eq!(vwap.len(), 55);
    assert!(vwap.last().unwrap().1 > vwap.first().unwrap().1);

    let vp = compute_fixed_range_volume_profile(engine.display_candles(), t0 as i64, t1 as i64, 24)
        .expect("volume profile");
    assert_eq!(vp.bins.len(), 24);
    assert!(vp.total_volume > 0.0);
    assert!(vp.val_price <= vp.poc_price && vp.poc_price <= vp.vah_price);

    let rr = compute_risk_reward_metrics(true, 100.0, 130.0, 90.0).expect("risk reward");
    assert!((rr.risk_reward_ratio - 3.0).abs() < 1e-9);

    // 4. Native GPU rendering for analytical drawings + executions + comparisons + marks
    assert!(engine.drawings.upsert(DrawingObject::new(
        "reg_1",
        DrawingToolKind::RegressionTrend,
        vec![
            DrawingAnchor { time_sec: t0, price: 110.0 },
            DrawingAnchor { time_sec: t1, price: 145.0 },
        ],
    )));
    assert!(engine.drawings.upsert(DrawingObject::new(
        "vwap_1",
        DrawingToolKind::AnchoredVwap,
        vec![DrawingAnchor { time_sec: t0, price: 110.0 }],
    )));
    assert!(engine.drawings.upsert(DrawingObject::new(
        "vp_1",
        DrawingToolKind::FixedRangeVolumeProfile,
        vec![
            DrawingAnchor { time_sec: t0, price: 110.0 },
            DrawingAnchor { time_sec: t1, price: 150.0 },
        ],
    )));
    engine.overlays.upsert_execution(ExecutionMarker {
        id: "ex1".into(),
        time_sec: t1 as i64,
        price: 140.0,
        direction: ExecutionDirection::Buy,
        text: "Buy".into(),
        color: [0.0, 0.8, 0.4, 1.0],
    });
    engine.overlays.upsert_comparison(ComparisonSeriesOverlay {
        id: "cmp1".into(),
        symbol: "ETH".into(),
        color: [1.0, 0.5, 0.0, 1.0],
        independent_scale: false,
        visible: true,
        points: vec![(t0 as i64, 125.0), (t1 as i64, 145.0), (t2 as i64, 155.0)],
    });
    engine.overlays.set_marks(
        MarkChannelKind::Bar,
        vec![ChartMark {
            id: "m1".into(),
            channel: MarkChannelKind::Bar,
            time_sec: t1 as i64,
            label: "E".into(),
            tooltip: "Earnings".into(),
            color: [0.2, 0.6, 1.0, 1.0],
            min_size: 16.0,
        }],
    );

    let mut ticks = AxisTicks::new();
    ticks.compute(&engine, 1.0);
    let mut verts = Vec::new();
    let (bg_end, ov_end, total) = build_grid_and_overlay_vertices(&mut verts, &engine, &ticks, 1.0, false, 0.0);
    assert!(ov_end > bg_end && total >= ov_end);
}

#[test]
fn apply_overrides_margins_and_multi_pane_gpu_study_rendering() {
    use rust_charts::drawing::LineStyleKind;
    use rust_charts::overlay::{StudyHline, StudyPaneOverlay, StudyPlot, StudyPlotStyle, StudyValueScale};

    let mut engine = make_multi_day_engine();
    // Overrides
    assert!(engine.apply_override("paneProperties.gridLinesMode", "horz"));
    assert_eq!(engine.grid_lines_mode, GridLinesMode::Horz);
    assert!(engine.apply_override("paneProperties.topMargin", "15"));
    assert!(engine.apply_override("paneProperties.bottomMargin", "12"));
    assert!((engine.price_scale.top_margin - 0.15).abs() < 1e-9);
    assert!((engine.price_scale.bottom_margin - 0.12).abs() < 1e-9);
    assert!(engine.apply_override("mainSeriesProperties.showCountdown", "true"));
    assert!(engine.countdown.visible);
    assert!(engine.apply_override("mainSeriesProperties.showPrevClosePriceLine", "true"));
    assert!(engine.price_lines.show_prev_close_line);
    assert!(engine.apply_override("mainSeriesProperties.bidAsk.visible", "true"));
    assert!(engine.price_lines.show_bid_ask_lines);
    assert!(!engine.apply_override("unknown.override.key", "1"));

    // Multi-pane study rendering in reserved sub-pane space
    engine.viewport.main_pane_height = Some(400.0);
    let pts: Vec<(i64, f64)> = engine
        .series
        .candles()
        .iter()
        .enumerate()
        .map(|(i, c)| (c.time, 30.0 + ((i % 10) as f64) * 5.0))
        .collect();
    assert!(engine.overlays.upsert_study_pane(StudyPaneOverlay {
        id: "rsi_sub".into(),
        title: "RSI (14)".into(),
        overlay_main_pane: false,
        visible: true,
        collapsed: false,
        height_ratio: 0.3,
        scale: StudyValueScale::default(),
        plots: vec![StudyPlot {
            id: "rsi".into(),
            title: "RSI".into(),
            color: [0.5, 0.2, 0.9, 1.0],
            line_width: 1.5,
            style: StudyPlotStyle::Line,
            visible: true,
            points: pts,
        }],
        hlines: vec![
            StudyHline { price: 70.0, color: [0.6, 0.6, 0.6, 0.6], line_style: LineStyleKind::Dashed },
            StudyHline { price: 30.0, color: [0.6, 0.6, 0.6, 0.6], line_style: LineStyleKind::Dashed },
        ],
    }));

    let mut ticks = AxisTicks::new();
    ticks.compute(&engine, 1.0);
    let mut verts = Vec::new();
    let (bg_end, ov_end, _) = build_grid_and_overlay_vertices(&mut verts, &engine, &ticks, 1.0, false, 0.0);
    assert!(ov_end > bg_end + 100, "expected sub-pane study vertices to be emitted");
}


#[test]
fn drawing_text_annotations_and_custom_fib_levels() {
    use rust_charts::drawing::FibLevel;

    let mut engine = make_multi_day_engine();
    let t0 = engine.series.candles()[5].time as f64;
    let t1 = engine.series.candles()[25].time as f64;

    // 1. FibRetracement with custom per-level coefficients, colors, visibility, and label
    let mut fib = DrawingObject::new(
        "fib_custom",
        DrawingToolKind::FibRetracement,
        vec![
            DrawingAnchor { time_sec: t0, price: 110.0 },
            DrawingAnchor { time_sec: t1, price: 160.0 },
        ],
    );
    fib.fib_levels = vec![
        FibLevel { coeff: 0.0, color: [1.0, 0.0, 0.0, 1.0], visible: true, label: Some("Zero".into()) },
        FibLevel { coeff: 0.5, color: [0.0, 1.0, 0.0, 1.0], visible: true, label: None },
        FibLevel { coeff: 0.618, color: [0.0, 0.0, 1.0, 1.0], visible: false, label: None },
        FibLevel { coeff: 1.618, color: [1.0, 1.0, 0.0, 1.0], visible: true, label: Some("Golden".into()) },
    ];
    let prim = compute_drawing_primitives(&fib, &engine, 1.0);
    // 3 visible levels + 1 diagonal trend line = 4 segments
    assert_eq!(prim.segments.len(), 4);
    assert_eq!(prim.segment_colors[0], Some([1.0, 0.0, 0.0, 1.0]));
    assert_eq!(prim.annotations.len(), 3);
    assert!(prim.annotations[0].text.contains("Zero"));
    assert!(prim.annotations[2].text.contains("Golden"));

    // 2. Risk/Reward LongPosition emits Target / R:R / Stop annotations
    let rr_obj = DrawingObject::new(
        "rr_1",
        DrawingToolKind::LongPosition,
        vec![
            DrawingAnchor { time_sec: t0, price: 120.0 },
            DrawingAnchor { time_sec: t1, price: 150.0 },
            DrawingAnchor { time_sec: t1, price: 110.0 },
        ],
    );
    let rr_prim = compute_drawing_primitives(&rr_obj, &engine, 1.0);
    assert_eq!(rr_prim.annotations.len(), 3);
    assert!(rr_prim.annotations.iter().any(|a| a.text.contains("R:R 3.00")));
    assert!(rr_prim.annotations.iter().any(|a| a.text.contains("Target:")));
    assert!(rr_prim.annotations.iter().any(|a| a.text.contains("Stop:")));

    // 3. Measure / Callout / Table emit on-canvas annotations
    let measure = DrawingObject::new(
        "m_1",
        DrawingToolKind::Measure,
        vec![
            DrawingAnchor { time_sec: t0, price: 120.0 },
            DrawingAnchor { time_sec: t1, price: 150.0 },
        ],
    );
    let m_prim = compute_drawing_primitives(&measure, &engine, 1.0);
    assert_eq!(m_prim.annotations.len(), 1);
    assert!(m_prim.annotations[0].text.contains("+30.00"));

    let mut table = DrawingObject::new(
        "tbl_1",
        DrawingToolKind::Table,
        vec![DrawingAnchor { time_sec: t0, price: 140.0 }],
    );
    table.text = "Metric|Value\nWinRate|64%\nSharpe|2.1".into();
    let t_prim = compute_drawing_primitives(&table, &engine, 1.0);
    assert_eq!(t_prim.annotations.len(), 3);
    assert!(t_prim.annotations[0].bold);
    assert!(t_prim.annotations[1].text.contains("64%"));

    // 4. DrawingStore::set_text & set_fib_levels with undo
    assert!(engine.drawings.upsert(fib));
    assert!(engine.drawings.set_text("fib_custom", "Retrace Zone"));
    assert_eq!(engine.drawings.get("fib_custom").unwrap().text, "Retrace Zone");
    assert!(engine.drawings.undo());
    assert_eq!(engine.drawings.get("fib_custom").unwrap().text, "");
}

#[test]
fn per_chart_type_granular_styles_and_overrides() {
    let mut engine = make_multi_day_engine();

    assert!(engine.apply_override("mainSeriesProperties.areaStyle.color1", "#00FF88AA"));
    assert!(engine.apply_override("mainSeriesProperties.areaStyle.color2", "#00FF8800"));
    assert!(engine.apply_override("mainSeriesProperties.areaStyle.linecolor", "#00FF88"));
    assert!(engine.apply_override("mainSeriesProperties.areaStyle.linewidth", "3.0"));
    assert_eq!(engine.series_styles.area.line_width, 3.0);

    assert!(engine.apply_override("mainSeriesProperties.baselineStyle.topFillColor1", "#11AA5580"));
    assert!(engine.apply_override("mainSeriesProperties.baselineStyle.bottomFillColor2", "#DD224480"));
    assert!(engine.apply_override("mainSeriesProperties.baselineStyle.baseLevelPercentage", "65"));
    assert_eq!(engine.baseline_base_level_percentage(), 65.0);

    assert!(engine.apply_override("mainSeriesProperties.barStyle.thinBars", "false"));
    assert!(engine.apply_override("mainSeriesProperties.barStyle.dontDrawOpen", "true"));
    assert!(!engine.series_styles.bar.thin_bars);
    assert!(engine.series_styles.bar.dont_draw_open);

    assert!(engine.apply_override("mainSeriesProperties.hollowCandleStyle.borderUpColor", "#00CCFF"));
    assert!(engine.series_styles.hollow_candle.is_some());

    assert!(engine.apply_override("mainSeriesProperties.kagiStyle.upColor", "#33DD77"));
    assert!(engine.apply_override("mainSeriesProperties.pnfStyle.downColor", "#EE3355"));
    assert!(engine.apply_override("mainSeriesProperties.hlcAreaStyle.highLineColor", "#22BB99"));
}

#[test]
fn native_rust_builtin_technical_indicators_compute_and_attach_to_studies() {
    use rust_charts::indicators::{compute_builtin_indicator, ALL_BUILTIN_INDICATORS};

    let mut engine = make_multi_day_engine();
    // Verify all 23 built-in indicators compute finite values cleanly
    assert_eq!(ALL_BUILTIN_INDICATORS.len(), 23);
    for &kind in ALL_BUILTIN_INDICATORS {
        let pane = compute_builtin_indicator(kind.id(), kind, engine.display_candles(), &[]);
        assert!(!pane.plots.is_empty(), "indicator {:?} must emit at least one plot", kind);
        let finite_count: usize = pane
            .plots
            .iter()
            .flat_map(|p| p.points.iter())
            .filter(|(_, v)| v.is_finite())
            .count();
        assert!(
            finite_count > 0,
            "indicator {:?} produced no finite points on 60 bars",
            kind
        );
    }

    // Attach via ChartEngine API and verify GPU rendering produces vertices
    assert!(engine.add_builtin_indicator("ind_sma20", "sma", &[20.0]));
    assert!(engine.add_builtin_indicator("ind_rsi14", "rsi", &[14.0]));
    assert!(engine.add_builtin_indicator("ind_macd", "macd", &[12.0, 26.0, 9.0]));
    assert!(!engine.add_builtin_indicator("bad", "nonexistent_indicator", &[]));
    assert_eq!(engine.builtin_indicators().len(), 3);
    assert_eq!(engine.overlays.study_panes().len(), 3);

    let mut ticks = AxisTicks::new();
    ticks.compute(&engine, 1.0);
    let mut verts = Vec::new();
    let (_, ov_with_studies, _) = build_grid_and_overlay_vertices(&mut verts, &engine, &ticks, 1.0, false, 0.0);
    assert!(ov_with_studies > 0);

    assert!(engine.remove_builtin_indicator("ind_rsi14"));
    assert_eq!(engine.builtin_indicators().len(), 2);
}

#[test]
fn exchange_holiday_calendars_and_extended_hours_shading() {
    use chrono::TimeZone;
    use rust_charts::core::SessionPhase;

    // Build US equities intraday bars on 2025-07-02 (Wednesday, regular trading day)
    // covering pre-market (08:00 EDT), regular (10:00 EDT), post-market (17:00 EDT)
    let ny = chrono_tz::America::New_York;
    let pre_ts = ny.with_ymd_and_hms(2025, 7, 2, 8, 0, 0).unwrap().timestamp();
    let reg_ts = ny.with_ymd_and_hms(2025, 7, 2, 10, 0, 0).unwrap().timestamp();
    let post_ts = ny.with_ymd_and_hms(2025, 7, 2, 17, 0, 0).unwrap().timestamp();
    // 2025-07-04 is US Independence Day (NYSE holiday!)
    let holiday_ts = ny.with_ymd_and_hms(2025, 7, 4, 11, 0, 0).unwrap().timestamp();

    let bars = vec![
        Candle { time: pre_ts, open: 100.0, high: 101.0, low: 99.5, close: 100.5, volume: 100.0 },
        Candle { time: pre_ts + 1800, open: 100.5, high: 102.0, low: 100.0, close: 101.5, volume: 120.0 },
        Candle { time: reg_ts, open: 101.5, high: 104.0, low: 101.0, close: 103.5, volume: 500.0 },
        Candle { time: post_ts, open: 103.5, high: 104.5, low: 103.0, close: 104.0, volume: 80.0 },
    ];
    let mut engine = ChartEngine::new(
        CandleSeries::with_candles(bars),
        Viewport::new(1000.0, 600.0, 1.0),
        ChartTheme::dark(),
    );
    assert!(engine.set_exchange_calendar("NASDAQ"));
    assert_eq!(engine.classify_bar_session_phase(pre_ts), SessionPhase::PreMarket);
    assert_eq!(engine.classify_bar_session_phase(reg_ts), SessionPhase::Regular);
    assert_eq!(engine.classify_bar_session_phase(post_ts), SessionPhase::PostMarket);
    assert_eq!(engine.classify_bar_session_phase(holiday_ts), SessionPhase::Closed);

    // GPU extended-hours background shading emits vertices when enabled
    let mut ticks = AxisTicks::new();
    ticks.compute(&engine, 1.0);
    let mut verts = Vec::new();
    let (bg_off, _, _) = build_grid_and_overlay_vertices(&mut verts, &engine, &ticks, 1.0, false, 0.0);

    engine.set_extended_hours_shading(true, None, None);
    let (bg_on, _, _) = build_grid_and_overlay_vertices(&mut verts, &engine, &ticks, 1.0, false, 0.0);
    assert!(bg_on > bg_off, "extended-hours shading should emit pre/post-market background quads");

    // Verify override keys work too
    assert!(engine.apply_override("sessions.properties.graphics.backgrounds.preMarket.color", "#FFAA0022"));
    assert!(engine.apply_override("sessions.properties.graphics.backgrounds.postMarket.visible", "false"));
    assert!(!engine.extended_hours.post_market_visible);
}
