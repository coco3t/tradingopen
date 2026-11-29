use rust_charts::data::aggregated_bars::*;
use rust_charts::data::price_source::PriceSource;
fn samples(prices: &[f64]) -> Vec<PriceSample> {
    prices
        .iter()
        .enumerate()
        .map(|(i, &price)| PriceSample {
            time: i as i64,
            price,
        })
        .collect()
}

#[test]
fn renko_continuation_and_two_brick_reversal() {
    let bars = renko(&samples(&[100., 103., 102., 101., 100.]), 1.).unwrap();
    assert_eq!(
        bars.iter()
            .map(|b| (b.open, b.close, b.source_index))
            .collect::<Vec<_>>(),
        vec![
            (100., 101., 1),
            (101., 102., 1),
            (102., 103., 1),
            (102., 101., 3),
            (101., 100., 4)
        ]
    );
}
#[test]
fn kagi_extends_and_reverses_at_threshold() {
    let bars = kagi(&samples(&[100., 102., 103., 102.1, 101., 104.]), 2.).unwrap();
    assert_eq!(
        bars.iter()
            .map(|b| (b.open, b.close, b.source_index))
            .collect::<Vec<_>>(),
        vec![(100., 103., 2), (103., 101., 4), (101., 104., 5)]
    );
}
#[test]
fn line_break_uses_window_extremes_and_strict_break() {
    let bars = line_break(&samples(&[100., 101., 102., 103., 100., 99.]), 3).unwrap();
    assert_eq!(
        bars.iter().map(|b| (b.open, b.close)).collect::<Vec<_>>(),
        vec![(100., 101.), (101., 102.), (102., 103.), (102., 99.)]
    );
}
#[test]
fn point_figure_columns_and_reversal() {
    let bars = point_and_figure(&samples(&[100., 104., 102., 101., 105.]), 1., 3).unwrap();
    assert_eq!(
        bars.iter()
            .map(|c| (c.first, c.last, c.direction, c.source_index))
            .collect::<Vec<_>>(),
        vec![
            (101., 104., Direction::Up, 1),
            (103., 101., Direction::Down, 3),
            (102., 105., Direction::Up, 4)
        ]
    );
}
#[test]
fn replacing_last_sample_recomputes_recursive_history() {
    let mut input = samples(&[100., 103., 100.]);
    assert_eq!(renko(&input, 1.).unwrap().len(), 5);
    input.last_mut().unwrap().price = 102.;
    let rebuilt = renko(&input, 1.).unwrap();
    assert_eq!(rebuilt.len(), 3);
    assert_eq!(rebuilt.last().unwrap().close, 103.);
}
#[test]
fn validation_and_empty_inputs() {
    assert_eq!(renko(&[], 1.).unwrap(), vec![]);
    assert_eq!(line_break(&[], 0), Err(AggregateError::InvalidParameter));
    assert_eq!(
        kagi(&samples(&[1., f64::NAN]), 1.),
        Err(AggregateError::InvalidSample)
    );
    assert_eq!(
        point_and_figure(
            &[
                PriceSample { time: 1, price: 1. },
                PriceSample { time: 1, price: 2. }
            ],
            1.,
            3
        ),
        Err(AggregateError::NonIncreasingTime)
    );
    assert_eq!(
        renko(&samples(&[1., 2.]), 0.),
        Err(AggregateError::InvalidParameter)
    );
}

#[test]
fn wilder_atr_seed_gaps_and_validation() {
    let bars = [(11., 9., 10.), (14., 12., 13.), (15., 12., 14.)];
    assert_eq!(latest_atr(bars, 0), Err(AggregateError::InvalidParameter));
    assert_eq!(latest_atr(bars, 4), Ok(None));
    assert_eq!(latest_atr(bars, 2), Ok(Some(3.0)));
    assert_eq!(latest_atr([(1., 2., 1.)], 1), Err(AggregateError::InvalidSample));
    assert_eq!(latest_atr([(f64::NAN, 0., 0.)], 1), Err(AggregateError::InvalidSample));
}

fn ohlc(rows: &[(f64, f64, f64, f64)]) -> Vec<OhlcSample> {
    rows.iter()
        .enumerate()
        .map(|(i, &(open, high, low, close))| OhlcSample {
            time: i as i64,
            open,
            high,
            low,
            close,
        })
        .collect()
}

