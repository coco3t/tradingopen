/**
 * DrawingToolbar Component
 * TradingView-style grouped vertical left drawing toolbar with compact flyout submenus.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Eraser,
  TrendingUp,
  Minus,
  SeparatorVertical,
  MoveUpRight,
  ArrowRight,
  MoveHorizontal,
  Circle,
  Square,
  SlidersHorizontal,
  Ruler,
  Magnet,
  Undo2,
  Redo2,
  Trash2,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  Flag,
  Triangle,
  CircleDashed,
  Equal,
  Info,
  DraftingCompass,
  StickyNote,
  Tag,
  Layers,
  PenTool,
  Type,
  Activity,
  BarChart2,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Pin,
  ChevronRight,
} from 'lucide-react';
import { useTranslation } from '../services/i18n';
import {
  DRAWING_TOOLBAR_GROUPS,
  DRAWING_TOOL_REGISTRY,
  type DrawingToolGroupId,
} from './drawing-registry';

export type DrawingTool =
  | 'cursor'
  | 'eraser'
  | 'trendline'
  | 'hline'
  | 'horizontal_ray'
  | 'extended'
  | 'arrow'
  | 'arrow_marker'
  | 'circle'
  | 'vline'
  | 'ray'
  | 'rect'
  | 'fib'
  | 'measure'
  | 'date_range'
  | 'price_range'
  | 'date_price_range'
  | 'cross_line'
  | 'arrow_up'
  | 'arrow_down'
  | 'arrow_left'
  | 'arrow_right'
  | 'flag'
  | 'dot'
  | 'ellipse'
  | 'triangle'
  | 'parallel_channel'
  | 'rotated_rectangle'
  | 'info_line'
  | 'trend_angle'
  | 'fib_trend_ext'
  | 'fib_timezone'
  | 'fib_circles'
  | 'fib_speed_resist_fan'
  | 'gannbox_fan'
  | 'text_note'
  | 'price_label'
  | 'abcd_pattern'
  // D03 Channels, Pitchforks, Pitchfan & Regression
  | 'disjoint_angle'
  | 'flat_bottom'
  | 'pitchfork'
  | 'schiff_pitchfork'
  | 'schiff_pitchfork_modified'
  | 'inside_pitchfork'
  | 'pitchfan'
  | 'regression_trend'
  // D04/D05 Remaining Fib & Gann
  | 'fib_trend_time'
  | 'fib_spiral'
  | 'fib_speed_resist_arcs'
  | 'fib_channel'
  | 'fib_wedge'
  | 'gannbox'
  | 'gannbox_square'
  | 'gannbox_fixed'
  // D06/D07 Shapes, Paths & Annotations
  | 'arc'
  | 'curve'
  | 'double_curve'
  | 'polyline'
  | 'path'
  | 'brush'
  | 'highlighter'
  | 'text'
  | 'anchored_text'
  | 'note'
  | 'anchored_note'
  | 'callout'
  | 'comment'
  | 'balloon'
  | 'price_note'
  | 'signpost'
  // D08/D09/D10 Patterns, Waves, Cycles, Risk/Reward, AVWAP & FRVP
  | 'xabcd_pattern'
  | 'cypher_pattern'
  | 'head_and_shoulders'
  | 'triangle_pattern'
  | '3divers_pattern'
  | 'elliott_impulse_wave'
  | 'elliott_correction'
  | 'elliott_triangle_wave'
  | 'elliott_double_combo'
  | 'elliott_triple_combo'
  | 'cyclic_lines'
  | 'time_cycles'
  | 'sine_line'
  | 'long_position'
  | 'short_position'
  | 'forecast'
  | 'bars_pattern'
  | 'ghost_feed'
  | 'projection'
  | 'anchored_vwap'
  | 'fixed_range_volume_profile'
  // Remaining TV v29.4.0 SupportedLineTools + Image
  | 'arrow_cursor'
  | 'zoom'
  | 'icon'
  | 'emoji'
  | 'sticker'
  | 'image'
  | 'table';

export interface DrawingPoint {
  timeSec: number;
  price: number;
}

export interface ChartDrawing {
  id: string;
  type: Exclude<DrawingTool, 'cursor' | 'eraser'>;
  points: DrawingPoint[];
  color: string;
  lineWidth?: number;
  lineStyle?: 'solid' | 'dashed' | 'dotted';
  text?: string;
  /** Text annotation styling. `color` remains the drawing/marker color. */
  textColor?: string;
  backgroundColor?: string;
  /** Fill opacity (0..1) for filled shapes such as rect / rotated_rectangle. */
  backgroundOpacity?: number;
  fontSize?: number;
  locked?: boolean;
  hidden?: boolean;
  /** Explicitly records this fan's orientation; new fans use false. */
  reverse?: boolean;
  /** Screen-percentage anchor for anchored_text / anchored_note. Points remain the data anchor for reversible toggling. */
  anchorXPercent?: number;
  anchorYPercent?: number;
}

