/**
 * Unified TradingView v29.4.0 Drawing Tool Registry.
 *
 * Unifies:
 * - Existing baseline tools (D01/D02 + existing Fib/Gann/Shapes/Notes/Measure)
 * - D03 Channels, Pitchforks, Pitchfan & Regression (`drawing-tools-channels.ts`)
 * - D04/D05 Remaining Fib & Gann (`drawing-tools-fib-gann.ts`)
 * - D06/D07 Shapes, Paths & Annotations (`drawing-tools-shapes-notes.ts`)
 * - D08/D09/D10 Patterns, Waves, Cycles, Risk/Reward, AVWAP & FRVP (`drawing-tools-patterns-trade.ts`)
 *
 * Maps all 97 TradingView `SupportedLineTools` & `LineTool*` identifiers while
 * preserving backwards compatibility with existing short tool IDs (`trendline`,
 * `hline`, `vline`, `rect`, `fib`, `date_price_range`, `text_note`).
 */

import type { Bar } from '@tradingopen/shared';
import type { DrawingPoint, DrawingTool } from './DrawingToolbar';
import type { DrawingHit, DrawingProjection, EditableDrawing, ScreenPoint } from './drawing-interaction';
import { hitTestArrowMarker } from './drawing-tools-arrow-marker';
import {
  CHANNEL_DRAWING_TOOLS,
  CHANNEL_TOOL_IDS,
  getChannelDrawingTool,
  type ChannelToolId,
  type RegressionBar,
  type ViewportRect,
} from './drawing-tools-channels';
import {
  FIB_GANN_DRAWING_TOOLS,
  FIB_GANN_TOOL_IDS,
  getFibGannDrawingTool,
  type FibGannToolId,
} from './drawing-tools-fib-gann';
import {
  hitTestShapeNoteDrawing,
  isShapeNoteTool,
  SHAPE_NOTE_TOOL_IDS,
  SHAPE_NOTE_TOOL_REGISTRY,
  type ShapeNoteDrawing,
  type ShapeNoteToolId,
  type ShapeNoteViewport,
} from './drawing-tools-shapes-notes';
import {
  hitTestPatternTradeDrawing,
  isPatternTradeTool,
  PATTERN_TRADE_TOOL_IDS,
  PATTERN_TRADE_TOOL_REGISTRY,
  type PatternTradeDrawing,
  type PatternTradeToolId,
} from './drawing-tools-patterns-trade';

export type DrawingToolGroupId =
  | 'cursors'
  | 'lines'
  | 'channels'
  | 'fib_gann'
  | 'shapes'
  | 'annotations'
  | 'patterns'
  | 'positions'
  | 'measure';

export interface DrawingToolMeta {
  id: DrawingTool;
  tvSupportedId: string;
  tvClassName: string;
  group: DrawingToolGroupId;
  section: string;
  label: { en: string; zh: string };
  requiredPoints: number;
  isMultiPoint?: boolean;
  isFreehand?: boolean;
  shortcut?: string;
}

export interface ToolbarSectionDef {
  title: { en: string; zh: string };
  tools: readonly DrawingTool[];
}

export interface ToolbarGroupDef {
  id: DrawingToolGroupId;
  title: { en: string; zh: string };
  defaultTool: DrawingTool;
  sections: readonly ToolbarSectionDef[];
}

// ---------------------------------------------------------------------------
// Complete Tool Metadata Catalog (matches TV drawing-toolbar.js order)
// ---------------------------------------------------------------------------

