use crate::core::pixel::pixel_ratio;
use crate::core::price_scale::PriceScale;
use crate::core::viewport::{Rect, Viewport};

/// Default TradingView price axis identifiers.
pub const DEFAULT_RIGHT_AXIS_ID: &str = "right";
pub const DEFAULT_LEFT_AXIS_ID: &str = "left";
/// TradingView's per-pane price scale cap (`_priceScalesLimit = 8`).
pub const MAX_PRICE_SCALES_PER_PANE: usize = 8;

/// Which side of the chart pane a price axis occupies.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum AxisSide {
    Left,
    Right,
}

/// A single price axis slot owned by [`MultiPriceScaleManager`].
#[derive(Clone, Debug, PartialEq)]
pub struct PriceAxisSlot {
    pub id: String,
    pub side: AxisSide,
    pub scale: PriceScale,
    pub visible: bool,
    pub width_media: f32,
    /// When `true`, the axis is automatically hidden while zero series are bound to it.
    pub auto_hide_when_empty: bool,
    /// When `true`, the axis stays hidden even when series are bound to it.
    pub force_hidden: bool,
}

impl PriceAxisSlot {
    pub fn new(id: impl Into<String>, side: AxisSide) -> Self {
        Self {
            id: id.into(),
            side,
            scale: PriceScale::new(),
            visible: false,
            width_media: Viewport::DEFAULT_PRICE_AXIS_WIDTH,
            auto_hide_when_empty: true,
            force_hidden: false,
        }
    }

    /// Returns the effective logical width occupied by this axis (`0.0` when hidden).
    #[inline]
    pub fn effective_width_media(&self) -> f32 {
        if self.visible && self.width_media.is_finite() && self.width_media > 0.0 {
            self.width_media
        } else {
            0.0
        }
    }
}

/// Physical pixel rectangle for a single rendered price axis.
#[derive(Clone, Debug, PartialEq)]
pub struct AxisRect {
    pub id: String,
    pub side: AxisSide,
    pub rect: Rect,
}

/// Computed physical layout for left axes, central chart plot, and right axes.
#[derive(Clone, Debug, PartialEq)]
pub struct MultiAxisLayout {
    pub left_axes: Vec<AxisRect>,
    pub chart_rect: Rect,
    pub right_axes: Vec<AxisRect>,
}

/// DOD multi-price-scale manager supporting left + right axes, series-to-axis binding,
/// empty-axis auto-hide, and TradingView `optimalWidth` per-axis width calculation.
#[derive(Clone, Debug, PartialEq)]
pub struct MultiPriceScaleManager {
    slots: Vec<PriceAxisSlot>,
    /// Flat `(series_id, axis_id)` binding table for cache-friendly lookups.
    bindings: Vec<(String, String)>,
}

impl Default for MultiPriceScaleManager {
    fn default() -> Self {
        Self::new()
    }
}

impl MultiPriceScaleManager {
    /// Creates a manager with TradingView's default `"right"` price scale slot (visible by default).
    pub fn new() -> Self {
        let mut right = PriceAxisSlot::new(DEFAULT_RIGHT_AXIS_ID, AxisSide::Right);
        right.visible = true;
        Self {
            slots: vec![right],
            bindings: Vec::new(),
        }
    }

    /// Creates a manager with no price axis slots.
    pub fn empty() -> Self {
        Self {
            slots: Vec::new(),
            bindings: Vec::new(),
        }
    }

    /// Adds a new axis slot on `side`.
    /// Returns `false` if `id` is empty, already exists, or the pane is at `MAX_PRICE_SCALES_PER_PANE`.
    /// New axes start with `auto_hide_when_empty = true` and `visible = false` until a series binds.
    pub fn add_axis(&mut self, id: impl Into<String>, side: AxisSide) -> bool {
        let id = id.into();
        if id.is_empty()
            || self.slots.len() >= MAX_PRICE_SCALES_PER_PANE
            || self.slots.iter().any(|s| s.id == id)
        {
            return false;
        }
        self.slots.push(PriceAxisSlot::new(id, side));
        true
    }

