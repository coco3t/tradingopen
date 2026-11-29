//! Pure-Rust drawing tool model, registry (all 98 TradingView v29.4.0 tools),
//! Z-order management, grouping, and transactional undo/redo history.

use std::collections::HashMap;

/// Complete TradingView v29.4.0 drawing tool catalog (97 `SupportedLineTools` + `image`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum DrawingToolKind {
    // D01 Cursors & Selection
    Cursor,
    Dot,
    ArrowCursor,
    Eraser,
    Measure,
    Zoom,
    // D02 Lines, Rays & Arrows
    TrendLine,
    Ray,
    InfoLine,
    Extended,
    TrendAngle,
    HorizontalLine,
    HorizontalRay,
    VerticalLine,
    CrossLine,
    Arrow,
    ArrowMarker,
    ArrowUp,
    ArrowDown,
    ArrowLeft,
    ArrowRight,
    Flag,
    // D03 Channels, Pitchforks & Regression
    ParallelChannel,
    RegressionTrend,
    FlatBottom,
    DisjointAngle,
    Pitchfork,
    SchiffPitchfork,
    SchiffPitchforkModified,
    InsidePitchfork,
    Pitchfan,
    // D04 Fibonacci
    FibRetracement,
    FibTrendExt,
    FibChannel,
    FibTimeZone,
    FibSpeedResistFan,
    FibTrendTime,
    FibCircles,
    FibSpiral,
    FibSpeedResistArcs,
    FibWedge,
    // D05 Gann
    GannBox,
    GannBoxSquare,
    GannBoxFixed,
    GannBoxFan,
    // D06 Shapes, Curves & Brushes
    Rectangle,
    RotatedRectangle,
    Circle,
    Ellipse,
    Triangle,
    Arc,
    Curve,
    DoubleCurve,
    Polyline,
    Path,
    Brush,
    Highlighter,
    // D07 Text, Annotations, Media & Table
    Text,
    AnchoredText,
    Note,
    AnchoredNote,
    TextNote,
    PriceNote,
    Callout,
    Comment,
    Balloon,
    PriceLabel,
    Signpost,
    Icon,
    Emoji,
    Sticker,
    Image,
    Table,
    // D08 Patterns, Elliott Waves & Cycles
    XabcdPattern,
    CypherPattern,
    HeadAndShoulders,
    AbcdPattern,
    TrianglePattern,
    ThreeDriversPattern,
    ElliottImpulseWave,
    ElliottCorrection,
    ElliottTriangleWave,
    ElliottDoubleCombo,
    ElliottTripleCombo,
    CyclicLines,
    TimeCycles,
    SineLine,
    // D09 Positions, Forecast & Ranges
    LongPosition,
    ShortPosition,
    Forecast,
    BarsPattern,
    GhostFeed,
    Projection,
    DateRange,
    PriceRange,
    DateAndPriceRange,
    // D10 Volume-based Drawings
    AnchoredVwap,
    FixedRangeVolumeProfile,
}