export const DRAWING_TOOL_REGISTRY: Readonly<Record<DrawingTool, DrawingToolMeta>> = {
  // Cursors & Eraser
  cursor: { id: 'cursor', tvSupportedId: 'cursor', tvClassName: 'cursor', group: 'cursors', section: 'cursors', label: { en: 'Crosshair', zh: '十字线' }, requiredPoints: 0, shortcut: 'Esc' },
  dot: { id: 'dot', tvSupportedId: 'dot', tvClassName: 'dot', group: 'cursors', section: 'cursors', label: { en: 'Dot', zh: '点标记' }, requiredPoints: 1 },
  arrow_cursor: { id: 'arrow_cursor', tvSupportedId: 'arrow_cursor', tvClassName: 'arrow_cursor', group: 'cursors', section: 'cursors', label: { en: 'Arrow Cursor', zh: '箭头光标' }, requiredPoints: 0 },
  eraser: { id: 'eraser', tvSupportedId: 'eraser', tvClassName: 'eraser', group: 'cursors', section: 'cursors', label: { en: 'Eraser', zh: '橡皮擦' }, requiredPoints: 0 },
  zoom: { id: 'zoom', tvSupportedId: 'zoom', tvClassName: 'zoom', group: 'cursors', section: 'cursors', label: { en: 'Zoom In', zh: '框选缩放' }, requiredPoints: 0 },

  // D01/D02 Lines & Rays
  trendline: { id: 'trendline', tvSupportedId: 'trend_line', tvClassName: 'LineToolTrendLine', group: 'lines', section: 'lines', label: { en: 'Trend Line', zh: '趋势线' }, requiredPoints: 2 },
  ray: { id: 'ray', tvSupportedId: 'ray', tvClassName: 'LineToolRay', group: 'lines', section: 'lines', label: { en: 'Ray', zh: '射线' }, requiredPoints: 2 },
  info_line: { id: 'info_line', tvSupportedId: 'info_line', tvClassName: 'LineToolInfoLine', group: 'lines', section: 'lines', label: { en: 'Info Line', zh: '信息线' }, requiredPoints: 2 },
  extended: { id: 'extended', tvSupportedId: 'extended', tvClassName: 'LineToolExtended', group: 'lines', section: 'lines', label: { en: 'Extended Line', zh: '延长线' }, requiredPoints: 2 },
  trend_angle: { id: 'trend_angle', tvSupportedId: 'trend_angle', tvClassName: 'LineToolTrendAngle', group: 'lines', section: 'lines', label: { en: 'Trend Angle', zh: '趋势角度' }, requiredPoints: 2 },
  hline: { id: 'hline', tvSupportedId: 'horizontal_line', tvClassName: 'LineToolHorzLine', group: 'lines', section: 'lines', label: { en: 'Horizontal Line', zh: '水平线' }, requiredPoints: 1 },
  horizontal_ray: { id: 'horizontal_ray', tvSupportedId: 'horizontal_ray', tvClassName: 'LineToolHorzRay', group: 'lines', section: 'lines', label: { en: 'Horizontal Ray', zh: '水平射线' }, requiredPoints: 1 },
  vline: { id: 'vline', tvSupportedId: 'vertical_line', tvClassName: 'LineToolVertLine', group: 'lines', section: 'lines', label: { en: 'Vertical Line', zh: '垂直线' }, requiredPoints: 1 },
  cross_line: { id: 'cross_line', tvSupportedId: 'cross_line', tvClassName: 'LineToolCrossLine', group: 'lines', section: 'lines', label: { en: 'Cross Line', zh: '十字交线' }, requiredPoints: 1 },

  // D03 Channels, Pitchforks & Regression
  parallel_channel: { id: 'parallel_channel', tvSupportedId: 'parallel_channel', tvClassName: 'LineToolParallelChannel', group: 'channels', section: 'channels', label: { en: 'Parallel Channel', zh: '平行通道' }, requiredPoints: 3 },
  regression_trend: { id: 'regression_trend', tvSupportedId: 'regression_trend', tvClassName: 'LineToolRegressionTrend', group: 'channels', section: 'channels', label: { en: 'Regression Trend', zh: '回归趋势' }, requiredPoints: 2 },
  flat_bottom: { id: 'flat_bottom', tvSupportedId: 'flat_bottom', tvClassName: 'LineToolFlatBottom', group: 'channels', section: 'channels', label: { en: 'Flat Top/Bottom', zh: '平顶/平底' }, requiredPoints: 3 },
  disjoint_angle: { id: 'disjoint_angle', tvSupportedId: 'disjoint_angle', tvClassName: 'LineToolDisjointAngle', group: 'channels', section: 'channels', label: { en: 'Disjoint Channel', zh: '不相交通道' }, requiredPoints: 3 },
  pitchfork: { id: 'pitchfork', tvSupportedId: 'pitchfork', tvClassName: 'LineToolPitchfork', group: 'channels', section: 'pitchforks', label: { en: 'Pitchfork', zh: '干草叉' }, requiredPoints: 3 },
  schiff_pitchfork_modified: { id: 'schiff_pitchfork_modified', tvSupportedId: 'schiff_pitchfork_modified', tvClassName: 'LineToolSchiffPitchfork2', group: 'channels', section: 'pitchforks', label: { en: 'Modified Schiff Pitchfork', zh: '修正希夫干草叉' }, requiredPoints: 3 },
  schiff_pitchfork: { id: 'schiff_pitchfork', tvSupportedId: 'schiff_pitchfork', tvClassName: 'LineToolSchiffPitchfork', group: 'channels', section: 'pitchforks', label: { en: 'Schiff Pitchfork', zh: '希夫干草叉' }, requiredPoints: 3 },
  inside_pitchfork: { id: 'inside_pitchfork', tvSupportedId: 'inside_pitchfork', tvClassName: 'LineToolInsidePitchfork', group: 'channels', section: 'pitchforks', label: { en: 'Inside Pitchfork', zh: '内部干草叉' }, requiredPoints: 3 },
  pitchfan: { id: 'pitchfan', tvSupportedId: 'pitchfan', tvClassName: 'LineToolPitchfan', group: 'channels', section: 'pitchforks', label: { en: 'Pitchfan', zh: '干草扇' }, requiredPoints: 3 },

  // D04/D05 Fibonacci & Gann
  fib: { id: 'fib', tvSupportedId: 'fib_retracement', tvClassName: 'LineToolFibRetracement', group: 'fib_gann', section: 'fibonacci', label: { en: 'Fib Retracement', zh: '斐波那契回撤' }, requiredPoints: 2 },
  fib_trend_ext: { id: 'fib_trend_ext', tvSupportedId: 'fib_trend_ext', tvClassName: 'LineToolTrendBasedFibExtension', group: 'fib_gann', section: 'fibonacci', label: { en: 'Trend-Based Fib Extension', zh: '基于趋势的斐波那契扩展' }, requiredPoints: 3 },
  fib_channel: { id: 'fib_channel', tvSupportedId: 'fib_channel', tvClassName: 'LineToolFibChannel', group: 'fib_gann', section: 'fibonacci', label: { en: 'Fib Channel', zh: '斐波那契通道' }, requiredPoints: 3 },
  fib_timezone: { id: 'fib_timezone', tvSupportedId: 'fib_timezone', tvClassName: 'LineToolFibTimeZone', group: 'fib_gann', section: 'fibonacci', label: { en: 'Fib Time Zone', zh: '斐波那契时间区间' }, requiredPoints: 2 },
  fib_speed_resist_fan: { id: 'fib_speed_resist_fan', tvSupportedId: 'fib_speed_resist_fan', tvClassName: 'LineToolFibSpeedResistanceFan', group: 'fib_gann', section: 'fibonacci', label: { en: 'Fib Speed Resistance Fan', zh: '斐波那契速度阻力扇' }, requiredPoints: 2 },
  fib_trend_time: { id: 'fib_trend_time', tvSupportedId: 'fib_trend_time', tvClassName: 'LineToolTrendBasedFibTime', group: 'fib_gann', section: 'fibonacci', label: { en: 'Trend-Based Fib Time', zh: '基于趋势的斐波那契时间' }, requiredPoints: 3 },
  fib_circles: { id: 'fib_circles', tvSupportedId: 'fib_circles', tvClassName: 'LineToolFibCircles', group: 'fib_gann', section: 'fibonacci', label: { en: 'Fib Circles', zh: '斐波那契圆' }, requiredPoints: 2 },
  fib_spiral: { id: 'fib_spiral', tvSupportedId: 'fib_spiral', tvClassName: 'LineToolFibSpiral', group: 'fib_gann', section: 'fibonacci', label: { en: 'Fib Spiral', zh: '斐波那契螺旋' }, requiredPoints: 2 },
  fib_speed_resist_arcs: { id: 'fib_speed_resist_arcs', tvSupportedId: 'fib_speed_resist_arcs', tvClassName: 'LineToolFibSpeedResistanceArcs', group: 'fib_gann', section: 'fibonacci', label: { en: 'Fib Speed Resistance Arcs', zh: '斐波那契速度阻力弧' }, requiredPoints: 2 },
  fib_wedge: { id: 'fib_wedge', tvSupportedId: 'fib_wedge', tvClassName: 'LineToolFibWedge', group: 'fib_gann', section: 'fibonacci', label: { en: 'Fib Wedge', zh: '斐波那契楔形' }, requiredPoints: 3 },
  gannbox: { id: 'gannbox', tvSupportedId: 'gannbox', tvClassName: 'LineToolGannSquare', group: 'fib_gann', section: 'gann', label: { en: 'Gann Box', zh: '江恩箱' }, requiredPoints: 2 },
  gannbox_fixed: { id: 'gannbox_fixed', tvSupportedId: 'gannbox_fixed', tvClassName: 'LineToolGannFixed', group: 'fib_gann', section: 'gann', label: { en: 'Gann Square Fixed', zh: '固定江恩方格' }, requiredPoints: 2 },
  gannbox_square: { id: 'gannbox_square', tvSupportedId: 'gannbox_square', tvClassName: 'LineToolGannComplex', group: 'fib_gann', section: 'gann', label: { en: 'Gann Square', zh: '江恩方格' }, requiredPoints: 2 },
  gannbox_fan: { id: 'gannbox_fan', tvSupportedId: 'gannbox_fan', tvClassName: 'LineToolGannFan', group: 'fib_gann', section: 'gann', label: { en: 'Gann Fan', zh: '江恩扇形' }, requiredPoints: 2 },

  // D06 Shapes, Brush & Arrows
  brush: { id: 'brush', tvSupportedId: 'brush', tvClassName: 'LineToolBrush', group: 'shapes', section: 'brushes', label: { en: 'Brush', zh: '画笔' }, requiredPoints: 2, isFreehand: true, isMultiPoint: true },
  highlighter: { id: 'highlighter', tvSupportedId: 'highlighter', tvClassName: 'LineToolHighlighter', group: 'shapes', section: 'brushes', label: { en: 'Highlighter', zh: '荧光笔' }, requiredPoints: 2, isFreehand: true, isMultiPoint: true },
  arrow: { id: 'arrow', tvSupportedId: 'arrow', tvClassName: 'LineToolArrow', group: 'shapes', section: 'arrows', label: { en: 'Arrow', zh: '箭头' }, requiredPoints: 2 },
  arrow_marker: { id: 'arrow_marker', tvSupportedId: 'arrow_marker', tvClassName: 'LineToolArrowMarker', group: 'shapes', section: 'arrows', label: { en: 'Arrow Marker', zh: '箭头标记' }, requiredPoints: 2 },
  arrow_up: { id: 'arrow_up', tvSupportedId: 'arrow_up', tvClassName: 'LineToolArrowMarkUp', group: 'shapes', section: 'arrows', label: { en: 'Arrow Mark Up', zh: '向上箭头' }, requiredPoints: 1 },
  arrow_down: { id: 'arrow_down', tvSupportedId: 'arrow_down', tvClassName: 'LineToolArrowMarkDown', group: 'shapes', section: 'arrows', label: { en: 'Arrow Mark Down', zh: '向下箭头' }, requiredPoints: 1 },
  arrow_left: { id: 'arrow_left', tvSupportedId: 'arrow_left', tvClassName: 'LineToolArrowMarkLeft', group: 'shapes', section: 'arrows', label: { en: 'Arrow Mark Left', zh: '向左箭头' }, requiredPoints: 1 },
  arrow_right: { id: 'arrow_right', tvSupportedId: 'arrow_right', tvClassName: 'LineToolArrowMarkRight', group: 'shapes', section: 'arrows', label: { en: 'Arrow Mark Right', zh: '向右箭头' }, requiredPoints: 1 },
  rect: { id: 'rect', tvSupportedId: 'rectangle', tvClassName: 'LineToolRectangle', group: 'shapes', section: 'shapes', label: { en: 'Rectangle', zh: '矩形' }, requiredPoints: 2 },
  rotated_rectangle: { id: 'rotated_rectangle', tvSupportedId: 'rotated_rectangle', tvClassName: 'LineToolRotatedRectangle', group: 'shapes', section: 'shapes', label: { en: 'Rotated Rectangle', zh: '旋转矩形' }, requiredPoints: 3 },
  path: { id: 'path', tvSupportedId: 'path', tvClassName: 'LineToolPath', group: 'shapes', section: 'shapes', label: { en: 'Path', zh: '路径' }, requiredPoints: 2, isMultiPoint: true },
  circle: { id: 'circle', tvSupportedId: 'circle', tvClassName: 'LineToolCircle', group: 'shapes', section: 'shapes', label: { en: 'Circle', zh: '圆形' }, requiredPoints: 2 },
  ellipse: { id: 'ellipse', tvSupportedId: 'ellipse', tvClassName: 'LineToolEllipse', group: 'shapes', section: 'shapes', label: { en: 'Ellipse', zh: '椭圆' }, requiredPoints: 2 },
  polyline: { id: 'polyline', tvSupportedId: 'polyline', tvClassName: 'LineToolPolyline', group: 'shapes', section: 'shapes', label: { en: 'Polyline', zh: '折线' }, requiredPoints: 2, isMultiPoint: true },
  triangle: { id: 'triangle', tvSupportedId: 'triangle', tvClassName: 'LineToolTriangle', group: 'shapes', section: 'shapes', label: { en: 'Triangle', zh: '三角形' }, requiredPoints: 3 },
  arc: { id: 'arc', tvSupportedId: 'arc', tvClassName: 'LineToolArc', group: 'shapes', section: 'shapes', label: { en: 'Arc', zh: '弧线' }, requiredPoints: 3 },
  curve: { id: 'curve', tvSupportedId: 'curve', tvClassName: 'LineToolBezierQuadro', group: 'shapes', section: 'shapes', label: { en: 'Curve', zh: '曲线' }, requiredPoints: 2 },
  double_curve: { id: 'double_curve', tvSupportedId: 'double_curve', tvClassName: 'LineToolBezierCubic', group: 'shapes', section: 'shapes', label: { en: 'Double Curve', zh: '双曲线' }, requiredPoints: 2 },

  // D07 Text, Notes & Callouts
  text: { id: 'text', tvSupportedId: 'text', tvClassName: 'LineToolText', group: 'annotations', section: 'annotations', label: { en: 'Text', zh: '文字' }, requiredPoints: 1 },
  anchored_text: { id: 'anchored_text', tvSupportedId: 'anchored_text', tvClassName: 'LineToolTextAbsolute', group: 'annotations', section: 'annotations', label: { en: 'Anchored Text', zh: '锚定文字' }, requiredPoints: 1 },
  text_note: { id: 'text_note', tvSupportedId: 'text_note', tvClassName: 'LineToolTextNote', group: 'annotations', section: 'annotations', label: { en: 'Text Note', zh: '文字便笺' }, requiredPoints: 1 },
  note: { id: 'note', tvSupportedId: 'note', tvClassName: 'LineToolNote', group: 'annotations', section: 'annotations', label: { en: 'Note', zh: '便笺' }, requiredPoints: 1 },
  anchored_note: { id: 'anchored_note', tvSupportedId: 'anchored_note', tvClassName: 'LineToolNoteAbsolute', group: 'annotations', section: 'annotations', label: { en: 'Anchored Note', zh: '锚定便笺' }, requiredPoints: 1 },
  price_note: { id: 'price_note', tvSupportedId: 'price_note', tvClassName: 'LineToolPriceNote', group: 'annotations', section: 'annotations', label: { en: 'Price Note', zh: '价格便笺' }, requiredPoints: 2 },
  callout: { id: 'callout', tvSupportedId: 'callout', tvClassName: 'LineToolCallout', group: 'annotations', section: 'annotations', label: { en: 'Callout', zh: '标注' }, requiredPoints: 2 },
  comment: { id: 'comment', tvSupportedId: 'comment', tvClassName: 'LineToolComment', group: 'annotations', section: 'annotations', label: { en: 'Comment', zh: '评论' }, requiredPoints: 1 },
  balloon: { id: 'balloon', tvSupportedId: 'balloon', tvClassName: 'LineToolBalloon', group: 'annotations', section: 'annotations', label: { en: 'Speech Balloon', zh: '气泡框' }, requiredPoints: 1 },
  price_label: { id: 'price_label', tvSupportedId: 'price_label', tvClassName: 'LineToolPriceLabel', group: 'annotations', section: 'annotations', label: { en: 'Price Label', zh: '价格标签' }, requiredPoints: 1 },
  signpost: { id: 'signpost', tvSupportedId: 'signpost', tvClassName: 'LineToolSignpost', group: 'annotations', section: 'annotations', label: { en: 'Signpost', zh: '路标' }, requiredPoints: 1 },
  flag: { id: 'flag', tvSupportedId: 'flag', tvClassName: 'LineToolFlagMark', group: 'annotations', section: 'annotations', label: { en: 'Flag Mark', zh: '旗标' }, requiredPoints: 1 },
  icon: { id: 'icon', tvSupportedId: 'icon', tvClassName: 'LineToolIcon', group: 'annotations', section: 'media', label: { en: 'Icon', zh: '图标' }, requiredPoints: 1 },
  emoji: { id: 'emoji', tvSupportedId: 'emoji', tvClassName: 'LineToolEmoji', group: 'annotations', section: 'media', label: { en: 'Emoji', zh: '表情符号' }, requiredPoints: 1 },
  sticker: { id: 'sticker', tvSupportedId: 'sticker', tvClassName: 'LineToolSticker', group: 'annotations', section: 'media', label: { en: 'Sticker', zh: '贴纸' }, requiredPoints: 1 },
  image: { id: 'image', tvSupportedId: 'image', tvClassName: 'LineToolImage', group: 'annotations', section: 'media', label: { en: 'Image', zh: '图片' }, requiredPoints: 1 },
  table: { id: 'table', tvSupportedId: 'table', tvClassName: 'LineToolTable', group: 'annotations', section: 'media', label: { en: 'Table', zh: '表格' }, requiredPoints: 1 },

  // D08 Patterns, Elliott Waves & Cycles
  xabcd_pattern: { id: 'xabcd_pattern', tvSupportedId: 'xabcd_pattern', tvClassName: 'LineTool5PointsPattern', group: 'patterns', section: 'patterns', label: { en: 'XABCD Pattern', zh: 'XABCD 形态' }, requiredPoints: 5 },
  cypher_pattern: { id: 'cypher_pattern', tvSupportedId: 'cypher_pattern', tvClassName: 'LineToolCypherPattern', group: 'patterns', section: 'patterns', label: { en: 'Cypher Pattern', zh: '赛福形态' }, requiredPoints: 5 },
  head_and_shoulders: { id: 'head_and_shoulders', tvSupportedId: 'head_and_shoulders', tvClassName: 'LineToolHeadAndShoulders', group: 'patterns', section: 'patterns', label: { en: 'Head and Shoulders', zh: '头肩形态' }, requiredPoints: 7 },
  abcd_pattern: { id: 'abcd_pattern', tvSupportedId: 'abcd_pattern', tvClassName: 'LineToolABCD', group: 'patterns', section: 'patterns', label: { en: 'ABCD Pattern', zh: 'ABCD 形态' }, requiredPoints: 4 },
  triangle_pattern: { id: 'triangle_pattern', tvSupportedId: 'triangle_pattern', tvClassName: 'LineToolTrianglePattern', group: 'patterns', section: 'patterns', label: { en: 'Triangle Pattern', zh: '三角形态' }, requiredPoints: 4 },
  '3divers_pattern': { id: '3divers_pattern', tvSupportedId: '3divers_pattern', tvClassName: 'LineToolThreeDrivers', group: 'patterns', section: 'patterns', label: { en: 'Three Drives Pattern', zh: '三驱动形态' }, requiredPoints: 7 },
  elliott_impulse_wave: { id: 'elliott_impulse_wave', tvSupportedId: 'elliott_impulse_wave', tvClassName: 'LineToolElliottImpulse', group: 'patterns', section: 'elliott', label: { en: 'Elliott Impulse Wave (12345)', zh: '艾略特推动浪 (12345)' }, requiredPoints: 6 },
  elliott_correction: { id: 'elliott_correction', tvSupportedId: 'elliott_correction', tvClassName: 'LineToolElliottCorrection', group: 'patterns', section: 'elliott', label: { en: 'Elliott Correction Wave (ABC)', zh: '艾略特调整浪 (ABC)' }, requiredPoints: 4 },
  elliott_triangle_wave: { id: 'elliott_triangle_wave', tvSupportedId: 'elliott_triangle_wave', tvClassName: 'LineToolElliottTriangle', group: 'patterns', section: 'elliott', label: { en: 'Elliott Triangle Wave (ABCDE)', zh: '艾略特三角浪 (ABCDE)' }, requiredPoints: 6 },
  elliott_double_combo: { id: 'elliott_double_combo', tvSupportedId: 'elliott_double_combo', tvClassName: 'LineToolElliottDoubleCombo', group: 'patterns', section: 'elliott', label: { en: 'Elliott Double Combo (WXY)', zh: '艾略特双重组合浪 (WXY)' }, requiredPoints: 4 },
  elliott_triple_combo: { id: 'elliott_triple_combo', tvSupportedId: 'elliott_triple_combo', tvClassName: 'LineToolElliottTripleCombo', group: 'patterns', section: 'elliott', label: { en: 'Elliott Triple Combo (WXYXZ)', zh: '艾略特三重组合浪 (WXYXZ)' }, requiredPoints: 6 },
  cyclic_lines: { id: 'cyclic_lines', tvSupportedId: 'cyclic_lines', tvClassName: 'LineToolCircleLines', group: 'patterns', section: 'cycles', label: { en: 'Cyclic Lines', zh: '周期线' }, requiredPoints: 2 },
  time_cycles: { id: 'time_cycles', tvSupportedId: 'time_cycles', tvClassName: 'LineToolTimeCycles', group: 'patterns', section: 'cycles', label: { en: 'Time Cycles', zh: '时间周期' }, requiredPoints: 2 },
  sine_line: { id: 'sine_line', tvSupportedId: 'sine_line', tvClassName: 'LineToolSineLine', group: 'patterns', section: 'cycles', label: { en: 'Sine Line', zh: '正弦线' }, requiredPoints: 2 },

  // D09/D10 Positions, Forecast, Ranges, AVWAP & FRVP
  long_position: { id: 'long_position', tvSupportedId: 'long_position', tvClassName: 'LineToolRiskRewardLong', group: 'positions', section: 'projection', label: { en: 'Long Position', zh: '多头仓位' }, requiredPoints: 2 },
  short_position: { id: 'short_position', tvSupportedId: 'short_position', tvClassName: 'LineToolRiskRewardShort', group: 'positions', section: 'projection', label: { en: 'Short Position', zh: '空头仓位' }, requiredPoints: 2 },
  forecast: { id: 'forecast', tvSupportedId: 'forecast', tvClassName: 'LineToolPrediction', group: 'positions', section: 'projection', label: { en: 'Forecast', zh: '预测' }, requiredPoints: 2 },
  bars_pattern: { id: 'bars_pattern', tvSupportedId: 'bars_pattern', tvClassName: 'LineToolBarsPattern', group: 'positions', section: 'projection', label: { en: 'Bars Pattern', zh: 'K线形态' }, requiredPoints: 2 },
  ghost_feed: { id: 'ghost_feed', tvSupportedId: 'ghost_feed', tvClassName: 'LineToolGhostFeed', group: 'positions', section: 'projection', label: { en: 'Ghost Feed', zh: '幽灵K线' }, requiredPoints: 2 },
  projection: { id: 'projection', tvSupportedId: 'projection', tvClassName: 'LineToolProjection', group: 'positions', section: 'projection', label: { en: 'Projection', zh: '投影' }, requiredPoints: 3 },
  anchored_vwap: { id: 'anchored_vwap', tvSupportedId: 'anchored_vwap', tvClassName: 'LineToolAnchoredVWAP', group: 'positions', section: 'volume', label: { en: 'Anchored VWAP', zh: '锚定 VWAP' }, requiredPoints: 1 },
  fixed_range_volume_profile: { id: 'fixed_range_volume_profile', tvSupportedId: 'fixed_range_volume_profile', tvClassName: 'LineToolFixedRangeVolumeProfile', group: 'positions', section: 'volume', label: { en: 'Fixed Range Volume Profile', zh: '固定范围成交量分布' }, requiredPoints: 2 },
  price_range: { id: 'price_range', tvSupportedId: 'price_range', tvClassName: 'LineToolPriceRange', group: 'positions', section: 'ranges', label: { en: 'Price Range', zh: '价格区间' }, requiredPoints: 2 },
  date_range: { id: 'date_range', tvSupportedId: 'date_range', tvClassName: 'LineToolDateRange', group: 'positions', section: 'ranges', label: { en: 'Date Range', zh: '日期区间' }, requiredPoints: 2 },
  date_price_range: { id: 'date_price_range', tvSupportedId: 'date_and_price_range', tvClassName: 'LineToolDateAndPriceRange', group: 'positions', section: 'ranges', label: { en: 'Date and Price Range', zh: '日期和价格区间' }, requiredPoints: 2 },

  // Standalone Measure
  measure: { id: 'measure', tvSupportedId: 'measure', tvClassName: 'measure', group: 'measure', section: 'measure', label: { en: 'Measure', zh: '测量' }, requiredPoints: 2 },
};