    /// Adds a new axis slot with an initial `PriceScale` and visibility policy.
    pub fn add_axis_with_scale(
        &mut self,
        id: impl Into<String>,
        side: AxisSide,
        scale: PriceScale,
        auto_hide_when_empty: bool,
    ) -> bool {
        let id = id.into();
        if id.is_empty()
            || self.slots.len() >= MAX_PRICE_SCALES_PER_PANE
            || self.slots.iter().any(|s| s.id == id)
        {
            return false;
        }
        let mut slot = PriceAxisSlot::new(id, side);
        slot.scale = scale;
        slot.auto_hide_when_empty = auto_hide_when_empty;
        slot.visible = !auto_hide_when_empty;
        self.slots.push(slot);
        true
    }

    /// Removes an axis slot and unbinds any series attached to it.
    pub fn remove_axis(&mut self, axis_id: &str) -> Option<PriceAxisSlot> {
        let pos = self.slots.iter().position(|s| s.id == axis_id)?;
        self.bindings.retain(|(_, aid)| aid != axis_id);
        Some(self.slots.remove(pos))
    }

    #[inline]
    pub fn slots(&self) -> &[PriceAxisSlot] {
        &self.slots
    }

    #[inline]
    pub fn slots_mut(&mut self) -> &mut [PriceAxisSlot] {
        &mut self.slots
    }

    #[inline]
    pub fn axis(&self, axis_id: &str) -> Option<&PriceAxisSlot> {
        self.slots.iter().find(|s| s.id == axis_id)
    }

    #[inline]
    pub fn axis_mut(&mut self, axis_id: &str) -> Option<&mut PriceAxisSlot> {
        self.slots.iter_mut().find(|s| s.id == axis_id)
    }

    pub fn axes_on_side(&self, side: AxisSide) -> impl Iterator<Item = &PriceAxisSlot> {
        self.slots.iter().filter(move |s| s.side == side)
    }

    pub fn visible_axes_on_side(&self, side: AxisSide) -> impl Iterator<Item = &PriceAxisSlot> {
        self.slots.iter().filter(move |s| s.side == side && s.visible)
    }

    pub fn visible_count_on_side(&self, side: AxisSide) -> usize {
        self.visible_axes_on_side(side).count()
    }

    /// Binds `series_id` to `axis_id`, replacing any previous binding for `series_id`.
    /// Updates empty-axis auto-hide visibility for both the old and new axes.
    /// Returns `false` if `series_id` is empty or `axis_id` does not exist.
    pub fn bind_series(&mut self, series_id: impl Into<String>, axis_id: &str) -> bool {
        let series_id = series_id.into();
        if series_id.is_empty() || !self.slots.iter().any(|s| s.id == axis_id) {
            return false;
        }
        let mut previous_axis: Option<String> = None;
        if let Some(entry) = self.bindings.iter_mut().find(|(sid, _)| sid == &series_id) {
            if entry.1 == axis_id {
                self.refresh_axis_visibility(axis_id);
                return true;
            }
            previous_axis = Some(std::mem::replace(&mut entry.1, axis_id.to_owned()));
        } else {
            self.bindings.push((series_id, axis_id.to_owned()));
        }
        if let Some(prev) = previous_axis {
            self.refresh_axis_visibility(&prev);
        }
        self.refresh_axis_visibility(axis_id);
        true
    }

    /// Unbinds `series_id` from its axis and refreshes empty-axis auto-hide visibility.
    /// Returns the previous axis ID if the series was bound.
    pub fn unbind_series(&mut self, series_id: &str) -> Option<String> {
        let pos = self.bindings.iter().position(|(sid, _)| sid == series_id)?;
        let (_, axis_id) = self.bindings.remove(pos);
        self.refresh_axis_visibility(&axis_id);
        Some(axis_id)
    }

    /// Returns the axis ID bound to `series_id`.
    pub fn axis_id_for_series(&self, series_id: &str) -> Option<&str> {
        self.bindings
            .iter()
            .find(|(sid, _)| sid == series_id)
            .map(|(_, aid)| aid.as_str())
    }

