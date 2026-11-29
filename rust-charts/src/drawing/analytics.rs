//! Pure-Rust analytical computations for TradingView bar-backed drawing tools:
//! - Linear Regression Trend (`compute_regression_trend`)
//! - Anchored VWAP (`compute_anchored_vwap`)
//! - Fixed-Range Volume Profile with POC / VAH / VAL (`compute_fixed_range_volume_profile`)
//! - Risk/Reward Position Metrics (`compute_risk_reward_metrics`)

use crate::data::Candle;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RegressionTrendResult {
    pub start_time: i64,
    pub end_time: i64,
    pub bar_count: usize,
    pub slope: f64,
    pub intercept: f64,
    pub std_dev: f64,
    pub pearson_r: f64,
    pub mid_start: f64,
    pub mid_end: f64,
    pub upper_start: f64,
    pub upper_end: f64,
    pub lower_start: f64,
    pub lower_end: f64,
}

/// Computes TradingView Linear Regression Trend (`linetoolregressiontrend`) over bars in `[t0, t1]`
/// with `std_mult` (default `2.0`) upper/lower standard-deviation channels.
pub fn compute_regression_trend(
    candles: &[Candle],
    time_a: i64,
    time_b: i64,
    std_mult: f64,
) -> Option<RegressionTrendResult> {
    let t_min = time_a.min(time_b);
    let t_max = time_a.max(time_b);
    let mult = if std_mult.is_finite() && std_mult > 0.0 { std_mult } else { 2.0 };

    let slice: Vec<&Candle> = candles
        .iter()
        .filter(|c| c.time >= t_min && c.time <= t_max && c.close.is_finite())
        .collect();
    let n = slice.len();
    if n < 2 {
        return None;
    }

    let nf = n as f64;
    let mut sum_x = 0.0;
    let mut sum_y = 0.0;
    let mut sum_xx = 0.0;
    let mut sum_xy = 0.0;
    let mut sum_yy = 0.0;
    for (i, c) in slice.iter().enumerate() {
        let x = i as f64;
        let y = c.close;
        sum_x += x;
        sum_y += y;
        sum_xx += x * x;
        sum_xy += x * y;
        sum_yy += y * y;
    }
    let denom = nf * sum_xx - sum_x * sum_x;
    if denom.abs() < 1e-12 {
        return None;
    }
    let slope = (nf * sum_xy - sum_x * sum_y) / denom;
    let intercept = (sum_y - slope * sum_x) / nf;

    let mut var_sum = 0.0;
    for (i, c) in slice.iter().enumerate() {
        let pred = intercept + slope * (i as f64);
        let diff = c.close - pred;
        var_sum += diff * diff;
    }
    let std_dev = (var_sum / nf).sqrt();

    let denom_y = nf * sum_yy - sum_y * sum_y;
    let pearson_r = if denom_y > 1e-12 {
        ((nf * sum_xy - sum_x * sum_y) / (denom * denom_y).sqrt()).clamp(-1.0, 1.0)
    } else {
        0.0
    };

    let mid_start = intercept;
    let mid_end = intercept + slope * ((n - 1) as f64);
    let offset = std_dev * mult;

    Some(RegressionTrendResult {
        start_time: slice.first()?.time,
        end_time: slice.last()?.time,
        bar_count: n,
        slope,
        intercept,
        std_dev,
        pearson_r,
        mid_start,
        mid_end,
        upper_start: mid_start + offset,
        upper_end: mid_end + offset,
        lower_start: mid_start - offset,
        lower_end: mid_end - offset,
    })
}

