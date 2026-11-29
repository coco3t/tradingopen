use rust_charts::core::{ChartEngine, Viewport};
use rust_charts::data::{Candle, CandleSeries, ChartTheme};
use rust_charts::drawing::{
    compute_drawing_primitives, parse_hex_color, DrawingAnchor, DrawingObject, DrawingToolKind,
    HitPart, LineStyleKind, ALL_DRAWING_TOOLS,
};
use rust_charts::overlay::{
    ChartMark, ComparisonSeriesOverlay, ExecutionDirection, ExecutionMarker, MarkChannelKind,
    StudyPaneOverlay, StudyPlot, StudyPlotStyle, StudyValueScale, TradingLineKind,
    TradingLineOverlay,
};
use rust_charts::render::grid_pass::{build_grid_and_overlay_vertices, AxisTicks};

fn make_engine() -> ChartEngine {
    let bars: Vec<Candle> = (0..40)
        .map(|i| Candle {
            time: 1_700_000_000 + i * 60,
            open: 100.0 + i as f64,
            high: 105.0 + i as f64,
            low: 95.0 + i as f64,
            close: 102.0 + i as f64,
            volume: 1000.0,
        })
        .collect();
    let series = CandleSeries::with_candles(bars);
    let vp = Viewport::new(800.0, 500.0, 1.0);
    ChartEngine::new(series, vp, ChartTheme::dark())
}

#[test]
fn all_98_tradingview_drawing_tools_roundtrip_and_expose_valid_point_counts() {
    assert_eq!(ALL_DRAWING_TOOLS.len(), 98);
    for &tool in ALL_DRAWING_TOOLS {
        let tv_id = tool.tv_id();
        assert_eq!(
            DrawingToolKind::from_id(tv_id),
            Some(tool),
            "Failed roundtrip for {tv_id}"
        );
        assert!(tool.required_points() <= 7);
    }
    // Legacy aliases and LineTool* class names resolve cleanly
    assert_eq!(DrawingToolKind::from_id("trendline"), Some(DrawingToolKind::TrendLine));
    assert_eq!(DrawingToolKind::from_id("hline"), Some(DrawingToolKind::HorizontalLine));
    assert_eq!(DrawingToolKind::from_id("LineToolIcon"), Some(DrawingToolKind::Icon));
    assert_eq!(DrawingToolKind::from_id("LineToolEmoji"), Some(DrawingToolKind::Emoji));
    assert_eq!(DrawingToolKind::from_id("LineToolSticker"), Some(DrawingToolKind::Sticker));
    assert_eq!(DrawingToolKind::from_id("LineToolImage"), Some(DrawingToolKind::Image));
    assert_eq!(DrawingToolKind::from_id("LineToolTable"), Some(DrawingToolKind::Table));
}