impl DrawingToolKind {
    /// Parses a TradingView `SupportedLineTools` identifier, `LineTool*` class name,
    /// or legacy short alias (`trendline`, `hline`, `vline`, `rect`, `fib`, `date_price_range`).
    pub fn from_id(raw: &str) -> Option<Self> {
        match raw.trim() {
            "cursor" => Some(Self::Cursor),
            "dot" => Some(Self::Dot),
            "arrow_cursor" => Some(Self::ArrowCursor),
            "eraser" => Some(Self::Eraser),
            "measure" => Some(Self::Measure),
            "zoom" => Some(Self::Zoom),
            "trend_line" | "trendline" | "LineToolTrendLine" => Some(Self::TrendLine),
            "ray" | "LineToolRay" => Some(Self::Ray),
            "info_line" | "LineToolInfoLine" => Some(Self::InfoLine),
            "extended" | "LineToolExtended" => Some(Self::Extended),
            "trend_angle" | "LineToolTrendAngle" => Some(Self::TrendAngle),
            "horizontal_line" | "hline" | "LineToolHorzLine" => Some(Self::HorizontalLine),
            "horizontal_ray" | "LineToolHorzRay" => Some(Self::HorizontalRay),
            "vertical_line" | "vline" | "LineToolVertLine" => Some(Self::VerticalLine),
            "cross_line" | "LineToolCrossLine" => Some(Self::CrossLine),
            "arrow" | "LineToolArrow" => Some(Self::Arrow),
            "arrow_marker" | "LineToolArrowMarker" => Some(Self::ArrowMarker),
            "arrow_up" | "LineToolArrowMarkUp" => Some(Self::ArrowUp),
            "arrow_down" | "LineToolArrowMarkDown" => Some(Self::ArrowDown),
            "arrow_left" | "LineToolArrowMarkLeft" => Some(Self::ArrowLeft),
            "arrow_right" | "LineToolArrowMarkRight" => Some(Self::ArrowRight),
            "flag" | "LineToolFlagMark" => Some(Self::Flag),
            "parallel_channel" | "LineToolParallelChannel" => Some(Self::ParallelChannel),
            "regression_trend" | "LineToolRegressionTrend" => Some(Self::RegressionTrend),
            "flat_bottom" | "LineToolFlatBottom" => Some(Self::FlatBottom),
            "disjoint_angle" | "LineToolDisjointAngle" => Some(Self::DisjointAngle),
            "pitchfork" | "LineToolPitchfork" => Some(Self::Pitchfork),
            "schiff_pitchfork" | "LineToolSchiffPitchfork" => Some(Self::SchiffPitchfork),
            "schiff_pitchfork_modified" | "LineToolSchiffPitchfork2" => Some(Self::SchiffPitchforkModified),
            "inside_pitchfork" | "LineToolInsidePitchfork" => Some(Self::InsidePitchfork),
            "pitchfan" | "LineToolPitchfan" => Some(Self::Pitchfan),
            "fib_retracement" | "fib" | "LineToolFibRetracement" => Some(Self::FibRetracement),
            "fib_trend_ext" | "LineToolTrendBasedFibExtension" => Some(Self::FibTrendExt),
            "fib_channel" | "LineToolFibChannel" => Some(Self::FibChannel),
            "fib_timezone" | "LineToolFibTimeZone" => Some(Self::FibTimeZone),
            "fib_speed_resist_fan" | "LineToolFibSpeedResistanceFan" => Some(Self::FibSpeedResistFan),
            "fib_trend_time" | "LineToolTrendBasedFibTime" => Some(Self::FibTrendTime),
            "fib_circles" | "LineToolFibCircles" => Some(Self::FibCircles),
            "fib_spiral" | "LineToolFibSpiral" => Some(Self::FibSpiral),
            "fib_speed_resist_arcs" | "LineToolFibSpeedResistanceArcs" => Some(Self::FibSpeedResistArcs),
            "fib_wedge" | "LineToolFibWedge" => Some(Self::FibWedge),
            "gannbox" | "LineToolGannSquare" => Some(Self::GannBox),
            "gannbox_square" | "LineToolGannComplex" => Some(Self::GannBoxSquare),
            "gannbox_fixed" | "LineToolGannFixed" => Some(Self::GannBoxFixed),
            "gannbox_fan" | "LineToolGannFan" => Some(Self::GannBoxFan),
            "rectangle" | "rect" | "LineToolRectangle" => Some(Self::Rectangle),
            "rotated_rectangle" | "LineToolRotatedRectangle" => Some(Self::RotatedRectangle),
            "circle" | "LineToolCircle" => Some(Self::Circle),
            "ellipse" | "LineToolEllipse" => Some(Self::Ellipse),
            "triangle" | "LineToolTriangle" => Some(Self::Triangle),
            "arc" | "LineToolArc" => Some(Self::Arc),
            "curve" | "LineToolBezierQuadro" => Some(Self::Curve),
            "double_curve" | "LineToolBezierCubic" => Some(Self::DoubleCurve),
            "polyline" | "LineToolPolyline" => Some(Self::Polyline),
            "path" | "LineToolPath" => Some(Self::Path),
            "brush" | "LineToolBrush" => Some(Self::Brush),
            "highlighter" | "LineToolHighlighter" => Some(Self::Highlighter),
            "text" | "LineToolText" => Some(Self::Text),
            "anchored_text" | "LineToolTextAbsolute" => Some(Self::AnchoredText),
            "note" | "LineToolNote" => Some(Self::Note),
            "anchored_note" | "LineToolNoteAbsolute" => Some(Self::AnchoredNote),
            "text_note" | "LineToolTextNote" => Some(Self::TextNote),
            "price_note" | "LineToolPriceNote" => Some(Self::PriceNote),
            "callout" | "LineToolCallout" => Some(Self::Callout),
            "comment" | "LineToolComment" => Some(Self::Comment),
            "balloon" | "LineToolBalloon" => Some(Self::Balloon),
            "price_label" | "LineToolPriceLabel" => Some(Self::PriceLabel),
            "signpost" | "LineToolSignpost" => Some(Self::Signpost),
            "icon" | "LineToolIcon" => Some(Self::Icon),
            "emoji" | "LineToolEmoji" => Some(Self::Emoji),
            "sticker" | "LineToolSticker" => Some(Self::Sticker),
            "image" | "LineToolImage" => Some(Self::Image),
            "table" | "LineToolTable" => Some(Self::Table),
            "xabcd_pattern" | "LineTool5PointsPattern" => Some(Self::XabcdPattern),
            "cypher_pattern" | "LineToolCypherPattern" => Some(Self::CypherPattern),
            "head_and_shoulders" | "LineToolHeadAndShoulders" => Some(Self::HeadAndShoulders),
            "abcd_pattern" | "LineToolABCD" => Some(Self::AbcdPattern),
            "triangle_pattern" | "LineToolTrianglePattern" => Some(Self::TrianglePattern),
            "3divers_pattern" | "LineToolThreeDrivers" => Some(Self::ThreeDriversPattern),
            "elliott_impulse_wave" | "LineToolElliottImpulse" => Some(Self::ElliottImpulseWave),
            "elliott_correction" | "LineToolElliottCorrection" => Some(Self::ElliottCorrection),
            "elliott_triangle_wave" | "LineToolElliottTriangle" => Some(Self::ElliottTriangleWave),
            "elliott_double_combo" | "LineToolElliottDoubleCombo" => Some(Self::ElliottDoubleCombo),
            "elliott_triple_combo" | "LineToolElliottTripleCombo" => Some(Self::ElliottTripleCombo),
            "cyclic_lines" | "LineToolCircleLines" => Some(Self::CyclicLines),
            "time_cycles" | "LineToolTimeCycles" => Some(Self::TimeCycles),
            "sine_line" | "LineToolSineLine" => Some(Self::SineLine),
            "long_position" | "LineToolRiskRewardLong" => Some(Self::LongPosition),
            "short_position" | "LineToolRiskRewardShort" => Some(Self::ShortPosition),
            "forecast" | "LineToolPrediction" => Some(Self::Forecast),
            "bars_pattern" | "LineToolBarsPattern" => Some(Self::BarsPattern),
            "ghost_feed" | "LineToolGhostFeed" => Some(Self::GhostFeed),
            "projection" | "LineToolProjection" => Some(Self::Projection),
            "date_range" | "LineToolDateRange" => Some(Self::DateRange),
            "price_range" | "LineToolPriceRange" => Some(Self::PriceRange),
            "date_and_price_range" | "date_price_range" | "LineToolDateAndPriceRange" => Some(Self::DateAndPriceRange),
            "anchored_vwap" | "LineToolAnchoredVWAP" => Some(Self::AnchoredVwap),
            "fixed_range_volume_profile" | "LineToolFixedRangeVolumeProfile" => Some(Self::FixedRangeVolumeProfile),
            _ => None,
        }
    }