    /// Returns the [`PriceAxisSlot`] bound to `series_id`.
    pub fn axis_for_series(&self, series_id: &str) -> Option<&PriceAxisSlot> {
        let axis_id = self.axis_id_for_series(series_id)?.to_owned();
        self.axis(&axis_id)
    }

    /// Returns a mutable reference to the [`PriceAxisSlot`] bound to `series_id`.
    pub fn axis_for_series_mut(&mut self, series_id: &str) -> Option<&mut PriceAxisSlot> {
        let axis_id = self.axis_id_for_series(series_id)?.to_owned();
        self.axis_mut(&axis_id)
    }

    /// Iterates all series IDs currently bound to `axis_id`.
    pub fn series_on_axis<'a>(&'a self, axis_id: &'a str) -> impl Iterator<Item = &'a str> {
        self.bindings
            .iter()
            .filter(move |(_, aid)| aid == axis_id)
            .map(|(sid, _)| sid.as_str())
    }

    /// Number of series currently bound to `axis_id`.
    pub fn bound_series_count(&self, axis_id: &str) -> usize {
        self.bindings.iter().filter(|(_, aid)| aid == axis_id).count()
    }

    /// Moves an axis slot to `side`.
    pub fn move_axis_to_side(&mut self, axis_id: &str, side: AxisSide) -> bool {
        let Some(slot) = self.axis_mut(axis_id) else {
            return false;
        };
        slot.side = side;
        true
    }

    /// Rebinds all series from every axis on `side` onto `target_axis_id`,
    /// auto-hiding emptied axes (matching TradingView's `MergeAllScales`).
    pub fn merge_side_into(&mut self, side: AxisSide, target_axis_id: &str) -> bool {
        if !self.slots.iter().any(|s| s.id == target_axis_id) {
            return false;
        }
        let source_axes: Vec<String> = self
            .slots
            .iter()
            .filter(|s| s.side == side && s.id != target_axis_id)
            .map(|s| s.id.clone())
            .collect();
        for (_, aid) in &mut self.bindings {
            if source_axes.iter().any(|src| src == aid) {
                *aid = target_axis_id.to_owned();
            }
        }
        self.refresh_all_visibility();
        true
    }

    /// Configures whether `axis_id` hides automatically when no series is bound to it.
    pub fn set_auto_hide_when_empty(&mut self, axis_id: &str, auto_hide: bool) -> bool {
        let Some(slot) = self.axis_mut(axis_id) else {
            return false;
        };
        slot.auto_hide_when_empty = auto_hide;
        self.refresh_axis_visibility(axis_id);
        true
    }

    /// Explicitly shows or hides `axis_id`.
    /// Passing `false` force-hides the axis even if series are bound; passing `true` clears
    /// `force_hidden` and makes the axis visible (disabling empty auto-hide only if currently empty
    /// is NOT desired; callers use `refresh_all_visibility` to re-apply empty auto-hide).
    pub fn set_axis_visible(&mut self, axis_id: &str, visible: bool) -> bool {
        let Some(slot) = self.axis_mut(axis_id) else {
            return false;
        };
        slot.force_hidden = !visible;
        slot.visible = visible;
        true
    }

    /// Recomputes `visible` for a single axis according to `force_hidden`, `auto_hide_when_empty`,
    /// and its bound series count.
    pub fn refresh_axis_visibility(&mut self, axis_id: &str) {
        let count = self.bound_series_count(axis_id);
        if let Some(slot) = self.axis_mut(axis_id) {
            slot.visible = !slot.force_hidden && (!slot.auto_hide_when_empty || count > 0);
        }
    }

    /// Recomputes `visible` for every axis slot.
    pub fn refresh_all_visibility(&mut self) {
        let ids: Vec<String> = self.slots.iter().map(|s| s.id.clone()).collect();
        for id in ids {
            self.refresh_axis_visibility(&id);
        }
    }

