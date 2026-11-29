//! Pure-Rust chart overlay engine sunk into `rust-charts`:
//! - Order & Position lines (`TradingLineOverlay`)
//! - Trade execution markers with TradingView v29.4.0 same-bar stacking (`ExecutionMarker`)
//! - Study panes with independent value scales (`StudyPaneOverlay`, `StudyValueScale`)
//! - Multi-symbol comparison series (`ComparisonSeriesOverlay`)
//! - Bar & timescale marks (`ChartMark`)

use std::collections::HashMap;

use crate::drawing::LineStyleKind;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TradingLineKind {
    Order = 0,
    Position = 1,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TradingLineOverlay {
    pub id: String,
    pub kind: TradingLineKind,
    pub price: f64,
    pub text: String,
    pub quantity: String,
    pub color: [f32; 4],
    pub line_style: LineStyleKind,
    pub line_width: f32,
    pub extend_left: bool,
    pub editable: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ExecutionDirection {
    Buy = 0,
    Sell = 1,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ExecutionMarker {
    pub id: String,
    pub time_sec: i64,
    pub price: f64,
    pub direction: ExecutionDirection,
    pub text: String,
    pub color: [f32; 4],
}

/// Positioned execution marker with TradingView v29.4.0 same-bar vertical stack slot.
#[derive(Clone, Debug, PartialEq)]
pub struct StackedExecutionMarker {
    pub id: String,
    pub time_sec: i64,
    pub price: f64,
    pub direction: ExecutionDirection,
    pub stack_index: usize,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StudyPlotStyle {
    Line = 0,
    Histogram = 1,
    Columns = 2,
    Circles = 3,
    Area = 4,
}

#[derive(Clone, Debug, PartialEq)]
pub struct StudyPlot {
    pub id: String,
    pub title: String,
    pub color: [f32; 4],
    pub line_width: f32,
    pub style: StudyPlotStyle,
    pub visible: bool,
    /// Sorted `(time_sec, value)` samples; `NaN` represents gaps.
    pub points: Vec<(i64, f64)>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct StudyHline {
    pub price: f64,
    pub color: [f32; 4],
    pub line_style: LineStyleKind,
}

/// Independent value scale per study sub-pane (PANE01 / study-value-scale parity).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct StudyValueScale {
    pub auto_scale: bool,
    pub min: f64,
    pub max: f64,
}

impl Default for StudyValueScale {
    fn default() -> Self {
        Self {
            auto_scale: true,
            min: 0.0,
            max: 100.0,
        }
    }
}

impl StudyValueScale {
    pub fn fit_values(&mut self, values: impl Iterator<Item = f64>) {
        if !self.auto_scale {
            return;
        }
        let mut lo = f64::INFINITY;
        let mut hi = f64::NEG_INFINITY;
        for v in values {
            if v.is_finite() {
                if v < lo { lo = v; }
                if v > hi { hi = v; }
            }
        }
        if !lo.is_finite() || !hi.is_finite() {
            return;
        }
        if (hi - lo).abs() < 1e-12 {
            let pad = hi.abs().max(1.0) * 0.05;
            self.min = lo - pad;
            self.max = hi + pad;
        } else {
            let pad = (hi - lo) * 0.08;
            self.min = lo - pad;
            self.max = hi + pad;
        }
    }

    pub fn set_manual_range(&mut self, min: f64, max: f64) -> bool {
        if !min.is_finite() || !max.is_finite() || min >= max {
            return false;
        }
        self.auto_scale = false;
        self.min = min;
        self.max = max;
        true
    }

    pub fn reset_auto(&mut self) {
        self.auto_scale = true;
    }

    pub fn value_to_y(&self, value: f64, pane_top: f64, pane_height: f64) -> Option<f64> {
        let span = self.max - self.min;
        if !value.is_finite() || !span.is_finite() || span <= 0.0 || pane_height <= 0.0 {
            return None;
        }
        let t = (value - self.min) / span;
        Some(pane_top + pane_height * (1.0 - t))
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct StudyPaneOverlay {
    pub id: String,
    pub title: String,
    pub overlay_main_pane: bool,
    pub visible: bool,
    pub collapsed: bool,
    pub height_ratio: f64,
    pub scale: StudyValueScale,
    pub plots: Vec<StudyPlot>,
    pub hlines: Vec<StudyHline>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ComparisonSeriesOverlay {
    pub id: String,
    pub symbol: String,
    pub color: [f32; 4],
    pub independent_scale: bool,
    pub visible: bool,
    /// Sorted `(time_sec, value)` pairs.
    pub points: Vec<(i64, f64)>,
}

impl ComparisonSeriesOverlay {
    /// TradingView Compare alignment: returns the latest valid value at or before `time_sec`.
    pub fn value_at_or_before(&self, time_sec: i64) -> Option<f64> {
        if self.points.is_empty() {
            return None;
        }
        let idx = self.points.partition_point(|&(t, _)| t <= time_sec);
        if idx == 0 {
            return None;
        }
        for i in (0..idx).rev() {
            let v = self.points[i].1;
            if v.is_finite() {
                return Some(v);
            }
        }
        None
    }

    /// Computes `[min, max]` over visible `[from_sec, to_sec]` for independent scale fitting.
    pub fn visible_range_bounds(&self, from_sec: i64, to_sec: i64) -> Option<(f64, f64)> {
        let mut lo = f64::INFINITY;
        let mut hi = f64::NEG_INFINITY;
        for &(t, v) in &self.points {
            if t < from_sec { continue; }
            if t > to_sec { break; }
            if v.is_finite() {
                if v < lo { lo = v; }
                if v > hi { hi = v; }
            }
        }
        if lo.is_finite() && hi.is_finite() {
            Some((lo, hi))
        } else {
            None
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MarkChannelKind {
    Bar = 0,
    Timescale = 1,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ChartMark {
    pub id: String,
    pub channel: MarkChannelKind,
    pub time_sec: i64,
    pub label: String,
    pub tooltip: String,
    pub color: [f32; 4],
    pub min_size: f32,
}

#[derive(Clone, Debug, PartialEq)]
pub struct AxisPriceBadge {
    pub id: String,
    pub value: f64,
    pub color: [f32; 4],
}

/// Unified pure-Rust overlay manager owned by `ChartEngine`.
#[derive(Clone, Debug, Default)]
pub struct OverlayStore {
    trading_lines: Vec<TradingLineOverlay>,
    executions: Vec<ExecutionMarker>,
    study_panes: Vec<StudyPaneOverlay>,
    comparisons: Vec<ComparisonSeriesOverlay>,
    marks: Vec<ChartMark>,
    axis_badges: Vec<AxisPriceBadge>,
}

impl OverlayStore {
    pub fn new() -> Self {
        Self::default()
    }

    // --- Trading Lines (Orders & Positions) ---

    pub fn trading_lines(&self) -> &[TradingLineOverlay] {
        &self.trading_lines
    }

    pub fn upsert_trading_line(&mut self, line: TradingLineOverlay) -> bool {
        if line.id.is_empty() || !line.price.is_finite() {
            return false;
        }
        if let Some(existing) = self.trading_lines.iter_mut().find(|l| l.id == line.id) {
            *existing = line;
        } else {
            self.trading_lines.push(line);
        }
        true
    }

    pub fn remove_trading_line(&mut self, id: &str) -> bool {
        let before = self.trading_lines.len();
        self.trading_lines.retain(|l| l.id != id);
        self.trading_lines.len() != before
    }

    pub fn clear_trading_lines(&mut self) {
        self.trading_lines.clear();
    }

    // --- Execution Markers (v29.4.0 same-bar stacking) ---

    pub fn executions(&self) -> &[ExecutionMarker] {
        &self.executions
    }

    pub fn upsert_execution(&mut self, marker: ExecutionMarker) -> bool {
        if marker.id.is_empty() || !marker.price.is_finite() {
            return false;
        }
        if let Some(existing) = self.executions.iter_mut().find(|m| m.id == marker.id) {
            *existing = marker;
        } else {
            self.executions.push(marker);
        }
        true
    }

    pub fn remove_execution(&mut self, id: &str) -> bool {
        let before = self.executions.len();
        self.executions.retain(|m| m.id != id);
        self.executions.len() != before
    }

    pub fn clear_executions(&mut self) {
        self.executions.clear();
    }

    /// Groups executions sharing the same `(time_sec, direction)` into deterministic vertical stack indices.
    pub fn stacked_executions(&self) -> Vec<StackedExecutionMarker> {
        let mut counts: HashMap<(i64, u8), usize> = HashMap::new();
        let mut out = Vec::with_capacity(self.executions.len());
        for m in &self.executions {
            let key = (m.time_sec, m.direction as u8);
            let slot = counts.entry(key).or_insert(0);
            out.push(StackedExecutionMarker {
                id: m.id.clone(),
                time_sec: m.time_sec,
                price: m.price,
                direction: m.direction,
                stack_index: *slot,
            });
            *slot += 1;
        }
        out
    }

    // --- Study Panes ---

    pub fn study_panes(&self) -> &[StudyPaneOverlay] {
        &self.study_panes
    }

    pub fn upsert_study_pane(&mut self, pane: StudyPaneOverlay) -> bool {
        if pane.id.is_empty() {
            return false;
        }
        if let Some(existing) = self.study_panes.iter_mut().find(|p| p.id == pane.id) {
            *existing = pane;
        } else {
            self.study_panes.push(pane);
        }
        true
    }

    pub fn remove_study_pane(&mut self, id: &str) -> bool {
        let before = self.study_panes.len();
        self.study_panes.retain(|p| p.id != id);
        self.study_panes.len() != before
    }

    pub fn clear_study_panes(&mut self) {
        self.study_panes.clear();
    }

    // --- Comparisons ---

    pub fn comparisons(&self) -> &[ComparisonSeriesOverlay] {
        &self.comparisons
    }

    pub fn upsert_comparison(&mut self, mut series: ComparisonSeriesOverlay) -> bool {
        if series.id.is_empty() {
            return false;
        }
        series.points.sort_by_key(|&(t, _)| t);
        if let Some(existing) = self.comparisons.iter_mut().find(|c| c.id == series.id) {
            *existing = series;
        } else {
            self.comparisons.push(series);
        }
        true
    }

    pub fn remove_comparison(&mut self, id: &str) -> bool {
        let before = self.comparisons.len();
        self.comparisons.retain(|c| c.id != id);
        self.comparisons.len() != before
    }

    // --- Marks ---

    pub fn marks(&self) -> &[ChartMark] {
        &self.marks
    }

    pub fn set_marks(&mut self, channel: MarkChannelKind, marks: Vec<ChartMark>) {
        self.marks.retain(|m| m.channel != channel);
        self.marks.extend(marks.into_iter().filter(|m| m.channel == channel));
    }

    pub fn clear_marks(&mut self, channel: Option<MarkChannelKind>) {
        match channel {
            Some(ch) => self.marks.retain(|m| m.channel != ch),
            None => self.marks.clear(),
        }
    }

    // --- Axis Price Badges ---

    pub fn axis_badges(&self) -> &[AxisPriceBadge] {
        &self.axis_badges
    }

    pub fn set_axis_badges(&mut self, badges: Vec<AxisPriceBadge>) {
        self.axis_badges = badges;
    }

    pub fn clear_axis_badges(&mut self) {
        self.axis_badges.clear();
    }
}