export const ALL_DRAWING_TOOL_IDS: readonly DrawingTool[] = Object.keys(
  DRAWING_TOOL_REGISTRY,
) as DrawingTool[];

/** TradingView v29.4.0 left toolbar group layout & exact section order. */
export const DRAWING_TOOLBAR_GROUPS: readonly ToolbarGroupDef[] = [
  {
    id: 'cursors',
    title: { en: 'Cursors & Eraser', zh: '光标与橡皮擦' },
    defaultTool: 'cursor',
    sections: [
      { title: { en: 'Cursors', zh: '光标' }, tools: ['cursor', 'dot', 'arrow_cursor', 'eraser', 'zoom'] },
    ],
  },
  {
    id: 'lines',
    title: { en: 'Trend Line Tools', zh: '趋势线工具' },
    defaultTool: 'trendline',
    sections: [
      {
        title: { en: 'Lines', zh: '线条' },
        tools: ['trendline', 'ray', 'info_line', 'extended', 'trend_angle', 'hline', 'horizontal_ray', 'vline', 'cross_line'],
      },
    ],
  },
  {
    id: 'channels',
    title: { en: 'Channels & Pitchforks', zh: '通道与干草叉' },
    defaultTool: 'parallel_channel',
    sections: [
      {
        title: { en: 'Channels', zh: '通道' },
        tools: ['parallel_channel', 'regression_trend', 'flat_bottom', 'disjoint_angle'],
      },
      {
        title: { en: 'Pitchforks', zh: '干草叉' },
        tools: ['pitchfork', 'schiff_pitchfork_modified', 'schiff_pitchfork', 'inside_pitchfork', 'pitchfan'],
      },
    ],
  },
  {
    id: 'fib_gann',
    title: { en: 'Gann and Fibonacci Tools', zh: '江恩与斐波那契工具' },
    defaultTool: 'fib',
    sections: [
      {
        title: { en: 'Fibonacci', zh: '斐波那契' },
        tools: [
          'fib', 'fib_trend_ext', 'fib_channel', 'fib_timezone', 'fib_speed_resist_fan',
          'fib_trend_time', 'fib_circles', 'fib_spiral', 'fib_speed_resist_arcs', 'fib_wedge',
        ],
      },
      {
        title: { en: 'Gann', zh: '江恩' },
        tools: ['gannbox', 'gannbox_fixed', 'gannbox_square', 'gannbox_fan'],
      },
    ],
  },
  {
    id: 'shapes',
    title: { en: 'Geometric Shapes & Brushes', zh: '几何图形与画笔' },
    defaultTool: 'rect',
    sections: [
      { title: { en: 'Brushes', zh: '画笔' }, tools: ['brush', 'highlighter'] },
      { title: { en: 'Arrows', zh: '箭头' }, tools: ['arrow', 'arrow_marker', 'arrow_up', 'arrow_down', 'arrow_left', 'arrow_right'] },
      {
        title: { en: 'Shapes', zh: '图形' },
        tools: ['rect', 'rotated_rectangle', 'path', 'circle', 'ellipse', 'polyline', 'triangle', 'arc', 'curve', 'double_curve'],
      },
    ],
  },
  {
    id: 'annotations',
    title: { en: 'Annotation Tools', zh: '标注与文字工具' },
    defaultTool: 'text',
    sections: [
      {
        title: { en: 'Text & Notes', zh: '文字与便笺' },
        tools: ['text', 'anchored_text', 'text_note', 'note', 'anchored_note', 'price_note', 'callout', 'comment', 'balloon', 'price_label', 'signpost', 'flag'],
      },
      {
        title: { en: 'Media & Table', zh: '图标、图片与表格' },
        tools: ['icon', 'emoji', 'sticker', 'image', 'table'],
      },
    ],
  },
  {
    id: 'patterns',
    title: { en: 'Patterns, Waves & Cycles', zh: '形态、波浪与周期' },
    defaultTool: 'xabcd_pattern',
    sections: [
      {
        title: { en: 'Patterns', zh: '形态' },
        tools: ['xabcd_pattern', 'cypher_pattern', 'head_and_shoulders', 'abcd_pattern', 'triangle_pattern', '3divers_pattern'],
      },
      {
        title: { en: 'Elliott Waves', zh: '艾略特波浪' },
        tools: ['elliott_impulse_wave', 'elliott_correction', 'elliott_triangle_wave', 'elliott_double_combo', 'elliott_triple_combo'],
      },
      { title: { en: 'Cycles', zh: '周期' }, tools: ['cyclic_lines', 'time_cycles', 'sine_line'] },
    ],
  },
  {
    id: 'positions',
    title: { en: 'Forecasting, Volume & Ranges', zh: '预测、成交量与区间' },
    defaultTool: 'long_position',
    sections: [
      {
        title: { en: 'Projection', zh: '仓位与预测' },
        tools: ['long_position', 'short_position', 'forecast', 'bars_pattern', 'ghost_feed', 'projection'],
      },
      {
        title: { en: 'Volume-Based', zh: '成交量工具' },
        tools: ['anchored_vwap', 'fixed_range_volume_profile'],
      },
      {
        title: { en: 'Measurer', zh: '区间测量' },
        tools: ['price_range', 'date_range', 'date_price_range'],
      },
    ],
  },
];

