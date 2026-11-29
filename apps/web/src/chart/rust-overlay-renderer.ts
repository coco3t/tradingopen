import { parallelChannelEnd, rotatedRectangleCorners, fibCircleRadii, FIB_CIRCLE_LEVELS, FIB_TIME_LEVELS, fibTimeX, TREND_FIB_LEVELS, trendFibBounds, trendFibPrice, GANN_FAN_RATIOS, gannFanDirection, priceLabelBounds } from './drawing-interaction';
import { infoLineLabel, rangeLabel, screenAngle } from './drawing-measurement';
import { buildFibFanGeometry, projectFibFanLevels, type FanProjection } from './fib-speed-resistance-fan';
import { getChannelDrawingTool, type ChannelToolProjection, type RegressionBar } from './drawing-tools-channels';
import { getFibGannDrawingTool } from './drawing-tools-fib-gann';
import {
  isShapeNoteTool,
  renderShapeNoteDrawing,
  type ShapeNoteDrawing,
  type ShapeNoteViewport,
} from './drawing-tools-shapes-notes';
import {
  isPatternTradeTool,
  renderPatternTradeDrawing,
  type PatternTradeDrawing,
} from './drawing-tools-patterns-trade';
import { renderExecutionShapes, type ExecutionShapeRecord } from './execution-shapes';
import { ARROW_MARKER_DEFAULT_COLOR, renderArrowMarker } from './drawing-tools-arrow-marker';
import { FLAG_MARK_DEFAULT_COLOR, renderFlagMark } from './drawing-tools-flag-mark';
/**
 * RustOverlayRenderer
 * Pixel-locked HiDPI 2D canvas renderer layered synchronously over RustChartCanvas.
 * Draws:
 *  1. Pine Script indicators (overlay plots/hlines/fills/bgColors/lines/boxes/shapes/labels)
 *  2. Non-overlay Pine oscillator sub-panes (RSI, MACD, ATR, etc.) in a scaled lower band
 *  3. Paper trading position/order lines
 *  4. Interactive user drawings (trendline, hline, vline, ray, rect, fib, measure) + live preview
 */

import type { Bar } from '@tradingopen/shared';
import { barTimeToSeconds } from './bar-time';
import { alignComparisonSeries, comparisonVisibleRange, drawComparisonSeries, type ComparisonSeries } from './comparison-series';
import type { WasmChart } from '../wasm/rust_charts/rust_charts.js';
import type {
  PineOverlayLabel,
  PineOverlayShape,
  PineOverlayLabelPayload,
  PineOverlayFill,
  RustStudyPlotSnapshot,
} from './pine-study-bridge';
import type { ChartDrawing } from './DrawingToolbar';
import { formatDateTimeInput, type DisplayTimezone } from './display-timezone';
import type { RustChartOverlayLine } from './rust-chart-adapter';
import type { ChartSymbolMetadata } from './chart-bars-bridge';
import { formatSymbolPrice } from './symbol-price-format';
import { paneValueScale, type PaneLayout } from './pane-layout';
import { combinedIndependentComparisonScale, independentComparisonScale, independentComparisonY } from './comparison-independent-scale';
import { resolveStudyValueScale, type StudyValueScaleMap, type StudyValueScaleState } from './study-value-scale';

export interface OverlayRenderState {
  chart: WasmChart;
  canvas: HTMLCanvasElement;
  theme: 'dark' | 'light';
  bars: Bar[];
  comparisons?: ComparisonSeries[];
  comparisonScaleZoom?: number;
  studySnapshots: RustStudyPlotSnapshot[];
  pinePayload: PineOverlayLabelPayload;
  adapterLines: RustChartOverlayLine[];
  drawings: ChartDrawing[];
  draftDrawing: ChartDrawing | null;
  selectedDrawingId?: string | null;
  selectedDrawingIds?: string[];
  subPaneCollapsed: boolean;
  /** Canvas CSS-pixel geometry. Rust must use the main pane as its actual viewport. */
  paneLayout?: PaneLayout;
  studyCrosshair?: { paneId: string; timeSec: number; y: number } | null;
  timezone?: DisplayTimezone;
  /** Actual resolved metadata for the currently active series, when available. */
  symbolMetadata?: ChartSymbolMetadata | null;
  priceLocale?: string;
  /** Formatted UDF bar countdown (`MM:SS` / `HH:MM:SS`) when server clock & polling are healthy and live. */
  countdownLabel?: string | null;
  /** Independent per-study-pane manual value-axis scale overrides. */
  studyValueScales?: StudyValueScaleMap;
  /** Optional execution shapes (`IExecutionLineAdapter`) rendered with non-overlapping per-bar stacking. */
  executions?: readonly ExecutionShapeRecord[];
}

const DEFAULT_PLOT_PALETTE = [
  '#2962ff',
  '#ff9800',
  '#089981',
  '#f23645',
  '#9c27b0',
  '#00bcd4',
  '#ffeb3b',
  '#e91e63',
];

const FIB_LEVELS: Array<{ ratio: number; color: string }> = [
  { ratio: 0, color: '#787b86' },
  { ratio: 0.236, color: '#f23645' },
  { ratio: 0.382, color: '#ff9800' },
  { ratio: 0.5, color: '#4caf50' },
  { ratio: 0.618, color: '#089981' },
  { ratio: 0.786, color: '#00bcd4' },
  { ratio: 1, color: '#787b86' },
];

function mainSeriesSource(chart: WasmChart): 'open' | 'high' | 'low' | 'close' {
  return [2, 3, 10, 13, 14, 15].includes(chart.chart_type()) ? chart.price_source() as 'open' | 'high' | 'low' | 'close' : 'close';
}

function barTimeToFractionalIndex(bars: Bar[], timeSec: number): number | null {
  if (!bars.length || !Number.isFinite(timeSec)) return null;
  if (bars.length === 1) return 0;
  const first = barTimeToSeconds(bars[0].time), last = barTimeToSeconds(bars[bars.length - 1].time);
  if (timeSec <= first) {
    const step = barTimeToSeconds(bars[1].time) - first;
    return step > 0 ? (timeSec - first) / step : 0;
  }
  if (timeSec >= last) {
    const step = last - barTimeToSeconds(bars[bars.length - 2].time);
    return step > 0 ? bars.length - 1 + (timeSec - last) / step : bars.length - 1;
  }
  let low = 0, high = bars.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >>> 1;
    if (barTimeToSeconds(bars[middle].time) <= timeSec) low = middle;
    else high = middle;
  }
  const lowerTime = barTimeToSeconds(bars[low].time), upperTime = barTimeToSeconds(bars[high].time);
  return upperTime > lowerTime ? low + (timeSec - lowerTime) / (upperTime - lowerTime) : low;
}