#[test]
fn renko_high_low_triggers_on_extremes_and_avoids_same_bar_whipsaw() {
    let bars = ohlc(&[
        (100., 100.5, 99.5, 100.),
        // Close moves +0.5 (< 1.0), but high reaches 102.4 -> 2 Up bricks in HL mode, 0 in Close mode
        (100., 102.4, 99.5, 100.5),
        // Outside bar during Up trend: high continues to 103.2 (+1 Up brick), low drops to 99.0.
        // Continuation-first rule emits the Up brick and does not whipsaw Down on the same bar.
        (100.5, 103.2, 99.0, 99.5),
        // Next bar has no continuation (high 103.5 < 104.0), low reaches 100.5 <= 103 - 2 = 101 -> Down reversal
        (101.0, 103.5, 100.5, 102.0),
    ]);

    let close_bricks = renko_with_source(&bars, 1.0, RenkoSource::Close).unwrap();
    assert_eq!(
        close_bricks
            .iter()
            .map(|b| (b.open, b.close, b.direction, b.source_index))
            .collect::<Vec<_>>(),
        vec![
            (100., 101., Direction::Up, 3),
            (101., 102., Direction::Up, 3),
        ]
    );

    let hl_bricks = renko_with_source(&bars, 1.0, RenkoSource::HighLow).unwrap();
    assert_eq!(
        hl_bricks
            .iter()
            .map(|b| (b.open, b.close, b.direction, b.source_index))
            .collect::<Vec<_>>(),
        vec![
            (100., 101., Direction::Up, 1),
            (101., 102., Direction::Up, 1),
            (102., 103., Direction::Up, 2),
            (102., 101., Direction::Down, 3),
        ]
    );
}

#[test]
fn renko_high_low_matches_close_mode_for_flat_ohlc() {
    let prices = [100., 103., 102., 101., 100., 102.5, 98.];
    let flat_ohlc: Vec<OhlcSample> = prices
        .iter()
        .enumerate()
        .map(|(i, &p)| OhlcSample {
            time: i as i64,
            open: p,
            high: p,
            low: p,
            close: p,
        })
        .collect();
    let expected = renko(&samples(&prices), 1.0).unwrap();
    let actual = renko_high_low(&flat_ohlc, 1.0).unwrap();
    assert_eq!(actual, expected);
}

#[test]
fn renko_high_low_handles_zero_negative_and_extreme_prices_safely() {
    // Crossing zero and negative values
    let neg = ohlc(&[
        (-3.0, -2.5, -3.5, -3.0),
        (-3.0, 0.2, -3.2, -2.5),  // high reaches +0.2 -> Up bricks -3->-2, -2->-1, -1->0
        (-1.5, 0.5, -2.4, -0.5),  // no continuation (< 1.0), low -2.4 <= 0 - 2 = -2 -> Down reversal -1->-2
        (-0.5, 0.5, -3.1, -2.0),  // continuation Down -> -2->-3
    ]);
    let bricks = renko_high_low(&neg, 1.0).unwrap();
    assert_eq!(
        bricks
            .iter()
            .map(|b| (b.open, b.close, b.direction))
            .collect::<Vec<_>>(),
        vec![
            (-3.0, -2.0, Direction::Up),
            (-2.0, -1.0, Direction::Up),
            (-1.0, 0.0, Direction::Up),
            (-1.0, -2.0, Direction::Down),
            (-2.0, -3.0, Direction::Down),
        ]
    );

    // Invalid OHLC and non-positive brick size rejected
    assert_eq!(
        renko_high_low(&ohlc(&[(10.0, 9.0, 11.0, 10.0)]), 1.0),
        Err(AggregateError::InvalidSample)
    );
    assert_eq!(
        renko_high_low(&ohlc(&[(10.0, 11.0, 9.0, 12.0)]), 1.0),
        Err(AggregateError::InvalidSample)
    );
    assert_eq!(
        renko_high_low(&ohlc(&[(10.0, 11.0, 9.0, 10.0)]), 0.0),
        Err(AggregateError::InvalidParameter)
    );

    // Extreme floating-point precision loss (price + brick_size == price) rejected cleanly
    assert_eq!(
        renko_high_low(
            &ohlc(&[
                (1e20, 1e20, 1e20, 1e20),
                (1e20, 1e20 + 1e10, 1e20, 1e20),
            ]),
            1.0
        ),
        Err(AggregateError::InvalidParameter)
    );

    // Output cap guard (TooManyOutputs) triggers safely on huge move / tiny brick
    assert_eq!(
        renko_high_low(
            &ohlc(&[(0.0, 0.0, 0.0, 0.0), (0.0, 200_000.0, 0.0, 0.0)]),
            1.0
        ),
        Err(AggregateError::TooManyOutputs)
    );
}