    /// Computes and updates `width_media` for `axis_id` using TradingView's `PriceAxisWidget.optimalWidth()`
    /// formula (`ceil(max(label_w, 34) + 17)` rounded up to an even integer, minimum `52.0`) with
    /// optional shrink hysteresis (`Viewport::PRICE_AXIS_SHRINK_HYSTERESIS_MEDIA`).
    ///
    /// Returns `true` if `width_media` changed.
    pub fn update_axis_width_media(
        &mut self,
        axis_id: &str,
        max_label_width_media: f32,
        allow_shrink: bool,
    ) -> bool {
        let target = Viewport::optimal_price_axis_width_media(max_label_width_media);
        let Some(slot) = self.axis_mut(axis_id) else {
            return false;
        };
        let should_grow = target > slot.width_media + 0.5;
        let should_shrink =
            allow_shrink && slot.width_media - target >= Viewport::PRICE_AXIS_SHRINK_HYSTERESIS_MEDIA;
        if should_grow || should_shrink {
            slot.width_media = target;
            true
        } else {
            false
        }
    }

    /// Sets `width_media` directly for `axis_id` using TradingView's `optimalWidth` formula without hysteresis.
    pub fn set_axis_optimal_width_media(
        &mut self,
        axis_id: &str,
        max_label_width_media: f32,
    ) -> bool {
        let target = Viewport::optimal_price_axis_width_media(max_label_width_media);
        let Some(slot) = self.axis_mut(axis_id) else {
            return false;
        };
        if (slot.width_media - target).abs() >= 0.5 {
            slot.width_media = target;
            true
        } else {
            false
        }
    }

    /// Total logical (media) width occupied by all visible axes on `side`.
    pub fn total_width_media(&self, side: AxisSide) -> f32 {
        self.slots
            .iter()
            .filter(|s| s.side == side)
            .map(PriceAxisSlot::effective_width_media)
            .sum()
    }

    /// Computes exact integer-snapped physical pixel rectangles for all visible left axes,
    /// the central chart plot rect, and all visible right axes.
    pub fn compute_layout(
        &self,
        total_width_phys: f32,
        pane_y_phys: f32,
        pane_height_phys: f32,
        scale_factor: f32,
    ) -> MultiAxisLayout {
        let total_w = total_width_phys.max(0.0).round();
        let y = pane_y_phys.round();
        let h = pane_height_phys.max(0.0).round();
        let pr = pixel_ratio(scale_factor);

        let mut left_axes = Vec::new();
        let mut cursor_x = 0.0_f32;
        for slot in self.visible_axes_on_side(AxisSide::Left) {
            let w = (slot.effective_width_media() * pr)
                .round()
                .clamp(0.0, (total_w - cursor_x).max(0.0));
            left_axes.push(AxisRect {
                id: slot.id.clone(),
                side: AxisSide::Left,
                rect: Rect::new(cursor_x, y, w, h),
            });
            cursor_x += w;
        }

        let mut right_widths: Vec<(&PriceAxisSlot, f32)> = Vec::new();
        let mut right_total = 0.0_f32;
        let remaining_after_left = (total_w - cursor_x).max(0.0);
        for slot in self.visible_axes_on_side(AxisSide::Right) {
            let w = (slot.effective_width_media() * pr)
                .round()
                .clamp(0.0, (remaining_after_left - right_total).max(0.0));
            right_widths.push((slot, w));
            right_total += w;
        }

        let chart_w = (total_w - cursor_x - right_total).max(0.0).round();
        let chart_rect = Rect::new(cursor_x, y, chart_w, h);

        let mut right_axes = Vec::with_capacity(right_widths.len());
        let mut right_x = chart_rect.right();
        for (slot, w) in right_widths {
            right_axes.push(AxisRect {
                id: slot.id.clone(),
                side: AxisSide::Right,
                rect: Rect::new(right_x, y, w, h),
            });
            right_x += w;
        }

        MultiAxisLayout {
            left_axes,
            chart_rect,
            right_axes,
        }
    }
}