#[test]
fn drawing_store_hit_test_move_zorder_grouping_undo_redo_and_gpu_emit() {
    let mut engine = make_engine();
    let t0 = 1_700_000_000.0 + 10.0 * 60.0;
    let t1 = 1_700_000_000.0 + 25.0 * 60.0;

    let mut line = DrawingObject::new(
        "tl_1",
        DrawingToolKind::TrendLine,
        vec![
            DrawingAnchor { time_sec: t0, price: 110.0 },
            DrawingAnchor { time_sec: t1, price: 125.0 },
        ],
    );
    line.style.color = parse_hex_color("#2962FF").unwrap();
    assert!(engine.drawings.upsert(line));

    let rect = DrawingObject::new(
        "rect_1",
        DrawingToolKind::Rectangle,
        vec![
            DrawingAnchor { time_sec: t0, price: 115.0 },
            DrawingAnchor { time_sec: t1, price: 130.0 },
        ],
    );
    assert!(engine.drawings.upsert(rect));
    assert_eq!(engine.drawings.len(), 2);

    // Hit-test anchor 0 of tl_1 directly via ChartEngine ScreenProjector
    let x0 = engine.time_to_x(t0);
    let y0 = engine.price_to_y(110.0);
    assert!(x0.is_finite() && y0.is_finite());
    let hit = engine.hit_test_drawing(x0, y0, 6.0).unwrap();
    assert_eq!(hit.id, "tl_1");
    assert_eq!(hit.part, HitPart::Anchor(0));

    // Move body by +10px horizontally, then undo & redo
    let orig_t0 = engine.drawings.get("tl_1").unwrap().points[0].time_sec;
    assert!(engine.move_drawing_by_px("tl_1", None, 12.0, 0.0));
    let moved_t0 = engine.drawings.get("tl_1").unwrap().points[0].time_sec;
    assert!(moved_t0 > orig_t0);
    assert!(engine.drawings.undo());
    assert!((engine.drawings.get("tl_1").unwrap().points[0].time_sec - orig_t0).abs() < 1e-6);
    assert!(engine.drawings.redo());
    assert!((engine.drawings.get("tl_1").unwrap().points[0].time_sec - moved_t0).abs() < 1e-6);

    // Z-order and grouping
    assert!(engine.drawings.bring_to_front("tl_1"));
    assert_eq!(engine.drawings.drawings().last().unwrap().id, "tl_1");
    let gid = engine.drawings.create_group("Main", &["tl_1", "rect_1"]).unwrap();
    assert!(engine.drawings.set_group_lock(&gid, true));
    assert!(!engine.move_drawing_by_px("tl_1", None, 5.0, 0.0) || engine.drawings.is_effectively_locked(engine.drawings.get("tl_1").unwrap()));
    assert!(engine.drawings.set_group_visibility(&gid, false));
    assert!(engine.hit_test_drawing(x0, y0, 6.0).is_none());
    assert!(engine.drawings.set_group_visibility(&gid, true));

    // GPU vertex emission produces non-zero overlay vertices for drawings + trading lines
    let mut ticks = AxisTicks::new();
    ticks.compute(&engine, 1.0);
    let mut verts = Vec::new();
    let (bg_end, overlay_end, _total) = build_grid_and_overlay_vertices(&mut verts, &engine, &ticks, 1.0, false, 0.0);
    assert!(overlay_end > bg_end, "GPU overlay pass must emit vertices for drawings");

    // Curve, DoubleCurve, ParallelChannel, FibRetracement, Flag primitives
    for (kind, pts) in [
        (DrawingToolKind::Curve, vec![DrawingAnchor { time_sec: t0, price: 110.0 }, DrawingAnchor { time_sec: t1, price: 120.0 }]),
        (DrawingToolKind::DoubleCurve, vec![DrawingAnchor { time_sec: t0, price: 110.0 }, DrawingAnchor { time_sec: t1, price: 120.0 }]),
        (DrawingToolKind::FibRetracement, vec![DrawingAnchor { time_sec: t0, price: 110.0 }, DrawingAnchor { time_sec: t1, price: 125.0 }]),
        (DrawingToolKind::Flag, vec![DrawingAnchor { time_sec: t0, price: 115.0 }]),
    ] {
        let prim = compute_drawing_primitives(&DrawingObject::new("p", kind, pts), &engine, 1.0);
        assert!(!prim.segments.is_empty() || !prim.rects.is_empty(), "Expected primitives for {:?}", kind);
    }
}