// ---------------------------------------------------------------------------
// Complete 97 TV `SupportedLineTools` & `LineTool*` ID Mapping
// ---------------------------------------------------------------------------

/** All 97 TradingView v29.4.0 `SupportedLineTools` mapped to internal `DrawingTool` IDs. */
export const TV_SUPPORTED_LINE_TOOLS_TO_INTERNAL: Readonly<Record<string, DrawingTool>> = {
  // Aliases & legacy short IDs
  trend_line: 'trendline',
  horizontal_line: 'hline',
  vertical_line: 'vline',
  rectangle: 'rect',
  fib_retracement: 'fib',
  date_and_price_range: 'date_price_range',
  arrow_cursor: 'cursor',
  zoom: 'cursor',
  icon: 'signpost',
  emoji: 'signpost',
  sticker: 'signpost',
  table: 'text_note',
  // Direct 1:1 mappings from registry
  ...Object.fromEntries(
    ALL_DRAWING_TOOL_IDS.map((id) => [DRAWING_TOOL_REGISTRY[id].tvSupportedId, id]),
  ),
};

/** All TradingView `LineTool*` class identifiers mapped to internal `DrawingTool` IDs. */
export const TV_LINE_TOOL_CLASS_TO_INTERNAL: Readonly<Record<string, DrawingTool>> = {
  LineToolIcon: 'signpost',
  LineToolEmoji: 'signpost',
  LineToolSticker: 'signpost',
  LineToolTable: 'text_note',
  LineToolImage: 'note',
  ...Object.fromEntries(
    ALL_DRAWING_TOOL_IDS.map((id) => [DRAWING_TOOL_REGISTRY[id].tvClassName, id]),
  ),
};

