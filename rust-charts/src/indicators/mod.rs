//! Native pure-Rust technical indicator calculation engine feeding directly into
//! `OverlayStore::study_panes` (TradingView built-in studies parity).

use crate::data::Candle;
use crate::drawing::LineStyleKind;
use crate::overlay::{StudyHline, StudyPaneOverlay, StudyPlot, StudyPlotStyle, StudyValueScale};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum BuiltinIndicatorKind {
    Sma,
    Ema,
    Wma,
    Rma,
    Vwma,
    Vwap,
    BollingerBands,
    KeltnerChannels,
    DonchianChannels,
    Supertrend,
    ParabolicSar,
    Ichimoku,
    Rsi,
    Macd,
    Stochastic,
    Atr,
    Cci,
    WilliamsR,
    Obv,
    Momentum,
    Roc,
    Mfi,
    Adx,
}

pub const ALL_BUILTIN_INDICATORS: &[BuiltinIndicatorKind] = &[
    BuiltinIndicatorKind::Sma,
    BuiltinIndicatorKind::Ema,
    BuiltinIndicatorKind::Wma,
    BuiltinIndicatorKind::Rma,
    BuiltinIndicatorKind::Vwma,
    BuiltinIndicatorKind::Vwap,
    BuiltinIndicatorKind::BollingerBands,
    BuiltinIndicatorKind::KeltnerChannels,
    BuiltinIndicatorKind::DonchianChannels,
    BuiltinIndicatorKind::Supertrend,
    BuiltinIndicatorKind::ParabolicSar,
    BuiltinIndicatorKind::Ichimoku,
    BuiltinIndicatorKind::Rsi,
    BuiltinIndicatorKind::Macd,
    BuiltinIndicatorKind::Stochastic,
    BuiltinIndicatorKind::Atr,
    BuiltinIndicatorKind::Cci,
    BuiltinIndicatorKind::WilliamsR,
    BuiltinIndicatorKind::Obv,
    BuiltinIndicatorKind::Momentum,
    BuiltinIndicatorKind::Roc,
    BuiltinIndicatorKind::Mfi,
    BuiltinIndicatorKind::Adx,
];