    /// Canonical TradingView v29.4.0 `SupportedLineTools` identifier.
    pub const fn tv_id(self) -> &'static str {
        match self {
            Self::Cursor => "cursor",
            Self::Dot => "dot",
            Self::ArrowCursor => "arrow_cursor",
            Self::Eraser => "eraser",
            Self::Measure => "measure",
            Self::Zoom => "zoom",
            Self::TrendLine => "trend_line",
            Self::Ray => "ray",
            Self::InfoLine => "info_line",
            Self::Extended => "extended",
            Self::TrendAngle => "trend_angle",
            Self::HorizontalLine => "horizontal_line",
            Self::HorizontalRay => "horizontal_ray",
            Self::VerticalLine => "vertical_line",
            Self::CrossLine => "cross_line",
            Self::Arrow => "arrow",
            Self::ArrowMarker => "arrow_marker",
            Self::ArrowUp => "arrow_up",
            Self::ArrowDown => "arrow_down",
            Self::ArrowLeft => "arrow_left",
            Self::ArrowRight => "arrow_right",
            Self::Flag => "flag",
            Self::ParallelChannel => "parallel_channel",
            Self::RegressionTrend => "regression_trend",
            Self::FlatBottom => "flat_bottom",
            Self::DisjointAngle => "disjoint_angle",
            Self::Pitchfork => "pitchfork",
            Self::SchiffPitchfork => "schiff_pitchfork",
            Self::SchiffPitchforkModified => "schiff_pitchfork_modified",
            Self::InsidePitchfork => "inside_pitchfork",
            Self::Pitchfan => "pitchfan",
            Self::FibRetracement => "fib_retracement",
            Self::FibTrendExt => "fib_trend_ext",
            Self::FibChannel => "fib_channel",
            Self::FibTimeZone => "fib_timezone",
            Self::FibSpeedResistFan => "fib_speed_resist_fan",
            Self::FibTrendTime => "fib_trend_time",
            Self::FibCircles => "fib_circles",
            Self::FibSpiral => "fib_spiral",
            Self::FibSpeedResistArcs => "fib_speed_resist_arcs",
            Self::FibWedge => "fib_wedge",
            Self::GannBox => "gannbox",
            Self::GannBoxSquare => "gannbox_square",
            Self::GannBoxFixed => "gannbox_fixed",
            Self::GannBoxFan => "gannbox_fan",
            Self::Rectangle => "rectangle",
            Self::RotatedRectangle => "rotated_rectangle",
            Self::Circle => "circle",
            Self::Ellipse => "ellipse",
            Self::Triangle => "triangle",
            Self::Arc => "arc",
            Self::Curve => "curve",
            Self::DoubleCurve => "double_curve",
            Self::Polyline => "polyline",
            Self::Path => "path",
            Self::Brush => "brush",
            Self::Highlighter => "highlighter",
            Self::Text => "text",
            Self::AnchoredText => "anchored_text",
            Self::Note => "note",
            Self::AnchoredNote => "anchored_note",
            Self::TextNote => "text_note",
            Self::PriceNote => "price_note",
            Self::Callout => "callout",
            Self::Comment => "comment",
            Self::Balloon => "balloon",
            Self::PriceLabel => "price_label",
            Self::Signpost => "signpost",
            Self::Icon => "icon",
            Self::Emoji => "emoji",
            Self::Sticker => "sticker",
            Self::Image => "image",
            Self::Table => "table",
            Self::XabcdPattern => "xabcd_pattern",
            Self::CypherPattern => "cypher_pattern",
            Self::HeadAndShoulders => "head_and_shoulders",
            Self::AbcdPattern => "abcd_pattern",
            Self::TrianglePattern => "triangle_pattern",
            Self::ThreeDriversPattern => "3divers_pattern",
            Self::ElliottImpulseWave => "elliott_impulse_wave",
            Self::ElliottCorrection => "elliott_correction",
            Self::ElliottTriangleWave => "elliott_triangle_wave",
            Self::ElliottDoubleCombo => "elliott_double_combo",
            Self::ElliottTripleCombo => "elliott_triple_combo",
            Self::CyclicLines => "cyclic_lines",
            Self::TimeCycles => "time_cycles",
            Self::SineLine => "sine_line",
            Self::LongPosition => "long_position",
            Self::ShortPosition => "short_position",
            Self::Forecast => "forecast",
            Self::BarsPattern => "bars_pattern",
            Self::GhostFeed => "ghost_feed",
            Self::Projection => "projection",
            Self::DateRange => "date_range",
            Self::PriceRange => "price_range",
            Self::DateAndPriceRange => "date_and_price_range",
            Self::AnchoredVwap => "anchored_vwap",
            Self::FixedRangeVolumeProfile => "fixed_range_volume_profile",
        }
    }

    /// Number of anchor points required to create this drawing, matching TradingView `pointsCount()`.
    pub const fn required_points(self) -> usize {
        match self {
            Self::Cursor | Self::ArrowCursor | Self::Eraser | Self::Zoom => 0,
            Self::Dot
            | Self::HorizontalLine
            | Self::HorizontalRay
            | Self::VerticalLine
            | Self::CrossLine
            | Self::ArrowUp
            | Self::ArrowDown
            | Self::ArrowLeft
            | Self::ArrowRight
            | Self::Flag
            | Self::Text
            | Self::AnchoredText
            | Self::Note
            | Self::AnchoredNote
            | Self::TextNote
            | Self::Comment
            | Self::Balloon
            | Self::PriceLabel
            | Self::Signpost
            | Self::Icon
            | Self::Emoji
            | Self::Sticker
            | Self::Image
            | Self::Table
            | Self::AnchoredVwap => 1,
            Self::ParallelChannel
            | Self::FlatBottom
            | Self::DisjointAngle
            | Self::Pitchfork
            | Self::SchiffPitchfork
            | Self::SchiffPitchforkModified
            | Self::InsidePitchfork
            | Self::Pitchfan
            | Self::FibTrendExt
            | Self::FibChannel
            | Self::FibTrendTime
            | Self::FibWedge
            | Self::RotatedRectangle
            | Self::Triangle
            | Self::Arc
            | Self::Projection => 3,
            Self::AbcdPattern
            | Self::TrianglePattern
            | Self::ElliottCorrection
            | Self::ElliottDoubleCombo => 4,
            Self::XabcdPattern | Self::CypherPattern => 5,
            Self::ElliottImpulseWave
            | Self::ElliottTriangleWave
            | Self::ElliottTripleCombo => 6,
            Self::HeadAndShoulders | Self::ThreeDriversPattern => 7,
            _ => 2,
        }
    }

    pub const fn is_single_point_marker(self) -> bool {
        self.required_points() == 1
            && !matches!(
                self,
                Self::HorizontalLine | Self::HorizontalRay | Self::VerticalLine | Self::CrossLine
            )
    }

    pub const fn is_anchored_percent(self) -> bool {
        matches!(self, Self::AnchoredText | Self::AnchoredNote)
    }
}