/// Computes TradingView Anchored VWAP (`linetoolanchoredvwap`) starting at `anchor_time`:
/// `VWAP_i = sum(hlc3 * volume) / sum(volume)`.
pub fn compute_anchored_vwap(candles: &[Candle], anchor_time: i64) -> Vec<(i64, f64)> {
    let mut out = Vec::new();
    let mut cum_pv = 0.0;
    let mut cum_v = 0.0;
    for c in candles.iter().filter(|c| c.time >= anchor_time) {
        let hlc3 = (c.high + c.low + c.close) / 3.0;
        if !hlc3.is_finite() {
            continue;
        }
        let v = if c.volume.is_finite() && c.volume > 0.0 { c.volume } else { 0.0 };
        cum_pv += hlc3 * v;
        cum_v += v;
        if cum_v > 0.0 {
            out.push((c.time, cum_pv / cum_v));
        } else {
            out.push((c.time, hlc3));
        }
    }
    out
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VolumeProfileBin {
    pub price_low: f64,
    pub price_high: f64,
    pub up_volume: f64,
    pub down_volume: f64,
    pub total_volume: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct VolumeProfileResult {
    pub start_time: i64,
    pub end_time: i64,
    pub min_price: f64,
    pub max_price: f64,
    pub total_volume: f64,
    pub poc_price: f64,
    pub vah_price: f64,
    pub val_price: f64,
    pub bins: Vec<VolumeProfileBin>,
}

/// Computes TradingView Fixed-Range Volume Profile (`linetoolfixedrangevolumeprofile`) over `[time_a, time_b]`,
/// including Point of Control (POC) and 70% Value Area (VAH / VAL).
pub fn compute_fixed_range_volume_profile(
    candles: &[Candle],
    time_a: i64,
    time_b: i64,
    row_count: usize,
) -> Option<VolumeProfileResult> {
    let t_min = time_a.min(time_b);
    let t_max = time_a.max(time_b);
    let rows = row_count.clamp(4, 200);

    let slice: Vec<&Candle> = candles
        .iter()
        .filter(|c| c.time >= t_min && c.time <= t_max && c.high.is_finite() && c.low.is_finite())
        .collect();
    if slice.is_empty() {
        return None;
    }

    let mut min_price = f64::INFINITY;
    let mut max_price = f64::NEG_INFINITY;
    for c in &slice {
        if c.low < min_price { min_price = c.low; }
        if c.high > max_price { max_price = c.high; }
    }
    if !min_price.is_finite() || !max_price.is_finite() {
        return None;
    }
    let span = (max_price - min_price).max(1e-9);
    let step = span / (rows as f64);

    let mut bins: Vec<VolumeProfileBin> = (0..rows)
        .map(|i| VolumeProfileBin {
            price_low: min_price + (i as f64) * step,
            price_high: min_price + ((i + 1) as f64) * step,
            up_volume: 0.0,
            down_volume: 0.0,
            total_volume: 0.0,
        })
        .collect();

    let mut total_volume = 0.0;
    for c in &slice {
        let vol = if c.volume.is_finite() && c.volume > 0.0 { c.volume } else { 0.0 };
        if vol <= 0.0 {
            continue;
        }
        let lo_idx = (((c.low - min_price) / step).floor() as isize).clamp(0, (rows - 1) as isize) as usize;
        let hi_idx = (((c.high - min_price) / step).floor() as isize).clamp(0, (rows - 1) as isize) as usize;
        let count = (hi_idx - lo_idx + 1) as f64;
        let share = vol / count;
        let is_up = c.close >= c.open;
        for bin in &mut bins[lo_idx..=hi_idx] {
            if is_up {
                bin.up_volume += share;
            } else {
                bin.down_volume += share;
            }
            bin.total_volume += share;
        }
        total_volume += vol;
    }

    // Point of Control (bin with highest total volume)
    let mut poc_idx = 0usize;
    let mut poc_vol = -1.0_f64;
    for (i, bin) in bins.iter().enumerate() {
        if bin.total_volume > poc_vol {
            poc_vol = bin.total_volume;
            poc_idx = i;
        }
    }
    let poc_price = 0.5 * (bins[poc_idx].price_low + bins[poc_idx].price_high);

    // 70% Value Area expansion outward from POC
    let va_target = total_volume * 0.70;
    let mut va_vol = bins[poc_idx].total_volume;
    let mut lo_va = poc_idx;
    let mut hi_va = poc_idx;
    while va_vol < va_target && (lo_va > 0 || hi_va + 1 < rows) {
        let up_v = if hi_va + 1 < rows { bins[hi_va + 1].total_volume } else { -1.0 };
        let dn_v = if lo_va > 0 { bins[lo_va - 1].total_volume } else { -1.0 };
        if up_v >= dn_v && hi_va + 1 < rows {
            hi_va += 1;
            va_vol += bins[hi_va].total_volume;
        } else if lo_va > 0 {
            lo_va -= 1;
            va_vol += bins[lo_va].total_volume;
        } else {
            break;
        }
    }

    Some(VolumeProfileResult {
        start_time: slice.first()?.time,
        end_time: slice.last()?.time,
        min_price,
        max_price,
        total_volume,
        poc_price,
        vah_price: bins[hi_va].price_high,
        val_price: bins[lo_va].price_low,
        bins,
    })
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RiskRewardMetrics {
    pub is_long: bool,
    pub entry: f64,
    pub target: f64,
    pub stop: f64,
    pub reward: f64,
    pub risk: f64,
    pub risk_reward_ratio: f64,
    pub reward_pct: f64,
    pub risk_pct: f64,
}

/// Computes TradingView Risk/Reward Long & Short position metrics.
pub fn compute_risk_reward_metrics(
    is_long: bool,
    entry: f64,
    target: f64,
    stop: f64,
) -> Option<RiskRewardMetrics> {
    if !entry.is_finite() || !target.is_finite() || !stop.is_finite() || entry == 0.0 {
        return None;
    }
    let (reward, risk) = if is_long {
        ((target - entry).max(0.0), (entry - stop).max(0.0))
    } else {
        ((entry - target).max(0.0), (stop - entry).max(0.0))
    };
    let ratio = if risk > 1e-12 { reward / risk } else { f64::INFINITY };
    Some(RiskRewardMetrics {
        is_long,
        entry,
        target,
        stop,
        reward,
        risk,
        risk_reward_ratio: ratio,
        reward_pct: (reward / entry.abs()) * 100.0,
        risk_pct: (risk / entry.abs()) * 100.0,
    })
}
