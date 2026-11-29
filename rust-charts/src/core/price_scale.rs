use crate::data::Candle;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PriceScaleMode { Linear, Logarithmic }

/// One TradingView `variable_tick_size` segment. `max_price` is exclusive;
/// the final segment uses `f64::INFINITY`.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct VariableTickRule {
    pub max_price: f64,
    pub minmov: u64,
    pub pricescale: u64,
    pub minmove2: u64,
}

fn parse_tick_fraction(raw: &str) -> Option<(u64, u64, u64)> {
    if let Ok(value) = raw.parse::<f64>() {
        if value.is_finite() && value > 0.0 {
            let text = raw.trim();
            let decimals = text.split('.').nth(1).map_or(0, str::len).min(15);
            let scale = 10_u64.checked_pow(decimals as u32)?;
            let minmov = (value * scale as f64).round() as u64;
            if minmov > 0 && minmov as f64 <= 9_007_199_254_740_991.0 { return Some((minmov, scale, 0)); }
        }
    }
    let mut parts = raw.split('/');
    let minmov = parts.next()?.parse::<u64>().ok()?;
    let pricescale = parts.next()?.parse::<u64>().ok()?;
    let minmove2 = match parts.next() { Some(v) => v.parse::<u64>().ok()?, None => 0 };
    if parts.next().is_some() || minmov == 0 || pricescale <= 1 || pricescale % minmov != 0 || minmove2 > 0 && minmove2 != 2 && minmove2 != 4 && minmove2 != 8 { return None; }
    Some((minmov, pricescale, minmove2))
}

/// Relative display modes. The base is a finite, non-zero raw price.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RelativeScaleMode { Percentage, IndexedTo100 }

/// TradingView v29.4.0 logical logarithmic transform parameters (`library.js` module `49256`).
///
/// Maps any finite real price (including `<= 0.0` and huge magnitudes up to `10^305`)
/// monotonically and invertibly:
/// - `to_log(p) = sign(p) * (log10(min(10^305 - coord_offset, |p|) + coord_offset) + logical_offset)`
///   (`0.0` when `|p| < 1e-25`)
/// - `from_log(v) = sign(v) * (10^min(|v| - logical_offset, 305) - coord_offset)`
///   (`0.0` when `|v| < 1e-15`)
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LogFormula {
    pub logical_offset: f64,
    pub coord_offset: f64,
}

impl Default for LogFormula {
    fn default() -> Self {
        Self::DEFAULT
    }
}

impl LogFormula {
    /// TradingView's default log formula (`logicalOffset = 4`, `coordOffset = 1e-4`).
    pub const DEFAULT: Self = Self {
        logical_offset: 4.0,
        coord_offset: 1e-4,
    };

    /// TradingView's exponent cap (`r = 305`) preventing `10^r` overflow beyond `f64::MAX`.
    pub const MAX_EXPONENT: f64 = 305.0;

    /// Matches TradingView's `logFormulaForBase(base)` (`module 49256`).
    /// `base` is typically the symbol's `pricescale` (e.g. `100`, `100000`, `1e8`).
    pub fn for_base(base: Option<f64>) -> Self {
        let Some(base) = base else {
            return Self::DEFAULT;
        };
        if !base.is_finite() || base <= 0.0 {
            return Self::DEFAULT;
        }
        let inv = 1.0 / base;
        if !(1e-15..Self::DEFAULT.coord_offset).contains(&inv) {
            return Self::DEFAULT;
        }
        let logical_offset = base.log10().abs();
        let coord_offset = 1.0 / 10.0_f64.powf(logical_offset);
        if logical_offset.is_finite() && coord_offset.is_finite() && coord_offset > 0.0 {
            Self {
                logical_offset,
                coord_offset,
            }
        } else {
            Self::DEFAULT
        }
    }

    #[inline]
    pub fn is_valid(&self) -> bool {
        self.logical_offset.is_finite()
            && self.coord_offset.is_finite()
            && self.coord_offset > 0.0
    }

    /// Matches TradingView's `toLog(price, formula)` (`module 49256`).
    #[inline]
    pub fn to_log(&self, price: f64) -> f64 {
        if !price.is_finite() {
            return f64::NAN;
        }
        let max_abs = 10.0_f64.powf(Self::MAX_EXPONENT) - self.coord_offset;
        let abs_clamped = price.abs().min(max_abs);
        if abs_clamped < 1e-25 {
            return 0.0;
        }
        let res = (abs_clamped + self.coord_offset).log10() + self.logical_offset;
        if price < 0.0 { -res } else { res }
    }