/// Complete list of all 98 drawing tools supported by `rust-charts`.
pub const ALL_DRAWING_TOOLS: &[DrawingToolKind] = &[
    DrawingToolKind::Cursor,
    DrawingToolKind::Dot,
    DrawingToolKind::ArrowCursor,
    DrawingToolKind::Eraser,
    DrawingToolKind::Measure,
    DrawingToolKind::Zoom,
    DrawingToolKind::TrendLine,
    DrawingToolKind::Ray,
    DrawingToolKind::InfoLine,
    DrawingToolKind::Extended,
    DrawingToolKind::TrendAngle,
    DrawingToolKind::HorizontalLine,
    DrawingToolKind::HorizontalRay,
    DrawingToolKind::VerticalLine,
    DrawingToolKind::CrossLine,
    DrawingToolKind::Arrow,
    DrawingToolKind::ArrowMarker,
    DrawingToolKind::ArrowUp,
    DrawingToolKind::ArrowDown,
    DrawingToolKind::ArrowLeft,
    DrawingToolKind::ArrowRight,
    DrawingToolKind::Flag,
    DrawingToolKind::ParallelChannel,
    DrawingToolKind::RegressionTrend,
    DrawingToolKind::FlatBottom,
    DrawingToolKind::DisjointAngle,
    DrawingToolKind::Pitchfork,
    DrawingToolKind::SchiffPitchfork,
    DrawingToolKind::SchiffPitchforkModified,
    DrawingToolKind::InsidePitchfork,
    DrawingToolKind::Pitchfan,
    DrawingToolKind::FibRetracement,
    DrawingToolKind::FibTrendExt,
    DrawingToolKind::FibChannel,
    DrawingToolKind::FibTimeZone,
    DrawingToolKind::FibSpeedResistFan,
    DrawingToolKind::FibTrendTime,
    DrawingToolKind::FibCircles,
    DrawingToolKind::FibSpiral,
    DrawingToolKind::FibSpeedResistArcs,
    DrawingToolKind::FibWedge,
    DrawingToolKind::GannBox,
    DrawingToolKind::GannBoxSquare,
    DrawingToolKind::GannBoxFixed,
    DrawingToolKind::GannBoxFan,
    DrawingToolKind::Rectangle,
    DrawingToolKind::RotatedRectangle,
    DrawingToolKind::Circle,
    DrawingToolKind::Ellipse,
    DrawingToolKind::Triangle,
    DrawingToolKind::Arc,
    DrawingToolKind::Curve,
    DrawingToolKind::DoubleCurve,
    DrawingToolKind::Polyline,
    DrawingToolKind::Path,
    DrawingToolKind::Brush,
    DrawingToolKind::Highlighter,
    DrawingToolKind::Text,
    DrawingToolKind::AnchoredText,
    DrawingToolKind::Note,
    DrawingToolKind::AnchoredNote,
    DrawingToolKind::TextNote,
    DrawingToolKind::PriceNote,
    DrawingToolKind::Callout,
    DrawingToolKind::Comment,
    DrawingToolKind::Balloon,
    DrawingToolKind::PriceLabel,
    DrawingToolKind::Signpost,
    DrawingToolKind::Icon,
    DrawingToolKind::Emoji,
    DrawingToolKind::Sticker,
    DrawingToolKind::Image,
    DrawingToolKind::Table,
    DrawingToolKind::XabcdPattern,
    DrawingToolKind::CypherPattern,
    DrawingToolKind::HeadAndShoulders,
    DrawingToolKind::AbcdPattern,
    DrawingToolKind::TrianglePattern,
    DrawingToolKind::ThreeDriversPattern,
    DrawingToolKind::ElliottImpulseWave,
    DrawingToolKind::ElliottCorrection,
    DrawingToolKind::ElliottTriangleWave,
    DrawingToolKind::ElliottDoubleCombo,
    DrawingToolKind::ElliottTripleCombo,
    DrawingToolKind::CyclicLines,
    DrawingToolKind::TimeCycles,
    DrawingToolKind::SineLine,
    DrawingToolKind::LongPosition,
    DrawingToolKind::ShortPosition,
    DrawingToolKind::Forecast,
    DrawingToolKind::BarsPattern,
    DrawingToolKind::GhostFeed,
    DrawingToolKind::Projection,
    DrawingToolKind::DateRange,
    DrawingToolKind::PriceRange,
    DrawingToolKind::DateAndPriceRange,
    DrawingToolKind::AnchoredVwap,
    DrawingToolKind::FixedRangeVolumeProfile,
];

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DrawingAnchor {
    pub time_sec: f64,
    pub price: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LineStyleKind {
    Solid = 0,
    Dashed = 1,
    Dotted = 2,
}

impl LineStyleKind {
    pub const fn from_u8(v: u8) -> Self {
        match v {
            1 => Self::Dashed,
            2 => Self::Dotted,
            _ => Self::Solid,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DrawingStyle {
    pub color: [f32; 4],
    pub fill_color: Option<[f32; 4]>,
    pub line_width: f32,
    pub line_style: LineStyleKind,
    pub extend_left: bool,
    pub extend_right: bool,
    pub reverse: bool,
}

impl Default for DrawingStyle {
    fn default() -> Self {
        Self {
            // TradingView default drawing blue #2962FF
            color: [0.1608, 0.3843, 1.0, 1.0],
            fill_color: None,
            line_width: 1.5,
            line_style: LineStyleKind::Solid,
            extend_left: false,
            extend_right: false,
            reverse: false,
        }
    }
}

/// Single configurable Fibonacci level (TradingView `linetoolfibretracement.levelN.*`).
#[derive(Clone, Debug, PartialEq)]
pub struct FibLevel {
    pub coeff: f64,
    pub color: [f32; 4],
    pub visible: bool,
    pub label: Option<String>,
}

/// TradingView v29.4.0 default Fibonacci retracement level coefficients and colors.
pub fn default_fib_retracement_levels() -> Vec<FibLevel> {
    const fn rgb(hex: u32) -> [f32; 4] {
        [
            ((hex >> 16) & 0xFF) as f32 / 255.0,
            ((hex >> 8) & 0xFF) as f32 / 255.0,
            (hex & 0xFF) as f32 / 255.0,
            1.0,
        ]
    }
    vec![
        FibLevel { coeff: 0.0, color: rgb(0x787B86), visible: true, label: None },
        FibLevel { coeff: 0.236, color: rgb(0xF23645), visible: true, label: None },
        FibLevel { coeff: 0.382, color: rgb(0xFF9800), visible: true, label: None },
        FibLevel { coeff: 0.5, color: rgb(0x4CAF50), visible: true, label: None },
        FibLevel { coeff: 0.618, color: rgb(0x089981), visible: true, label: None },
        FibLevel { coeff: 0.786, color: rgb(0x00BCD4), visible: true, label: None },
        FibLevel { coeff: 1.0, color: rgb(0x787B86), visible: true, label: None },
        FibLevel { coeff: 1.618, color: rgb(0x2962FF), visible: false, label: None },
        FibLevel { coeff: 2.618, color: rgb(0xF23645), visible: false, label: None },
        FibLevel { coeff: 3.618, color: rgb(0x9C27B0), visible: false, label: None },
        FibLevel { coeff: 4.236, color: rgb(0xE91E63), visible: false, label: None },
    ]
}

#[derive(Clone, Debug, PartialEq)]
pub struct DrawingObject {
    pub id: String,
    pub kind: DrawingToolKind,
    pub points: Vec<DrawingAnchor>,
    pub style: DrawingStyle,
    pub text: String,
    /// Optional per-level Fib overrides (coeff, color, visibility, custom label).
    /// When empty, Fib tools use TradingView's built-in defaults.
    pub fib_levels: Vec<FibLevel>,
    pub locked: bool,
    pub hidden: bool,
    pub saving_enabled: bool,
    pub show_in_object_tree: bool,
    pub group_id: Option<String>,
}

impl DrawingObject {
    pub fn new(id: impl Into<String>, kind: DrawingToolKind, points: Vec<DrawingAnchor>) -> Self {
        Self {
            id: id.into(),
            kind,
            points,
            style: DrawingStyle::default(),
            text: String::new(),
            fib_levels: Vec::new(),
            locked: false,
            hidden: false,
            saving_enabled: true,
            show_in_object_tree: true,
            group_id: None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DrawingGroup {
    pub id: String,
    pub name: String,
    pub visible: bool,
    pub locked: bool,
}

/// Pure-Rust drawing store with deterministic Z-order, grouping, and undo/redo history.
#[derive(Clone, Debug, Default)]
pub struct DrawingStore {
    drawings: Vec<DrawingObject>,
    groups: HashMap<String, DrawingGroup>,
    past: Vec<Vec<DrawingObject>>,
    future: Vec<Vec<DrawingObject>>,
    max_history: usize,
    next_group_seq: u64,
}

impl DrawingStore {
    pub fn new() -> Self {
        Self {
            drawings: Vec::new(),
            groups: HashMap::new(),
            past: Vec::new(),
            future: Vec::new(),
            max_history: 128,
            next_group_seq: 0,
        }
    }

    pub fn drawings(&self) -> &[DrawingObject] {
        &self.drawings
    }

    pub fn len(&self) -> usize {
        self.drawings.len()
    }

    pub fn is_empty(&self) -> bool {
        self.drawings.is_empty()
    }

    pub fn get(&self, id: &str) -> Option<&DrawingObject> {
        self.drawings.iter().find(|d| d.id == id)
    }

    pub fn can_undo(&self) -> bool {
        !self.past.is_empty()
    }

    pub fn can_redo(&self) -> bool {
        !self.future.is_empty()
    }

    fn snapshot_for_undo(&mut self) {
        self.past.push(self.drawings.clone());
        if self.past.len() > self.max_history {
            self.past.remove(0);
        }
        self.future.clear();
    }

    pub fn upsert(&mut self, drawing: DrawingObject) -> bool {
        if drawing.id.is_empty()
            || drawing
                .points
                .iter()
                .any(|p| !p.time_sec.is_finite() || !p.price.is_finite())
        {
            return false;
        }
        self.snapshot_for_undo();
        if let Some(existing) = self.drawings.iter_mut().find(|d| d.id == drawing.id) {
            *existing = drawing;
        } else {
            self.drawings.push(drawing);
        }
        true
    }

    pub fn update_points(&mut self, id: &str, points: Vec<DrawingAnchor>) -> bool {
        if points.iter().any(|p| !p.time_sec.is_finite() || !p.price.is_finite()) {
            return false;
        }
        let Some(idx) = self.drawings.iter().position(|d| d.id == id) else {
            return false;
        };
        if self.drawings[idx].locked {
            return false;
        }
        self.snapshot_for_undo();
        self.drawings[idx].points = points;
        true
    }

    pub fn update_style(&mut self, id: &str, style: DrawingStyle) -> bool {
        let Some(idx) = self.drawings.iter().position(|d| d.id == id) else {
            return false;
        };
        if self.drawings[idx].locked {
            return false;
        }
        self.snapshot_for_undo();
        self.drawings[idx].style = style;
        true
    }

    pub fn set_style_flags(&mut self, id: &str, extend_left: bool, extend_right: bool, reverse: bool) -> bool {
        let Some(idx) = self.drawings.iter().position(|d| d.id == id) else {
            return false;
        };
        if self.drawings[idx].locked {
            return false;
        }
        self.snapshot_for_undo();
        self.drawings[idx].style.extend_left = extend_left;
        self.drawings[idx].style.extend_right = extend_right;
        self.drawings[idx].style.reverse = reverse;
        true
    }

    pub fn set_text(&mut self, id: &str, text: impl Into<String>) -> bool {
        let Some(idx) = self.drawings.iter().position(|d| d.id == id) else {
            return false;
        };
        if self.drawings[idx].locked {
            return false;
        }
        self.snapshot_for_undo();
        self.drawings[idx].text = text.into();
        true
    }

    pub fn set_fib_levels(&mut self, id: &str, levels: Vec<FibLevel>) -> bool {
        if levels.iter().any(|l| !l.coeff.is_finite()) {
            return false;
        }
        let Some(idx) = self.drawings.iter().position(|d| d.id == id) else {
            return false;
        };
        if self.drawings[idx].locked {
            return false;
        }
        self.snapshot_for_undo();
        self.drawings[idx].fib_levels = levels;
        true
    }

    pub fn set_locked(&mut self, id: &str, locked: bool) -> bool {
        let Some(idx) = self.drawings.iter().position(|d| d.id == id) else {
            return false;
        };
        if self.drawings[idx].locked == locked {
            return false;
        }
        self.snapshot_for_undo();
        self.drawings[idx].locked = locked;
        true
    }

    pub fn set_hidden(&mut self, id: &str, hidden: bool) -> bool {
        let Some(idx) = self.drawings.iter().position(|d| d.id == id) else {
            return false;
        };
        if self.drawings[idx].hidden == hidden {
            return false;
        }
        self.snapshot_for_undo();
        self.drawings[idx].hidden = hidden;
        true
    }

    pub fn remove(&mut self, id: &str) -> bool {
        let Some(idx) = self.drawings.iter().position(|d| d.id == id) else {
            return false;
        };
        self.snapshot_for_undo();
        self.drawings.remove(idx);
        true
    }

    pub fn clear(&mut self) -> bool {
        if self.drawings.is_empty() {
            return false;
        }
        self.snapshot_for_undo();
        self.drawings.clear();
        true
    }

    pub fn bring_to_front(&mut self, id: &str) -> bool {
        let Some(idx) = self.drawings.iter().position(|d| d.id == id) else {
            return false;
        };
        if idx + 1 >= self.drawings.len() {
            return false;
        }
        self.snapshot_for_undo();
        let item = self.drawings.remove(idx);
        self.drawings.push(item);
        true
    }

    pub fn send_to_back(&mut self, id: &str) -> bool {
        let Some(idx) = self.drawings.iter().position(|d| d.id == id) else {
            return false;
        };
        if idx == 0 {
            return false;
        }
        self.snapshot_for_undo();
        let item = self.drawings.remove(idx);
        self.drawings.insert(0, item);
        true
    }

    pub fn bring_forward(&mut self, id: &str) -> bool {
        let Some(idx) = self.drawings.iter().position(|d| d.id == id) else {
            return false;
        };
        if idx + 1 >= self.drawings.len() {
            return false;
        }
        self.snapshot_for_undo();
        self.drawings.swap(idx, idx + 1);
        true
    }

    pub fn send_backward(&mut self, id: &str) -> bool {
        let Some(idx) = self.drawings.iter().position(|d| d.id == id) else {
            return false;
        };
        if idx == 0 {
            return false;
        }
        self.snapshot_for_undo();
        self.drawings.swap(idx, idx - 1);
        true
    }

    pub fn create_group(&mut self, name: impl Into<String>, ids: &[&str]) -> Option<String> {
        if ids.is_empty() {
            return None;
        }
        self.next_group_seq += 1;
        let group_id = format!("grp_{}", self.next_group_seq);
        self.snapshot_for_undo();
        let mut attached = 0;
        for d in &mut self.drawings {
            if ids.contains(&d.id.as_str()) {
                d.group_id = Some(group_id.clone());
                attached += 1;
            }
        }
        if attached == 0 {
            self.past.pop();
            return None;
        }
        self.groups.insert(
            group_id.clone(),
            DrawingGroup {
                id: group_id.clone(),
                name: name.into(),
                visible: true,
                locked: false,
            },
        );
        Some(group_id)
    }

    pub fn is_effectively_visible(&self, d: &DrawingObject) -> bool {
        if d.hidden {
            return false;
        }
        if let Some(gid) = &d.group_id {
            if let Some(g) = self.groups.get(gid) {
                return g.visible;
            }
        }
        true
    }

    pub fn is_effectively_locked(&self, d: &DrawingObject) -> bool {
        if d.locked {
            return true;
        }
        if let Some(gid) = &d.group_id {
            if let Some(g) = self.groups.get(gid) {
                return g.locked;
            }
        }
        false
    }

    pub fn set_group_visibility(&mut self, group_id: &str, visible: bool) -> bool {
        let Some(g) = self.groups.get_mut(group_id) else {
            return false;
        };
        g.visible = visible;
        true
    }

    pub fn set_group_lock(&mut self, group_id: &str, locked: bool) -> bool {
        let Some(g) = self.groups.get_mut(group_id) else {
            return false;
        };
        g.locked = locked;
        true
    }

    pub fn undo(&mut self) -> bool {
        let Some(prev) = self.past.pop() else {
            return false;
        };
        self.future.push(self.drawings.clone());
        self.drawings = prev;
        true
    }

    pub fn redo(&mut self) -> bool {
        let Some(next) = self.future.pop() else {
            return false;
        };
        self.past.push(self.drawings.clone());
        self.drawings = next;
        true
    }

    pub fn clear_history(&mut self) {
        self.past.clear();
        self.future.clear();
    }

    /// Clones an existing drawing to a new unique ID (preserving style, points, and text) with undo support.
    pub fn clone_drawing(&mut self, id: &str, new_id: impl Into<String>) -> bool {
        let new_id = new_id.into();
        if new_id.trim().is_empty() || self.drawings.iter().any(|d| d.id == new_id) {
            return false;
        }
        let Some(src) = self.drawings.iter().find(|d| d.id == id).cloned() else {
            return false;
        };
        let mut cloned = src;
        cloned.id = new_id;
        cloned.locked = false;
        self.snapshot_for_undo();
        self.drawings.push(cloned);
        true
    }

    /// Serializes all `saving_enabled` drawings and groups into a deterministic JSON string
    /// (TradingView `LineToolsAndGroupsState` persistence snapshot).
    pub fn export_json(&self) -> String {
        use std::fmt::Write as _;
        fn escape_json(s: &str) -> String {
            let mut out = String::with_capacity(s.len() + 2);
            for ch in s.chars() {
                match ch {
                    '"' => out.push_str("\\\""),
                    '\\' => out.push_str("\\\\"),
                    '\n' => out.push_str("\\n"),
                    '\r' => out.push_str("\\r"),
                    '\t' => out.push_str("\\t"),
                    c if (c as u32) < 0x20 => {
                        let _ = write!(out, "\\u{:04x}", c as u32);
                    }
                    c => out.push(c),
                }
            }
            out
        }
        let mut out = String::from("{\"drawings\":[");
        let mut first = true;
        for d in self.drawings.iter().filter(|d| d.saving_enabled) {
            if !first {
                out.push(',');
            }
            first = false;
            let _ = write!(
                out,
                "{{\"id\":\"{}\",\"tool\":\"{}\",\"locked\":{},\"hidden\":{},\"text\":\"{}\",\"points\":[",
                escape_json(&d.id),
                d.kind.tv_id(),
                d.locked,
                d.hidden,
                escape_json(&d.text),
            );
            for (i, p) in d.points.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                let _ = write!(out, "{{\"time\":{},\"price\":{}}}", p.time_sec, p.price);
            }
            let _ = write!(
                out,
                "],\"style\":{{\"lineWidth\":{},\"lineStyle\":{},\"extendLeft\":{},\"extendRight\":{},\"reverse\":{}}}}}",
                d.style.line_width,
                d.style.line_style as u8,
                d.style.extend_left,
                d.style.extend_right,
                d.style.reverse,
            );
        }
        out.push_str("],\"groups\":[");
        let mut gfirst = true;
        let mut groups: Vec<&DrawingGroup> = self.groups.values().collect();
        groups.sort_by(|a, b| a.id.cmp(&b.id));
        for g in groups {
            if !gfirst {
                out.push(',');
            }
            gfirst = false;
            let _ = write!(
                out,
                "{{\"id\":\"{}\",\"name\":\"{}\",\"visible\":{},\"locked\":{}}}",
                escape_json(&g.id),
                escape_json(&g.name),
                g.visible,
                g.locked,
            );
        }
        out.push_str("]}");
        out
    }
}