export type MagnetMode = 'off' | 'weak' | 'strong';

export interface DrawingToolbarProps {
  activeTool: DrawingTool;
  onSelectTool: (tool: DrawingTool) => void;
  isMagnet: boolean;
  onToggleMagnet: () => void;
  canUndo: boolean;
  onUndo: () => void;
  canRedo: boolean;
  onRedo: () => void;
  hasDrawings: boolean;
  onClearAll: () => void;
  onDrawingTemplates: () => void;
  theme?: 'dark' | 'light';
  /** Optional 3-state magnet mode (Off / Weak / Strong); falls back to isMagnet when omitted. */
  magnetMode?: MagnetMode;
  onMagnetModeChange?: (mode: MagnetMode) => void;
  /** Optional Stay-in-Drawing-Mode toggle. */
  stayInDrawingMode?: boolean;
  onToggleStayInDrawingMode?: () => void;
  /** Optional Hide All Drawings toggle. */
  hideAllDrawings?: boolean;
  onToggleHideAllDrawings?: () => void;
  /** Optional Lock All Drawings toggle. */
  lockAllDrawings?: boolean;
  onToggleLockAllDrawings?: () => void;
}

const TOOL_ICON_MAP: Partial<Record<DrawingTool, React.FC<{ className?: string }>>> = {
  cursor: Crosshair,
  dot: Circle,
  eraser: Eraser,
  trendline: TrendingUp,
  info_line: Info,
  trend_angle: DraftingCompass,
  hline: Minus,
  horizontal_ray: ArrowRight,
  extended: MoveHorizontal,
  vline: SeparatorVertical,
  ray: MoveUpRight,
  cross_line: Crosshair,
  parallel_channel: Equal,
  regression_trend: TrendingUp,
  flat_bottom: Equal,
  disjoint_angle: Equal,
  pitchfork: DraftingCompass,
  schiff_pitchfork: DraftingCompass,
  schiff_pitchfork_modified: DraftingCompass,
  inside_pitchfork: DraftingCompass,
  pitchfan: DraftingCompass,
  fib: SlidersHorizontal,
  fib_trend_ext: SlidersHorizontal,
  fib_channel: Equal,
  fib_timezone: SeparatorVertical,
  fib_speed_resist_fan: DraftingCompass,
  fib_trend_time: SeparatorVertical,
  fib_circles: CircleDashed,
  fib_spiral: CircleDashed,
  fib_speed_resist_arcs: CircleDashed,
  fib_wedge: Triangle,
  gannbox: Square,
  gannbox_square: Square,
  gannbox_fixed: Square,
  gannbox_fan: DraftingCompass,
  brush: PenTool,
  highlighter: PenTool,
  arrow: MoveUpRight,
  arrow_marker: MoveUpRight,
  arrow_up: ArrowUp,
  arrow_down: ArrowDown,
  arrow_left: ArrowLeft,
  arrow_right: ArrowRight,
  rect: Square,
  rotated_rectangle: Square,
  circle: Circle,
  ellipse: CircleDashed,
  triangle: Triangle,
  text: Type,
  anchored_text: Type,
  text_note: StickyNote,
  note: StickyNote,
  anchored_note: StickyNote,
  price_label: Tag,
  price_note: Tag,
  flag: Flag,
  measure: Ruler,
  date_range: MoveHorizontal,
  price_range: Ruler,
  date_price_range: Square,
  long_position: BarChart2,
  short_position: BarChart2,
  fixed_range_volume_profile: BarChart2,
  anchored_vwap: Activity,
};

const GROUP_FALLBACK_ICON: Record<DrawingToolGroupId, React.FC<{ className?: string }>> = {
  cursors: Crosshair,
  lines: TrendingUp,
  channels: Equal,
  fib_gann: SlidersHorizontal,
  shapes: PenTool,
  annotations: Type,
  patterns: Activity,
  positions: BarChart2,
  measure: Ruler,
};

function getToolIcon(tool: DrawingTool): React.FC<{ className?: string }> {
  const direct = TOOL_ICON_MAP[tool];
  if (direct) return direct;
  const meta = DRAWING_TOOL_REGISTRY[tool];
  return GROUP_FALLBACK_ICON[meta?.group ?? 'lines'] ?? TrendingUp;
}