#[test]
fn kagi_yin_yang_shoulder_and_waist_transitions_match_tv() {
    // Up 100->103 (Yang), Down 103->101 (Yang, shoulder at 103),
    // Up 101->104 (Yang, waist at 101, breaks shoulder 103 while already Yang -> no switch),
    // Down 104->99 (breaks prior waist 101 -> switches Yang->Yin at 101),
    // Up 99->102 (Yin, does not break prior shoulder 104),
    // Down 102->100 (Yin, does not break prior waist 99),
    // Up 100->105 (breaks prior shoulder 102 -> switches Yin->Yang at 102).
    let prices = [100., 103., 101., 104., 99., 102., 100., 105.];
    let bars: Vec<OhlcSample> = prices
        .iter()
        .enumerate()
        .map(|(i, &p)| OhlcSample {
            time: i as i64,
            open: p,
            high: p,
            low: p,
            close: p,
        })
        .collect();
    let segs = kagi_with_config(&bars, KagiConfig::fixed(2.0)).unwrap();
    assert_eq!(segs.len(), 7);

    assert_eq!(segs[0].start_thickness, KagiThickness::Yang);
    assert_eq!(segs[0].end_thickness, KagiThickness::Yang);
    assert_eq!(segs[0].transition_price, None);
    assert_eq!(segs[0].turn_kind, None);

    assert_eq!(segs[1].turn_kind, Some(KagiTurnKind::Shoulder));
    assert_eq!(segs[1].start_thickness, KagiThickness::Yang);
    assert_eq!(segs[1].end_thickness, KagiThickness::Yang);
    assert_eq!(segs[1].transition_price, None);

    assert_eq!(segs[2].turn_kind, Some(KagiTurnKind::Waist));
    assert_eq!(segs[2].start_thickness, KagiThickness::Yang);
    assert_eq!(segs[2].end_thickness, KagiThickness::Yang);
    assert_eq!(segs[2].transition_price, None);

    assert_eq!(segs[3].turn_kind, Some(KagiTurnKind::Shoulder));
    assert_eq!(segs[3].start_thickness, KagiThickness::Yang);
    assert_eq!(segs[3].end_thickness, KagiThickness::Yin);
    assert_eq!(segs[3].transition_price, Some(101.0));

    assert_eq!(segs[4].turn_kind, Some(KagiTurnKind::Waist));
    assert_eq!(segs[4].start_thickness, KagiThickness::Yin);
    assert_eq!(segs[4].end_thickness, KagiThickness::Yin);
    assert_eq!(segs[4].transition_price, None);

    assert_eq!(segs[5].turn_kind, Some(KagiTurnKind::Shoulder));
    assert_eq!(segs[5].start_thickness, KagiThickness::Yin);
    assert_eq!(segs[5].end_thickness, KagiThickness::Yin);
    assert_eq!(segs[5].transition_price, None);

    assert_eq!(segs[6].turn_kind, Some(KagiTurnKind::Waist));
    assert_eq!(segs[6].start_thickness, KagiThickness::Yin);
    assert_eq!(segs[6].end_thickness, KagiThickness::Yang);
    assert_eq!(segs[6].transition_price, Some(102.0));
}

