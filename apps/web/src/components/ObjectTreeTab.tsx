/**
 * ObjectTreeTab
 * Right sidebar tree for drawings on the active chart and Pine indicators.
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  Layers, Eye, EyeOff, Settings, Code, Trash2, PenLine, Lock, LockOpen, ChevronDown, ChevronRight, FolderPlus, Pencil, FolderX, ArrowUpToLine, ArrowDownToLine,
} from 'lucide-react';
import { usePineStore } from '../stores/pineStore';
import { useChartStore } from '../stores/chartStore';
import { useTranslation } from '../services/i18n';
import { parseRustPaneState, setDrawingsCollapsed, setDrawingGroups } from '../chart/workspace-layout';
import {
  dispatchDrawingObjectCommand,
  getDrawingObjectBridgeStatus,
  getSelectedDrawingObject,
  subscribeDrawingObjectBridgeStatus,
  subscribeDrawingObjectSelection,
} from '../chart/drawing-object-bridge';
import { supportsDrawingProperties, type ChartDrawing } from '../chart/DrawingToolbar';
import type { MessageKey } from '../services/i18n';

const DRAWING_LABELS: Partial<Record<ChartDrawing['type'], MessageKey>> = {
  trendline: 'drawingTrendLine',
  hline: 'drawingHorizontalLine',
  horizontal_ray: 'drawingHorizontalRay',
  extended: 'drawingExtendedLine',
  arrow: 'drawingArrow',
  circle: 'drawingCircle',
  cross_line: 'drawingCrossLine',
  arrow_up: 'drawingArrowUp',
  arrow_down: 'drawingArrowDown',
  ellipse: 'drawingEllipse',
  triangle: 'drawingTriangle',
  vline: 'drawingVerticalLine',
  ray: 'drawingRay',
  rect: 'drawingRectangle',
  fib: 'drawingFibRetracement',
  measure: 'drawingPriceBarMeasure',
};

const MARKER_LABELS = {
  abcd_pattern: { en: 'ABCD pattern (manual)', zh: 'ABCD 形态（手动）' },
  text_note: { en: 'Text note', zh: '文字便笺' },
  price_label: { en: 'Price label (approximate layout)', zh: '价格标签（布局近似）' },
  arrow_left: { en: 'Left arrow', zh: '左箭头' },
  arrow_right: { en: 'Right arrow', zh: '右箭头' },
  flag: { en: 'Flag', zh: '旗标' },
  parallel_channel: { en: 'Parallel channel', zh: '平行通道' },
  rotated_rectangle: { en: 'Rotated rectangle (screen approximation)', zh: '旋转矩形（屏幕近似）' },
  info_line: { en: 'Info line', zh: '信息线' },
  trend_angle: { en: 'Trend angle (screen)', zh: '趋势角度（屏幕）' },
  fib_trend_ext: { en: 'Trend-based Fib extension', zh: '基于趋势的斐波那契扩展' },
  fib_timezone: { en: 'Fib time zone', zh: '斐波那契时间区间' },
  fib_circles: { en: 'Fib circles', zh: '斐波那契圆' },
  fib_speed_resist_fan: { en: 'Fib speed/resistance fan (approximate)', zh: '斐波那契速度阻力扇（近似）' },
  gannbox_fan: { en: 'Gann fan (screen approximation; ratios unverified)', zh: '江恩扇形（屏幕近似；比例未核实）' },
} as const;

function drawingLabel(type: ChartDrawing['type'], locale: 'en' | 'zh', t: (key: MessageKey) => string): string {
  if (type in MARKER_LABELS) return MARKER_LABELS[type as keyof typeof MARKER_LABELS][locale];
  return t(DRAWING_LABELS[type]!);
}

function describeDrawing(drawing: ChartDrawing, locale: 'en' | 'zh', t: (key: MessageKey) => string): string {
  if (drawing.type === 'text_note') return drawing.text ?? '';
  const price = drawing.points[0]?.price;
  const pointLabel = locale === 'zh' ? t('point') : t(drawing.points.length === 1 ? 'point' : 'points');
  return `${drawing.points.length} ${pointLabel} · ${
    typeof price === 'number' ? price.toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US', { maximumFractionDigits: 8 }) : ''
  }`;
}

export const ObjectTreeTab: React.FC = () => {
  const activeIndicators = usePineStore((s) => s.activeIndicators);
  const toggleIndicatorVisibility = usePineStore((s) => s.toggleIndicatorVisibility);
  const openIndicatorSettings = usePineStore((s) => s.openIndicatorSettings);
  const openIndicatorSource = usePineStore((s) => s.openIndicatorSource);
  const removeActiveIndicator = usePineStore((s) => s.removeActiveIndicator);
  const openBottomDock = useChartStore((s) => s.openBottomDock);
  const chartId = useChartStore((s) => s.charts[s.activeChartIndex]?.id ?? '');
  const paneState = useChartStore((s) => s.chartStates[chartId]);
  const pane = useMemo(() => parseRustPaneState(paneState), [paneState]);
  const { drawings } = pane;
  const groups = pane.drawingGroups ?? [];
  const drawingsCollapsed = pane.drawingsCollapsed === true;
  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(() => getSelectedDrawingObject(chartId));
  const [drawingBridgeReady, setDrawingBridgeReady] = useState(() => getDrawingObjectBridgeStatus(chartId));
  const { t, locale } = useTranslation();

  useEffect(() => {
    setSelectedDrawingId(getSelectedDrawingObject(chartId));
    setDrawingBridgeReady(getDrawingObjectBridgeStatus(chartId));
    const unsubscribeSelection = subscribeDrawingObjectSelection(chartId, setSelectedDrawingId);
    const unsubscribeStatus = subscribeDrawingObjectBridgeStatus(chartId, setDrawingBridgeReady);
    return () => {
      unsubscribeSelection();
      unsubscribeStatus();
    };
  }, [chartId]);

  const hasObjects = activeIndicators.length > 0 || drawings.length > 0 || groups.length > 0;
  const updateGroups = (update: (groups: NonNullable<typeof pane.drawingGroups>) => NonNullable<typeof pane.drawingGroups>) => {
    const state = useChartStore.getState();
    const current = state.chartStates[chartId];
    state.setChartState(chartId, setDrawingGroups(current, update(parseRustPaneState(current).drawingGroups ?? [])));
  };
  const createGroup = () => {
    const name = window.prompt(locale === 'zh' ? '分组名称' : 'Group name')?.trim();
    if (!name) return;
    updateGroups(current => {
      let id: string;
      do { id = globalThis.crypto?.randomUUID?.() ?? `group_${Date.now()}_${Math.random().toString(36).slice(2)}`; } while (current.some(group => group.id === id));
      return [...current, { id, name, collapsed: false, drawingIds: [] }];
    });
  };
  const assignedIds = new Set(groups.flatMap(group => group.drawingIds));

  const renderDrawing = (drawing: ChartDrawing) => {
    const selected = selectedDrawingId === drawing.id;
    const drawingIndex = drawings.findIndex(item => item.id === drawing.id);
    const atBack = drawingIndex <= 0;
    const atFront = drawingIndex < 0 || drawingIndex >= drawings.length - 1;
    return (
                      <div
                        key={drawing.id}
                        role="treeitem"
                        aria-selected={selected}
                        onClick={() => dispatchDrawingObjectCommand(chartId, { type: 'select', drawingId: drawing.id })}
                        className={`flex items-center justify-between px-2.5 py-2 rounded border transition cursor-pointer ${
                          selected
                            ? 'border-trading-blue/60 bg-trading-blue/10'
                            : 'border-trading-border/60 hover:bg-trading-surfaceHover'
                        } ${drawing.hidden ? 'opacity-50' : ''}`}
                      >
                        <div className="min-w-0 pr-2 flex items-center gap-2">
                          <PenLine className="w-3.5 h-3.5 shrink-0 text-trading-blue" />
                          <div className="min-w-0">
                            <div className="font-semibold text-xs truncate">{drawingLabel(drawing.type, locale, t)}</div>
                            <div className="text-[10px] text-trading-textMuted truncate">{describeDrawing(drawing, locale, t)}</div>
                          </div>
                        </div>

                        <div className="flex items-center space-x-0.5 shrink-0">
                          {groups.length > 0 && <select
                            aria-label={locale === 'zh' ? '绘图分组' : 'Drawing group'}
                            value={groups.find(group => group.drawingIds.includes(drawing.id))?.id ?? ''}
                            onClick={event => event.stopPropagation()}
                            onChange={event => {
                              const targetId = event.target.value;
                              updateGroups(current => current.map(group => ({ ...group, drawingIds: group.id === targetId
                                ? [...group.drawingIds.filter(id => id !== drawing.id), drawing.id]
                                : group.drawingIds.filter(id => id !== drawing.id) })));
                            }}
                            className="max-w-20 bg-trading-surface text-trading-text text-[10px]"
                          >
                            <option value="">{locale === 'zh' ? '未分组' : 'Ungrouped'}</option>
                            {groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
                          </select>}
                          {supportsDrawingProperties(drawing) && <button type="button" disabled={!drawingBridgeReady || drawing.locked}
                            aria-label={locale === 'zh' ? '绘图属性' : 'Drawing properties'}
                            title={locale === 'zh' ? '绘图属性' : 'Drawing properties'}
                            onClick={event => { event.stopPropagation(); dispatchDrawingObjectCommand(chartId, { type: 'edit-properties', drawingId: drawing.id }); }}
                            className="p-1 rounded hover:bg-trading-bg disabled:opacity-40"><Settings className="w-3.5 h-3.5" /></button>}
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              dispatchDrawingObjectCommand(chartId, { type: 'bring-to-front', drawingId: drawing.id });
                            }}
                            disabled={!drawingBridgeReady || atFront}
                            className="p-1 rounded hover:bg-trading-bg text-trading-textMuted hover:text-trading-text transition disabled:opacity-40 disabled:cursor-not-allowed"
                            title={locale === 'zh' ? '置于顶层' : 'Bring to front'}
                            aria-label={locale === 'zh' ? '置于顶层' : 'Bring to front'}
                          >
                            <ArrowUpToLine className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              dispatchDrawingObjectCommand(chartId, { type: 'send-to-back', drawingId: drawing.id });
                            }}
                            disabled={!drawingBridgeReady || atBack}
                            className="p-1 rounded hover:bg-trading-bg text-trading-textMuted hover:text-trading-text transition disabled:opacity-40 disabled:cursor-not-allowed"
                            title={locale === 'zh' ? '置于底层' : 'Send to back'}
                            aria-label={locale === 'zh' ? '置于底层' : 'Send to back'}
                          >
                            <ArrowDownToLine className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              dispatchDrawingObjectCommand(chartId, { type: 'toggle-visibility', drawingId: drawing.id });
                            }}
                            disabled={!drawingBridgeReady}
                            className="p-1 rounded hover:bg-trading-bg text-trading-textMuted hover:text-trading-text transition disabled:opacity-40 disabled:cursor-not-allowed"
                            title={drawingBridgeReady ? (drawing.hidden ? t('showDrawing') : t('hideDrawing')) : t('chartControlsUnavailable')}
                            aria-label={drawing.hidden ? t('showDrawing') : t('hideDrawing')}
                          >
                            {drawing.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              dispatchDrawingObjectCommand(chartId, { type: 'toggle-lock', drawingId: drawing.id });
                            }}
                            disabled={!drawingBridgeReady}
                            className="p-1 rounded hover:bg-trading-bg text-trading-textMuted hover:text-trading-text transition disabled:opacity-40 disabled:cursor-not-allowed"
                            title={drawingBridgeReady ? (drawing.locked ? t('unlockDrawing') : t('lockDrawing')) : t('chartControlsUnavailable')}
                            aria-label={drawing.locked ? t('unlockDrawing') : t('lockDrawing')}
                          >
                            {drawing.locked ? <Lock className="w-3.5 h-3.5" /> : <LockOpen className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              dispatchDrawingObjectCommand(chartId, { type: 'delete', drawingId: drawing.id });
                            }}
                            disabled={!drawingBridgeReady}
                            className="p-1 rounded hover:bg-trading-bg text-trading-textMuted hover:text-trading-red transition disabled:opacity-40 disabled:cursor-not-allowed"
                            title={t('delete')}
                            aria-label={t('delete')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
    );
  };

  return (
    <div className="flex flex-col h-full bg-trading-surface text-trading-text text-xs select-none">
      <div className="h-9 border-b border-trading-border flex items-center px-3 space-x-1.5 font-bold">
        <Layers className="w-3.5 h-3.5 text-trading-blue" />
        <span>{t('objectTree')}</span>
        <button type="button" onClick={createGroup} className="ml-auto p-1 rounded hover:bg-trading-surfaceHover"
          aria-label={locale === 'zh' ? '新建绘图组' : 'Create drawing group'} title={locale === 'zh' ? '新建绘图组' : 'Create drawing group'}>
          <FolderPlus className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-2">
        {!hasObjects ? (
          <div className="p-4 text-center text-trading-textMuted text-[11px]">
            {t('objectTreeEmpty')}
          </div>
        ) : (
          <>
            {(drawings.length > 0 || groups.length > 0) && (
              <section aria-label={t('drawings')}>
                <button type="button" aria-expanded={!drawingsCollapsed}
                  onClick={() => {
                    const state = useChartStore.getState();
                    const current = state.chartStates[chartId];
                    state.setChartState(chartId, setDrawingsCollapsed(current, !parseRustPaneState(current).drawingsCollapsed));
                  }}
                  className="w-full flex items-center gap-1 px-2.5 py-1 text-left text-[10px] font-semibold uppercase tracking-wide text-trading-textMuted hover:text-trading-text">
                  {drawingsCollapsed ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  {t('drawings')} ({drawings.length})
                </button>
                {!drawingsCollapsed && <div className="space-y-1">
                  {groups.map(group => {
                    const members = drawings.filter(drawing => group.drawingIds.includes(drawing.id));
                    const hide = members.some(drawing => !drawing.hidden);
                    const lock = members.some(drawing => !drawing.locked);
                    const actionClass = 'p-1 disabled:opacity-40 disabled:cursor-not-allowed';
                    const visibilityLabel = locale === 'zh' ? `${hide ? '隐藏' : '显示'}组内绘图 ${group.name}` : `${hide ? 'Hide' : 'Show'} drawings in group ${group.name}`;
                    const lockLabel = locale === 'zh' ? `${lock ? '锁定' : '解锁'}组内绘图 ${group.name}` : `${lock ? 'Lock' : 'Unlock'} drawings in group ${group.name}`;
                    const deleteLabel = locale === 'zh' ? `删除组内未锁定绘图 ${group.name}（保留组）` : `Delete unlocked drawings in group ${group.name} (keep group)`;
                    return (
                    <section key={group.id} aria-label={group.name} className="border border-trading-border/60 rounded">
                      <div className="flex items-center gap-1 px-2 py-1">
                        <button type="button" aria-expanded={!group.collapsed} onClick={() => updateGroups(current => current.map(item => item.id === group.id ? { ...item, collapsed: !item.collapsed } : item))} className="flex min-w-0 flex-1 items-center gap-1 text-left">
                          {group.collapsed ? <ChevronRight className="w-3 h-3 shrink-0" /> : <ChevronDown className="w-3 h-3 shrink-0" />}
                          <span className="truncate">{group.name} ({members.length})</span>
                        </button>
                        <button type="button" className={actionClass} disabled={!drawingBridgeReady || !members.length} title={visibilityLabel} aria-label={visibilityLabel} onClick={() => dispatchDrawingObjectCommand(chartId, { type: 'set-group-visibility', drawingIds: group.drawingIds, hidden: hide })}>{hide ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}</button>
                        <button type="button" className={actionClass} disabled={!drawingBridgeReady || !members.length} title={lockLabel} aria-label={lockLabel} onClick={() => dispatchDrawingObjectCommand(chartId, { type: 'set-group-lock', drawingIds: group.drawingIds, locked: lock })}>{lock ? <LockOpen className="w-3 h-3" /> : <Lock className="w-3 h-3" />}</button>
                        <button type="button" className={actionClass} disabled={!drawingBridgeReady || !members.some(drawing => !drawing.locked)} title={deleteLabel} aria-label={deleteLabel} onClick={() => dispatchDrawingObjectCommand(chartId, { type: 'delete-group-drawings', drawingIds: group.drawingIds })}><Trash2 className="w-3 h-3" /></button>
                        <button type="button" className="p-1" aria-label={locale === 'zh' ? `重命名组 ${group.name}` : `Rename group ${group.name}`} onClick={() => {
                          const name = window.prompt(locale === 'zh' ? '分组名称' : 'Group name', group.name)?.trim();
                          if (name) updateGroups(current => current.map(item => item.id === group.id ? { ...item, name } : item));
                        }}><Pencil className="w-3 h-3" /></button>
                        <button type="button" className="p-1" aria-label={locale === 'zh' ? `解散组 ${group.name}（保留绘图）` : `Dissolve group ${group.name} (keep drawings)`} onClick={() => updateGroups(current => current.filter(item => item.id !== group.id))}><FolderX className="w-3 h-3" /></button>
                      </div>
                      {!group.collapsed && members.map(renderDrawing)}
                    </section>
                  ); })}
                  {drawings.filter(drawing => !assignedIds.has(drawing.id)).map(renderDrawing)}
                </div>}
              </section>
            )}

            {activeIndicators.length > 0 && (
              <section aria-label={t('pineIndicators')}>
                {drawings.length > 0 && <div className="border-t border-trading-border/70 my-2" />}
                <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-trading-textMuted">
                  {t('pineIndicators')} ({activeIndicators.length})
                </div>
                <div className="space-y-1">
                  {activeIndicators.map((ind) => (
                    <div
                      key={ind.scriptId}
                      className={`flex items-center justify-between px-2.5 py-2 rounded border border-trading-border/60 hover:bg-trading-surfaceHover transition ${
                        !ind.visible ? 'opacity-50' : ''
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="font-semibold text-xs text-trading-text truncate">{ind.title}</div>
                        <div className="text-[10px] text-trading-textMuted">
                          Pine v{ind.version} · {ind.overlay ? t('overlayBadge') : t('paneBadge')}
                        </div>
                      </div>

                      <div className="flex items-center space-x-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => toggleIndicatorVisibility(ind.scriptId)}
                          className="p-1 rounded hover:bg-trading-bg text-trading-textMuted hover:text-trading-text transition"
                          title={ind.visible ? t('hide') : t('show')}
                          aria-label={ind.visible ? t('hide') : t('show')}
                        >
                          {ind.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => openIndicatorSettings(ind.scriptId)}
                          className="p-1 rounded hover:bg-trading-bg text-trading-textMuted hover:text-trading-text transition"
                          title={t('settings')}
                          aria-label={t('settings')}
                        >
                          <Settings className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            openIndicatorSource(ind.scriptId);
                            openBottomDock('editor');
                          }}
                          className="p-1 rounded hover:bg-trading-bg text-trading-textMuted hover:text-trading-text transition"
                          title={t('sourceCode')}
                          aria-label={t('sourceCode')}
                        >
                          <Code className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeActiveIndicator(ind.scriptId)}
                          className="p-1 rounded hover:bg-trading-bg text-trading-textMuted hover:text-trading-red transition"
                          title={t('delete')}
                          aria-label={t('delete')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
};