impl BuiltinIndicatorKind {
    pub fn from_id(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "sma" | "moving average" | "masimple" => Some(Self::Sma),
            "ema" | "moving average exponential" | "maexp" => Some(Self::Ema),
            "wma" | "moving average weighted" | "maweighted" => Some(Self::Wma),
            "rma" | "smma" | "smoothed moving average" => Some(Self::Rma),
            "vwma" | "volume weighted moving average" => Some(Self::Vwma),
            "vwap" => Some(Self::Vwap),
            "bb" | "bollinger" | "bollinger bands" => Some(Self::BollingerBands),
            "kc" | "keltner" | "keltner channels" => Some(Self::KeltnerChannels),
            "dc" | "donchian" | "donchian channels" => Some(Self::DonchianChannels),
            "supertrend" => Some(Self::Supertrend),
            "psar" | "sar" | "parabolic sar" => Some(Self::ParabolicSar),
            "ichimoku" | "ichimoku cloud" => Some(Self::Ichimoku),
            "rsi" | "relative strength index" => Some(Self::Rsi),
            "macd" => Some(Self::Macd),
            "stoch" | "stochastic" => Some(Self::Stochastic),
            "atr" | "average true range" => Some(Self::Atr),
            "cci" | "commodity channel index" => Some(Self::Cci),
            "willr" | "williams %r" | "williams_r" => Some(Self::WilliamsR),
            "obv" | "on balance volume" => Some(Self::Obv),
            "mom" | "momentum" => Some(Self::Momentum),
            "roc" | "rate of change" => Some(Self::Roc),
            "mfi" | "money flow index" => Some(Self::Mfi),
            "adx" | "dmi" | "directional movement" => Some(Self::Adx),
            _ => None,
        }
    }

    pub const fn id(self) -> &'static str {
        match self {
            Self::Sma => "sma",
            Self::Ema => "ema",
            Self::Wma => "wma",
            Self::Rma => "rma",
            Self::Vwma => "vwma",
            Self::Vwap => "vwap",
            Self::BollingerBands => "bb",
            Self::KeltnerChannels => "kc",
            Self::DonchianChannels => "dc",
            Self::Supertrend => "supertrend",
            Self::ParabolicSar => "psar",
            Self::Ichimoku => "ichimoku",
            Self::Rsi => "rsi",
            Self::Macd => "macd",
            Self::Stochastic => "stoch",
            Self::Atr => "atr",
            Self::Cci => "cci",
            Self::WilliamsR => "willr",
            Self::Obv => "obv",
            Self::Momentum => "mom",
            Self::Roc => "roc",
            Self::Mfi => "mfi",
            Self::Adx => "adx",
        }
    }

    pub const fn overlay_main_pane(self) -> bool {
        matches!(
            self,
            Self::Sma
                | Self::Ema
                | Self::Wma
                | Self::Rma
                | Self::Vwma
                | Self::Vwap
                | Self::BollingerBands
                | Self::KeltnerChannels
                | Self::DonchianChannels
                | Self::Supertrend
                | Self::ParabolicSar
                | Self::Ichimoku
        )
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct BuiltinIndicatorSpec {
    pub id: String,
    pub kind: BuiltinIndicatorKind,
    pub params: Vec<f64>,
}

const fn rgb(hex: u32, a: f32) -> [f32; 4] {
    [
        ((hex >> 16) & 0xFF) as f32 / 255.0,
        ((hex >> 8) & 0xFF) as f32 / 255.0,
        (hex & 0xFF) as f32 / 255.0,
        a,
    ]
}

fn param_usize(params: &[f64], idx: usize, default: usize) -> usize {
    params
        .get(idx)
        .copied()
        .filter(|v| v.is_finite() && *v >= 1.0)
        .map(|v| v.round() as usize)
        .unwrap_or(default)
        .max(1)
}

fn param_f64(params: &[f64], idx: usize, default: f64) -> f64 {
    params
        .get(idx)
        .copied()
        .filter(|v| v.is_finite() && *v > 0.0)
        .unwrap_or(default)
}

// ---- Core Pure-Rust Indicator Primitives ----

pub fn calc_sma(values: &[f64], period: usize) -> Vec<f64> {
    let n = values.len();
    let mut out = vec![f64::NAN; n];
    if period == 0 || n < period {
        return out;
    }
    let mut sum = 0.0;
    let mut nan_count = 0usize;
    for i in 0..n {
        if values[i].is_finite() {
            sum += values[i];
        } else {
            nan_count += 1;
        }
        if i >= period {
            let old = values[i - period];
            if old.is_finite() {
                sum -= old;
            } else {
                nan_count = nan_count.saturating_sub(1);
            }
        }
        if i + 1 >= period && nan_count == 0 {
            out[i] = sum / period as f64;
        }
    }
    out
}

pub fn calc_ema(values: &[f64], period: usize) -> Vec<f64> {
    let n = values.len();
    let mut out = vec![f64::NAN; n];
    if period == 0 || n < period {
        return out;
    }
    let k = 2.0 / (period as f64 + 1.0);
    // Seed with first valid SMA of `period` values
    let mut start = None;
    let mut sum = 0.0;
    let mut count = 0usize;
    for i in 0..n {
        if values[i].is_finite() {
            sum += values[i];
            count += 1;
            if count == period {
                out[i] = sum / period as f64;
                start = Some(i + 1);
                break;
            }
        } else {
            sum = 0.0;
            count = 0;
        }
    }
    if let Some(s) = start {
        let mut prev = out[s - 1];
        for i in s..n {
            if values[i].is_finite() {
                prev = values[i] * k + prev * (1.0 - k);
                out[i] = prev;
            }
        }
    }
    out
}

pub fn calc_wma(values: &[f64], period: usize) -> Vec<f64> {
    let n = values.len();
    let mut out = vec![f64::NAN; n];
    if period == 0 || n < period {
        return out;
    }
    let denom = (period * (period + 1) / 2) as f64;
    for i in (period - 1)..n {
        let mut weighted = 0.0;
        let mut ok = true;
        for j in 0..period {
            let v = values[i + 1 - period + j];
            if !v.is_finite() {
                ok = false;
                break;
            }
            weighted += v * (j + 1) as f64;
        }
        if ok {
            out[i] = weighted / denom;
        }
    }
    out
}

pub fn calc_rma(values: &[f64], period: usize) -> Vec<f64> {
    let n = values.len();
    let mut out = vec![f64::NAN; n];
    if period == 0 || n < period {
        return out;
    }
    let alpha = 1.0 / period as f64;
    let mut sum = 0.0;
    let mut count = 0usize;
    let mut start = None;
    for i in 0..n {
        if values[i].is_finite() {
            sum += values[i];
            count += 1;
            if count == period {
                out[i] = sum / period as f64;
                start = Some(i + 1);
                break;
            }
        } else {
            sum = 0.0;
            count = 0;
        }
    }
    if let Some(s) = start {
        let mut prev = out[s - 1];
        for i in s..n {
            if values[i].is_finite() {
                prev = alpha * values[i] + (1.0 - alpha) * prev;
                out[i] = prev;
            }
        }
    }
    out
}

pub fn calc_true_range(candles: &[Candle]) -> Vec<f64> {
    let mut tr = Vec::with_capacity(candles.len());
    for i in 0..candles.len() {
        let c = &candles[i];
        let hl = c.high - c.low;
        if i == 0 {
            tr.push(hl);
        } else {
            let pc = candles[i - 1].close;
            tr.push(hl.max((c.high - pc).abs()).max((c.low - pc).abs()));
        }
    }
    tr
}

pub fn calc_atr(candles: &[Candle], period: usize) -> Vec<f64> {
    let tr = calc_true_range(candles);
    calc_rma(&tr, period)
}

pub fn calc_rsi(closes: &[f64], period: usize) -> Vec<f64> {
    let n = closes.len();
    let mut out = vec![f64::NAN; n];
    if n <= period || period == 0 {
        return out;
    }
    let mut gains = vec![0.0; n];
    let mut losses = vec![0.0; n];
    for i in 1..n {
        let diff = closes[i] - closes[i - 1];
        if diff > 0.0 {
            gains[i] = diff;
        } else if diff < 0.0 {
            losses[i] = -diff;
        }
    }
    let avg_gain = calc_rma(&gains[1..], period);
    let avg_loss = calc_rma(&losses[1..], period);
    for i in 0..avg_gain.len() {
        let g = avg_gain[i];
        let l = avg_loss[i];
        if g.is_finite() && l.is_finite() {
            out[i + 1] = if l == 0.0 {
                100.0
            } else {
                100.0 - 100.0 / (1.0 + g / l)
            };
        }
    }
    out
}

fn zip_time(candles: &[Candle], values: &[f64]) -> Vec<(i64, f64)> {
    candles
        .iter()
        .zip(values.iter())
        .map(|(c, &v)| (c.time, v))
        .collect()
}

fn make_plot(
    id: &str,
    title: &str,
    color: [f32; 4],
    line_width: f32,
    style: StudyPlotStyle,
    candles: &[Candle],
    values: &[f64],
) -> StudyPlot {
    StudyPlot {
        id: id.to_owned(),
        title: title.to_owned(),
        color,
        line_width,
        style,
        visible: true,
        points: zip_time(candles, values),
    }
}

/// Computes a built-in TradingView indicator and returns a ready-to-render `StudyPaneOverlay`.
pub fn compute_builtin_indicator(
    id: &str,
    kind: BuiltinIndicatorKind,
    candles: &[Candle],
    params: &[f64],
) -> StudyPaneOverlay {
    let closes: Vec<f64> = candles.iter().map(|c| c.close).collect();
    let n = candles.len();
    let mut plots = Vec::new();
    let mut hlines = Vec::new();
    let title: String;

    match kind {
        BuiltinIndicatorKind::Sma => {
            let p = param_usize(params, 0, 20);
            title = format!("SMA({p})");
            let v = calc_sma(&closes, p);
            plots.push(make_plot("sma", &title, rgb(0x2962FF, 1.0), 1.8, StudyPlotStyle::Line, candles, &v));
        }
        BuiltinIndicatorKind::Ema => {
            let p = param_usize(params, 0, 20);
            title = format!("EMA({p})");
            let v = calc_ema(&closes, p);
            plots.push(make_plot("ema", &title, rgb(0xFF9800, 1.0), 1.8, StudyPlotStyle::Line, candles, &v));
        }
        BuiltinIndicatorKind::Wma => {
            let p = param_usize(params, 0, 20);
            title = format!("WMA({p})");
            let v = calc_wma(&closes, p);
            plots.push(make_plot("wma", &title, rgb(0x9C27B0, 1.0), 1.8, StudyPlotStyle::Line, candles, &v));
        }
        BuiltinIndicatorKind::Rma => {
            let p = param_usize(params, 0, 14);
            title = format!("RMA({p})");
            let v = calc_rma(&closes, p);
            plots.push(make_plot("rma", &title, rgb(0x00BCD4, 1.0), 1.8, StudyPlotStyle::Line, candles, &v));
        }
        BuiltinIndicatorKind::Vwma => {
            let p = param_usize(params, 0, 20);
            title = format!("VWMA({p})");
            let mut out = vec![f64::NAN; n];
            if n >= p {
                for i in (p - 1)..n {
                    let mut pv = 0.0;
                    let mut vol = 0.0;
                    for j in (i + 1 - p)..=i {
                        let v = candles[j].volume.max(0.0);
                        pv += candles[j].close * v;
                        vol += v;
                    }
                    if vol > 0.0 {
                        out[i] = pv / vol;
                    }
                }
            }
            plots.push(make_plot("vwma", &title, rgb(0x26A69A, 1.0), 1.8, StudyPlotStyle::Line, candles, &out));
        }
        BuiltinIndicatorKind::Vwap => {
            title = "VWAP".to_owned();
            let mut out = vec![f64::NAN; n];
            let mut cum_pv = 0.0;
            let mut cum_v = 0.0;
            for (i, c) in candles.iter().enumerate() {
                let tp = (c.high + c.low + c.close) / 3.0;
                let v = c.volume.max(0.0);
                cum_pv += tp * v;
                cum_v += v;
                if cum_v > 0.0 {
                    out[i] = cum_pv / cum_v;
                }
            }
            plots.push(make_plot("vwap", "VWAP", rgb(0x2962FF, 1.0), 2.0, StudyPlotStyle::Line, candles, &out));
        }
        BuiltinIndicatorKind::BollingerBands => {
            let p = param_usize(params, 0, 20);
            let mult = param_f64(params, 1, 2.0);
            title = format!("BB({p}, {mult:.1})");
            let basis = calc_sma(&closes, p);
            let mut upper = vec![f64::NAN; n];
            let mut lower = vec![f64::NAN; n];
            if n >= p {
                for i in (p - 1)..n {
                    let mean = basis[i];
                    if mean.is_finite() {
                        let var: f64 = closes[(i + 1 - p)..=i]
                            .iter()
                            .map(|&x| (x - mean).powi(2))
                            .sum::<f64>()
                            / p as f64;
                        let std = var.sqrt();
                        upper[i] = mean + mult * std;
                        lower[i] = mean - mult * std;
                    }
                }
            }
            plots.push(make_plot("basis", "Basis", rgb(0xFF6D00, 1.0), 1.5, StudyPlotStyle::Line, candles, &basis));
            plots.push(make_plot("upper", "Upper", rgb(0x2196F3, 0.9), 1.3, StudyPlotStyle::Line, candles, &upper));
            plots.push(make_plot("lower", "Lower", rgb(0x2196F3, 0.9), 1.3, StudyPlotStyle::Line, candles, &lower));
        }
        BuiltinIndicatorKind::KeltnerChannels => {
            let p = param_usize(params, 0, 20);
            let mult = param_f64(params, 1, 2.0);
            let atr_p = param_usize(params, 2, 10);
            title = format!("KC({p}, {mult:.1})");
            let mid = calc_ema(&closes, p);
            let atr = calc_atr(candles, atr_p);
            let mut upper = vec![f64::NAN; n];
            let mut lower = vec![f64::NAN; n];
            for i in 0..n {
                if mid[i].is_finite() && atr[i].is_finite() {
                    upper[i] = mid[i] + mult * atr[i];
                    lower[i] = mid[i] - mult * atr[i];
                }
            }
            plots.push(make_plot("mid", "Basis", rgb(0x2962FF, 1.0), 1.5, StudyPlotStyle::Line, candles, &mid));
            plots.push(make_plot("upper", "Upper", rgb(0x2962FF, 0.8), 1.2, StudyPlotStyle::Line, candles, &upper));
            plots.push(make_plot("lower", "Lower", rgb(0x2962FF, 0.8), 1.2, StudyPlotStyle::Line, candles, &lower));
        }
        BuiltinIndicatorKind::DonchianChannels => {
            let p = param_usize(params, 0, 20);
            title = format!("DC({p})");
            let mut upper = vec![f64::NAN; n];
            let mut lower = vec![f64::NAN; n];
            let mut basis = vec![f64::NAN; n];
            if n >= p {
                for i in (p - 1)..n {
                    let mut hi = f64::NEG_INFINITY;
                    let mut lo = f64::INFINITY;
                    for c in &candles[(i + 1 - p)..=i] {
                        hi = hi.max(c.high);
                        lo = lo.min(c.low);
                    }
                    upper[i] = hi;
                    lower[i] = lo;
                    basis[i] = (hi + lo) * 0.5;
                }
            }
            plots.push(make_plot("upper", "Upper", rgb(0x2196F3, 0.9), 1.3, StudyPlotStyle::Line, candles, &upper));
            plots.push(make_plot("basis", "Basis", rgb(0xFF6D00, 0.9), 1.2, StudyPlotStyle::Line, candles, &basis));
            plots.push(make_plot("lower", "Lower", rgb(0x2196F3, 0.9), 1.3, StudyPlotStyle::Line, candles, &lower));
        }
        BuiltinIndicatorKind::Supertrend => {
            let p = param_usize(params, 0, 10);
            let factor = param_f64(params, 1, 3.0);
            title = format!("Supertrend({p}, {factor:.1})");
            let atr = calc_atr(candles, p);
            let mut st = vec![f64::NAN; n];
            let mut upper_band = vec![f64::NAN; n];
            let mut lower_band = vec![f64::NAN; n];
            let mut bullish = true;
            for i in 0..n {
                if !atr[i].is_finite() {
                    continue;
                }
                let hl2 = (candles[i].high + candles[i].low) * 0.5;
                let mut ub = hl2 + factor * atr[i];
                let mut lb = hl2 - factor * atr[i];
                if i > 0 && upper_band[i - 1].is_finite() && lower_band[i - 1].is_finite() {
                    if ub < upper_band[i - 1] || candles[i - 1].close > upper_band[i - 1] {
                        // keep ub
                    } else {
                        ub = upper_band[i - 1];
                    }
                    if lb > lower_band[i - 1] || candles[i - 1].close < lower_band[i - 1] {
                        // keep lb
                    } else {
                        lb = lower_band[i - 1];
                    }
                    if bullish && candles[i].close < lb {
                        bullish = false;
                    } else if !bullish && candles[i].close > ub {
                        bullish = true;
                    }
                }
                upper_band[i] = ub;
                lower_band[i] = lb;
                st[i] = if bullish { lb } else { ub };
            }
            plots.push(make_plot("supertrend", &title, rgb(0x089981, 1.0), 2.0, StudyPlotStyle::Line, candles, &st));
        }
        BuiltinIndicatorKind::ParabolicSar => {
            let start_af = param_f64(params, 0, 0.02);
            let step_af = param_f64(params, 1, 0.02);
            let max_af = param_f64(params, 2, 0.2);
            title = "PSAR".to_owned();
            let mut sar = vec![f64::NAN; n];
            if n >= 2 {
                let mut up = candles[1].close >= candles[0].close;
                let mut ep = if up { candles[0].high } else { candles[0].low };
                let mut cur_sar = if up { candles[0].low } else { candles[0].high };
                let mut af = start_af;
                sar[0] = cur_sar;
                for i in 1..n {
                    cur_sar += af * (ep - cur_sar);
                    if up {
                        if candles[i].low < cur_sar {
                            up = false;
                            cur_sar = ep;
                            ep = candles[i].low;
                            af = start_af;
                        } else if candles[i].high > ep {
                            ep = candles[i].high;
                            af = (af + step_af).min(max_af);
                        }
                    } else if candles[i].high > cur_sar {
                        up = true;
                        cur_sar = ep;
                        ep = candles[i].high;
                        af = start_af;
                    } else if candles[i].low < ep {
                        ep = candles[i].low;
                        af = (af + step_af).min(max_af);
                    }
                    sar[i] = cur_sar;
                }
            }
            plots.push(make_plot("psar", "PSAR", rgb(0x2962FF, 1.0), 2.0, StudyPlotStyle::Circles, candles, &sar));
        }
        BuiltinIndicatorKind::Ichimoku => {
            let conv_p = param_usize(params, 0, 9);
            let base_p = param_usize(params, 1, 26);
            let span_b_p = param_usize(params, 2, 52);
            title = format!("Ichimoku({conv_p},{base_p},{span_b_p})");
            let mid_hl = |period: usize| -> Vec<f64> {
                let mut out = vec![f64::NAN; n];
                if n >= period {
                    for i in (period - 1)..n {
                        let mut hi = f64::NEG_INFINITY;
                        let mut lo = f64::INFINITY;
                        for c in &candles[(i + 1 - period)..=i] {
                            hi = hi.max(c.high);
                            lo = lo.min(c.low);
                        }
                        out[i] = (hi + lo) * 0.5;
                    }
                }
                out
            };
            let tenkan = mid_hl(conv_p);
            let kijun = mid_hl(base_p);
            let span_b = mid_hl(span_b_p);
            let mut span_a = vec![f64::NAN; n];
            for i in 0..n {
                if tenkan[i].is_finite() && kijun[i].is_finite() {
                    span_a[i] = (tenkan[i] + kijun[i]) * 0.5;
                }
            }
            plots.push(make_plot("tenkan", "Conversion", rgb(0x2962FF, 1.0), 1.5, StudyPlotStyle::Line, candles, &tenkan));
            plots.push(make_plot("kijun", "Base", rgb(0xB71C1C, 1.0), 1.5, StudyPlotStyle::Line, candles, &kijun));
            plots.push(make_plot("span_a", "Lead A", rgb(0x4CAF50, 0.8), 1.2, StudyPlotStyle::Line, candles, &span_a));
            plots.push(make_plot("span_b", "Lead B", rgb(0xF44336, 0.8), 1.2, StudyPlotStyle::Line, candles, &span_b));
        }
        BuiltinIndicatorKind::Rsi => {
            let p = param_usize(params, 0, 14);
            title = format!("RSI({p})");
            let v = calc_rsi(&closes, p);
            plots.push(make_plot("rsi", &title, rgb(0x7E57C2, 1.0), 1.8, StudyPlotStyle::Line, candles, &v));
            hlines.push(StudyHline { price: 70.0, color: rgb(0x787B86, 0.55), line_style: LineStyleKind::Dashed });
            hlines.push(StudyHline { price: 50.0, color: rgb(0x787B86, 0.30), line_style: LineStyleKind::Dotted });
            hlines.push(StudyHline { price: 30.0, color: rgb(0x787B86, 0.55), line_style: LineStyleKind::Dashed });
        }
        BuiltinIndicatorKind::Macd => {
            let fast = param_usize(params, 0, 12);
            let slow = param_usize(params, 1, 26);
            let sig = param_usize(params, 2, 9);
            title = format!("MACD({fast},{slow},{sig})");
            let ema_fast = calc_ema(&closes, fast);
            let ema_slow = calc_ema(&closes, slow);
            let mut macd = vec![f64::NAN; n];
            for i in 0..n {
                if ema_fast[i].is_finite() && ema_slow[i].is_finite() {
                    macd[i] = ema_fast[i] - ema_slow[i];
                }
            }
            let signal = calc_ema(&macd, sig);
            let mut hist = vec![f64::NAN; n];
            for i in 0..n {
                if macd[i].is_finite() && signal[i].is_finite() {
                    hist[i] = macd[i] - signal[i];
                }
            }
            plots.push(make_plot("hist", "Histogram", rgb(0x26A69A, 0.7), 1.0, StudyPlotStyle::Histogram, candles, &hist));
            plots.push(make_plot("macd", "MACD", rgb(0x2962FF, 1.0), 1.6, StudyPlotStyle::Line, candles, &macd));
            plots.push(make_plot("signal", "Signal", rgb(0xFF6D00, 1.0), 1.6, StudyPlotStyle::Line, candles, &signal));
            hlines.push(StudyHline { price: 0.0, color: rgb(0x787B86, 0.4), line_style: LineStyleKind::Dashed });
        }
        BuiltinIndicatorKind::Stochastic => {
            let k_p = param_usize(params, 0, 14);
            let d_p = param_usize(params, 1, 3);
            title = format!("Stoch({k_p},{d_p})");
            let mut k_vals = vec![f64::NAN; n];
            if n >= k_p {
                for i in (k_p - 1)..n {
                    let mut hi = f64::NEG_INFINITY;
                    let mut lo = f64::INFINITY;
                    for c in &candles[(i + 1 - k_p)..=i] {
                        hi = hi.max(c.high);
                        lo = lo.min(c.low);
                    }
                    let span = hi - lo;
                    k_vals[i] = if span > 1e-12 {
                        (candles[i].close - lo) / span * 100.0
                    } else {
                        50.0
                    };
                }
            }
            let d_vals = calc_sma(&k_vals, d_p);
            plots.push(make_plot("k", "%K", rgb(0x2962FF, 1.0), 1.6, StudyPlotStyle::Line, candles, &k_vals));
            plots.push(make_plot("d", "%D", rgb(0xFF6D00, 1.0), 1.6, StudyPlotStyle::Line, candles, &d_vals));
            hlines.push(StudyHline { price: 80.0, color: rgb(0x787B86, 0.55), line_style: LineStyleKind::Dashed });
            hlines.push(StudyHline { price: 20.0, color: rgb(0x787B86, 0.55), line_style: LineStyleKind::Dashed });
        }
        BuiltinIndicatorKind::Atr => {
            let p = param_usize(params, 0, 14);
            title = format!("ATR({p})");
            let v = calc_atr(candles, p);
            plots.push(make_plot("atr", &title, rgb(0xB71C1C, 1.0), 1.8, StudyPlotStyle::Line, candles, &v));
        }
        BuiltinIndicatorKind::Cci => {
            let p = param_usize(params, 0, 20);
            title = format!("CCI({p})");
            let tp: Vec<f64> = candles.iter().map(|c| (c.high + c.low + c.close) / 3.0).collect();
            let sma = calc_sma(&tp, p);
            let mut out = vec![f64::NAN; n];
            if n >= p {
                for i in (p - 1)..n {
                    if sma[i].is_finite() {
                        let md = tp[(i + 1 - p)..=i]
                            .iter()
                            .map(|&x| (x - sma[i]).abs())
                            .sum::<f64>()
                            / p as f64;
                        if md > 1e-12 {
                            out[i] = (tp[i] - sma[i]) / (0.015 * md);
                        }
                    }
                }
            }
            plots.push(make_plot("cci", &title, rgb(0x2962FF, 1.0), 1.6, StudyPlotStyle::Line, candles, &out));
            hlines.push(StudyHline { price: 100.0, color: rgb(0x787B86, 0.55), line_style: LineStyleKind::Dashed });
            hlines.push(StudyHline { price: -100.0, color: rgb(0x787B86, 0.55), line_style: LineStyleKind::Dashed });
        }
        BuiltinIndicatorKind::WilliamsR => {
            let p = param_usize(params, 0, 14);
            title = format!("WillR({p})");
            let mut out = vec![f64::NAN; n];
            if n >= p {
                for i in (p - 1)..n {
                    let mut hi = f64::NEG_INFINITY;
                    let mut lo = f64::INFINITY;
                    for c in &candles[(i + 1 - p)..=i] {
                        hi = hi.max(c.high);
                        lo = lo.min(c.low);
                    }
                    let span = hi - lo;
                    if span > 1e-12 {
                        out[i] = (hi - candles[i].close) / span * -100.0;
                    }
                }
            }
            plots.push(make_plot("willr", &title, rgb(0x7E57C2, 1.0), 1.6, StudyPlotStyle::Line, candles, &out));
            hlines.push(StudyHline { price: -20.0, color: rgb(0x787B86, 0.55), line_style: LineStyleKind::Dashed });
            hlines.push(StudyHline { price: -80.0, color: rgb(0x787B86, 0.55), line_style: LineStyleKind::Dashed });
        }
        BuiltinIndicatorKind::Obv => {
            title = "OBV".to_owned();
            let mut out = vec![0.0; n];
            for i in 1..n {
                let v = candles[i].volume.max(0.0);
                out[i] = if candles[i].close > candles[i - 1].close {
                    out[i - 1] + v
                } else if candles[i].close < candles[i - 1].close {
                    out[i - 1] - v
                } else {
                    out[i - 1]
                };
            }
            plots.push(make_plot("obv", "OBV", rgb(0x2962FF, 1.0), 1.6, StudyPlotStyle::Line, candles, &out));
        }
        BuiltinIndicatorKind::Momentum => {
            let p = param_usize(params, 0, 10);
            title = format!("MOM({p})");
            let mut out = vec![f64::NAN; n];
            for i in p..n {
                out[i] = closes[i] - closes[i - p];
            }
            plots.push(make_plot("mom", &title, rgb(0x2196F3, 1.0), 1.6, StudyPlotStyle::Line, candles, &out));
            hlines.push(StudyHline { price: 0.0, color: rgb(0x787B86, 0.45), line_style: LineStyleKind::Dashed });
        }
        BuiltinIndicatorKind::Roc => {
            let p = param_usize(params, 0, 9);
            title = format!("ROC({p})");
            let mut out = vec![f64::NAN; n];
            for i in p..n {
                if closes[i - p].abs() > 1e-12 {
                    out[i] = (closes[i] - closes[i - p]) / closes[i - p] * 100.0;
                }
            }
            plots.push(make_plot("roc", &title, rgb(0x2196F3, 1.0), 1.6, StudyPlotStyle::Line, candles, &out));
            hlines.push(StudyHline { price: 0.0, color: rgb(0x787B86, 0.45), line_style: LineStyleKind::Dashed });
        }
        BuiltinIndicatorKind::Mfi => {
            let p = param_usize(params, 0, 14);
            title = format!("MFI({p})");
            let mut out = vec![f64::NAN; n];
            let tp: Vec<f64> = candles.iter().map(|c| (c.high + c.low + c.close) / 3.0).collect();
            let mut pos_mf = vec![0.0; n];
            let mut neg_mf = vec![0.0; n];
            for i in 1..n {
                let raw = tp[i] * candles[i].volume.max(0.0);
                if tp[i] > tp[i - 1] {
                    pos_mf[i] = raw;
                } else if tp[i] < tp[i - 1] {
                    neg_mf[i] = raw;
                }
            }
            if n > p {
                for i in p..n {
                    let pos: f64 = pos_mf[(i + 1 - p)..=i].iter().sum();
                    let neg: f64 = neg_mf[(i + 1 - p)..=i].iter().sum();
                    out[i] = if neg <= 1e-12 {
                        100.0
                    } else {
                        100.0 - 100.0 / (1.0 + pos / neg)
                    };
                }
            }
            plots.push(make_plot("mfi", &title, rgb(0x7E57C2, 1.0), 1.6, StudyPlotStyle::Line, candles, &out));
            hlines.push(StudyHline { price: 80.0, color: rgb(0x787B86, 0.55), line_style: LineStyleKind::Dashed });
            hlines.push(StudyHline { price: 20.0, color: rgb(0x787B86, 0.55), line_style: LineStyleKind::Dashed });
        }
        BuiltinIndicatorKind::Adx => {
            let p = param_usize(params, 0, 14);
            title = format!("ADX({p})");
            let mut plus_dm = vec![0.0; n];
            let mut minus_dm = vec![0.0; n];
            for i in 1..n {
                let up_move = candles[i].high - candles[i - 1].high;
                let down_move = candles[i - 1].low - candles[i].low;
                if up_move > down_move && up_move > 0.0 {
                    plus_dm[i] = up_move;
                }
                if down_move > up_move && down_move > 0.0 {
                    minus_dm[i] = down_move;
                }
            }
            let atr = calc_atr(candles, p);
            let smooth_plus = calc_rma(&plus_dm, p);
            let smooth_minus = calc_rma(&minus_dm, p);
            let mut plus_di = vec![f64::NAN; n];
            let mut minus_di = vec![f64::NAN; n];
            let mut dx = vec![f64::NAN; n];
            for i in 0..n {
                if atr[i].is_finite() && atr[i] > 1e-12 && smooth_plus[i].is_finite() && smooth_minus[i].is_finite() {
                    let pdi = 100.0 * smooth_plus[i] / atr[i];
                    let mdi = 100.0 * smooth_minus[i] / atr[i];
                    plus_di[i] = pdi;
                    minus_di[i] = mdi;
                    let sum = pdi + mdi;
                    if sum > 1e-12 {
                        dx[i] = 100.0 * (pdi - mdi).abs() / sum;
                    }
                }
            }
            let adx = calc_rma(&dx, p);
            plots.push(make_plot("adx", "ADX", rgb(0xF23645, 1.0), 1.8, StudyPlotStyle::Line, candles, &adx));
            plots.push(make_plot("plus_di", "+DI", rgb(0x089981, 0.9), 1.3, StudyPlotStyle::Line, candles, &plus_di));
            plots.push(make_plot("minus_di", "-DI", rgb(0xFF9800, 0.9), 1.3, StudyPlotStyle::Line, candles, &minus_di));
        }
    }

    StudyPaneOverlay {
        id: id.to_owned(),
        title,
        overlay_main_pane: kind.overlay_main_pane(),
        visible: true,
        collapsed: false,
        height_ratio: 0.22,
        scale: StudyValueScale::default(),
        plots,
        hlines,
    }
}