/** Resolve any internal short ID, TV `SupportedLineTools` string, or `LineTool*` class name. */
export function resolveDrawingToolId(id: string): DrawingTool | null {
  if (id in DRAWING_TOOL_REGISTRY) return id as DrawingTool;
  if (id in TV_SUPPORTED_LINE_TOOLS_TO_INTERNAL) return TV_SUPPORTED_LINE_TOOLS_TO_INTERNAL[id];
  if (id in TV_LINE_TOOL_CLASS_TO_INTERNAL) return TV_LINE_TOOL_CLASS_TO_INTERNAL[id];
  return null;
}

export function getDrawingToolMeta(tool: DrawingTool): DrawingToolMeta {
  return DRAWING_TOOL_REGISTRY[tool];
}

export function getToolRequiredPoints(tool: Exclude<DrawingTool, 'cursor' | 'eraser'>): number {
  return DRAWING_TOOL_REGISTRY[tool]?.requiredPoints ?? 2;
}

export function isChannelDrawingTool(id: string): id is ChannelToolId {
  return (CHANNEL_TOOL_IDS as readonly string[]).includes(id);
}

export function isFibGannDrawingTool(id: string): id is FibGannToolId {
  return (FIB_GANN_TOOL_IDS as readonly string[]).includes(id);
}