#[test]
fn overlay_store_handles_orders_stacked_executions_study_scales_comparisons_and_marks() {
    let mut engine = make_engine();

    // Trading lines
    assert!(engine.overlays.upsert_trading_line(TradingLineOverlay {
        id: "ord_1".into(),
        kind: TradingLineKind::Order,
        price: 118.0,
        text: "LIMIT BUY".into(),
        quantity: "1.5".into(),
        color: [0.16, 0.38, 1.0, 1.0],
        line_style: LineStyleKind::Dashed,
        line_width: 1.5,
        extend_left: true,
        editable: true,
    }));
    assert_eq!(engine.overlays.trading_lines().len(), 1);

    // Same-bar multi-execution stacking (TV v29.4.0)
    assert!(engine.overlays.upsert_execution(ExecutionMarker {
        id: "ex_1".into(), time_sec: 1_700_000_600, price: 112.0,
        direction: ExecutionDirection::Buy, text: "Buy 1".into(), color: [0.0, 0.8, 0.4, 1.0],
    }));
    assert!(engine.overlays.upsert_execution(ExecutionMarker {
        id: "ex_2".into(), time_sec: 1_700_000_600, price: 112.5,
        direction: ExecutionDirection::Buy, text: "Buy 2".into(), color: [0.0, 0.8, 0.4, 1.0],
    }));
    let stacked = engine.overlays.stacked_executions();
    assert_eq!(stacked.len(), 2);
    assert_eq!(stacked[0].stack_index, 0);
    assert_eq!(stacked[1].stack_index, 1);

    // Independent StudyValueScale
    let mut scale = StudyValueScale::default();
    scale.fit_values([20.0, 50.0, 80.0].into_iter());
    assert!(scale.min < 20.0 && scale.max > 80.0);
    assert!(scale.set_manual_range(0.0, 100.0));
    assert!(!scale.auto_scale);
    assert!((scale.value_to_y(50.0, 10.0, 100.0).unwrap() - 60.0).abs() < 1e-6);

    assert!(engine.overlays.upsert_study_pane(StudyPaneOverlay {
        id: "rsi_1".into(),
        title: "RSI (14)".into(),
        overlay_main_pane: false,
        visible: true,
        collapsed: false,
        height_ratio: 0.25,
        scale,
        plots: vec![StudyPlot {
            id: "plot_0".into(),
            title: "RSI".into(),
            color: [0.5, 0.3, 0.8, 1.0],
            line_width: 2.0,
            style: StudyPlotStyle::Line,
            visible: true,
            points: vec![(1_700_000_000, 45.0), (1_700_000_060, 55.0)],
        }],
        hlines: vec![],
    }));
    assert_eq!(engine.overlays.study_panes().len(), 1);

    // Comparison series at-or-before alignment
    assert!(engine.overlays.upsert_comparison(ComparisonSeriesOverlay {
        id: "cmp_eth".into(),
        symbol: "ETHUSDT".into(),
        color: [1.0, 0.5, 0.0, 1.0],
        independent_scale: true,
        visible: true,
        points: vec![(100, 2000.0), (300, 2100.0), (200, 2050.0)],
    }));
    let cmp = &engine.overlays.comparisons()[0];
    assert_eq!(cmp.value_at_or_before(250), Some(2050.0));
    assert_eq!(cmp.value_at_or_before(99), None);
    assert_eq!(cmp.visible_range_bounds(150, 300), Some((2050.0, 2100.0)));

    // Marks
    engine.overlays.set_marks(MarkChannelKind::Bar, vec![ChartMark {
        id: "m1".into(), channel: MarkChannelKind::Bar, time_sec: 1_700_000_600,
        label: "E".into(), tooltip: "Earnings".into(), color: [0.2, 0.6, 1.0, 1.0], min_size: 16.0,
    }]);
    assert_eq!(engine.overlays.marks().len(), 1);
    engine.overlays.clear_marks(Some(MarkChannelKind::Bar));
    assert!(engine.overlays.marks().is_empty());
}