function nextMagnetMode(mode: MagnetMode): MagnetMode {
  if (mode === 'off') return 'weak';
  if (mode === 'weak') return 'strong';
  return 'off';
}

export const DrawingToolbar: React.FC<DrawingToolbarProps> = ({
  activeTool,
  onSelectTool,
  isMagnet,
  onToggleMagnet,
  canUndo,
  onUndo,
  canRedo,
  onRedo,
  hasDrawings,
  onClearAll,
  onDrawingTemplates,
  theme = 'dark',
  magnetMode,
  onMagnetModeChange,
  stayInDrawingMode = false,
  onToggleStayInDrawingMode,
  hideAllDrawings = false,
  onToggleHideAllDrawings,
  lockAllDrawings = false,
  onToggleLockAllDrawings,
}) => {
  const isDark = theme === 'dark';
  const { t, locale } = useTranslation();
  const lang = locale === 'zh' ? 'zh' : 'en';

  const [openGroupId, setOpenGroupId] = useState<DrawingToolGroupId | null>(null);
  const [flyoutTop, setFlyoutTop] = useState<number>(8);
  const [groupLastTool, setGroupLastTool] = useState<Partial<Record<DrawingToolGroupId, DrawingTool>>>({});
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Remember the most recently selected tool per group
  useEffect(() => {
    const meta = DRAWING_TOOL_REGISTRY[activeTool];
    if (meta && meta.group !== 'measure') {
      setGroupLastTool((prev) =>
        prev[meta.group] === activeTool ? prev : { ...prev, [meta.group]: activeTool },
      );
    }
  }, [activeTool]);

  // Close flyout on outside click or Escape
  useEffect(() => {
    if (!openGroupId) return;
    const handlePointerDown = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setOpenGroupId(null);
      }
    };
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpenGroupId(null);
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openGroupId]);

  const baseBg = isDark
    ? 'bg-[#131722] border-[#2a2e39] text-[#787b86]'
    : 'bg-white border-[#e0e3eb] text-[#6a6d78]';

  const itemHover = isDark
    ? 'hover:bg-[#1e222d] hover:text-[#d1d4dc]'
    : 'hover:bg-[#f0f3fa] hover:text-[#131722]';

  const flyoutBg = isDark
    ? 'bg-[#1e222d] border-[#2a2e39] text-[#d1d4dc] shadow-xl'
    : 'bg-white border-[#e0e3eb] text-[#131722] shadow-lg';

  const effectiveMagnetMode: MagnetMode = magnetMode ?? (isMagnet ? 'weak' : 'off');
  const magnetActive = effectiveMagnetMode !== 'off';

  const handleMagnetClick = () => {
    if (onMagnetModeChange) {
      onMagnetModeChange(nextMagnetMode(effectiveMagnetMode));
    } else {
      onToggleMagnet();
    }
  };

  const formatToolLabel = (tool: DrawingTool) => {
    const meta = DRAWING_TOOL_REGISTRY[tool];
    const base = meta.label[lang];
    const withClicks =
      meta.requiredPoints > 0
        ? lang === 'zh'
          ? `${base}（点击${meta.requiredPoints}次）`
          : `${base} (${meta.requiredPoints} ${meta.requiredPoints === 1 ? 'click' : 'clicks'})`
        : base;
    return meta.shortcut ? `${withClicks} (${meta.shortcut})` : withClicks;
  };

  const openGroupDef = openGroupId
    ? DRAWING_TOOLBAR_GROUPS.find((g) => g.id === openGroupId) ?? null
    : null;

  return (
    <div
      ref={containerRef}
      onClick={(e) => e.stopPropagation()}
      className={`relative w-[42px] shrink-0 h-full border-r flex flex-col items-center py-1.5 gap-1 select-none ${openGroupDef ? 'z-40' : 'z-20'} ${baseBg}`}
    >
      {/* Grouped Drawing Tool Buttons */}
      <div className="flex flex-col items-center gap-1 w-full overflow-y-auto overflow-x-hidden px-1">
        {DRAWING_TOOLBAR_GROUPS.map((group) => {
          const currentTool = groupLastTool[group.id] ?? group.defaultTool;
          const Icon = getToolIcon(currentTool);
          const isGroupActive = DRAWING_TOOL_REGISTRY[activeTool]?.group === group.id;
          const isFlyoutOpen = openGroupId === group.id;

          return (
            <div key={group.id} className="relative flex items-center justify-center w-8 h-8">
              <button
                type="button"
                onClick={() => {
                  onSelectTool(currentTool);
                  setOpenGroupId(null);
                }}
                title={formatToolLabel(currentTool)}
                aria-label={formatToolLabel(currentTool)}
                className={`w-8 h-8 rounded flex items-center justify-center transition-colors ${
                  isGroupActive ? 'bg-[#2962ff] text-white shadow-sm' : itemHover
                }`}
              >
                <Icon className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label={`${group.title[lang]} menu`}
                aria-expanded={isFlyoutOpen}
                onClick={(ev) => {
                  ev.stopPropagation();
                  const rect = (ev.currentTarget.parentElement as HTMLElement)?.getBoundingClientRect();
                  const parentRect = containerRef.current?.getBoundingClientRect();
                  if (rect && parentRect) {
                    setFlyoutTop(Math.max(4, Math.min(rect.top - parentRect.top, parentRect.height - 280)));
                  }
                  setOpenGroupId((prev) => (prev === group.id ? null : group.id));
                }}
                className={`absolute -right-1 bottom-0.5 w-3 h-3 rounded-sm flex items-center justify-center opacity-70 hover:opacity-100 ${
                  isDark ? 'hover:bg-[#2a2e39]' : 'hover:bg-[#e0e3eb]'
                }`}
              >
                <ChevronRight className="w-2.5 h-2.5" />
              </button>
            </div>
          );
        })}

        <div className={`w-6 h-px my-0.5 ${isDark ? 'bg-[#2a2e39]' : 'bg-[#e0e3eb]'}`} />

        {/* Standalone Measure */}
        <button
          type="button"
          onClick={() => {
            onSelectTool('measure');
            setOpenGroupId(null);
          }}
          title={formatToolLabel('measure')}
          aria-label={formatToolLabel('measure')}
          className={`w-8 h-8 rounded flex items-center justify-center transition-colors ${
            activeTool === 'measure' ? 'bg-[#2962ff] text-white shadow-sm' : itemHover
          }`}
        >
          <Ruler className="w-4 h-4" />
        </button>

        {/* Magnet Mode Toggle (Off / Weak / Strong) */}
        <button
          type="button"
          onClick={handleMagnetClick}
          title={
            effectiveMagnetMode === 'strong'
              ? lang === 'zh'
                ? '强磁铁模式'
                : 'Strong Magnet'
              : effectiveMagnetMode === 'weak'
                ? lang === 'zh'
                  ? '弱磁铁模式'
                  : 'Weak Magnet'
                : t('magnetMode')
          }
          aria-label={t('magnetMode')}
          className={`relative w-8 h-8 rounded flex items-center justify-center transition-colors ${
            magnetActive
              ? isDark
                ? 'bg-[#2962ff]/25 text-[#2962ff] ring-1 ring-[#2962ff]/60'
                : 'bg-[#2962ff]/15 text-[#2962ff] ring-1 ring-[#2962ff]/50'
              : itemHover
          }`}
        >
          <Magnet className="w-4 h-4" />
          {effectiveMagnetMode === 'strong' && (
            <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-[#2962ff]" />
          )}
        </button>

        {/* Stay in Drawing Mode */}
        {onToggleStayInDrawingMode && (
          <button
            type="button"
            onClick={onToggleStayInDrawingMode}
            title={lang === 'zh' ? '保持绘图模式' : 'Stay in Drawing Mode'}
            aria-label={lang === 'zh' ? '保持绘图模式' : 'Stay in Drawing Mode'}
            aria-pressed={stayInDrawingMode}
            className={`w-8 h-8 rounded flex items-center justify-center transition-colors ${
              stayInDrawingMode
                ? 'bg-[#2962ff]/25 text-[#2962ff] ring-1 ring-[#2962ff]/50'
                : itemHover
            }`}
          >
            <Pin className="w-4 h-4" />
          </button>
        )}

        {/* Lock All Drawings */}
        {onToggleLockAllDrawings && (
          <button
            type="button"
            onClick={onToggleLockAllDrawings}
            title={lang === 'zh' ? '锁定所有绘图' : 'Lock All Drawings'}
            aria-label={lang === 'zh' ? '锁定所有绘图' : 'Lock All Drawings'}
            aria-pressed={lockAllDrawings}
            className={`w-8 h-8 rounded flex items-center justify-center transition-colors ${
              lockAllDrawings ? 'bg-[#2962ff]/25 text-[#2962ff]' : itemHover
            }`}
          >
            {lockAllDrawings ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
          </button>
        )}

        {/* Hide All Drawings */}
        {onToggleHideAllDrawings && (
          <button
            type="button"
            onClick={onToggleHideAllDrawings}
            title={lang === 'zh' ? '隐藏所有绘图' : 'Hide All Drawings'}
            aria-label={lang === 'zh' ? '隐藏所有绘图' : 'Hide All Drawings'}
            aria-pressed={hideAllDrawings}
            className={`w-8 h-8 rounded flex items-center justify-center transition-colors ${
              hideAllDrawings ? 'bg-[#2962ff]/25 text-[#2962ff]' : itemHover
            }`}
          >
            {hideAllDrawings ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        )}

        <div className={`w-6 h-px my-0.5 ${isDark ? 'bg-[#2a2e39]' : 'bg-[#e0e3eb]'}`} />

        {/* Drawing Style Templates */}
        <button
          type="button"
          onClick={onDrawingTemplates}
          title={lang === 'zh' ? '画线样式模板' : 'Drawing style templates'}
          aria-label={lang === 'zh' ? '画线样式模板' : 'Drawing style templates'}
          className={`w-8 h-8 rounded flex items-center justify-center ${itemHover}`}
        >
          <Layers className="w-4 h-4" />
        </button>

        {/* Undo */}
        <button
          type="button"
          disabled={!canUndo}
          onClick={onUndo}
          title={t('undoLastDrawing')}
          aria-label={t('undoLastDrawing')}
          className={`w-8 h-8 rounded flex items-center justify-center transition-colors ${
            canUndo ? itemHover : 'opacity-35 cursor-not-allowed'
          }`}
        >
          <Undo2 className="w-4 h-4" />
        </button>

        {/* Redo */}
        <button
          type="button"
          disabled={!canRedo}
          onClick={onRedo}
          title={t('redoDrawing')}
          aria-label={t('redoDrawing')}
          className={`w-8 h-8 rounded flex items-center justify-center ${
            canRedo ? itemHover : 'opacity-35 cursor-not-allowed'
          }`}
        >
          <Redo2 className="w-4 h-4" />
        </button>

        {/* Clear All */}
        <button
          type="button"
          disabled={!hasDrawings}
          onClick={onClearAll}
          title={t('clearAllDrawings')}
          aria-label={t('clearAllDrawings')}
          className={`w-8 h-8 rounded flex items-center justify-center transition-colors ${
            hasDrawings
              ? isDark
                ? 'hover:bg-[#2a2e39] hover:text-[#f23645]'
                : 'hover:bg-[#fdecec] hover:text-[#f23645]'
              : 'opacity-35 cursor-not-allowed'
          }`}
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>

      {/* Compact Flyout Submenu */}
      {openGroupDef && (
        <div
          role="menu"
          aria-label={openGroupDef.title[lang]}
          style={{ top: `${flyoutTop}px` }}
          className={`absolute left-[44px] w-56 max-h-[70vh] overflow-y-auto rounded-md border py-1.5 z-50 ${flyoutBg}`}
        >
          {openGroupDef.sections.map((section, sIdx) => (
            <div key={section.title.en} className={sIdx > 0 ? 'mt-1 pt-1 border-t border-current/10' : ''}>
              <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider opacity-60">
                {section.title[lang]}
              </div>
              {section.tools.map((toolId) => {
                const meta = DRAWING_TOOL_REGISTRY[toolId];
                const Icon = getToolIcon(toolId);
                const selected = activeTool === toolId;
                return (
                  <button
                    key={toolId}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onSelectTool(toolId);
                      setOpenGroupId(null);
                    }}
                    className={`w-full px-3 py-1.5 flex items-center gap-2.5 text-xs text-left transition-colors ${
                      selected
                        ? 'bg-[#2962ff] text-white'
                        : isDark
                          ? 'hover:bg-[#2a2e39]'
                          : 'hover:bg-[#f0f3fa]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate flex-1">{meta.label[lang]}</span>
                    {meta.shortcut && <span className="text-[10px] opacity-60">{meta.shortcut}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/** Objects whose renderer uses the shared stroke style throughout. */
export function supportsDrawingProperties(drawing: ChartDrawing): boolean {
  const nonEditable = new Set<ChartDrawing['type']>(['measure', 'date_range', 'price_range', 'date_price_range', 'fib', 'fib_circles', 'fib_timezone', 'fib_speed_resist_fan', 'fib_trend_ext', 'gannbox_fan', 'info_line', 'trend_angle']);
  return !nonEditable.has(drawing.type);
}

/** Markers use a fixed shape, so their only editable style is color. */
export function supportsDrawingLineProperties(type: ChartDrawing['type']): boolean {
  return type !== 'dot' && type !== 'price_label';
}

/** Shapes that support interior fill color and opacity. */
export function supportsDrawingFillProperties(type: ChartDrawing['type']): boolean {
  return type === 'rect' || type === 'rotated_rectangle';
}