#[test]
fn kagi_atr_sizing_and_price_source_work_end_to_end() {
    // True Ranges: bar0=2, bar1=2 (seed ATR(2)=2.0), bar2=2 (ATR=2.0), bar3=2 (ATR=2.0), bar4=3 (ATR=2.5)
    let bars = ohlc(&[
        (100., 101., 99., 100.),
        (101., 102., 100., 102.),
        (102., 103., 101., 103.),
        (102., 103., 101., 101.),
        (102., 104., 101., 104.),
    ]);
    assert_eq!(
        resolve_kagi_reversal(&bars, KagiSizing::Atr(2)),
        Ok(Some(2.5))
    );
    // Insufficient history -> empty output (not error)
    assert_eq!(kagi_atr(&bars, 10, PriceSource::Close).unwrap(), vec![]);
    // Period 0 -> InvalidParameter
    assert_eq!(
        kagi_atr(&bars, 0, PriceSource::Close),
        Err(AggregateError::InvalidParameter)
    );
    let atr_segs = kagi_atr(&bars, 2, PriceSource::Close).unwrap();
    // ATR = 2.5: 100->103 Up (drop to 101 is 2.0 < 2.5 so no reversal!), then extends to 104!
    assert_eq!(atr_segs.len(), 1);
    assert_eq!(atr_segs[0].open, 100.0);
    assert_eq!(atr_segs[0].close, 104.0);
}

#[test]
fn point_and_figure_high_low_vs_close_and_atr_box_sizing() {
    let bars = ohlc(&[
        (100., 100.5, 99.5, 100.),
        // Close moves +0.5 (< 1 box), but High hits 103.2 -> X column 101..103 in HighLow mode
        (100., 103.2, 99.5, 100.5),
        // Outside bar: High reaches 104.2 (+1 X box) AND Low drops to 99.0.
        // Continuation-first rule extends X to 104 and does NOT reverse on the same bar.
        (100.5, 104.2, 99.0, 99.5),
        // Next bar: High 104.5 (< 105 no new X), Low 100.8 <= 104 - 3 = 101 -> O column 103..101
        (101., 104.5, 100.8, 102.0),
    ]);

    let close_cols = point_and_figure_with_config(&bars, PnfConfig::default()).unwrap();
    assert_eq!(
        close_cols
            .iter()
            .map(|c| (c.first, c.last, c.direction, c.source_index))
            .collect::<Vec<_>>(),
        vec![(101., 102., Direction::Up, 3)]
    );

    let hl_cols =
        point_and_figure_with_config(&bars, PnfConfig::fixed(1.0, 3).with_source(PnfSource::HighLow))
            .unwrap();
    assert_eq!(
        hl_cols
            .iter()
            .map(|c| (c.first, c.last, c.direction, c.source_index))
            .collect::<Vec<_>>(),
        vec![
            (101., 104., Direction::Up, 2),
            (103., 101., Direction::Down, 3),
        ]
    );

    // Flat OHLC in HighLow mode matches Close mode identically
    let prices = [100., 104., 102., 101., 105., 101., 104.];
    let flat: Vec<OhlcSample> = prices
        .iter()
        .enumerate()
        .map(|(i, &p)| OhlcSample {
            time: i as i64,
            open: p,
            high: p,
            low: p,
            close: p,
        })
        .collect();
    assert_eq!(
        point_and_figure_high_low(&flat, 1.0, 3).unwrap(),
        point_and_figure(&samples(&prices), 1.0, 3).unwrap()
    );
}

#[test]
fn line_break_with_config_respects_source_and_n_lines() {
    // High/low differ from close so Hl2 creates different lines than Close.
    let bars = ohlc(&[
        (100., 102., 98., 100.),
        (100., 106., 100., 101.), // close=101, hl2=103
        (102., 108., 102., 102.), // close=102, hl2=105
        (102., 103., 99., 100.),  // close=100, hl2=101 (breaks 1-line 103..105 -> rev!)
    ]);
    let close_3 = line_break_with_config(&bars, LineBreakConfig::default()).unwrap();
    assert_eq!(close_3.len(), 2);
    assert_eq!(close_3[0].close, 101.0);
    assert_eq!(close_3[1].close, 102.0);

    let hl2_1 =
        line_break_with_config(&bars, LineBreakConfig::new(1, PriceSource::Hl2)).unwrap();
    assert_eq!(
        hl2_1.iter().map(|l| (l.open, l.close, l.direction)).collect::<Vec<_>>(),
        vec![
            (100.0, 103.0, Direction::Up),
            (103.0, 105.0, Direction::Up),
            (103.0, 101.0, Direction::Down),
        ]
    );
}