export interface RegisteredHitTestOptions {
  viewport?: ViewportRect;
  bars?: readonly Bar[];
  regressionBars?: readonly RegressionBar[];
  markerScale?: number;
}

/**
 * Unified hit-test dispatcher for all D03–D10 drawing tools.
 * Returns a `DrawingHit` when hit, or `null` when missed or not handled by a D03–D10 module.
 */
export function hitTestRegisteredDrawing(
  drawing: EditableDrawing,
  point: ScreenPoint,
  projection: DrawingProjection,
  tolerance: number,
  options?: RegisteredHitTestOptions,
): DrawingHit | null {
  const type = drawing.type;

  if (type === 'arrow_marker') {
    const hit = hitTestArrowMarker(point, drawing.points, projection, tolerance, options?.markerScale ?? 1);
    return hit ? { id: drawing.id, part: 'body' } : null;
  }

  // D03 Channels / Pitchforks / Regression
  const channelTool = getChannelDrawingTool(type);
  if (channelTool) {
    const proj = options?.viewport ? { ...projection, viewport: options.viewport } : projection;
    const regBars = options?.regressionBars ?? (options?.bars as readonly RegressionBar[] | undefined);
    const hit = channelTool.hitTest(point.x, point.y, drawing.points, proj, tolerance, regBars);
    return hit ? { id: drawing.id, part: 'body' } : null;
  }

  // D04/D05 Remaining Fib & Gann
  const fibGannTool = getFibGannDrawingTool(type);
  if (fibGannTool) {
    const proj = options?.viewport ? { ...projection, viewport: options.viewport } : projection;
    const hit = fibGannTool.hitTest(point.x, point.y, drawing.points, proj, tolerance);
    return hit ? { id: drawing.id, part: 'body' } : null;
  }

  // D06/D07 Shapes, Paths & Annotations
  if (isShapeNoteTool(type)) {
    const vp: ShapeNoteViewport | undefined = options?.viewport
      ? {
          x: options.viewport.left,
          y: options.viewport.top,
          width: options.viewport.right - options.viewport.left,
          height: options.viewport.bottom - options.viewport.top,
          dpr: options.markerScale ?? 1,
        }
      : undefined;
    return hitTestShapeNoteDrawing(
      drawing as unknown as ShapeNoteDrawing,
      point,
      projection,
      tolerance,
      vp,
      options?.markerScale ?? 1,
    );
  }

  // D08/D09/D10 Patterns, Waves, Cycles, Risk/Reward, AVWAP & FRVP
  if (isPatternTradeTool(type)) {
    const vp: ShapeNoteViewport | undefined = options?.viewport
      ? {
          x: options.viewport.left,
          y: options.viewport.top,
          width: options.viewport.right - options.viewport.left,
          height: options.viewport.bottom - options.viewport.top,
          dpr: options.markerScale ?? 1,
        }
      : undefined;
    return hitTestPatternTradeDrawing(
      drawing as unknown as PatternTradeDrawing,
      point,
      projection,
      tolerance,
      vp,
      options?.bars,
      options?.markerScale ?? 1,
    );
  }

  return null;
}

export {
  CHANNEL_DRAWING_TOOLS,
  CHANNEL_TOOL_IDS,
  FIB_GANN_DRAWING_TOOLS,
  FIB_GANN_TOOL_IDS,
  SHAPE_NOTE_TOOL_IDS,
  SHAPE_NOTE_TOOL_REGISTRY,
  PATTERN_TRADE_TOOL_IDS,
  PATTERN_TRADE_TOOL_REGISTRY,
};
export type { ChannelToolId, FibGannToolId, ShapeNoteToolId, PatternTradeToolId, DrawingPoint };