    /// Matches TradingView's `fromLog(logical, formula)` (`module 49256`).
    #[inline]
    pub fn from_log(&self, logical: f64) -> f64 {
        if !logical.is_finite() {
            return f64::NAN;
        }
        let abs_val = logical.abs();
        if abs_val < 1e-15 {
            return 0.0;
        }
        let exp = (abs_val - self.logical_offset).min(Self::MAX_EXPONENT);
        let res = 10.0_f64.powf(exp) - self.coord_offset;
        if logical < 0.0 { -res } else { res }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PriceScale {
    pub min: f64,
    pub max: f64,
    pub auto_scale: bool,
    pub inverted: bool,
    pub mode: PriceScaleMode,
    pub relative_mode: Option<RelativeScaleMode>,
    relative_base: Option<f64>,
    /// Decimal symbol minimum movement as the original integer numerator and denominator.
    decimal_tick: Option<(u64, u64)>,
    variable_ticks: [VariableTickRule; 16],
    variable_tick_count: u8,
    pub top_margin: f64,
    pub bottom_margin: f64,
    /// TradingView v29.4.0 logical log formula for safe handling of `<= 0` prices.
    pub log_formula: LogFormula,
    /// When `true`, logarithmic mapping also accepts zero and negative prices.
    /// Defaults to `false` to preserve strict positive-only filtering for existing series passes.
    pub allow_non_positive_log: bool,
    /// Locked or configured price-to-bar ratio (price units per bar, matching `IChartWidgetApi.getPriceToBarRatio`).
    pub price_to_bar_ratio: Option<f64>,
    /// Whether the price-to-bar ratio lock is active (matching `IChartWidgetApi.isPriceToBarRatioLocked`).
    pub lock_price_to_bar_ratio: bool,
}

/// Computes `(value - min) / (max - min)` without overflowing for a finite
/// range whose endpoints have opposite signs near `f64::MAX`.
fn stable_fraction(value: f64, min: f64, max: f64) -> f64 {
    let span = max - min;
    let offset = value - min;
    if span.is_finite() && offset.is_finite() {
        offset / span
    } else {
        (value * 0.5 - min * 0.5) / (max * 0.5 - min * 0.5)
    }
}

/// Interpolates between finite endpoints, avoiding an overflowing `max - min`.
fn stable_interpolate(min: f64, max: f64, fraction: f64) -> f64 {
    let span = max - min;
    if span.is_finite() {
        min + fraction * span
    } else {
        min * (1.0 - fraction) + max * fraction
    }
}

impl Default for PriceScale {
    fn default() -> Self {
        Self::new()
    }
}

impl PriceScale {
    /// TradingView's `scaleRatio` floor on `px_per_price` (`module 59769`, `o = 1e-10`).
    pub const MIN_PX_PER_PRICE_EPS: f64 = 1e-10;

    pub fn new() -> Self {
        Self {
            min: 0.0,
            max: 100.0,
            auto_scale: true,
            inverted: false,
            mode: PriceScaleMode::Linear,
            relative_mode: None,
            relative_base: None,
            decimal_tick: None,
            variable_ticks: [VariableTickRule::default(); 16],
            variable_tick_count: 0,
            top_margin: 0.1,
            bottom_margin: 0.1,
            log_formula: LogFormula::DEFAULT,
            allow_non_positive_log: false,
            price_to_bar_ratio: None,
            lock_price_to_bar_ratio: false,
        }
    }

    #[inline]
    pub fn is_log(&self) -> bool {
        self.relative_mode.is_none() && self.mode == PriceScaleMode::Logarithmic
    }

    #[inline]
    pub fn is_percentage(&self) -> bool {
        self.relative_mode == Some(RelativeScaleMode::Percentage)
    }

    #[inline]
    pub fn is_indexed_to_100(&self) -> bool {
        self.relative_mode == Some(RelativeScaleMode::IndexedTo100)
    }

    #[inline]
    pub fn is_regular(&self) -> bool {
        self.relative_mode.is_none() && self.mode == PriceScaleMode::Linear
    }

    /// TradingView `PriceScaleMode` enum ID (`0 = Normal, 1 = Log, 2 = Percentage, 3 = IndexedTo100`).
    #[inline]
    pub fn tv_mode_id(&self) -> u8 {
        match self.relative_mode {
            Some(RelativeScaleMode::Percentage) => 2,
            Some(RelativeScaleMode::IndexedTo100) => 3,
            None => match self.mode {
                PriceScaleMode::Linear => 0,
                PriceScaleMode::Logarithmic => 1,
            },
        }
    }

    /// Sets the mode using TradingView's `PriceScaleMode` enum ID (`0..=3`).
    /// For `Percentage`/`IndexedTo100`, requires a valid `relative_base` to be set.
    /// For `Log` when `allow_non_positive_log` is `false`, requires `self.min > 0.0` (or `auto_scale`).
    pub fn set_tv_mode_id(&mut self, mode: u8) -> bool {
        match mode {
            0 => {
                self.mode = PriceScaleMode::Linear;
                self.relative_mode = None;
                true
            }
            1 => {
                if !self.allow_non_positive_log && self.min <= 0.0 {
                    if !self.auto_scale {
                        return false;
                    }
                    self.min = 1.0;
                    self.max = 100.0;
                }
                self.mode = PriceScaleMode::Logarithmic;
                self.relative_mode = None;
                self.lock_price_to_bar_ratio = false;
                true
            }
            2 => {
                if self.relative_base.is_none() {
                    return false;
                }
                self.mode = PriceScaleMode::Linear;
                self.relative_mode = Some(RelativeScaleMode::Percentage);
                true
            }
            3 => {
                if self.relative_base.is_none() {
                    return false;
                }
                self.mode = PriceScaleMode::Linear;
                self.relative_mode = Some(RelativeScaleMode::IndexedTo100);
                true
            }
            _ => false,
        }
    }

    /// Installs a TradingView logical log formula (rejects invalid/non-positive `coord_offset`).
    pub fn set_log_formula(&mut self, formula: LogFormula) -> bool {
        if !formula.is_valid() {
            return false;
        }
        self.log_formula = formula;
        true
    }

    /// Updates `log_formula` from a symbol's price scale base (e.g. `pricescale = 100_000`),
    /// matching TradingView's `logFormulaForBase`.
    pub fn update_log_formula_for_base(&mut self, base: Option<f64>) {
        self.log_formula = LogFormula::for_base(base);
    }

    /// Enables or disables non-positive prices in the signed logarithmic transform
    /// for `PriceScaleMode::Logarithmic`, permitting `<= 0.0` prices to map continuously.
    #[inline]
    pub fn set_allow_non_positive_log(&mut self, enabled: bool) {
        self.allow_non_positive_log = enabled;
    }

    /// TradingView `PriceScale.priceToLogical(price)`: applies `LogFormula::to_log` in Log mode.
    #[inline]
    pub fn price_to_logical(&self, price: f64) -> f64 {
        if self.is_log() {
            self.log_formula.to_log(price)
        } else {
            price
        }
    }

    /// TradingView `PriceScale.logicalToPrice(logical)`: applies `LogFormula::from_log` in Log mode.
    #[inline]
    pub fn logical_to_price(&self, logical: f64) -> f64 {
        if self.is_log() {
            self.log_formula.from_log(logical)
        } else {
            logical
        }
    }

    /// Computes the current price-to-bar ratio (`bar_spacing / max(1e-10, pane_height / span)`),
    /// matching TradingView `scaleRatio(timeScale, priceScale)` (`module 59769`).
    /// Returns `None` in Logarithmic mode or when inputs/range are invalid.
    pub fn compute_price_to_bar_ratio(&self, bar_spacing: f64, pane_height: f64) -> Option<f64> {
        if self.is_log()
            || !bar_spacing.is_finite()
            || bar_spacing <= 0.0
            || !pane_height.is_finite()
            || pane_height <= 0.0
        {
            return None;
        }
        let (min_t, max_t) = (self.transform(self.min), self.transform(self.max));
        if !min_t.is_finite() || !max_t.is_finite() {
            return None;
        }
        let span = max_t - min_t;
        if !span.is_finite() || span <= 0.0 {
            return None;
        }
        let px_per_price = pane_height / span;
        if !px_per_price.is_finite() {
            return None;
        }
        let ratio = bar_spacing / px_per_price.max(Self::MIN_PX_PER_PRICE_EPS);
        if ratio.is_finite() && ratio > 0.0 {
            Some(ratio)
        } else {
            None
        }
    }

    /// Returns the stored/locked price-to-bar ratio (`IChartWidgetApi.getPriceToBarRatio`).
    #[inline]
    pub fn get_price_to_bar_ratio(&self) -> Option<f64> {
        self.price_to_bar_ratio
    }

    /// Sets or clears the target price-to-bar ratio (`IChartWidgetApi.setPriceToBarRatio`).
    /// Rejects non-finite or non-positive values without mutating state.
    pub fn set_price_to_bar_ratio(&mut self, ratio: Option<f64>) -> bool {
        match ratio {
            None => {
                self.price_to_bar_ratio = None;
                self.lock_price_to_bar_ratio = false;
                true
            }
            Some(r) if r.is_finite() && r > 0.0 => {
                self.price_to_bar_ratio = Some(r);
                true
            }
            Some(_) => false,
        }
    }

    /// Returns whether the price-to-bar ratio lock is enabled (`IChartWidgetApi.isPriceToBarRatioLocked`).
    #[inline]
    pub fn is_price_to_bar_ratio_locked(&self) -> bool {
        self.lock_price_to_bar_ratio
    }

    /// Locks or unlocks the price-to-bar ratio (`IChartWidgetApi.setPriceToBarRatioLocked`).
    ///
    /// When locking:
    /// - Fails in Logarithmic mode (matching TradingView's disabled lock in Log mode).
    /// - Uses the already-configured `price_to_bar_ratio`, or captures the current ratio from
    ///   `(bar_spacing, pane_height)` if none was set.
    /// - Disables `auto_scale`.
    pub fn set_price_to_bar_ratio_locked(
        &mut self,
        locked: bool,
        bar_spacing: f64,
        pane_height: f64,
    ) -> bool {
        if !locked {
            self.lock_price_to_bar_ratio = false;
            return true;
        }
        if self.is_log() {
            return false;
        }
        if self.price_to_bar_ratio.is_none() {
            let Some(current) = self.compute_price_to_bar_ratio(bar_spacing, pane_height) else {
                return false;
            };
            self.price_to_bar_ratio = Some(current);
        }
        self.lock_price_to_bar_ratio = true;
        self.auto_scale = false;
        true
    }

    /// Recomputes `[min, max]` symmetrically around the current midpoint to maintain the locked
    /// `price_to_bar_ratio` for `(bar_spacing, pane_height)`, matching TradingView's
    /// `priceRangeByScaleRatio(priceScale, barSpacing, ratio)` (`module 59769`):
    /// `new_span = pane_height / (bar_spacing / ratio)`.
    pub fn apply_ratio_lock(&mut self, bar_spacing: f64, pane_height: f64) -> bool {
        if !self.lock_price_to_bar_ratio {
            return false;
        }
        let Some(ratio) = self.price_to_bar_ratio else {
            return false;
        };
        self.apply_price_to_bar_ratio(ratio, bar_spacing, pane_height)
    }

    /// Applies an explicit `ratio` to `[min, max]` around the current midpoint for
    /// `(bar_spacing, pane_height)` (matching TradingView's `applyPriceScaleRatio`).
    pub fn apply_price_to_bar_ratio(
        &mut self,
        ratio: f64,
        bar_spacing: f64,
        pane_height: f64,
    ) -> bool {
        if self.is_log()
            || !ratio.is_finite()
            || ratio <= 0.0
            || !bar_spacing.is_finite()
            || bar_spacing <= 0.0
            || !pane_height.is_finite()
            || pane_height <= 0.0
        {
            return false;
        }
        let (min_t, max_t) = (self.transform(self.min), self.transform(self.max));
        if !min_t.is_finite() || !max_t.is_finite() {
            return false;
        }
        let old_span = max_t - min_t;
        if !old_span.is_finite() || old_span <= 0.0 {
            return false;
        }
        let px_per_price = bar_spacing / ratio;
        if !px_per_price.is_finite() || px_per_price <= 0.0 {
            return false;
        }
        let new_span = pane_height / px_per_price;
        if !new_span.is_finite() || new_span <= 0.0 {
            return false;
        }
        let delta = (new_span - old_span) * 0.5;
        let new_min = min_t - delta;
        let new_max = max_t + delta;
        if !self.set_transformed_range(new_min, new_max) {
            return false;
        }
        self.price_to_bar_ratio = Some(ratio);
        self.auto_scale = false;
        true
    }

    /// Computes the `bar_spacing` needed to maintain the configured `price_to_bar_ratio` for the
    /// current `[min, max]` and `pane_height`, matching TradingView's `barSpacingByScaleRatio`.
    pub fn bar_spacing_for_ratio_lock(&self, pane_height: f64) -> Option<f64> {
        let ratio = self.price_to_bar_ratio?;
        if self.is_log() || !pane_height.is_finite() || pane_height <= 0.0 || !ratio.is_finite() || ratio <= 0.0 {
            return None;
        }
        let (min_t, max_t) = (self.transform(self.min), self.transform(self.max));
        if !min_t.is_finite() || !max_t.is_finite() {
            return None;
        }
        let span = max_t - min_t;
        if !span.is_finite() || span <= 0.0 {
            return None;
        }
        let spacing = (pane_height / span) * ratio;
        if spacing.is_finite() && spacing > 0.0 {
            Some(spacing)
        } else {
            None
        }
    }

    /// Installs a validated decimal minimum movement, or clears it when unavailable.
    pub fn set_decimal_tick(&mut self, tick: Option<(u64, u64)>) {
        self.decimal_tick = tick.filter(|&(numerator, denominator)| numerator > 0 && denominator > 0);
        self.variable_tick_count = 0;
    }

    pub fn decimal_tick(&self) -> Option<(u64, u64)> { self.decimal_tick }

    /// Parses TradingView's alternating `tick limit` variable tick string.
    /// Tick values may be decimal or `numerator/denominator[/minMove2]` fractions.
    pub fn set_variable_tick_size(&mut self, raw: &str) -> bool {
        if raw.trim().is_empty() {
            self.variable_tick_count = 0;
            return true;
        }
        let parts: Vec<&str> = raw.split_whitespace().collect();
        if parts.len() < 3 || parts.len() % 2 == 0 || (parts.len() + 1) / 2 > self.variable_ticks.len() {
            self.variable_tick_count = 0;
            return false;
        }
        let mut parsed = [VariableTickRule::default(); 16];
        let mut previous = f64::NEG_INFINITY;
        for i in (0..parts.len()).step_by(2) {
            let tick = match parse_tick_fraction(parts[i]) { Some(v) => v, None => { self.variable_tick_count = 0; return false; } };
            let limit = if i + 1 == parts.len() { f64::INFINITY } else { match parts[i + 1].parse::<f64>() { Ok(v) if v.is_finite() => v, _ => { self.variable_tick_count = 0; return false; } } };
            if limit <= previous { self.variable_tick_count = 0; return false; }
            parsed[i / 2] = VariableTickRule { max_price: limit, minmov: tick.0, pricescale: tick.1, minmove2: tick.2 };
            previous = limit;
        }
        self.variable_ticks = parsed;
        self.variable_tick_count = ((parts.len() + 1) / 2) as u8;
        true
    }

    #[inline]
    pub fn variable_tick_rule(&self, price: f64) -> Option<VariableTickRule> {
        if self.variable_tick_count == 0 { return None; }
        let p = price.abs();
        self.variable_ticks[..self.variable_tick_count as usize].iter().find(|r| p < r.max_price).copied()
            .or_else(|| self.variable_ticks.get(self.variable_tick_count as usize - 1).copied())
    }

    /// PriceFormatter uses the preceding segment at an exact boundary.
    pub fn variable_tick_format_rule(&self, price: f64) -> Option<VariableTickRule> {
        if self.variable_tick_count == 0 { return None; }
        let p = price.abs();
        self.variable_ticks[..self.variable_tick_count as usize].iter().find(|r| p <= r.max_price).copied()
    }

    /// Round a desired linear spacing up to an integral number of symbol ticks.
    /// At magnitudes where f64 cannot resolve consecutive ticks, retain legacy behavior.
    fn linear_tick_step(&self, desired: f64) -> Option<f64> {
        let (numerator, denominator) = self.decimal_tick?;
        let tick = numerator as f64 / denominator as f64;
        let mut units = (desired / tick).ceil().max(1.0);
        const SAFE: f64 = 4_503_599_627_370_496.0; // 2^52, preserving adjacent indices
        if !tick.is_finite() || tick <= 0.0 || !units.is_finite() || units > SAFE ||
            (self.min / tick).abs() > SAFE || (self.max / tick).abs() > SAFE {
            return None;
        }
        let mut step = units * tick;
        if step < desired && units < SAFE { units += 1.0; step = units * tick; }
        if step.is_finite() && step >= desired && step > 0.0 { Some(step) } else { None }
    }

    fn variable_grid_value(&self, price: f64) -> f64 {
        if self.mode != PriceScaleMode::Linear || self.relative_mode.is_some() { return price; }
        let mut value = price;
        for _ in 0..2 {
            let Some(rule) = self.variable_tick_rule(value) else { return price; };
            let tick = rule.minmov as f64 / rule.pricescale as f64;
            let units = price / tick;
            if !units.is_finite() || units.abs() > 4_503_599_627_370_496.0 { return price; }
            let next = units.round() * tick;
            if self.variable_tick_rule(next) == Some(rule) { return next; }
            value = next;
        }
        value
    }

    /// Sets the raw reference price. Invalid bases are rejected without changing it.
    pub fn set_relative_base(&mut self, base: f64) -> bool {
        if !base.is_finite() || base == 0.0 { return false; }
        self.relative_base = Some(base);
        true
    }

    pub fn relative_base(&self) -> Option<f64> { self.relative_base }

    pub fn clear_relative_base(&mut self) { self.relative_base = None; }

    /// Selects the first finite, non-zero close in input order. Callers control
    /// the input window and when a new reference is selected.
    pub fn set_relative_base_from_candles(&mut self, candles: &[Candle]) -> bool {
        if let Some(base) = candles.iter().map(|c| c.close).find(|p| p.is_finite() && *p != 0.0) {
            self.relative_base = Some(base);
            true
        } else { false }
    }

    /// Converts a raw price to the active axis value, or NaN if unavailable.
    pub fn display_value(&self, price: f64) -> f64 { self.transform(price) }

    /// Converts an active axis value back to a raw price.
    pub fn price_from_display_value(&self, value: f64) -> f64 { self.inverse(value) }

    /// Fits `[min, max]` to the high/low bounds of `candles`, applying `top_margin` and `bottom_margin`.
    /// Safely handles empty slices and flat/single-price series with epsilon padding.
    pub fn auto_fit_candles(&mut self, candles: &[Candle]) {
        self.auto_fit_candles_with_extra(candles, None);
    }

    pub fn auto_fit_candles_with_extra(&mut self, candles: &[Candle], extra: Option<(f64, f64)>) {

        let mut raw_min = f64::INFINITY;
        let mut raw_max = f64::NEG_INFINITY;
        for c in candles {
            let values: &[f64] = if self.relative_mode.is_none() && self.mode == PriceScaleMode::Logarithmic {
                &[c.low, c.high, c.open, c.close]
            } else { &[c.low, c.high] };
            for &price in values {
                let value = self.transform(price);
                if value.is_finite() {
                    raw_min = raw_min.min(value);
                    raw_max = raw_max.max(value);
                }
            }
        }
        if let Some((min, max)) = extra {
            for price in [min, max] {
                let value = self.transform(price);
                if value.is_finite() {
                    raw_min = raw_min.min(value);
                    raw_max = raw_max.max(value);
                }
            }
        }
        if !raw_min.is_finite() || !raw_max.is_finite() { return; }
        if (raw_max - raw_min).abs() < 1e-12 {
            let pad = if self.relative_mode.is_none() && self.mode == PriceScaleMode::Logarithmic { 0.01 }
                else { (raw_max.abs() * 0.01).max(1e-6) };
            raw_min -= pad;
            raw_max += pad;
        }
        let (top, bottom) = if self.inverted {
            (self.bottom_margin.clamp(0.0, 0.45), self.top_margin.clamp(0.0, 0.45))
        } else {
            (self.top_margin.clamp(0.0, 0.45), self.bottom_margin.clamp(0.0, 0.45))
        };
        let usable = (1.0 - top - bottom).max(0.1);
        let span = raw_max - raw_min;
        self.set_transformed_range(raw_min - span * bottom / usable,
                                   raw_max + span * top / usable);
    }

    fn transform(&self, price: f64) -> f64 {
        if !price.is_finite() {
            return f64::NAN;
        }
        if let Some(mode) = self.relative_mode {
            let Some(base) = self.relative_base else { return f64::NAN; };
            let denom = base.abs();
            let diff = price - base;
            let percent = if diff.is_finite() {
                let raw = (diff / denom) * 100.0;
                if raw.is_finite() { raw } else { (diff * 0.5 / denom) * 200.0 }
            } else {
                // Overflow-safe fallback when `price` and `base` have extreme opposite signs.
                (price / denom - base.signum()) * 100.0
            };
            if !percent.is_finite() {
                return f64::NAN;
            }
            return match mode {
                RelativeScaleMode::Percentage => percent,
                RelativeScaleMode::IndexedTo100 => 100.0 + percent,
            };
        }
        match self.mode {
            PriceScaleMode::Linear => price,
            PriceScaleMode::Logarithmic if self.allow_non_positive_log || price > 0.0 => self.log_formula.to_log(price),
            PriceScaleMode::Logarithmic => f64::NAN,
        }
    }

    fn inverse(&self, value: f64) -> f64 {
        if !value.is_finite() {
            return f64::NAN;
        }
        if let Some(mode) = self.relative_mode {
            let Some(base) = self.relative_base else { return f64::NAN; };
            let percent = match mode {
                RelativeScaleMode::Percentage => value,
                RelativeScaleMode::IndexedTo100 => value - 100.0,
            };
            let delta = (percent / 100.0) * base.abs();
            return base + delta;
        }
        match self.mode {
            PriceScaleMode::Linear => value,
            PriceScaleMode::Logarithmic => {
                let price = self.log_formula.from_log(value);
                if self.allow_non_positive_log || price > 0.0 { price } else { f64::NAN }
            }
        }
    }

    fn set_transformed_range(&mut self, min: f64, max: f64) -> bool {
        let (min, max) = (self.inverse(min), self.inverse(max));
        if !min.is_finite() || !max.is_finite() || min >= max ||
            (self.is_log() && !self.allow_non_positive_log && min <= 0.0) { return false; }
        self.min = min;
        self.max = max;
        true
    }

    pub fn set_range(&mut self, min: f64, max: f64) -> bool {
        if !min.is_finite() || !max.is_finite() || min >= max ||
            (self.is_log() && !self.allow_non_positive_log && min <= 0.0) { return false; }
        self.min = min; self.max = max; self.auto_scale = false; true
    }

    /// Maps prices in the active scale; non-positive logarithmic prices return NaN.
    pub fn price_to_y(&self, price: f64, pane_height: f64) -> f64 {
        let (min, max, price) = (self.transform(self.min), self.transform(self.max), self.transform(price));
        if !min.is_finite() || !max.is_finite() || !price.is_finite() || !pane_height.is_finite() { return f64::NAN; }
        let span = max - min;
        if span.abs() < 1e-18 || pane_height <= 0.0 { return pane_height * 0.5; }
        let norm = stable_fraction(price, min, max);
        if self.inverted { pane_height * norm } else { pane_height * (1.0 - norm) }
    }

    pub fn y_to_price(&self, y: f64, pane_height: f64) -> f64 {
        let (min, max) = (self.transform(self.min), self.transform(self.max));
        if !min.is_finite() || !max.is_finite() || !y.is_finite() || !pane_height.is_finite() { return f64::NAN; }
        if pane_height <= 0.0 { return self.inverse(stable_interpolate(min, max, 0.5)); }
        let norm = if self.inverted { y / pane_height } else { 1.0 - y / pane_height };
        self.inverse(stable_interpolate(min, max, norm))
    }

    /// Scrolls a previously captured price range by a vertical pixel delta.
    /// TradingView applies this in transformed scale space so logarithmic and
    /// relative scales keep their visual span while the pointer moves.
    pub fn scroll_by_pixels(&mut self, start_min: f64, start_max: f64, delta_y: f64, pane_height: f64) -> bool {
        if !start_min.is_finite() || !start_max.is_finite() || start_min >= start_max
            || !delta_y.is_finite() || !pane_height.is_finite() || pane_height <= 1.0
            || (self.is_log() && !self.allow_non_positive_log && start_min <= 0.0) {
            return false;
        }
        let (min_t, max_t) = (self.transform(start_min), self.transform(start_max));
        if !min_t.is_finite() || !max_t.is_finite() || max_t <= min_t { return false; }
        let mut shift = delta_y * (max_t - min_t) / (pane_height - 1.0);
        if self.inverted { shift = -shift; }
        if !shift.is_finite() { return false; }
        let (next_min, next_max) = (min_t + shift, max_t + shift);
        if !next_min.is_finite() || !next_max.is_finite() { return false; }
        self.set_transformed_range(next_min, next_max)
    }

    /// Zoom a snapshot in transformed space, preserving a positive logarithmic range.
    pub fn zoom_range(&mut self, min: f64, max: f64, factor: f64) -> bool {
        if !factor.is_finite() || factor <= 0.0 { return false; }
        let (min, max) = (self.transform(min), self.transform(max));
        if !min.is_finite() || !max.is_finite() || min >= max { return false; }
        let mid = min + (max - min) * 0.5;
        let half = ((max - min) * 0.5 * factor).max(1e-12);
        if !self.set_transformed_range(mid - half, mid + half) { return false; }
        self.auto_scale = false;
        true
    }

    pub fn zoom_by_factor(&mut self, factor: f64) {
        self.zoom_range(self.min, self.max, factor);
    }

    /// Default TradingView minimum vertical distance between consecutive price ticks
    /// (`ceil(2.5 * fontSize)` = `30` logical px at `fontSize = 12`).
    pub const DEFAULT_TICK_MARK_HEIGHT_MEDIA: f64 = 30.0;

    /// Computes "nice" human-readable tick values within `[min, max]` into `out` without allocating
    /// once `out` has sufficient capacity.
    ///
    /// Uses TradingView's divider families (`[2, 2.5, 2]`, `[2, 2, 2.5]`, `[2.5, 2, 2]`), which
    /// produce the exact nice multiplier set `{1, 2, 2.5, 4, 5, 10} * 10^k`.
    pub fn compute_ticks(&self, max_ticks: usize, out: &mut Vec<f64>) {
        out.clear();
        if max_ticks == 0 {
            return;
        }

        if self.relative_mode.is_some() {
            let mut display = *self;
            display.min = self.transform(self.min);
            display.max = self.transform(self.max);
            display.relative_mode = None;
            display.mode = PriceScaleMode::Linear;
            display.decimal_tick = None;
            display.variable_tick_count = 0;
            display.compute_ticks(max_ticks, out);
            for tick in out.iter_mut() { *tick = self.inverse(*tick); }
            return;
        }
        let span = self.max - self.min;
        if !span.is_finite() || span <= 0.0 {
            return;
        }

        let Some(nice) = nice_price_step(span / (max_ticks as f64)) else {
            return;
        };
        let step = if self.mode == PriceScaleMode::Linear {
            self.linear_tick_step(nice).unwrap_or(nice)
        } else { nice };

        let first_idx = (self.min / step).ceil() as i64;
        let last_idx = (self.max / step).floor() as i64;
        let eps = step * 1e-9;
        let cap = max_ticks.saturating_mul(2).max(2);

        for i in first_idx..=last_idx {
            if out.len() >= cap {
                break;
            }
            let val = self.variable_grid_value((i as f64) * step);
            if val >= self.min - eps && val <= self.max + eps && out.last().is_none_or(|last| (val - last).abs() > eps) {
                out.push(val);
            }
        }
    }

    /// TradingView's `PriceTickMarkBuilder` (`ch`/`hh` `@1895700..1898300`): selects the smallest
    /// nice step `>= (max - min) * tick_mark_height_media / pane_height_media` from
    /// `{1, 2, 2.5, 4, 5, 10} * 10^k`, then emits ticks downward from `max` to `min`, skipping any
    /// tick closer than `tick_mark_height_media` logical px to the previous emitted tick.
    ///
    /// Returns the chosen price step (or `0.0` if no ticks could be computed). Zero-allocation
    /// once `out` has sufficient capacity.
    pub fn compute_ticks_with_spacing(
        &self,
        pane_height_media: f64,
        tick_mark_height_media: f64,
        out: &mut Vec<f64>,
    ) -> f64 {
        out.clear();
        if !pane_height_media.is_finite()
            || pane_height_media <= 0.0
            || !tick_mark_height_media.is_finite()
            || tick_mark_height_media <= 0.0
        {
            return 0.0;
        }

        if self.relative_mode.is_some() {
            let mut display = *self;
            display.min = self.transform(self.min);
            display.max = self.transform(self.max);
            display.relative_mode = None;
            display.mode = PriceScaleMode::Linear;
            display.decimal_tick = None;
            display.variable_tick_count = 0;
            let step = display.compute_ticks_with_spacing(pane_height_media, tick_mark_height_media, out);
            for tick in out.iter_mut() { *tick = self.inverse(*tick); }
            return step;
        }
        if self.mode == PriceScaleMode::Logarithmic {
            let span = self.max - self.min;
            if !span.is_finite() || span <= 0.0 { return 0.0; }
            // For decimal bases TradingView's tick builder never divides below 1/base.
            let minimum_step = self.decimal_tick
                .map(|(minmov, pricescale)| minmov as f64 / pricescale as f64)
                .filter(|tick| tick.is_finite() && *tick > 0.0)
                .unwrap_or(0.0);
            let Some(mut step) = nice_price_step((span * tick_mark_height_media / pane_height_media).max(minimum_step)) else { return 0.0; };
            let initial_step = step;
            let mut value = self.max - self.max.rem_euclid(step);
            let mut previous_y: Option<f64> = None;
            let cap = ((pane_height_media / tick_mark_height_media).ceil() as usize)
                .saturating_add(4).min(128);
            for _ in 0..8192 {
                if value <= self.min || out.len() >= cap { break; }
                let y = self.price_to_y(value, pane_height_media);
                if y.is_finite() && previous_y.is_none_or(|last| (y - last).abs() >= tick_mark_height_media - 1e-6) {
                    out.push(value);
                    previous_y = Some(y);
                    if let Some(next_step) = nice_price_step(((value - self.min) * tick_mark_height_media / pane_height_media).max(minimum_step)) {
                        step = next_step;
                    }
                }
                let next = value - step;
                if next >= value { break; }
                value = next;
            }
            return initial_step;
        }
        let span = self.max - self.min;
        if !span.is_finite() || span <= 0.0 {
            return 0.0;
        }

        let min_step = span * tick_mark_height_media / pane_height_media;
        let Some(nice) = nice_price_step(min_step) else {
            return 0.0;
        };
        let step = if self.mode == PriceScaleMode::Linear {
            self.linear_tick_step(nice).unwrap_or(nice)
        } else { nice };

        let first_idx = (self.min / step).ceil() as i64;
        let last_idx = (self.max / step).floor() as i64;
        let eps = step * 1e-9;
        let max_count = ((pane_height_media / tick_mark_height_media).ceil() as usize)
            .saturating_add(4)
            .min(128);

        let mut prev_y: Option<f64> = None;
        for i in (first_idx..=last_idx).rev() {
            if out.len() >= max_count {
                break;
            }
            let val = self.variable_grid_value((i as f64) * step);
            if val < self.min - eps || val > self.max + eps {
                continue;
            }
            let y = self.price_to_y(val, pane_height_media);
            if let Some(py) = prev_y {
                if (y - py).abs() < tick_mark_height_media - 1e-6 {
                    continue;
                }
            }
            out.push(val);
            prev_y = Some(y);
        }

        step
    }
}

/// Computes the smallest TradingView nice number `>= min_step` from `{1, 2, 2.5, 4, 5, 10} * 10^k`
/// (the union of TV's divider chains `[2, 2.5, 2]`, `[2, 2, 2.5]`, and `[2.5, 2, 2]`).
#[inline]
pub fn nice_price_step(min_step: f64) -> Option<f64> {
    if !min_step.is_finite() || min_step <= 0.0 {
        return None;
    }
    let mag = 10.0_f64.powf(min_step.log10().floor());
    if !mag.is_finite() || mag <= 0.0 {
        return None;
    }
    let norm = min_step / mag;
    let nice_mult = if norm <= 1.0 + 1e-12 {
        1.0
    } else if norm <= 2.0 + 1e-12 {
        2.0
    } else if norm <= 2.5 + 1e-12 {
        2.5
    } else if norm <= 4.0 + 1e-12 {
        4.0
    } else if norm <= 5.0 + 1e-12 {
        5.0
    } else {
        10.0
    };
    let step = nice_mult * mag;
    if step.is_finite() && step > 0.0 {
        Some(step)
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_candle(low: f64, high: f64) -> Candle {
        Candle {
            time: 0,
            open: low,
            high,
            low,
            close: high,
            volume: 1.0,
        }
    }

    #[test]
    fn decimal_tick_spacing_preserves_manual_ranges_and_inversion() {
        let mut ps = PriceScale::new();
        ps.set_decimal_tick(Some((25, 100)));
        assert!(ps.set_range(-0.9, 1.1));
        for inverted in [false, true] {
            ps.inverted = inverted;
            let mut ticks = vec![];
            let step = ps.compute_ticks_with_spacing(600.0, 30.0, &mut ticks);
            assert_eq!(step, 0.25);
            assert!(!ticks.is_empty());
            assert!(ticks.iter().all(|v| (v / 0.25 - (v / 0.25).round()).abs() < 1e-10));
            assert!(ticks.windows(2).all(|w| (ps.price_to_y(w[0], 600.0) - ps.price_to_y(w[1], 600.0)).abs() >= 29.999));
            assert_eq!((ps.min, ps.max, ps.auto_scale), (-0.9, 1.1, false));
            ps.compute_ticks(20, &mut ticks);
            assert!(ticks.iter().all(|v| (v / 0.25 - (v / 0.25).round()).abs() < 1e-10));
        }
        ps.set_decimal_tick(Some((3, 100)));
        let mut ticks = vec![];
        let step = ps.compute_ticks_with_spacing(600.0, 30.0, &mut ticks);
        assert!((step / 0.03 - (step / 0.03).round()).abs() < 1e-10);
        assert!(ticks.iter().all(|v| (v / 0.03 - (v / 0.03).round()).abs() < 1e-10));
    }

    #[test]
    fn variable_ticks_select_segments_and_clear_with_fixed_tick() {
        let mut scale = PriceScale::new();
        assert!(scale.set_variable_tick_size("0.01 10 0.02 25 0.05"));
        assert_eq!(scale.variable_tick_rule(9.99).unwrap().minmov, 1);
        assert_eq!(scale.variable_tick_rule(10.0).unwrap().minmov, 2);
        assert_eq!(scale.variable_tick_rule(-25.0).unwrap().minmov, 5);
        assert!(!scale.set_variable_tick_size("0.01 10 0.02 9 0.05"));
        assert!(scale.variable_tick_rule(25.0).is_none());
        scale.set_decimal_tick(Some((1, 100)));
        assert!(scale.variable_tick_rule(25.0).is_none());
    }

    #[test]
    fn variable_tick_grid_respects_thresholds() {
        let mut scale = PriceScale::new();
        assert!(scale.set_variable_tick_size("0.01 10 0.02 25 0.05"));
        assert!(scale.set_range(9.8, 10.2));
        let mut ticks = Vec::new();
        scale.compute_ticks_with_spacing(600.0, 30.0, &mut ticks);
        assert!(!ticks.is_empty());
        for tick in ticks {
            let rule = scale.variable_tick_rule(tick).unwrap();
            let units = tick * rule.pricescale as f64 / rule.minmov as f64;
            assert!((units - units.round()).abs() < 1e-8, "{tick}");
        }
    }

    #[test]
    fn variable_tick_grid_rechecks_boundary_and_leaves_log_grid_alone() {
        let mut scale = PriceScale::new();
        assert!(scale.set_variable_tick_size("0.03 10 0.25"));
        assert_eq!(scale.variable_grid_value(10.001), 10.0);
        assert_eq!(scale.variable_grid_value(-10.001), -10.0);
        scale.mode = PriceScaleMode::Logarithmic;
        assert_eq!(scale.variable_grid_value(9.999), 9.999);
    }

    #[test]
    fn logarithmic_grid_adapts_step_to_remaining_price_range() {
        let mut scale = PriceScale::new();
        scale.mode = PriceScaleMode::Logarithmic;
        assert!(scale.set_range(1.0, 100.0));
        let mut ticks = Vec::new();
        scale.compute_ticks_with_spacing(600.0, 30.0, &mut ticks);
        assert!(ticks.len() > 5);
        assert!(ticks.windows(2).all(|w| w[0] > w[1]));
        assert!(ticks.windows(2).all(|w| (scale.price_to_y(w[0], 600.0) - scale.price_to_y(w[1], 600.0)).abs() >= 29.999));
        assert!(ticks.windows(2).map(|w| w[0] - w[1]).any(|step| step < 2.0));
        assert!(scale.set_variable_tick_size("0.01 10 0.25"));
        let mut variable_ticks = Vec::new();
        scale.compute_ticks_with_spacing(600.0, 30.0, &mut variable_ticks);
        assert_eq!(ticks, variable_ticks);
    }

    #[test]
    fn logarithmic_grid_respects_fixed_decimal_minimum_tick() {
        let mut scale = PriceScale::new();
        scale.mode = PriceScaleMode::Logarithmic;
        assert!(scale.set_range(1.0, 2.0));
        scale.set_decimal_tick(Some((25, 100)));
        let mut ticks = Vec::new();
        scale.compute_ticks_with_spacing(600.0, 30.0, &mut ticks);
        assert!(!ticks.is_empty());
        assert!(ticks.iter().all(|tick| ((tick / 0.25) - (tick / 0.25).round()).abs() < 1e-9));
    }

    #[test]
    fn decimal_tick_respects_log_base_but_not_relative_or_unsafe_extremes() {
        let mut ps = PriceScale::new();
        assert!(ps.set_range(1.0, 1000.0));
        ps.set_relative_base(10.0);
        for relative in [None, Some(RelativeScaleMode::Percentage), Some(RelativeScaleMode::IndexedTo100)] {
            ps.relative_mode = relative;
            ps.mode = PriceScaleMode::Logarithmic;
            let mut before = vec![];
            let mut after = vec![];
            ps.set_decimal_tick(None);
            let step = ps.compute_ticks_with_spacing(600.0, 30.0, &mut before);
            ps.set_decimal_tick(Some((25, 100)));
            assert_eq!(step, ps.compute_ticks_with_spacing(600.0, 30.0, &mut after));
            if relative.is_none() {
                assert_ne!(before, after);
            } else {
                assert_eq!(before, after);
            }
        }
        ps.relative_mode = None;
        ps.mode = PriceScaleMode::Linear;
        assert!(ps.set_range(1e12, 1e12 + 1.0));
        let mut before = vec![];
        let mut after = vec![];
        ps.set_decimal_tick(None);
        let step = ps.compute_ticks_with_spacing(600.0, 30.0, &mut before);
        ps.set_decimal_tick(Some((1, 1_000_000_000)));
        assert_eq!(step, ps.compute_ticks_with_spacing(600.0, 30.0, &mut after));
        assert_eq!(before, after);
    }

    #[test]
    fn relative_modes_base_range_ticks_and_roundtrip() {
        let mut ps = PriceScale::new();
        ps.relative_mode = Some(RelativeScaleMode::Percentage);
        assert!(ps.display_value(1.0).is_nan());
        assert!(!ps.set_relative_base(0.0));
        assert!(!ps.set_relative_base(f64::NAN));
        assert!(!ps.set_relative_base_from_candles(&[make_candle(0.0, 0.0)]));
        assert!(ps.set_relative_base_from_candles(&[make_candle(0.0, 0.0), make_candle(-12.0, -10.0), make_candle(1.0, 20.0)]));
        assert_eq!(ps.relative_base(), Some(-10.0));
        assert_eq!(ps.display_value(-5.0), 50.0);
        assert_eq!(ps.display_value(-15.0), -50.0);
        assert!(!ps.set_relative_base(0.0));
        assert_eq!(ps.relative_base(), Some(-10.0));
        for mode in [RelativeScaleMode::Percentage, RelativeScaleMode::IndexedTo100] {
            ps.relative_mode = Some(mode);
            assert!(ps.set_range(-20.0, 10.0));
            assert!(!ps.auto_scale);
            for inverted in [false, true] {
                ps.inverted = inverted;
                for price in [-20.0, -10.0, 0.0, 10.0] {
                    let y = ps.price_to_y(price, 600.0);
                    assert!((ps.y_to_price(y, 600.0) - price).abs() < 1e-10);
                    assert!((ps.price_from_display_value(ps.display_value(price)) - price).abs() < 1e-10);
                }
                let mut ticks = vec![];
                assert!(ps.compute_ticks_with_spacing(600.0, 30.0, &mut ticks) > 0.0);
                assert!(!ticks.is_empty());
                assert!(ticks.windows(2).all(|w| (ps.price_to_y(w[0], 600.0) - ps.price_to_y(w[1], 600.0)).abs() >= 29.999));
                assert!(ticks.iter().all(|p| (ps.display_value(*p) / 20.0).fract().abs() < 1e-10));
            }
            assert!(ps.zoom_range(-20.0, 10.0, 2.0));
            assert!(ps.min < -20.0 && ps.max > 10.0);
        }
        ps.set_relative_base(10.0);
        assert_eq!(ps.display_value(10.0), 100.0);
        assert_eq!(ps.display_value(15.0), 150.0);
        ps.auto_fit_candles(&[make_candle(8.0, 12.0)]);
        assert!(ps.min < 8.0 && ps.max > 12.0);
        ps.clear_relative_base();
        let mut ticks = vec![1.0];
        ps.compute_ticks(5, &mut ticks);
        assert!(ticks.is_empty());
    }

    #[test]
    fn logarithmic_range_roundtrip_fit_and_zoom() {
        let mut ps = PriceScale::new();
        ps.mode = PriceScaleMode::Logarithmic;
        assert!(!ps.set_range(0.0, 100.0));
        assert!(!ps.set_range(-1.0, 100.0));
        assert!(ps.set_range(1.0, 1000.0));
        for inverted in [false, true] {
            ps.inverted = inverted;
            for price in [1.0, 10.0, 100.0, 1000.0] {
                let y = ps.price_to_y(price, 600.0);
                assert!((ps.y_to_price(y, 600.0) / price - 1.0).abs() < 1e-12);
            }
            assert!(ps.price_to_y(0.0, 600.0).is_nan());
            assert!(ps.price_to_y(-1.0, 600.0).is_nan());
        }
        ps.auto_fit_candles(&[make_candle(-2.0, 10.0), make_candle(100.0, 1000.0)]);
        assert!(ps.min > 0.0 && ps.min < 10.0 && ps.max > 1000.0);
        let saved = (ps.min, ps.max);
        ps.auto_fit_candles(&[make_candle(-2.0, 0.0)]);
        assert_eq!((ps.min, ps.max), saved);
        assert!(ps.zoom_range(1.0, 1000.0, 2.0));
        assert!(ps.min > 0.0 && ps.min < 1.0 && ps.max > 1000.0);
        assert!(!ps.auto_scale);
        let mut ticks = vec![];
        assert!(ps.compute_ticks_with_spacing(600.0, 30.0, &mut ticks) > 0.0);
        assert!(ticks.windows(2).all(|w| (ps.price_to_y(w[0], 600.0) - ps.price_to_y(w[1], 600.0)).abs() >= 29.999));
    }

    #[test]
    fn positive_log_mapping_and_scroll_use_tradingview_offset_formula() {
        let mut ps = PriceScale::new();
        ps.mode = PriceScaleMode::Logarithmic;
        assert!(ps.set_range(0.00001, 0.001));
        let formula = LogFormula::DEFAULT;
        let low = formula.to_log(ps.min);
        let high = formula.to_log(ps.max);
        let price = 0.0001;
        let expected_y = 500.0 * (1.0 - (formula.to_log(price) - low) / (high - low));
        assert!((ps.price_to_y(price, 500.0) - expected_y).abs() < 1e-9);
        assert!((ps.y_to_price(expected_y, 500.0) - price).abs() < 1e-15);
        assert!(ps.scroll_by_pixels(0.00001, 0.001, 50.0, 501.0));
        let shift = (high - low) / 10.0;
        assert!((ps.min - formula.from_log(low + shift)).abs() < 1e-15);
        assert!((ps.max - formula.from_log(high + shift)).abs() < 1e-15);
    }

    #[test]
    fn scroll_by_pixels_preserves_span_and_supports_transformed_scales() {
        let pane_height = 600.0;
        let cases = [
            (PriceScaleMode::Linear, 100.0, 200.0),
            (PriceScaleMode::Logarithmic, 10.0, 1000.0),
        ];

        for (mode, start_min, start_max) in cases {
            for inverted in [false, true] {
                let mut ps = PriceScale::new();
                ps.mode = mode;
                ps.inverted = inverted;
                assert!(ps.set_range(start_min, start_max));
                let start_y = ps.price_to_y((start_min + start_max) * 0.5, pane_height);
                let start_span_px =
                    (ps.price_to_y(start_min, pane_height) - ps.price_to_y(start_max, pane_height)).abs();

                assert!(ps.scroll_by_pixels(start_min, start_max, 80.0, pane_height));
                assert!((ps.min - start_min).abs() > 1e-12);
                let end_span_px =
                    (ps.price_to_y(ps.min, pane_height) - ps.price_to_y(ps.max, pane_height)).abs();
                assert!((end_span_px - start_span_px).abs() < 1e-9);
                let end_y = ps.price_to_y((start_min + start_max) * 0.5, pane_height);
                assert!(end_y > start_y);

                // Reusing the original snapshot avoids cumulative drag drift.
                assert!(ps.scroll_by_pixels(start_min, start_max, 0.0, pane_height));
                assert!((ps.min - start_min).abs() < 1e-12);
                assert!((ps.max - start_max).abs() < 1e-12);
            }
        }

        let mut relative = PriceScale::new();
        relative.relative_mode = Some(RelativeScaleMode::Percentage);
        assert!(relative.set_relative_base(100.0));
        assert!(relative.set_range(90.0, 110.0));
        let span_before = relative.max - relative.min;
        assert!(relative.scroll_by_pixels(90.0, 110.0, 40.0, pane_height));
        assert!((relative.max - relative.min - span_before).abs() < 1e-9);
    }

    #[test]
    fn empty_and_flat_candles() {
        let mut ps = PriceScale::new();
        let initial = (ps.min, ps.max);
        ps.auto_fit_candles(&[]);
        assert_eq!((ps.min, ps.max), initial);

        // Single flat candle
        let flat = [make_candle(50.0, 50.0)];
        ps.auto_fit_candles(&flat);
        assert!(ps.min < 50.0);
        assert!(ps.max > 50.0);
        assert!(ps.max - ps.min > 0.0);
    }

    #[test]
    fn extreme_prices_btc_and_micro_cap() {
        let mut ps = PriceScale::new();
        let pane_h = 600.0;

        // BTC 96000+
        let btc = [make_candle(95800.25, 96432.55), make_candle(96100.0, 97250.75)];
        ps.auto_fit_candles(&btc);
        assert!(ps.min < 95800.25);
        assert!(ps.max > 97250.75);
        let y = ps.price_to_y(96432.55, pane_h);
        let p = ps.y_to_price(y, pane_h);
        assert!((p - 96432.55).abs() < 1e-9);

        // Micro-cap 0.000123
        let micro = [make_candle(0.000121, 0.000125), make_candle(0.000122, 0.000128)];
        ps.auto_fit_candles(&micro);
        assert!(ps.min < 0.000121);
        assert!(ps.max > 0.000128);
        let y_m = ps.price_to_y(0.000123, pane_h);
        let p_m = ps.y_to_price(y_m, pane_h);
        assert!((p_m - 0.000123).abs() < 1e-12);
    }

    #[test]
    fn price_y_roundtrip_normal_and_inverted() {
        let mut ps = PriceScale::new();
        ps.min = 100.0;
        ps.max = 200.0;
        let pane_h = 500.0;

        // Normal: max -> y=0, min -> y=pane_h
        assert!((ps.price_to_y(200.0, pane_h) - 0.0).abs() < 1e-9);
        assert!((ps.price_to_y(100.0, pane_h) - pane_h).abs() < 1e-9);
        for &price in &[100.0, 125.5, 150.0, 189.75, 200.0] {
            let y = ps.price_to_y(price, pane_h);
            assert!((ps.y_to_price(y, pane_h) - price).abs() < 1e-9);
        }

        // Inverted: min -> y=0, max -> y=pane_h
        ps.inverted = true;
        assert!((ps.price_to_y(100.0, pane_h) - 0.0).abs() < 1e-9);
        assert!((ps.price_to_y(200.0, pane_h) - pane_h).abs() < 1e-9);
        for &price in &[100.0, 125.5, 150.0, 189.75, 200.0] {
            let y = ps.price_to_y(price, pane_h);
            assert!((ps.y_to_price(y, pane_h) - price).abs() < 1e-9);
        }
    }

    #[test]
    fn linear_mapping_handles_finite_ranges_with_overflowing_span() {
        let mut ps = PriceScale::new();
        assert!(ps.set_range(-f64::MAX, f64::MAX));
        let pane_h = 600.0;

        for inverted in [false, true] {
            ps.inverted = inverted;
            let expected_mid = pane_h * 0.5;
            assert!((ps.price_to_y(0.0, pane_h) - expected_mid).abs() < 1e-12);
            for price in [-f64::MAX, -f64::MAX * 0.5, 0.0, f64::MAX * 0.5, f64::MAX] {
                let y = ps.price_to_y(price, pane_h);
                let restored = ps.y_to_price(y, pane_h);
                let tolerance = price.abs() * 1e-15;
                assert!((restored - price).abs() <= tolerance.max(f64::MIN_POSITIVE));
            }
        }

        // A zero-height pane still maps to the midpoint without overflowing min + max.
        assert_eq!(ps.y_to_price(0.0, 0.0), 0.0);
    }

    #[test]
    fn zoom_by_factor_disables_auto_scale() {
        let mut ps = PriceScale::new();
        ps.min = 100.0;
        ps.max = 200.0;
        assert!(ps.auto_scale);

        ps.zoom_by_factor(2.0);
        assert!(!ps.auto_scale);
        assert!((ps.min - 50.0).abs() < 1e-9);
        assert!((ps.max - 250.0).abs() < 1e-9);
    }

    #[test]
    fn compute_ticks_reuses_buffer_and_handles_scales() {
        let mut ps = PriceScale::new();
        let mut ticks = Vec::with_capacity(16);

        // BTC range
        ps.min = 95000.0;
        ps.max = 97500.0;
        ps.compute_ticks(8, &mut ticks);
        assert!(!ticks.is_empty());
        assert!(ticks.len() <= 10);
        for &t in &ticks {
            assert!(t >= ps.min && t <= ps.max);
        }
        let cap_after_first = ticks.capacity();

        // Micro-cap range reuses existing buffer without reallocating
        ps.min = 0.000120;
        ps.max = 0.000130;
        ps.compute_ticks(6, &mut ticks);
        assert!(!ticks.is_empty());
        assert_eq!(ticks.capacity(), cap_after_first);
        for &t in &ticks {
            assert!(t >= ps.min - 1e-12 && t <= ps.max + 1e-12);
        }
    }

    #[test]
    fn nice_price_step_covers_all_tv_divider_multipliers() {
        assert_eq!(nice_price_step(0.95), Some(1.0));
        assert_eq!(nice_price_step(1.5), Some(2.0));
        assert_eq!(nice_price_step(2.2), Some(2.5));
        assert_eq!(nice_price_step(3.2), Some(4.0)); // TV [2.5, 2, 2] chain -> 4 * 10^k
        assert_eq!(nice_price_step(4.5), Some(5.0));
        assert_eq!(nice_price_step(7.5), Some(10.0));
    }

    #[test]
    fn compute_ticks_with_spacing_enforces_min_vertical_distance() {
        let mut ps = PriceScale::new();
        let mut ticks = Vec::with_capacity(32);
        let cap = ticks.capacity();

        for &(min_p, max_p, pane_h) in &[
            (64_200.0, 66_800.0, 600.0),
            (0.000_120, 0.000_135, 420.0),
            (10.0, 11.2, 180.0),
        ] {
            ps.min = min_p;
            ps.max = max_p;
            let step = ps.compute_ticks_with_spacing(
                pane_h,
                PriceScale::DEFAULT_TICK_MARK_HEIGHT_MEDIA,
                &mut ticks,
            );
            assert!(step > 0.0);
            assert!(!ticks.is_empty());
            assert_eq!(ticks.capacity(), cap);
            for w in ticks.windows(2) {
                let y0 = ps.price_to_y(w[0], pane_h);
                let y1 = ps.price_to_y(w[1], pane_h);
                assert!(
                    (y1 - y0).abs() >= PriceScale::DEFAULT_TICK_MARK_HEIGHT_MEDIA - 1e-5,
                    "spacing too tight: {} vs {}",
                    y0,
                    y1
                );
            }
        }
    }
}