#[test]
fn native_context_menu_hit_test_and_actions_in_rust() {
    use rust_charts::core::chart::ContextMenuZone;
    let mut engine = make_engine();
    let chart_rect = engine.viewport.chart_rect();
    let price_rect = engine.viewport.price_axis_rect();
    let time_rect = engine.viewport.time_axis_rect();

    // 1. Price-axis zone
    let hit_price = engine.hit_test_context_menu(
        (price_rect.x + price_rect.width * 0.5) as f64,
        (price_rect.y + price_rect.height * 0.5) as f64,
        8.0,
    );
    assert_eq!(hit_price.zone, ContextMenuZone::PriceAxis);

    // 2. Time-axis zone
    let hit_time = engine.hit_test_context_menu(
        (time_rect.x + time_rect.width * 0.5) as f64,
        (time_rect.y + time_rect.height * 0.5) as f64,
        8.0,
    );
    assert_eq!(hit_time.zone, ContextMenuZone::TimeAxis);

    // 3. Pane zone
    let pane_x = (chart_rect.x + chart_rect.width * 0.5) as f64;
    let pane_y = (chart_rect.y + chart_rect.height * 0.5) as f64;
    let hit_pane = engine.hit_test_context_menu(pane_x, pane_y, 8.0);
    assert_eq!(hit_pane.zone, ContextMenuZone::Pane);
    assert!(hit_pane.price.is_some());

    // 4. Drawing zone + actions
    let y_price = engine.y_to_price(pane_y);
    assert!(engine.drawings.upsert(DrawingObject::new(
        "ctx_hline",
        DrawingToolKind::HorizontalLine,
        vec![DrawingAnchor { time_sec: 1_700_000_600.0, price: y_price }],
    )));
    let hit_draw = engine.hit_test_context_menu(pane_x, pane_y, 8.0);
    assert_eq!(hit_draw.zone, ContextMenuZone::Drawing);
    assert_eq!(hit_draw.drawing_id.as_deref(), Some("ctx_hline"));
    assert!(!hit_draw.drawing_locked);
    assert!(!hit_draw.drawing_hidden);

    assert!(engine.execute_context_action("drawing-toggle-lock", Some("ctx_hline")));
    assert!(engine.drawings.get("ctx_hline").unwrap().locked);
    assert!(engine.execute_context_action("drawing-hide", Some("ctx_hline")));
    assert!(engine.drawings.get("ctx_hline").unwrap().hidden);
    assert!(engine.execute_context_action("drawing-delete", Some("ctx_hline")));
    assert!(engine.drawings.get("ctx_hline").is_none());

    // 5. Price scale actions in Rust
    assert!(engine.execute_context_action("price-scale-log", None));
    assert_eq!(engine.price_scale_mode_code(), 1);
    assert!(engine.execute_context_action("price-scale-percentage", None));
    assert_eq!(engine.price_scale_mode_code(), 2);
    assert!(engine.execute_context_action("invert-scale", None));
    assert!(engine.price_scale.inverted);
    assert!(engine.execute_context_action("reset-price-scale", None));
    assert!(!engine.price_scale.inverted);
    assert!(engine.price_scale.auto_scale);

    // 6. Localized context menu items built in Rust (zh / en)
    let zh_items = engine.build_context_menu_items(
        ContextMenuZone::Pane,
        "zh",
        &rust_charts::core::chart::ContextMenuStateInput {
            formatted_price: Some("72.18".to_string()),
            has_price: true,
            magnet_mode: 0,
            can_paste_drawings: false,
            has_drawings: false,
            has_indicators: true,
            timezone: None,
            drawing_locked: false,
            drawing_hidden: false,
        },
    );
    assert_eq!(zh_items[0].label.as_deref(), Some("重置图表视图"));
    assert_eq!(zh_items[1].label.as_deref(), Some("在 72.18 添加警报"));
    assert_eq!(zh_items[3].label.as_deref(), Some("复制价格 (72.18)"));
    assert_eq!(zh_items[4].label.as_deref(), Some("磁铁模式：关闭"));
    assert_eq!(zh_items.last().unwrap().label.as_deref(), Some("设置…"));

    let en_items = engine.build_context_menu_items(
        ContextMenuZone::PriceAxis,
        "en",
        &rust_charts::core::chart::ContextMenuStateInput::default(),
    );
    assert_eq!(en_items[0].label.as_deref(), Some("Regular"));
    assert_eq!(en_items[2].label.as_deref(), Some("Percentage"));
    assert!(en_items[2].checked);

    // 7. Sub-pane legend anchors computed in Rust
    let anchors = engine.compute_sub_pane_legend_anchors(
        &["study:rsi".to_string(), "study:collapsed".to_string()],
        &["rsi_14".to_string(), "macd".to_string()],
        &[420.0, 560.0],
        &[140.0, 24.0],
        &[false, true],
    );
    assert_eq!(anchors.len(), 1);
    assert_eq!(anchors[0].pane_id, "study:rsi");
    assert_eq!(anchors[0].script_id, "rsi_14");
    assert_eq!(anchors[0].y, 424.0);
    assert!(anchors[0].max_width >= 120.0);
}