function formatPriceBadge(price: number): string {
  const abs = Math.abs(price);
  if (abs >= 1000) return price.toFixed(2);
  if (abs >= 1) return price.toFixed(4);
  return price.toFixed(5);
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

export function renderRustChartOverlay(state: OverlayRenderState): void {
  const {
    chart,
    canvas,
    theme,
    bars,
    studySnapshots,
    pinePayload,
    adapterLines,
    drawings,
    draftDrawing,
    selectedDrawingId,
    selectedDrawingIds = [],
    subPaneCollapsed,
  } = state;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const bounds = chart.chart_bounds();
  if (bounds.length < 5) return;

  const dpr = bounds[4] > 0 ? bounds[4] : 1;
  const chartX = bounds[0] / dpr;
  const chartY = bounds[1] / dpr;
  const chartW = bounds[2] / dpr;
  const chartH = bounds[3] / dpr;
  const totalW = canvas.width / dpr;
  const totalH = canvas.height / dpr;

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, totalW, totalH);

  if (chartW <= 2) {
    ctx.restore();
    return;
  }

  const timeToX = (timeSec: number): number | null => {
    const px = chart.time_to_x(timeSec);
    return Number.isFinite(px) ? px / dpr : null;
  };

  const priceToY = (price: number): number | null => {
    const py = chart.price_to_y(price);
    return Number.isFinite(py) ? py / dpr : null;
  };

  const activeBars = bars.length > 0 ? bars : (pinePayload.bars as Bar[]) || [];
  const barIndexToTimeSec = (idx: number): number | null => {
    if (activeBars.length === 0) return null;
    let intervalSec = 60;
    if (activeBars.length >= 2) {
      intervalSec = Math.max(
        1,
        barTimeToSeconds(activeBars[activeBars.length - 1].time) -
          barTimeToSeconds(activeBars[activeBars.length - 2].time)
      );
    }
    const clampedIdx = Math.round(idx);
    if (clampedIdx >= 0 && clampedIdx < activeBars.length) {
      return barTimeToSeconds(activeBars[clampedIdx].time);
    }
    if (clampedIdx < 0) {
      return barTimeToSeconds(activeBars[0].time) + clampedIdx * intervalSec;
    }
    return (
      barTimeToSeconds(activeBars[activeBars.length - 1].time) +
      (clampedIdx - (activeBars.length - 1)) * intervalSec
    );
  };

  const barIndexToX = (idx: number): number | null => {
    const t = barIndexToTimeSec(idx);
    return t !== null ? timeToX(t) : null;
  };
  const timeToBarIndex = (timeSec: number): number | null => barTimeToFractionalIndex(activeBars, timeSec);
  const fanProjection: FanProjection = { timeToX, priceToY, timeToBarIndex, barIndexToX };

  // Estimate bar spacing in CSS px from two recent bars
  let barStepCss = 8;
  if (activeBars.length >= 2) {
    const xA = timeToX(barTimeToSeconds(activeBars[activeBars.length - 2].time));
    const xB = timeToX(barTimeToSeconds(activeBars[activeBars.length - 1].time));
    if (xA !== null && xB !== null && Math.abs(xB - xA) > 0.2) {
      barStepCss = Math.abs(xB - xA);
    }
  }

  // The GPU main plot has zero height while a study pane is maximized, but its
  // horizontal time scale is still usable by the independently drawn pane.
  if (chartH <= 2) {
    if (state.paneLayout) {
      drawPaneLayout(ctx, state.paneLayout, studySnapshots.filter(s => s.kind === 'pane'), theme, timeToX, barStepCss, pinePayload.fills, state.studyValueScales);
      drawStudyCrosshair(ctx, state, timeToX, barStepCss, totalH);
    }
    ctx.restore();
    return;
  }

  // --- CLIP TO MAIN CHART PANE FOR ALL SERIES / DRAWINGS ---
  ctx.save();
  ctx.beginPath();
  ctx.rect(chartX, chartY, chartW, chartH);
  ctx.clip();

  const source = mainSeriesSource(chart);
  const visibleComparisonRange = comparisonVisibleRange(chart);
  const mainComparisons = chart.get_price_scale_mode() >= 2 ? [] : (state.comparisons ?? []).filter(item => item.priceScale !== 'new-right');
  drawComparisonSeries(ctx, alignComparisonSeries(bars, mainComparisons, visibleComparisonRange, source), timeToX, priceToY);
  const independentComparisons = (state.comparisons ?? []).filter(item => item.priceScale === 'new-right');
  const baseIndependentScale = combinedIndependentComparisonScale(bars, independentComparisons, visibleComparisonRange);
  const independentScale = baseIndependentScale ? (() => { const center = (baseIndependentScale.min + baseIndependentScale.max) / 2; const half = (baseIndependentScale.max - baseIndependentScale.min) / (2 * Math.max(0.25, Math.min(16, state.comparisonScaleZoom ?? 1))); return { ...baseIndependentScale, min: center - half, max: center + half }; })() : null;
  if (independentScale) {
    ctx.save();
    ctx.beginPath(); ctx.rect(chartX, chartY, chartW, chartH); ctx.clip();
    for (const item of independentComparisons) {
      const scale = independentComparisonScale(bars, item, visibleComparisonRange);
      if (!scale) continue;
      ctx.strokeStyle = item.color; ctx.lineWidth = 2; ctx.beginPath();
      let started = false;
      for (const point of scale.points) {
        if (point.value === null) { started = false; continue; }
        const x = timeToX(point.time);
        const y = independentComparisonY(point.value, independentScale, chartY, chartH);
        if (x === null || !Number.isFinite(y)) { started = false; continue; }
        if (started) ctx.lineTo(x, y); else { ctx.moveTo(x, y); started = true; }
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // 1. Pine bgColors (visible range only)
  if (pinePayload.bgColors && pinePayload.bgColors.length > 0 && activeBars.length > 0) {
    const len = Math.min(pinePayload.bgColors.length, activeBars.length);
    const [bgStart, bgEnd] = findVisibleBarRange(
      activeBars,
      len,
      timeToX,
      chartX - barStepCss,
      chartX + chartW + barStepCss
    );
    for (let i = bgStart; i < bgEnd; i++) {
      const col = pinePayload.bgColors[i];
      if (!col) continue;
      const x = timeToX(barTimeToSeconds(activeBars[i].time));
      if (x === null || x < chartX - barStepCss || x > chartX + chartW + barStepCss) continue;
      ctx.fillStyle = col;
      ctx.fillRect(x - barStepCss / 2, chartY, Math.max(1, barStepCss + 0.5), chartH);
    }
  }

  // 2. Pine fills
  if (pinePayload.fills && pinePayload.fills.length > 0) {
    for (const f of pinePayload.fills) {
      const owner = studySnapshots.find(study => study.scriptId === f.scriptId && study.kind === 'overlay');
      if (!owner || !fillFrameMatches(f, owner)) continue;
      if (f.hlinePrice1 !== undefined && f.hlinePrice2 !== undefined) {
        const y1 = priceToY(f.hlinePrice1);
        const y2 = priceToY(f.hlinePrice2);
        if (y1 !== null && y2 !== null) {
          ctx.fillStyle = f.color || 'rgba(41, 98, 255, 0.16)';
          ctx.fillRect(chartX, Math.min(y1, y2), chartW, Math.abs(y2 - y1));
        }
        continue;
      }

      if ((f.series1 || f.hlinePrice1 !== undefined) && (f.series2 || f.hlinePrice2 !== undefined) && activeBars.length > 0) {
        let seg1: Array<{ x: number; y: number }> = [];
        let seg2: Array<{ x: number; y: number }> = [];
        let segCol = f.color || 'rgba(41, 98, 255, 0.16)';

        const flush = () => {
          if (seg1.length >= 2) {
            ctx.fillStyle = segCol;
            ctx.beginPath();
            ctx.moveTo(seg1[0].x, seg1[0].y);
            for (let k = 1; k < seg1.length; k++) ctx.lineTo(seg1[k].x, seg1[k].y);
            for (let k = seg2.length - 1; k >= 0; k--) ctx.lineTo(seg2[k].x, seg2[k].y);
            ctx.closePath();
            ctx.fill();
          }
          seg1 = [];
          seg2 = [];
        };

        const [fillStart, fillEnd] = findVisibleBarRange(
          activeBars,
          activeBars.length,
          timeToX,
          chartX - barStepCss * 2,
          chartX + chartW + barStepCss * 2
        );
        for (let i = fillStart; i < fillEnd; i++) {
          const x = timeToX(barTimeToSeconds(activeBars[i].time));
          if (x === null || x < chartX - barStepCss * 2 || x > chartX + chartW + barStepCss * 2) {
            continue;
          }
          const v1 = f.series1 ? f.series1[i] : f.hlinePrice1;
          const v2 = f.series2 ? f.series2[i] : f.hlinePrice2;
          const col = (f.colors && f.colors[i]) || f.color || 'rgba(41, 98, 255, 0.16)';
          if (v1 != null && v2 != null && Number.isFinite(v1) && Number.isFinite(v2)) {
            const y1 = priceToY(v1);
            const y2 = priceToY(v2);
            if (y1 !== null && y2 !== null) {
              if (seg1.length > 0 && col !== segCol) {
                seg1.push({ x, y: y1 });
                seg2.push({ x, y: y2 });
                flush();
                segCol = col;
              }
              if (seg1.length === 0) segCol = col;
              seg1.push({ x, y: y1 });
              seg2.push({ x, y: y2 });
              continue;
            }
          }
          flush();
        }
        flush();
      }
    }
  }

  // 3. Pine Overlay Study Plots & Hlines
  const overlayStudies = studySnapshots.filter((s) => s.kind === 'overlay');
  for (const study of overlayStudies) {
    const sBars = study.bars;
    const overrides = study.overrides || {};

    // Horizontal lines
    for (let hIdx = 0; hIdx < study.hlines.length; hIdx++) {
      const h = study.hlines[hIdx];
      const y = priceToY(h.price);
      if (y === null || y < chartY - 4 || y > chartY + chartH + 4) continue;
      const plotKey = `plot ${study.lineSeries.length + hIdx + 1}`;
      ctx.save();
      ctx.strokeStyle = overrides[`${plotKey}.color`] || h.color || '#787b86';
      ctx.lineWidth = overrides[`${plotKey}.linewidth`] ?? h.linewidth ?? 1;
      const lStyle = overrides[`${plotKey}.linestyle`] ?? (h.linestyle === 'dashed' ? 2 : h.linestyle === 'dotted' ? 1 : 0);
      ctx.setLineDash(lStyle === 2 ? [6, 4] : lStyle === 1 ? [2, 3] : []);
      ctx.beginPath();
      ctx.moveTo(chartX, y);
      ctx.lineTo(chartX + chartW, y);
      ctx.stroke();
      ctx.restore();
    }

    // Series plots
    drawSeriesPlots(
      ctx,
      sBars,
      study.lineSeries,
      overrides,
      timeToX,
      priceToY,
      chartX,
      chartY,
      chartW,
      chartH,
      barStepCss
    );
  }

  // 4. Pine line.new()
  if (pinePayload.lines && pinePayload.lines.length > 0) {
    for (const ln of pinePayload.lines) {
      const x1 = ln.xloc === 'bar_time' ? timeToX(barTimeToSeconds(ln.x1)) : barIndexToX(ln.x1);
      const x2 = ln.xloc === 'bar_time' ? timeToX(barTimeToSeconds(ln.x2)) : barIndexToX(ln.x2);
      const y1 = priceToY(ln.y1);
      const y2 = priceToY(ln.y2);
      if (x1 === null || x2 === null || y1 === null || y2 === null) continue;

      let dx1 = x1;
      let dy1 = y1;
      let dx2 = x2;
      let dy2 = y2;
      const ext = ln.extend || 'none';
      if (ext !== 'none' && Math.abs(x2 - x1) > 0.001) {
        const slope = (y2 - y1) / (x2 - x1);
        const leftFirst = x1 <= x2;
        let lx = leftFirst ? x1 : x2;
        let ly = leftFirst ? y1 : y2;
        let rx = leftFirst ? x2 : x1;
        let ry = leftFirst ? y2 : y1;
        if (ext === 'left' || ext === 'both') {
          ly += slope * (chartX - 10 - lx);
          lx = chartX - 10;
        }
        if (ext === 'right' || ext === 'both') {
          ry += slope * (chartX + chartW + 10 - rx);
          rx = chartX + chartW + 10;
        }
        dx1 = lx;
        dy1 = ly;
        dx2 = rx;
        dy2 = ry;
      }

      ctx.save();
      ctx.strokeStyle = ln.color || '#2962ff';
      ctx.lineWidth = ln.width || 1;
      ctx.setLineDash(ln.style === 'dashed' ? [6, 4] : ln.style === 'dotted' ? [2, 3] : []);
      ctx.beginPath();
      ctx.moveTo(dx1, dy1);
      ctx.lineTo(dx2, dy2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 5. Pine box.new()
  if (pinePayload.boxes && pinePayload.boxes.length > 0) {
    for (const box of pinePayload.boxes) {
      const x1 = box.xloc === 'bar_time' ? timeToX(barTimeToSeconds(box.x1)) : barIndexToX(box.x1);
      const x2 = box.xloc === 'bar_time' ? timeToX(barTimeToSeconds(box.x2)) : barIndexToX(box.x2);
      const y1 = priceToY(box.y1);
      const y2 = priceToY(box.y2);
      if (x1 === null || x2 === null || y1 === null || y2 === null) continue;

      let leftX = Math.min(x1, x2);
      let rightX = Math.max(x1, x2);
      if (box.extend === 'left' || box.extend === 'both') leftX = chartX - 10;
      if (box.extend === 'right' || box.extend === 'both') rightX = chartX + chartW + 10;
      const topY = Math.min(y1, y2);
      const boxW = Math.max(1, rightX - leftX);
      const boxH = Math.abs(y2 - y1);

      ctx.save();
      ctx.setLineDash(box.style === 'dashed' ? [6, 6] : box.style === 'dotted' ? [2, 2] : []);
      ctx.fillStyle = box.bgcolor || 'rgba(41, 98, 255, 0.2)';
      ctx.fillRect(leftX, topY, boxW, boxH);
      ctx.strokeStyle = box.color || '#2962ff';
      ctx.lineWidth = box.width || 1;
      ctx.strokeRect(leftX, topY, boxW, boxH);
      if (box.text) {
        ctx.fillStyle = box.textColor || '#ffffff';
        ctx.font = '11px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(box.text, leftX + boxW / 2, topY + boxH / 2);
      }
      ctx.restore();
    }
  }

  // 6. Pine plotshape / plotchar / plotarrow (main-pane / overlay scripts only; sub-pane shapes render in their own pane)
  const paneScriptIds = new Set(studySnapshots.filter((s) => s.kind === 'pane').map((s) => s.scriptId));
  if (pinePayload.shapes && pinePayload.shapes.length > 0) {
    const mainShapes = pinePayload.shapes.filter((shp) => !shp.scriptId || !paneScriptIds.has(shp.scriptId));
    drawPineShapes(ctx, mainShapes, timeToX, priceToY, { x: chartX, y: chartY, width: chartW, height: chartH });
  }

  // 7. Pine label.new() callouts
  if (pinePayload.labels && pinePayload.labels.length > 0) {
    drawPineLabels(ctx, pinePayload.labels, timeToX, priceToY, chartX, chartW, chartY, chartH);
  }

  // 8. Paper position & order lines inside chart rect
  for (const ln of adapterLines) {
    const y = priceToY(ln.price);
    if (y === null || y < chartY - 4 || y > chartY + chartH + 4) continue;
    ctx.save();
    ctx.strokeStyle = ln.color;
    ctx.lineWidth = ln.lineWidth || 1;
    ctx.setLineDash(ln.lineStyle === 1 ? [6, 4] : ln.lineStyle === 2 ? [2, 3] : []);
    ctx.beginPath();
    ctx.moveTo(chartX, y);
    ctx.lineTo(chartX + chartW, y);
    ctx.stroke();
    if (ln.text || ln.quantity) {
      ctx.font = '600 10px Inter, sans-serif';
      const padX = 6;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 1;
      ctx.setLineDash([]);
      let right = chartX + chartW - 10;
      for (const text of [ln.quantity, ln.text]) {
        if (!text) continue;
        const w = ctx.measureText(text).width + padX * 2;
        roundRectPath(ctx, right - w, y - 9, w, 18, 3);
        ctx.fillStyle = ln.bodyBackgroundColor ?? ln.color;
        ctx.fill();
        ctx.strokeStyle = ln.bodyBorderColor ?? ln.color;
        ctx.stroke();
        ctx.fillStyle = ln.bodyTextColor ?? '#ffffff';
        ctx.fillText(text, right - w / 2, y);
        right -= w + 2;
      }
    }
    ctx.restore();
  }

  // 8b. Execution shapes (PLAT03 — stacked non-overlapping per bar)
  const executions = state.executions ?? [];
  if (executions.length > 0) {
    renderExecutionShapes(ctx, executions, {
      timeToX,
      priceToY,
      width: chartX + chartW,
      height: chartY + chartH,
      barKeyForTime: activeBars.length > 0
        ? (tSec: number) => {
            const frac = barTimeToFractionalIndex(activeBars, tSec);
            return frac !== null ? String(Math.round(frac)) : String(tSec);
          }
        : undefined,
    });
  }

  // 9. Interactive User Drawings (clipped inside chart rect)
  const drawingProjection: ChannelToolProjection = {
    timeToX,
    priceToY,
    xToTime: (x) => {
      const t = typeof chart.x_to_time === 'function' ? chart.x_to_time(x * dpr) : Number.NaN;
      return Number.isFinite(t) ? t : null;
    },
    yToPrice: (y) => {
      const p = typeof chart.y_to_price === 'function' ? chart.y_to_price(y * dpr) : Number.NaN;
      return Number.isFinite(p) ? p : null;
    },
    timeToBarIndex,
    barIndexToX,
    viewport: { left: chartX, top: chartY, right: chartX + chartW, bottom: chartY + chartH },
  };
  const shapeViewport: ShapeNoteViewport = { x: chartX, y: chartY, width: chartW, height: chartH, dpr: 1 };
  let cachedRegressionBars: RegressionBar[] | null = null;
  const getRegressionBars = (): RegressionBar[] => {
    if (!cachedRegressionBars) {
      cachedRegressionBars = activeBars.map((b) => ({
        timeSec: barTimeToSeconds(b.time),
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
      }));
    }
    return cachedRegressionBars;
  };

  const rightPriceLabels: Array<{ y: number; text: string; color: string }> = [];
  const rustHandlesDrawings = typeof (chart as unknown as { upsert_drawing?: unknown }).upsert_drawing === 'function';
  const allDrawings = draftDrawing ? [...drawings, draftDrawing] : drawings;
  for (let i = 0; i < allDrawings.length; i++) {
    const d = allDrawings[i];
    if (d.hidden) continue;
    const isDraft = Boolean(draftDrawing && i === allDrawings.length - 1);
    const isSelected = (d.id === selectedDrawingId || selectedDrawingIds.includes(d.id)) && !d.locked;
    drawInteractiveShape(
      ctx,
      d,
      isDraft,
      isSelected,
      theme,
      timeToX,
      priceToY,
      activeBars,
      fanProjection,
      drawingProjection,
      shapeViewport,
      getRegressionBars,
      chartX,
      chartY,
      chartW,
      chartH,
      rightPriceLabels,
      (price) => formatSymbolPrice(price, state.symbolMetadata, state.priceLocale ?? 'en-US'),
      rustHandlesDrawings && !isDraft
    );
    if (isSelected) {
      ctx.save();
      for (const point of d.points) {
        const x = timeToX(point.timeSec), y = priceToY(point.price);
        if (x === null || y === null) continue;
        ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fillStyle = theme === 'dark' ? '#131722' : '#fff'; ctx.fill();
        ctx.strokeStyle = '#2962ff'; ctx.lineWidth = 2; ctx.stroke();
      }
      ctx.restore();
    }
  }

  // 10. Non-overlay Pine Sub-Pane (oscillators like RSI / MACD / ATR)
  const paneStudies = studySnapshots.filter((s) => s.kind === 'pane');
  if (!state.paneLayout && paneStudies.length > 0 && !subPaneCollapsed && chartH >= 160) {
    drawSubPaneStudies(
      ctx,
      paneStudies,
      theme,
      timeToX,
      chartX,
      chartY,
      chartW,
      chartH,
      barStepCss
    );
  }

  ctx.restore(); // End chart_rect clip

  if (state.paneLayout) {
    drawPaneLayout(ctx, state.paneLayout, paneStudies, theme, timeToX, barStepCss, pinePayload.fills, state.studyValueScales, pinePayload.shapes);
    drawStudyCrosshair(ctx, state, timeToX, barStepCss, totalH);
  }

  // 11. Right-axis price badges for horizontal lines (drawn outside chart_rect clip onto price axis)
  const axisX = chartX + chartW;
  const axisW = Math.max(48, totalW - axisX);
  const placedTagYs: number[] = [];
  for (const tag of rightPriceLabels) {
    if (tag.y < chartY + 8 || tag.y > chartY + chartH - 8) continue;
    if (placedTagYs.some(py => Math.abs(py - tag.y) < 21)) continue;
    placedTagYs.push(tag.y);
    ctx.save();
    ctx.fillStyle = tag.color;
    roundRectPath(ctx, axisX + 2, tag.y - 10, Math.min(axisW - 4, 72), 20, 3);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 11px Inter, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tag.text, axisX + 2 + Math.min(axisW - 4, 72) / 2, tag.y);
    ctx.restore();
  }

  // 12. UDF Bar Countdown badge directly below the last-price badge on the price axis
  if (state.countdownLabel && bars.length > 0 && chartH > 40) {
    const lastBar = bars[bars.length - 1];
    const source = mainSeriesSource(chart);
    const lastY = priceToY(lastBar[source]);
    if (lastY !== null && Number.isFinite(lastY)) {
      const badgeW = Math.min(Math.max(40, axisW - 4), 72);
      const badgeH = 18;
      const badgeTop = Math.max(chartY + 2, Math.min(chartY + chartH - badgeH - 2, lastY + 11.5));
      ctx.save();
      ctx.fillStyle = lastBar.close >= lastBar.open ? '#067d69' : '#c92a37';
      roundRectPath(ctx, axisX + 2, badgeTop, badgeW, badgeH, 3);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 10px Inter, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(state.countdownLabel, axisX + 2 + badgeW / 2, badgeTop + badgeH / 2);
      ctx.restore();
    }
  }

  ctx.restore();
}

/**
 * Binary-searches `bars` to find the `[start, end)` index range whose screen X falls within
 * `[minX, maxX]` (with 1-bar padding on each side for continuous line/fill entry/exit).
 * Reduces per-frame Wasm `time_to_x` / `price_to_y` calls from O(N_total) to O(log N + N_visible).
 */
function findVisibleBarRange(
  bars: Bar[],
  len: number,
  timeToX: (t: number) => number | null,
  minX: number,
  maxX: number
): [number, number] {
  if (len <= 0) return [0, 0];
  if (len <= 64) return [0, len];

  // Find first index where x >= minX
  let lo = 0;
  let hi = len - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const x = timeToX(barTimeToSeconds(bars[mid].time));
    if (x === null || x < minX) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  const start = Math.max(0, lo - 2);

  // Find last index where x <= maxX
  lo = start;
  hi = len - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    const x = timeToX(barTimeToSeconds(bars[mid].time));
    if (x === null || x > maxX) {
      hi = mid - 1;
    } else {
      lo = mid;
    }
  }
  const end = Math.min(len, lo + 3);
  return [start, end];
}

function drawSeriesPlots(
  ctx: CanvasRenderingContext2D,
  sBars: Bar[],
  lineSeries: RustStudyPlotSnapshot['lineSeries'],
  overrides: Record<string, any>,
  timeToX: (t: number) => number | null,
  priceToY: (p: number) => number | null,
  chartX: number,
  chartY: number,
  chartW: number,
  chartH: number,
  barStepCss: number
) {
  if (!sBars.length) return;
  const baselineY = chartY + chartH;
  const [visStart, visEnd] = findVisibleBarRange(
    sBars,
    sBars.length,
    timeToX,
    chartX - 40,
    chartX + chartW + 40
  );

  for (let p = 0; p < lineSeries.length; p++) {
    const series = lineSeries[p];
    const plotKey = `plot ${p + 1}`;
    const baseColor =
      overrides[`${plotKey}.color`] ||
      series.color ||
      DEFAULT_PLOT_PALETTE[p % DEFAULT_PLOT_PALETTE.length];
    const lineWidth = overrides[`${plotKey}.linewidth`] ?? 2;
    const plotType: string = overrides[`${plotKey}.plottype`] || 'line';
    const len = Math.min(sBars.length, series.values.length);
    const startIdx = Math.min(visStart, len);
    const endIdx = Math.min(visEnd, len);
    if (startIdx >= endIdx) continue;

    ctx.save();
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = baseColor;
    ctx.fillStyle = baseColor;

    if (plotType === 'histogram' || plotType === 'columns') {
      const zeroY = priceToY(0) ?? baselineY;
      const barW = Math.max(1.5, barStepCss * 0.65);
      for (let i = startIdx; i < endIdx; i++) {
        const v = series.values[i];
        if (v === null || v === undefined || !Number.isFinite(v)) continue;
        const x = timeToX(barTimeToSeconds(sBars[i].time));
        const y = priceToY(v);
        if (x === null || y === null || x < chartX - 10 || x > chartX + chartW + 10) continue;
        ctx.fillStyle = series.colors?.[i] || baseColor;
        const top = Math.min(y, zeroY);
        const h = Math.max(1, Math.abs(zeroY - y));
        ctx.fillRect(x - barW / 2, top, barW, h);
      }
      ctx.restore();
      continue;
    }

    if (plotType === 'circles' || plotType === 'cross') {
      const r = Math.max(2, lineWidth + 0.5);
      for (let i = startIdx; i < endIdx; i++) {
        const v = series.values[i];
        if (v === null || v === undefined || !Number.isFinite(v)) continue;
        const x = timeToX(barTimeToSeconds(sBars[i].time));
        const y = priceToY(v);
        if (x === null || y === null || x < chartX - 10 || x > chartX + chartW + 10) continue;
        const c = series.colors?.[i] || baseColor;
        ctx.fillStyle = c;
        ctx.strokeStyle = c;
        if (plotType === 'circles') {
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.moveTo(x - r, y);
          ctx.lineTo(x + r, y);
          ctx.moveTo(x, y - r);
          ctx.lineTo(x, y + r);
          ctx.stroke();
        }
      }
      ctx.restore();
      continue;
    }

    // Line / area / step_line / line_with_breaks: batch consecutive same-color segments into a single stroke
    let prevPt: { x: number; y: number } | null = null;
    let activeStrokeColor: string | null = null;
    let pathOpen = false;
    const flushPath = () => {
      if (pathOpen) {
        ctx.stroke();
        pathOpen = false;
      }
    };

    for (let i = startIdx; i < endIdx; i++) {
      const v = series.values[i];
      if (v === null || v === undefined || !Number.isFinite(v)) {
        flushPath();
        prevPt = null;
        continue;
      }
      const x = timeToX(barTimeToSeconds(sBars[i].time));
      const y = priceToY(v);
      if (x === null || y === null) {
        flushPath();
        prevPt = null;
        continue;
      }
      const c = series.colors?.[i] || baseColor;
      if (prevPt && !(x < chartX - 40 && prevPt.x < chartX - 40) && !(x > chartX + chartW + 40 && prevPt.x > chartX + chartW + 40)) {
        if (!pathOpen || activeStrokeColor !== c) {
          flushPath();
          ctx.strokeStyle = c;
          activeStrokeColor = c;
          ctx.beginPath();
          ctx.moveTo(prevPt.x, prevPt.y);
          pathOpen = true;
        }
        if (plotType === 'step_line') {
          ctx.lineTo(x, prevPt.y);
        }
        ctx.lineTo(x, y);
      } else {
        flushPath();
      }
      prevPt = { x, y };
    }
    flushPath();
    ctx.restore();
  }
}

/** Draw independent study panes outside the Rust main viewport. */
export function getStudyPaneScale(
  study: RustStudyPlotSnapshot,
  plot: { x: number; y: number; width: number; height: number },
  timeToX: (time: number) => number | null,
  barStepCss: number,
  scaleState?: StudyValueScaleState | null,
) {
  const values: number[] = study.hlines.map(h => h.price);
  for (const [index, series] of study.lineSeries.entries()) {
    const plotType = study.overrides?.[`plot ${index + 1}.plottype`];
    let hasVisibleValue = false;
    for (let i = 0; i < Math.min(study.bars.length, series.values.length); i++) {
      const value = series.values[i];
      const x = timeToX(barTimeToSeconds(study.bars[i].time));
      if (value != null && Number.isFinite(value) && x !== null && x >= plot.x - barStepCss && x <= plot.x + plot.width + barStepCss) { values.push(value); hasVisibleValue = true; }
    }
    if (hasVisibleValue && (plotType === 'histogram' || plotType === 'columns')) values.push(0);
  }
  const pad = Math.min(12, plot.height / 4);
  return resolveStudyValueScale(values, { ...plot, y: plot.y + pad, height: Math.max(0, plot.height - 2 * pad) }, scaleState);
}

/** Invert the exact padded scale used by the study renderer. */
export function studyValueAtY(scale: { min: number; max: number } | null, plot: { y: number; height: number }, y: number): number | null {
  const pad = Math.min(12, plot.height / 4);
  const height = plot.height - 2 * pad;
  if (!scale || height <= 0 || !Number.isFinite(y) || y < plot.y || y >= plot.y + plot.height) return null;
  return scale.max - (y - plot.y - pad) / height * (scale.max - scale.min);
}

function drawStudyCrosshair(ctx: CanvasRenderingContext2D, state: OverlayRenderState, timeToX: (time: number) => number | null, spacing: number, totalHeight: number): void {
  const hover = state.studyCrosshair;
  const pane = state.paneLayout?.panes.find(p => p.id === hover?.paneId && p.scriptId !== null && !p.collapsed);
  if (!hover || !pane) return;
  const plot = pane.plotBounds, axis = pane.axisBounds;
  const x = timeToX(hover.timeSec), y = hover.y;
  if (x === null || x < plot.x || x >= plot.x + plot.width || y < plot.y || y >= plot.y + plot.height) return;
  const study = state.studySnapshots.find(s => s.scriptId === pane.scriptId);
  const scale = study ? getStudyPaneScale(study, plot, timeToX, spacing, state.studyValueScales?.[pane.id]) : null;
  const value = studyValueAtY(scale, plot, y);
  ctx.save();
  ctx.strokeStyle = state.theme === 'dark' ? '#9598a1' : '#6a6d78';
  ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.rect(plot.x, plot.y, plot.width, plot.height); ctx.clip();
  ctx.beginPath(); ctx.moveTo(x, plot.y); ctx.lineTo(x, plot.y + plot.height); ctx.moveTo(plot.x, y); ctx.lineTo(plot.x + plot.width, y); ctx.stroke();
  ctx.restore();
  ctx.save(); ctx.font = '11px Inter, monospace'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#4c525e';
  if (value !== null && axis.width > 0) {
    const labelY = Math.max(axis.y, Math.min(y - 10, axis.y + axis.height - 20));
    ctx.fillRect(axis.x, labelY, axis.width, Math.min(20, axis.height));
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText(formatPriceBadge(value), axis.x + axis.width / 2, labelY + 10, axis.width);
  }
  const date = new Date(hover.timeSec * 1000);
  if (Number.isFinite(date.getTime()) && totalHeight >= 20) {
    const zone = state.timezone ?? 'Etc/UTC';
    const label = formatDateTimeInput(hover.timeSec, zone).replace('T', ' ') + ' ' + zone;
    const width = Math.min(plot.width, ctx.measureText(label).width + 10);
    const left = Math.max(plot.x, Math.min(x - width / 2, plot.x + plot.width - width));
    ctx.fillStyle = '#4c525e'; ctx.fillRect(left, totalHeight - 24, width, 20);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText(label, left + width / 2, totalHeight - 14, width);
  }
  ctx.restore();
}

/** A fill is produced only on full Pine execution; never display it against a newer frame. */
function fillFrameMatches(fill: PineOverlayFill, study: RustStudyPlotSnapshot): boolean {
  if (!fill.colors && !fill.series1 && !fill.series2) return true;
  if (fill.bars.length !== study.bars.length) return false;
  const same = (a: number, b: number) => a === b || (Number.isNaN(a) && Number.isNaN(b));
  return fill.bars.every((bar, i) => {
    const other = study.bars[i];
    return other && same(bar.time, other.time) && same(bar.open, other.open) && same(bar.high, other.high) &&
      same(bar.low, other.low) && same(bar.close, other.close) && same(bar.volume, other.volume);
  });
}

function drawPaneFills(
  ctx: CanvasRenderingContext2D, fills: PineOverlayFill[],
  timeToX: (t: number) => number | null, valueToY: (v: number) => number | null,
  plot: { x: number; y: number; width: number; height: number }, spacing: number,
): void {
  for (const fill of fills) {
    const constant = fill.hlinePrice1 !== undefined && fill.hlinePrice2 !== undefined;
    if (constant && !fill.colors) {
      const y1 = valueToY(fill.hlinePrice1!), y2 = valueToY(fill.hlinePrice2!);
      if (y1 !== null && y2 !== null) {
        ctx.fillStyle = fill.color;
        ctx.fillRect(plot.x, Math.min(y1, y2), plot.width, Math.abs(y2 - y1));
      }
      continue;
    }
    let previous: { x: number; y1: number; y2: number; color: string } | null = null;
    for (let i = 0; i < fill.bars.length; i++) {
      const x = timeToX(barTimeToSeconds(fill.bars[i].time));
      const v1 = fill.series1 ? fill.series1[i] : fill.hlinePrice1;
      const v2 = fill.series2 ? fill.series2[i] : fill.hlinePrice2;
      const color = fill.colors ? fill.colors[i] : fill.color;
      if (x === null || v1 == null || v2 == null || !Number.isFinite(v1) || !Number.isFinite(v2) || !color) { previous = null; continue; }
      const y1 = valueToY(v1), y2 = valueToY(v2);
      if (y1 === null || y2 === null) { previous = null; continue; }
      if (constant) {
        if (x >= plot.x - spacing && x <= plot.x + plot.width + spacing) {
          ctx.fillStyle = color;
          ctx.fillRect(x - spacing / 2, Math.min(y1, y2), spacing, Math.abs(y2 - y1));
        }
      } else if (previous && x >= plot.x - spacing && previous.x <= plot.x + plot.width + spacing) {
        ctx.fillStyle = previous.color;
        ctx.beginPath(); ctx.moveTo(previous.x, previous.y1); ctx.lineTo(x, y1);
        ctx.lineTo(x, y2); ctx.lineTo(previous.x, previous.y2); ctx.closePath(); ctx.fill();
      }
      previous = { x, y1, y2, color };
    }
  }
}

function drawPaneLayout(
  ctx: CanvasRenderingContext2D,
  layout: PaneLayout,
  studies: RustStudyPlotSnapshot[],
  theme: 'dark' | 'light',
  timeToX: (t: number) => number | null,
  barStepCss: number,
  fills: PineOverlayFill[],
  studyValueScales?: StudyValueScaleMap,
  shapes: PineOverlayShape[] = [],
): void {
  const dark = theme === 'dark';
  const background = dark ? '#131722' : '#ffffff';
  const border = dark ? '#2a2e39' : '#e0e3eb';
  const text = dark ? '#b2b5be' : '#6a6d78';
  for (const pane of layout.panes) {
    if (pane.scriptId === null) continue;
    const { bounds, plotBounds: plot, axisBounds: axis } = pane;
    if (bounds.width <= 0 || bounds.height <= 0) continue;
    ctx.save();
    ctx.beginPath(); ctx.rect(bounds.x, bounds.y, bounds.width, bounds.height); ctx.clip();
    ctx.fillStyle = background; ctx.fillRect(bounds.x, bounds.y, bounds.width, bounds.height);
    const study = studies.find(s => s.scriptId === pane.scriptId);
    if (!study || pane.collapsed || plot.width <= 0 || plot.height <= 0) { ctx.restore(); continue; }
    const scale = getStudyPaneScale(study, plot, timeToX, barStepCss, studyValueScales?.[pane.id]);
    if (scale) {
      ctx.save();
      ctx.beginPath(); ctx.rect(plot.x, plot.y, plot.width, plot.height); ctx.clip();
      drawPaneFills(ctx, fills.filter(f => f.scriptId === study.scriptId && fillFrameMatches(f, study)), timeToX, scale.valueToY, plot, barStepCss);
      study.hlines.forEach((h, i) => {
        const y = scale.valueToY(h.price);
        if (y === null) return;
        const key = `plot ${study.lineSeries.length + i + 1}`;
        const overrides = study.overrides || {};
        ctx.save();
        ctx.strokeStyle = overrides[`${key}.color`] || h.color || '#787b86';
        ctx.lineWidth = overrides[`${key}.linewidth`] ?? h.linewidth ?? 1;
        const style = overrides[`${key}.linestyle`] ?? (h.linestyle === 'dashed' ? 2 : h.linestyle === 'dotted' ? 1 : 0);
        ctx.setLineDash(style === 2 ? [6, 4] : style === 1 ? [2, 3] : []);
        ctx.beginPath(); ctx.moveTo(plot.x, y); ctx.lineTo(plot.x + plot.width, y); ctx.stroke();
        ctx.restore();
      });
      drawSeriesPlots(ctx, study.bars, study.lineSeries, study.overrides || {}, timeToX,
        scale.valueToY, plot.x, plot.y, plot.width, plot.height, barStepCss);
      if (shapes.length > 0) {
        drawPineShapes(ctx, shapes.filter(s => s.scriptId === study.scriptId), timeToX, scale.valueToY, plot);
      }
      ctx.restore();
      if (axis.width > 0) {
        ctx.save();
        ctx.beginPath(); ctx.rect(axis.x, axis.y, axis.width, axis.height); ctx.clip();
        ctx.strokeStyle = border; ctx.beginPath(); ctx.moveTo(axis.x, axis.y); ctx.lineTo(axis.x, axis.y + axis.height); ctx.stroke();

        // Collect deduplicated, non-overlapping colored last-value badges for sub-pane plots
        const badgeH = 18;
        const placedBadges: Array<{ top: number; text: string; color: string }> = [];
        const seenYs: number[] = [];
        const overrides = study.overrides || {};
        for (let p = 0; p < study.lineSeries.length; p++) {
          const series = study.lineSeries[p];
          const plotKey = `plot ${p + 1}`;
          if (overrides[`${plotKey}.display`] === 0) continue;
          let lastVal: number | null = null;
          for (let idx = series.values.length - 1; idx >= 0; idx--) {
            const v = series.values[idx];
            if (v !== null && v !== undefined && Number.isFinite(v)) { lastVal = v; break; }
          }
          if (lastVal === null) continue;
          const rawY = scale.valueToY(lastVal);
          if (rawY === null || !Number.isFinite(rawY) || rawY < axis.y || rawY > axis.y + axis.height) continue;
          if (seenYs.some(py => Math.abs(py - rawY) < 2)) continue;
          seenYs.push(rawY);
          const maxTop = Math.max(axis.y, axis.y + axis.height - badgeH);
          const idealTop = Math.max(axis.y, Math.min(maxTop, rawY - badgeH / 2));
          const step = badgeH + 1;
          let chosenTop: number | null = null;
          for (const off of [0, step, -step, step * 2, -step * 2]) {
            const cand = idealTop + off;
            if (cand < axis.y || cand > maxTop) continue;
            if (placedBadges.some(b => cand < b.top + badgeH && cand + badgeH > b.top)) continue;
            chosenTop = cand;
            break;
          }
          if (chosenTop !== null) {
            placedBadges.push({
              top: chosenTop,
              text: formatPriceBadge(lastVal),
              color: String(overrides[`${plotKey}.color`] || series.color || DEFAULT_PLOT_PALETTE[p % DEFAULT_PLOT_PALETTE.length]),
            });
          }
        }

        ctx.font = '500 10px Inter, monospace'; ctx.fillStyle = text;
        ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
        for (let i = 0; i <= 2; i++) {
          const value = scale.max - (scale.max - scale.min) * i / 2;
          const y = scale.valueToY(value);
          if (y === null) continue;
          if (placedBadges.some(b => y - 6 < b.top + badgeH && y + 6 > b.top)) continue;
          ctx.fillText(formatPriceBadge(value), axis.x + axis.width - 4, y);
        }

        for (const b of placedBadges) {
          ctx.fillStyle = b.color;
          roundRectPath(ctx, axis.x + 2, b.top, Math.max(24, axis.width - 4), badgeH, 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = '600 10px Inter, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(b.text, axis.x + axis.width / 2, b.top + badgeH / 2, Math.max(20, axis.width - 6));
        }
        ctx.restore();
      }
    }
    ctx.restore();
  }
  ctx.fillStyle = border;
  for (const divider of layout.dividers) {
    const b = divider.bounds;
    ctx.fillRect(b.x, b.y, b.width, b.height);
  }
}

function drawSubPaneStudies(
  ctx: CanvasRenderingContext2D,
  paneStudies: RustStudyPlotSnapshot[],
  theme: 'dark' | 'light',
  timeToX: (t: number) => number | null,
  chartX: number,
  chartY: number,
  chartW: number,
  chartH: number,
  barStepCss: number
) {
  const paneH = Math.min(180, Math.max(96, Math.round(chartH * 0.26)));
  const paneTop = chartY + chartH - paneH;
  const isDark = theme === 'dark';

  ctx.save();
  ctx.fillStyle = isDark ? 'rgba(19, 23, 34, 0.90)' : 'rgba(255, 255, 255, 0.92)';
  ctx.fillRect(chartX, paneTop, chartW, paneH);

  ctx.strokeStyle = isDark ? '#2a2e39' : '#e0e3eb';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(chartX, paneTop);
  ctx.lineTo(chartX + chartW, paneTop);
  ctx.stroke();

  const innerPad = 14;
  const plotTop = paneTop + innerPad;
  const plotH = Math.max(24, paneH - innerPad * 2);

  // Split horizontally if multiple pane studies, or share if 1
  const count = paneStudies.length;
  const sliceH = plotH / count;

  for (let sIdx = 0; sIdx < count; sIdx++) {
    const study = paneStudies[sIdx];
    const sTop = plotTop + sIdx * sliceH;
    const sBot = sTop + sliceH - (count > 1 ? 8 : 0);
    const sBars = study.bars;
    const overrides = study.overrides || {};

    let minV = Infinity;
    let maxV = -Infinity;
    for (const h of study.hlines) {
      if (Number.isFinite(h.price)) {
        minV = Math.min(minV, h.price);
        maxV = Math.max(maxV, h.price);
      }
    }
    for (const ser of study.lineSeries) {
      for (let i = 0; i < Math.min(sBars.length, ser.values.length); i++) {
        const v = ser.values[i];
        if (v === null || v === undefined || !Number.isFinite(v)) continue;
        const x = timeToX(barTimeToSeconds(sBars[i].time));
        if (x === null || x < chartX - barStepCss || x > chartX + chartW + barStepCss) continue;
        minV = Math.min(minV, v);
        maxV = Math.max(maxV, v);
      }
    }

    if (!Number.isFinite(minV) || !Number.isFinite(maxV)) continue;
    if (Math.abs(maxV - minV) < 1e-9) {
      minV -= 1;
      maxV += 1;
    }

    const valToY = (val: number): number | null => {
      if (!Number.isFinite(val)) return null;
      const t = (val - minV) / (maxV - minV);
      return sBot - t * (sBot - sTop);
    };

    for (let hIdx = 0; hIdx < study.hlines.length; hIdx++) {
      const h = study.hlines[hIdx];
      const y = valToY(h.price);
      if (y === null) continue;
      ctx.save();
      ctx.strokeStyle = h.color || '#787b86';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(chartX, y);
      ctx.lineTo(chartX + chartW, y);
      ctx.stroke();
      ctx.restore();
    }

    drawSeriesPlots(
      ctx,
      sBars,
      study.lineSeries,
      overrides,
      timeToX,
      valToY,
      chartX,
      sTop,
      chartW,
      sBot - sTop,
      barStepCss
    );

    // Draw min / max / last value labels on right inside sub-pane
    const lastSeries = study.lineSeries[0];
    let lastVal: number | null = null;
    if (lastSeries) {
      for (let i = lastSeries.values.length - 1; i >= 0; i--) {
        const v = lastSeries.values[i];
        if (v !== null && v !== undefined && Number.isFinite(v)) {
          lastVal = v;
          break;
        }
      }
    }

    ctx.save();
    ctx.font = '500 10px Inter, monospace';
    ctx.fillStyle = isDark ? '#787b86' : '#6a6d78';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(maxV.toFixed(2), chartX + chartW - 6, sTop);
    ctx.textBaseline = 'bottom';
    ctx.fillText(minV.toFixed(2), chartX + chartW - 6, sBot);
    if (lastVal !== null) {
      ctx.fillStyle = '#2962ff';
      ctx.textBaseline = 'middle';
      ctx.fillText(lastVal.toFixed(2), chartX + chartW - 6, (sTop + sBot) / 2);
    }
    ctx.restore();
  }

  ctx.restore();
}

function drawPineShapes(
  ctx: CanvasRenderingContext2D,
  shapes: PineOverlayShape[],
  timeToX: (t: number) => number | null,
  priceToY: (p: number) => number | null,
  bounds: { x: number; y: number; width: number; height: number }
): void {
  for (const shp of shapes) {
    const x = timeToX(shp.time);
    const y =
      shp.location === 'bottom'
        ? bounds.y + bounds.height - 18
        : shp.location === 'top'
          ? bounds.y + 18
          : priceToY(shp.price);
    if (x === null || y === null || x < bounds.x - 30 || x > bounds.x + bounds.width + 30) continue;

    const sName = (shp.shape || 'triangle_up').toLowerCase();
    const color = shp.color || '#2962ff';
    const r =
      shp.size === 'tiny' ? 3.5 : shp.size === 'small' ? 5 : shp.size === 'large' ? 8.5 : shp.size === 'huge' ? 11 : 6.5;

    ctx.save();
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    if (sName === 'char') {
      ctx.font = `700 ${Math.round(r * 2.2)}px Inter, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(shp.char || shp.text || '•', x, y);
    } else if (sName.includes('circle')) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    } else if (sName.includes('square')) {
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    } else if (sName.includes('down')) {
      ctx.beginPath();
      ctx.moveTo(x, y + r);
      ctx.lineTo(x - r, y - r * 0.85);
      ctx.lineTo(x + r, y - r * 0.85);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.lineTo(x - r, y + r * 0.85);
      ctx.lineTo(x + r, y + r * 0.85);
      ctx.closePath();
      ctx.fill();
    }

    if (shp.text && sName !== 'char') {
      ctx.fillStyle = shp.textColor || color;
      ctx.font = '600 10px Inter, sans-serif';
      ctx.textAlign = 'center';
      const isBelow = shp.location === 'belowbar' || shp.location === 'bottom' || sName.includes('up');
      ctx.textBaseline = isBelow ? 'top' : 'bottom';
      ctx.fillText(shp.text, x, isBelow ? y + r + 2 : y - r - 2);
    }
    ctx.restore();
  }
}

function drawPineLabels(
  ctx: CanvasRenderingContext2D,
  labels: PineOverlayLabel[],
  timeToX: (t: number) => number | null,
  priceToY: (p: number) => number | null,
  chartX: number,
  chartW: number,
  chartY: number,
  chartH: number
) {
  for (const lbl of labels) {
    const x = timeToX(lbl.time);
    const y = priceToY(lbl.price);
    if (
      x === null ||
      y === null ||
      x < chartX - 60 ||
      x > chartX + chartW + 60 ||
      y < chartY - 80 ||
      y > chartY + chartH + 80
    ) {
      continue;
    }

    const fontSize =
      lbl.size === 'tiny'
        ? 9
        : lbl.size === 'small'
          ? 10
          : lbl.size === 'large'
            ? 13
            : lbl.size === 'huge'
              ? 15
              : 11;
    ctx.save();
    ctx.font = `600 ${fontSize}px Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const lines = (lbl.text || '').split('\n');
    const lineH = fontSize + 4;
    let maxW = 0;
    for (const ln of lines) {
      maxW = Math.max(maxW, ctx.measureText(ln).width);
    }
    const padX = 8;
    const padY = 4;
    const boxW = Math.max(26, Math.ceil(maxW + padX * 2));
    const boxH = Math.ceil(lines.length * lineH + padY * 2);
    const pointerH = 6;
    const isUp = lbl.style === 'label_up';
    const isDown =
      lbl.style === 'label_down' ||
      (!isUp && lbl.style !== 'label_left' && lbl.style !== 'label_right' && lbl.style !== 'none');

    const boxY = isDown
      ? Math.round(y - pointerH - boxH)
      : isUp
        ? Math.round(y + pointerH)
        : Math.round(y - boxH / 2);
    const boxX = Math.round(x - boxW / 2);

    ctx.fillStyle = lbl.color || '#2962ff';
    roundRectPath(ctx, boxX, boxY, boxW, boxH, 4);
    ctx.fill();

    if (isDown) {
      ctx.beginPath();
      ctx.moveTo(x - 5, boxY + boxH - 0.5);
      ctx.lineTo(x + 5, boxY + boxH - 0.5);
      ctx.lineTo(x, y);
      ctx.closePath();
      ctx.fill();
    } else if (isUp) {
      ctx.beginPath();
      ctx.moveTo(x - 5, boxY + 0.5);
      ctx.lineTo(x + 5, boxY + 0.5);
      ctx.lineTo(x, y);
      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = lbl.textColor || '#ffffff';
    const startY = boxY + padY + lineH / 2;
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], x, startY + i * lineH);
    }
    ctx.restore();
  }
}

function drawAnchorDot(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawInteractiveShape(
  ctx: CanvasRenderingContext2D,
  drawing: ChartDrawing,
  isDraft: boolean,
  isSelected: boolean,
  theme: 'dark' | 'light',
  timeToX: (t: number) => number | null,
  priceToY: (p: number) => number | null,
  bars: Bar[],
  fanProjection: FanProjection,
  drawingProjection: ChannelToolProjection,
  shapeViewport: ShapeNoteViewport,
  getRegressionBars: () => RegressionBar[],
  chartX: number,
  chartY: number,
  chartW: number,
  chartH: number,
  rightPriceLabels: Array<{ y: number; text: string; color: string }>,
  formatDrawingPrice: (price: number) => string,
  rustHandlesRect = false
) {
  // Delegate Wave 1 D03–D10 drawing tool families before legacy switch
  const toolId = String(drawing.type);

  if (toolId === 'arrow_marker') {
    renderArrowMarker(ctx, drawing.points, drawingProjection, drawing.color || ARROW_MARKER_DEFAULT_COLOR, { dpr: shapeViewport.dpr });
    return;
  }

  const channelTool = getChannelDrawingTool(toolId);
  if (channelTool) {
    channelTool.render(
      ctx,
      drawing.points,
      drawingProjection,
      {
        color: drawing.color,
        lineWidth: drawing.lineWidth,
        lineStyle: drawing.lineStyle,
      },
      isSelected || isDraft,
      toolId === 'regression_trend' ? getRegressionBars() : undefined
    );
    return;
  }

  const fibGannTool = getFibGannDrawingTool(toolId);
  if (fibGannTool) {
    fibGannTool.render(
      ctx,
      drawing.points,
      drawingProjection,
      {
        color: drawing.color,
        lineWidth: drawing.lineWidth,
        lineStyle: drawing.lineStyle,
        reverse: drawing.reverse,
      },
      isSelected || isDraft
    );
    return;
  }

  if (isShapeNoteTool(toolId)) {
    renderShapeNoteDrawing(
      ctx,
      drawing as unknown as ShapeNoteDrawing,
      drawingProjection,
      shapeViewport,
      { selected: isSelected, isDraft, theme }
    );
    return;
  }

  if (isPatternTradeTool(toolId)) {
    renderPatternTradeDrawing(
      ctx,
      drawing as unknown as PatternTradeDrawing,
      drawingProjection,
      shapeViewport,
      { selected: isSelected, isDraft, theme, bars }
    );
    return;
  }

  const p1 = drawing.points[0];
  if (!p1) return;
  const x1 = timeToX(p1.timeSec);
  const y1 = priceToY(p1.price);
  if (x1 === null || y1 === null) return;

  const p2 = drawing.points[1];
  const x2 = p2 ? timeToX(p2.timeSec) : null;
  const y2 = p2 ? priceToY(p2.price) : null;
  const p3 = drawing.points[2];
  const x3 = p3 ? timeToX(p3.timeSec) : null;
  const y3 = p3 ? priceToY(p3.price) : null;

  ctx.save();
  ctx.strokeStyle = drawing.color;
  ctx.lineWidth = drawing.lineWidth ?? 1.6;
  ctx.setLineDash(isDraft ? [5, 4] : drawing.lineStyle === 'dashed' ? [6, 4] : drawing.lineStyle === 'dotted' ? [2, 3] : []);

  switch (drawing.type) {
    case 'dot': {
      ctx.beginPath();
      ctx.arc(x1, y1, 4, 0, Math.PI * 2);
      ctx.fillStyle = drawing.color;
      ctx.fill();
      break;
    }
    case 'price_label': {
      const bounds = priceLabelBounds({ x: x1, y: y1 });
      const centerX = x1;
      const bottom = bounds.top + bounds.height;
      // TradingView documents the default blue background/border, white 14px bold text,
      // and zero transparency. The tag placement and notch are a local approximation.
      ctx.save();
      ctx.fillStyle = drawing.color;
      ctx.strokeStyle = drawing.color;
      ctx.lineWidth = 1;
      roundRectPath(ctx, bounds.left, bounds.top, bounds.width, bounds.height, 4);
      ctx.fill(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(centerX - 5, bottom - 1);
      ctx.lineTo(centerX, y1);
      ctx.lineTo(centerX + 5, bottom - 1);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(formatDrawingPrice(p1.price), centerX, bounds.top + bounds.height / 2, bounds.width - 12);
      ctx.restore();
      break;
    }
    case 'text_note': {
      ctx.fillStyle = drawing.backgroundColor ?? (theme === 'dark' ? '#252c3b' : '#fffbea');
      ctx.fillRect(x1, y1, 180, 80);
      ctx.strokeRect(x1, y1, 180, 80);
      ctx.fillStyle = drawing.textColor ?? drawing.color;
      ctx.font = `${drawing.fontSize ?? 13}px sans-serif`;
      ctx.textBaseline = 'top';
      (drawing.text ?? '').split('\n').slice(0, 4).forEach((line, index) => ctx.fillText(line, x1 + 8, y1 + 7 + index * 17, 164));
      break;
    }
    case 'gannbox_fan': {
      if (x2 !== null && y2 !== null && x1 !== x2 && y1 !== y2) {
        // Extend rays past the chart; the overlay's plot clip trims them to the viewport.
        ctx.beginPath();
        for (const ratio of GANN_FAN_RATIOS) {
          const direction = gannFanDirection({ x: x1, y: y1 }, { x: x2, y: y2 }, ratio);
          const magnitude = Math.hypot(direction.x, direction.y);
          const length = 2 + Math.hypot(Math.max(Math.abs(chartX - x1), Math.abs(chartX + chartW - x1)),
            Math.max(Math.abs(chartY - y1), Math.abs(chartY + chartH - y1)));
          ctx.moveTo(x1, y1); ctx.lineTo(x1 + direction.x / magnitude * length, y1 + direction.y / magnitude * length);
        }
        ctx.stroke();
      }
      break;
    }
    case 'fib_speed_resist_fan': {
      if (p2 && x2 !== null && y2 !== null) {
        const levels = projectFibFanLevels([p1, p2], fanProjection, drawing.reverse ?? false);
        if (!levels) break;
        const geometry = buildFibFanGeometry(levels.anchors, levels.horizontal, levels.vertical, {
          left: chartX, top: chartY, right: chartX + chartW, bottom: chartY + chartH,
        });

        ctx.save();
        ctx.globalAlpha = 0.2;
        for (const band of geometry.bands) {
          ctx.fillStyle = band.color;
          ctx.beginPath();
          ctx.moveTo(band.points[0].x, band.points[0].y);
          for (const point of band.points.slice(1)) ctx.lineTo(point.x, point.y);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();

        ctx.save();
        ctx.strokeStyle = 'rgba(21, 56, 153, 0.8)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (const line of geometry.segments) {
          if (line.kind !== 'horizontal-grid' && line.kind !== 'vertical-grid') continue;
          ctx.moveTo(line.start.x, line.start.y);
          ctx.lineTo(line.end.x, line.end.y);
        }
        ctx.stroke();
        ctx.restore();

        ctx.font = '12px Inter, sans-serif';
        ctx.textBaseline = 'middle';
        for (const line of geometry.segments) {
          if (line.kind !== 'horizontal-fan' && line.kind !== 'vertical-fan') continue;
          const levelsForLine = line.kind === 'horizontal-fan' ? levels.horizontal : levels.vertical;
          const level = levelsForLine.find(candidate => candidate.index === line.level);
          if (!level) continue;
          ctx.strokeStyle = level.color;
          ctx.fillStyle = level.color;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(line.start.x, line.start.y);
          ctx.lineTo(line.end.x, line.end.y);
          ctx.stroke();
          const label = String(level.coefficient);
          if (line.kind === 'horizontal-fan') {
            const leftX = Math.min(x1, x2);
            const rightX = Math.max(x1, x2);
            if (leftX >= chartX && leftX <= chartX + chartW) { ctx.textAlign = 'right'; ctx.fillText(label, leftX - 5, level.coordinate); }
            if (rightX >= chartX && rightX <= chartX + chartW) { ctx.textAlign = 'left'; ctx.fillText(label, rightX + 5, level.coordinate); }
          } else {
            if (level.coordinate >= chartX && level.coordinate <= chartX + chartW) {
              ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(label, level.coordinate, Math.min(y1, y2) - 5);
              ctx.textBaseline = 'top'; ctx.fillText(label, level.coordinate, Math.max(y1, y2) + 5);
              ctx.textBaseline = 'middle';
            }
          }
        }
        drawAnchorDot(ctx, x1, y1, drawing.color);
        drawAnchorDot(ctx, x2, y2, drawing.color);
      }
      break;
    }
    case 'cross_line': {
      ctx.beginPath();
      ctx.moveTo(chartX, y1); ctx.lineTo(chartX + chartW, y1);
      ctx.moveTo(x1, chartY); ctx.lineTo(x1, chartY + chartH);
      ctx.stroke();
      break;
    }
    case 'arrow_up':
    case 'arrow_down': {
      const sign = drawing.type === 'arrow_up' ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(x1, y1 + sign * 16); ctx.lineTo(x1, y1);
      ctx.moveTo(x1 - 6, y1 + sign * 6); ctx.lineTo(x1, y1); ctx.lineTo(x1 + 6, y1 + sign * 6);
      ctx.stroke();
      break;
    }
    case 'arrow_left':
    case 'arrow_right': {
      const sign = drawing.type === 'arrow_left' ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(x1 + sign * 16, y1); ctx.lineTo(x1, y1);
      ctx.moveTo(x1 + sign * 6, y1 - 6); ctx.lineTo(x1, y1); ctx.lineTo(x1 + sign * 6, y1 + 6);
      ctx.stroke();
      break;
    }
    case 'flag': {
      renderFlagMark(ctx, { x: x1, y: y1 }, drawing.color || FLAG_MARK_DEFAULT_COLOR, shapeViewport.dpr ?? 1);
      break;
    }
    case 'ellipse': {
      if (x2 !== null && y2 !== null) {
        const rx = Math.abs(x2 - x1) / 2, ry = Math.abs(y2 - y1) / 2;
        ctx.beginPath();
        if (rx && ry) ctx.ellipse((x1 + x2) / 2, (y1 + y2) / 2, rx, ry, 0, 0, 2 * Math.PI);
        else { ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); }
        ctx.stroke();
        drawAnchorDot(ctx, x1, y1, drawing.color); drawAnchorDot(ctx, x2, y2, drawing.color);
      }
      break;
    }
    case 'fib_circles': {
      if (x2 !== null && y2 !== null) {
        const { rx, ry } = fibCircleRadii({ x: x1, y: y1 }, { x: x2, y: y2 });
        ctx.save(); ctx.setLineDash([4, 4]); ctx.strokeStyle = '#808080';
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.restore();
        ctx.font = '12px Inter, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.lineWidth = 2;
        for (let i = 0; i < FIB_CIRCLE_LEVELS.length; i++) {
          const level = FIB_CIRCLE_LEVELS[i];
          if (rx && ry && i > 0) {
            const inner = FIB_CIRCLE_LEVELS[i - 1].ratio;
            ctx.save(); ctx.globalAlpha = 0.2; ctx.fillStyle = level.color;
            ctx.beginPath(); ctx.ellipse(x1, y1, rx * level.ratio, ry * level.ratio, 0, 0, Math.PI * 2);
            ctx.ellipse(x1, y1, rx * inner, ry * inner, 0, 0, Math.PI * 2);
            ctx.fill('evenodd'); ctx.restore();
          }
          ctx.strokeStyle = level.color; ctx.fillStyle = level.color; ctx.beginPath();
          if (rx && ry) ctx.ellipse(x1, y1, rx * level.ratio, ry * level.ratio, 0, 0, Math.PI * 2);
          else { ctx.moveTo(x1 - rx * level.ratio, y1 - ry * level.ratio); ctx.lineTo(x1 + rx * level.ratio, y1 + ry * level.ratio); }
          ctx.stroke();
          ctx.fillText(String(level.ratio), x1 + rx * level.ratio + 3, y1 - 2);
        }
      }
      break;
    }
    case 'fib_timezone': {
      if (x2 !== null && y2 !== null) {
        ctx.save(); ctx.setLineDash([4, 4]); ctx.strokeStyle = '#808080'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.restore();
        ctx.font = '12px Inter, sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'; ctx.lineWidth = 2;
        for (const level of FIB_TIME_LEVELS) {
          const x = fibTimeX(x1, x2, level);
          if (!Number.isFinite(x) || x < chartX || x > chartX + chartW) continue;
          ctx.strokeStyle = level === 0 ? '#808080' : '#2962ff'; ctx.fillStyle = ctx.strokeStyle;
          ctx.beginPath(); ctx.moveTo(x, chartY); ctx.lineTo(x, chartY + chartH); ctx.stroke();
          ctx.fillText(String(level), x - 3, chartY + chartH - 3);
        }
      }
      break;
    }
    case 'fib_trend_ext': {
      if (x2 !== null && y2 !== null && x3 !== null && y3 !== null && p2 && p3) {
        const { left, right } = trendFibBounds({ x: x1, y: y1 }, { x: x2, y: y2 }, { x: x3, y: y3 });
        const levels = TREND_FIB_LEVELS.map(level => ({ ...level, price: trendFibPrice(p1.price, p2.price, p3.price, level.ratio) }))
          .map(level => ({ ...level, y: priceToY(level.price) }));
        ctx.save(); ctx.setLineDash([4, 4]); ctx.strokeStyle = '#808080';
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.stroke(); ctx.restore();
        for (let i = 0; i < levels.length - 1; i++) {
          const a = levels[i], b = levels[i + 1];
          if (a.y === null || b.y === null) continue;
          ctx.save(); ctx.globalAlpha = 0.2; ctx.fillStyle = b.color;
          ctx.fillRect(left, Math.min(a.y, b.y), right - left, Math.abs(a.y - b.y)); ctx.restore();
        }
        ctx.font = '12px Inter, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        for (const level of levels) {
          if (level.y === null) continue;
          ctx.strokeStyle = level.color; ctx.fillStyle = level.color;
          ctx.beginPath(); ctx.moveTo(left, level.y); ctx.lineTo(right, level.y); ctx.stroke();
          ctx.fillText(`${level.ratio} (${formatPriceBadge(level.price)})`, left + 4, level.y - 2);
        }
      }
      break;
    }
    case 'rotated_rectangle': {
      if (x2 !== null && y2 !== null && x3 !== null && y3 !== null) {
        const corners = rotatedRectangleCorners({ x: x1, y: y1 }, { x: x2, y: y2 }, { x: x3, y: y3 });
        if (corners) {
          ctx.beginPath(); ctx.moveTo(corners[0].x, corners[0].y);
          corners.slice(1).forEach(p => ctx.lineTo(p.x, p.y));
          ctx.closePath();
          const hasCustomFill = drawing.backgroundColor !== undefined || drawing.backgroundOpacity !== undefined;
          const fillAlpha = typeof drawing.backgroundOpacity === 'number' && Number.isFinite(drawing.backgroundOpacity)
            ? Math.min(1, Math.max(0, drawing.backgroundOpacity))
            : 0.14;
          if (hasCustomFill && fillAlpha > 0) {
            ctx.save();
            ctx.globalAlpha = fillAlpha;
            ctx.fillStyle = drawing.backgroundColor ?? drawing.color;
            ctx.fill();
            ctx.restore();
          }
          ctx.stroke();
        }
      }
      break;
    }
    case 'parallel_channel': {
      if (x2 !== null && y2 !== null && x3 !== null && y3 !== null) {
        const end = parallelChannelEnd({ x: x1, y: y1 }, { x: x2, y: y2 }, { x: x3, y: y3 });
        ctx.beginPath();
        ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
        ctx.moveTo(x3, y3); ctx.lineTo(end.x, end.y);
        ctx.stroke();
      }
      break;
    }
    case 'abcd_pattern': {
      // Manual four-point polyline; original rendering details have not been verified.
      const projected = drawing.points.map(p => ({ x: timeToX(p.timeSec), y: priceToY(p.price) }));
      ctx.beginPath();
      for (let i = 0; i < projected.length; i++) {
        const { x, y } = projected[i];
        if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) break;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.fillStyle = drawing.color;
      ctx.font = '600 11px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      projected.forEach(({ x, y }, i) => {
        if (x !== null && y !== null && Number.isFinite(x) && Number.isFinite(y)) ctx.fillText('ABCD'[i], x, y - 5);
      });
      break;
    }
    case 'triangle': {
      if (x2 !== null && y2 !== null) {
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
        if (x3 !== null && y3 !== null) { ctx.lineTo(x3, y3); ctx.closePath(); }
        ctx.stroke();
        drawAnchorDot(ctx, x1, y1, drawing.color); drawAnchorDot(ctx, x2, y2, drawing.color);
        if (x3 !== null && y3 !== null) drawAnchorDot(ctx, x3, y3, drawing.color);
      }
      break;
    }
    case 'hline': {
      ctx.beginPath();
      ctx.moveTo(chartX, y1);
      ctx.lineTo(chartX + chartW, y1);
      ctx.stroke();
      rightPriceLabels.push({
        y: y1,
        text: formatPriceBadge(p1.price),
        color: drawing.color,
      });
      break;
    }

    case 'horizontal_ray': {
      if (x1 <= chartX + chartW) {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(chartX + chartW, y1);
        ctx.stroke();
      }
      break;
    }

    case 'extended': {
      if (x2 !== null && y2 !== null) {
        const dx = x2 - x1, dy = y2 - y1;
        ctx.beginPath();
        if (Math.abs(dx) >= Math.abs(dy) && dx !== 0) {
          ctx.moveTo(chartX, y1 + dy * (chartX - x1) / dx);
          ctx.lineTo(chartX + chartW, y1 + dy * (chartX + chartW - x1) / dx);
        } else if (dy !== 0) {
          ctx.moveTo(x1 + dx * (chartY - y1) / dy, chartY);
          ctx.lineTo(x1 + dx * (chartY + chartH - y1) / dy, chartY + chartH);
        } else {
          ctx.moveTo(x1, y1);
          ctx.lineTo(x1, y1);
        }
        ctx.stroke();
        drawAnchorDot(ctx, x1, y1, drawing.color);
        drawAnchorDot(ctx, x2, y2, drawing.color);
      }
      break;
    }

    case 'arrow': {
      if (x2 !== null && y2 !== null) {
        const angle = Math.atan2(y2 - y1, x2 - x1);
        const head = 10;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        if (x1 !== x2 || y1 !== y2) {
          ctx.moveTo(x2 - head * Math.cos(angle - Math.PI / 6), y2 - head * Math.sin(angle - Math.PI / 6));
          ctx.lineTo(x2, y2);
          ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6), y2 - head * Math.sin(angle + Math.PI / 6));
        }
        ctx.stroke();
        drawAnchorDot(ctx, x1, y1, drawing.color);
        drawAnchorDot(ctx, x2, y2, drawing.color);
      }
      break;
    }

    case 'circle': {
      if (x2 !== null && y2 !== null) {
        ctx.beginPath();
        ctx.arc(x1, y1, Math.hypot(x2 - x1, y2 - y1), 0, 2 * Math.PI);
        ctx.stroke();
        drawAnchorDot(ctx, x1, y1, drawing.color);
        drawAnchorDot(ctx, x2, y2, drawing.color);
      }
      break;
    }

    case 'vline': {
      ctx.beginPath();
      ctx.moveTo(x1, chartY);
      ctx.lineTo(x1, chartY + chartH);
      ctx.stroke();
      break;
    }

    case 'info_line':
    case 'trend_angle': {
      if (x2 !== null && y2 !== null && p2) {
        const start = { x: x1, y: y1 }, end = { x: x2, y: y2 };
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        const angle = screenAngle(start, end);
        const label = drawing.type === 'info_line'
          ? infoLineLabel(p1, p2, start, end, bars.map(bar => barTimeToSeconds(bar.time)))
          : `screen ${angle === null ? '—' : angle.toFixed(1) + '°'}`;
        ctx.font = '11px Inter, sans-serif';
        ctx.fillStyle = drawing.color;
        ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.fillText(label, (x1 + x2) / 2, (y1 + y2) / 2 - 4);
      }
      break;
    }
    case 'trendline': {
      if (x2 !== null && y2 !== null) {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        drawAnchorDot(ctx, x1, y1, drawing.color);
        drawAnchorDot(ctx, x2, y2, drawing.color);
      }
      break;
    }

    case 'ray': {
      if (x2 !== null && y2 !== null) {
        let endX = x2;
        let endY = y2;
        const dx = x2 - x1;
        if (Math.abs(dx) > 0.5) {
          const targetX = dx > 0 ? chartX + chartW + 20 : chartX - 20;
          endY = y1 + ((y2 - y1) / dx) * (targetX - x1);
          endX = targetX;
        } else {
          endY = y2 >= y1 ? chartY + chartH + 20 : chartY - 20;
        }
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(endX, endY);
        ctx.stroke();
        drawAnchorDot(ctx, x1, y1, drawing.color);
        drawAnchorDot(ctx, x2, y2, drawing.color);
      }
      break;
    }

    case 'rect': {
      if (x2 !== null && y2 !== null) {
        if (!rustHandlesRect) {
          const left = Math.min(x1, x2);
          const top = Math.min(y1, y2);
          const w = Math.abs(x2 - x1);
          const h = Math.abs(y2 - y1);
          const fillAlpha = typeof drawing.backgroundOpacity === 'number' && Number.isFinite(drawing.backgroundOpacity)
            ? Math.min(1, Math.max(0, drawing.backgroundOpacity))
            : 0.14;
          if (fillAlpha > 0) {
            ctx.save();
            ctx.globalAlpha = fillAlpha;
            ctx.fillStyle = drawing.backgroundColor ?? drawing.color;
            ctx.fillRect(left, top, w, h);
            ctx.restore();
          }
          ctx.strokeRect(left, top, w, h);
        }
        drawAnchorDot(ctx, x1, y1, drawing.color);
        drawAnchorDot(ctx, x2, y2, drawing.color);
      }
      break;
    }

    case 'fib': {
      if (x2 !== null && y2 !== null) {
        const left = Math.min(x1, x2);
        const right = Math.max(Math.max(x1, x2), left + 120);
        const diff = p2!.price - p1.price;

        // Guide diagonal
        ctx.save();
        ctx.strokeStyle = '#787b86';
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.restore();

        for (let idx = 0; idx < FIB_LEVELS.length; idx++) {
          const lvl = FIB_LEVELS[idx];
          const lvlPrice = p2!.price - diff * lvl.ratio;
          const ly = priceToY(lvlPrice);
          if (ly === null) continue;

          if (idx > 0) {
            const prevPrice = p2!.price - diff * FIB_LEVELS[idx - 1].ratio;
            const prevY = priceToY(prevPrice);
            if (prevY !== null) {
              ctx.fillStyle = `${lvl.color}18`;
              ctx.fillRect(left, Math.min(ly, prevY), right - left, Math.abs(ly - prevY));
            }
          }

          ctx.strokeStyle = lvl.color;
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(left, ly);
          ctx.lineTo(right, ly);
          ctx.stroke();

          ctx.fillStyle = lvl.color;
          ctx.font = '600 10px Inter, monospace';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'bottom';
          ctx.fillText(
            `${lvl.ratio} (${formatPriceBadge(lvlPrice)})`,
            left + 4,
            ly - 2
          );
        }
        drawAnchorDot(ctx, x1, y1, drawing.color);
        drawAnchorDot(ctx, x2, y2, drawing.color);
      }
      break;
    }

    case 'date_range':
    case 'price_range':
    case 'date_price_range': {
      if (x2 !== null && y2 !== null && p2) {
        const left = Math.min(x1, x2), top = Math.min(y1, y2);
        const w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
        ctx.save();
        ctx.globalAlpha = 0.14;
        ctx.fillStyle = drawing.color;
        ctx.fillRect(left, top, w, h);
        ctx.restore();
        ctx.strokeRect(left, top, w, h);
        const label = rangeLabel(drawing.type, p1, p2, bars.map(bar => barTimeToSeconds(bar.time)));
        ctx.font = '600 11px Inter, monospace';
        const badgeW = Math.ceil(ctx.measureText(label).width + 16), badgeH = 22;
        const badgeX = Math.max(chartX + 6, Math.min(chartX + chartW - badgeW - 6, left + w / 2 - badgeW / 2));
        const badgeY = Math.max(chartY + 6, Math.min(chartY + chartH - badgeH - 6, top - badgeH - 6));
        ctx.fillStyle = theme === 'dark' ? '#1e222d' : '#ffffff';
        roundRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 4);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = drawing.color;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(label, badgeX + badgeW / 2, badgeY + badgeH / 2);
      }
      break;
    }

    case 'measure': {
      if (x2 !== null && y2 !== null && p2) {
        const left = Math.min(x1, x2);
        const top = Math.min(y1, y2);
        const w = Math.abs(x2 - x1);
        const h = Math.abs(y2 - y1);
        const deltaPrice = p2.price - p1.price;
        const pct = p1.price !== 0 ? (deltaPrice / p1.price) * 100 : 0;
        const isUp = deltaPrice >= 0;
        const tint = isUp ? '#089981' : '#f23645';

        ctx.fillStyle = isUp ? 'rgba(8, 153, 129, 0.16)' : 'rgba(242, 54, 69, 0.16)';
        ctx.fillRect(left, top, w, h);
        ctx.strokeStyle = tint;
        ctx.strokeRect(left, top, w, h);

        let barCount = 0;
        if (bars.length >= 2) {
          const stepSec = Math.max(
            1,
            barTimeToSeconds(bars[bars.length - 1].time) - barTimeToSeconds(bars[bars.length - 2].time)
          );
          barCount = Math.round(Math.abs(p2.timeSec - p1.timeSec) / stepSec);
        }

        const labelText = `${deltaPrice >= 0 ? '+' : ''}${formatPriceBadge(deltaPrice)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%) · ${barCount} bars`;
        ctx.font = '600 11px Inter, monospace';
        const badgeW = Math.ceil(ctx.measureText(labelText).width + 16);
        const badgeH = 22;
        const badgeX = Math.max(chartX + 6, Math.min(chartX + chartW - badgeW - 6, left + w / 2 - badgeW / 2));
        const badgeY = isUp ? Math.max(chartY + 6, top - badgeH - 6) : Math.min(chartY + chartH - badgeH - 6, top + h + 6);

        ctx.fillStyle = theme === 'dark' ? '#1e222d' : '#ffffff';
        ctx.strokeStyle = tint;
        ctx.lineWidth = 1;
        roundRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 4);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = tint;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(labelText, badgeX + badgeW / 2, badgeY + badgeH / 2);
      }
      break;
    }
  }

  ctx.restore();
}
