/**
 * PineLabelsOverlay
 * High-performance, zero-latency Canvas overlay for TradingView-style Pine Script `label.new`
 * speech-bubble callouts. Pixel-locked to the Charting Library main pane candles with direct
 * event synchronization on pointermove, wheel, rightOffsetChanged, and barSpacingChanged.
 */

import React, { useEffect, useRef } from 'react';
import { barTimeToSeconds } from './bar-time';
import type { IChartingLibraryWidget } from 'charting_library';
import {
  pineStudyBridge,
  type PineOverlayLabelPayload,
  type PineOverlayLabel,
  type PineOverlayShape,
} from './pine-study-bridge';

interface PineLabelsOverlayProps {
  widget: IChartingLibraryWidget | null;
  containerRef: React.RefObject<HTMLDivElement | null>;
  isReady: boolean;
}

/** Project a Pine x coordinate using its declared coordinate system. Pine bar_time values are milliseconds. */
export function mapPineDrawingX(
  x: number,
  xloc: 'bar_time' | 'bar_index',
  timeToX: (timeSeconds: number, outside?: boolean) => number | null,
  indexToX: (barIndex: number, outside?: boolean) => number | null,
  outside = false,
): number | null {
  return xloc === 'bar_time'
    ? timeToX(Math.floor(barTimeToSeconds(x)), outside)
    : indexToX(x, outside);
}

interface PaneBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

function measureMainPaneBounds(
  hostEl: HTMLDivElement | null,
  expectedWidth: number,
  expectedHeight: number
): PaneBounds | null {
  if (!hostEl) return null;
  const iframe = hostEl.querySelector('iframe');
  if (!iframe) return null;

  try {
    const iframeDoc = iframe.contentDocument;
    if (!iframeDoc) return null;
    const hostRect = hostEl.getBoundingClientRect();
    const iframeRect = iframe.getBoundingClientRect();

    const wrappers = Array.from(iframeDoc.querySelectorAll('.chart-gui-wrapper'));
    let bestRect: DOMRect | null = null;
    let bestScore = Infinity;

    for (const el of wrappers) {
      const r = el.getBoundingClientRect();
      if (r.width < 50 || r.height < 50) continue;
      const wDiff = expectedWidth > 0 ? Math.abs(r.width - expectedWidth) : 0;
      const hDiff = expectedHeight > 0 ? Math.abs(r.height - expectedHeight) : 0;
      const score = wDiff + hDiff + r.top * 0.01;
      if (score < bestScore) {
        bestScore = score;
        bestRect = r;
      }
    }

    if (!bestRect) {
      const canvases = Array.from(iframeDoc.querySelectorAll('canvas'));
      for (const c of canvases) {
        const r = c.getBoundingClientRect();
        if (r.width < 100 || r.height < 80) continue;
        const wDiff = expectedWidth > 0 ? Math.abs(r.width - expectedWidth) : 0;
        const hDiff = expectedHeight > 0 ? Math.abs(r.height - expectedHeight) : 0;
        const score = wDiff + hDiff + r.top * 0.01;
        if (score < bestScore) {
          bestScore = score;
          bestRect = r;
        }
      }
    }

    if (!bestRect) return null;

    return {
      left: iframeRect.left - hostRect.left + bestRect.left,
      top: iframeRect.top - hostRect.top + bestRect.top,
      width: bestRect.width,
      height: bestRect.height,
    };
  } catch {
    return null;
  }
}

/**
 * In-memory binary search to find bar index matching or closest to target unix-second timestamp.
 */
function findClosestBarIndex(bars: any[], targetSec: number): number {
  if (!bars || bars.length === 0) return -1;
  let lo = 0;
  let hi = bars.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const barSec = barTimeToSeconds(bars[mid].time);
    if (barSec === targetSec) return mid;
    if (barSec < targetSec) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  const idx = Math.max(0, Math.min(bars.length - 1, lo));
  return idx;
}

interface ValidTimeSpan {
  minX: number;
  maxX: number;
  minT: number;
  maxT: number;
}

/**
 * Scan the visible chart width to determine the exact pixel and time bounds of visible candles.
 * Pixels outside the visible candle area (e.g. empty space on the right, future margin) are strictly excluded.
 */
function findValidTimeSpan(
  coordToTime: (x: number) => number | null,
  tsWidth: number,
  maxCandleX: number
): ValidTimeSpan | null {
  if (tsWidth <= 0 || maxCandleX <= 0) return null;

  // 1. Find minX (leftmost pixel with a valid candle timestamp)
  let minX = 0;
  let minT = coordToTime(0);
  if (minT === null || minT <= 0) {
    let lo = 0;
    let hi = Math.min(tsWidth - 1, Math.floor(maxCandleX));
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const t = coordToTime(mid);
      if (t !== null && t > 0) {
        found = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }
    if (found === -1) return null;
    minX = found;
    minT = coordToTime(minX);
  }

  // 2. Find maxX: clamped strictly to maxCandleX so we NEVER sample into future empty space!
  let maxX = Math.max(minX, Math.min(tsWidth - 1, Math.floor(maxCandleX)));
  let maxT = coordToTime(maxX);
  if (maxT === null || maxT <= 0) {
    let lo = minX;
    let hi = maxX;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const t = coordToTime(mid);
      if (t !== null && t > 0) {
        found = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (found === -1) return null;
    maxX = found;
    maxT = coordToTime(maxX);
  }

  if (minT === null || maxT === null || minT <= 0 || maxT <= 0 || minX > maxX) return null;
  return { minX, maxX, minT, maxT };
}

/**
 * Fast binary search to find the exact center X pixel of a candle matching targetTime.
 * Direct inversion of timeScale.coordinateToTime(x) with 100% pixel lock.
 */
function findCandleCenter(
  targetTime: number,
  minX: number,
  maxX: number,
  coordToTime: (x: number) => number | null,
  toleranceSec: number
): number | null {
  let lo = minX;
  let hi = maxX;
  let hit = -1;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = coordToTime(mid);
    if (t === null) {
      hi = mid - 1;
      continue;
    }
    if (t === targetTime) {
      hit = mid;
      break;
    } else if (t < targetTime) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  // If exact timestamp didn't land on an integer pixel (common when zoomed out with small barSpacing),
  // interpolate between the bracketing pixels [hi, lo] instead of dropping the label!
  if (hit === -1) {
    if (hi >= minX && lo <= maxX && lo > hi) {
      const tLeft = coordToTime(hi);
      const tRight = coordToTime(lo);
      if (tLeft !== null && tRight !== null && tRight > tLeft && targetTime >= tLeft && targetTime <= tRight) {
        const ratio = (targetTime - tLeft) / (tRight - tLeft);
        return hi + ratio * (lo - hi);
      }
    }

    let bestDist = Infinity;
    for (const testX of [lo, hi]) {
      if (testX >= minX && testX <= maxX) {
        const t = coordToTime(testX);
        if (t !== null && t > 0) {
          const dist = Math.abs(t - targetTime);
          if (dist <= toleranceSec && dist < bestDist) {
            bestDist = dist;
            hit = testX;
          }
        }
      }
    }
  }

  if (hit === -1) return null;

  const actualTime = coordToTime(hit);
  if (actualTime === null) return null;

  // Find left edge of this candle slot
  let leftEdge = hit;
  let lLo = minX;
  let lHi = hit;
  while (lLo <= lHi) {
    const mid = (lLo + lHi) >> 1;
    if (coordToTime(mid) === actualTime) {
      leftEdge = mid;
      lHi = mid - 1;
    } else {
      lLo = mid + 1;
    }
  }

  // Find right edge of this candle slot
  let rightEdge = hit;
  let rLo = hit;
  let rHi = maxX;
  while (rLo <= rHi) {
    const mid = (rLo + rHi) >> 1;
    if (coordToTime(mid) === actualTime) {
      rightEdge = mid;
      rLo = mid + 1;
    } else {
      rHi = mid - 1;
    }
  }

  return (leftEdge + rightEdge) / 2;
}

/**
 * Draw a rounded rectangle path on canvas.
 */
function roundRect(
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

export const PineLabelsOverlay: React.FC<PineLabelsOverlayProps> = ({
  widget,
  containerRef,
  isReady,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const payloadRef = useRef<PineOverlayLabelPayload>({
    labels: [],
    shapes: [],
    lines: [],
    boxes: [],
    fills: [],
    bgColors: [],
    bars: [],
  });

  useEffect(() => {
    if (!widget || !isReady) return;

    const canvas = canvasRef.current;
    if (!canvas) return;

    let rafId = 0;
    let active = true;

    const render = () => {
      if (!active) return;
      const cvs = canvasRef.current;
      if (!cvs) return;
      const ctx = cvs.getContext('2d');
      if (!ctx) return;

      const payload = payloadRef.current;
      const hasLabels = Boolean(payload.labels && payload.labels.length > 0);
      const hasShapes = Boolean(payload.shapes && payload.shapes.length > 0);
      const hasLines = Boolean(payload.lines && payload.lines.length > 0);
      const hasBoxes = Boolean(payload.boxes && payload.boxes.length > 0);
      const hasFills = Boolean(payload.fills && payload.fills.length > 0);
      const hasBgColors = Boolean(payload.bgColors && payload.bgColors.some((c) => Boolean(c)));

      if (!hasLabels && !hasShapes && !hasLines && !hasBoxes && !hasFills && !hasBgColors) {
        ctx.clearRect(0, 0, cvs.width, cvs.height);
        return;
      }

      try {
        const chart = widget.activeChart();
        const timeScale = chart.getTimeScale();
        const panes = chart.getPanes();
        const mainPane = panes?.[0];
        if (!timeScale || !mainPane) return;

        const priceScale = mainPane.getMainSourcePriceScale();
        const tsWidth = timeScale.width();
        const barSpacing = timeScale.barSpacing();
        const paneHeight = mainPane.getHeight();

        if (!tsWidth || !barSpacing || !paneHeight) return;

        const bounds = measureMainPaneBounds(containerRef.current, tsWidth, paneHeight);
        if (!bounds) return;

        // Position the canvas element over the main chart pane
        cvs.style.left = `${bounds.left}px`;
        cvs.style.top = `${bounds.top}px`;
        cvs.style.width = `${bounds.width}px`;
        cvs.style.height = `${bounds.height}px`;

        const dpr = window.devicePixelRatio || 1;
        const targetW = Math.round(bounds.width * dpr);
        const targetH = Math.round(bounds.height * dpr);
        if (cvs.width !== targetW || cvs.height !== targetH) {
          cvs.width = targetW;
          cvs.height = targetH;
        }

        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, bounds.width, bounds.height);

        // Price scale coordinate mapping
        const coordToPriceFn =
          priceScale && typeof (priceScale as any).coordinateToPrice === 'function'
            ? (y: number) => (priceScale as any).coordinateToPrice(y) as number | null
            : null;
        let pTop = coordToPriceFn ? coordToPriceFn(0) : null;
        let pBot = coordToPriceFn ? coordToPriceFn(paneHeight) : null;

        if (pTop === null || pBot === null) {
          const visRange = priceScale?.getVisiblePriceRange?.();
          if (visRange) {
            pTop = visRange.to;
            pBot = visRange.from;
          }
        }

        const mode = priceScale?.getMode() ?? 0;
        const inverted = priceScale?.isInverted() ?? false;

        const coordToTime = (x: number) => timeScale.coordinateToTime(x);

        // Calculate rightmost candle pixel boundary to strictly prevent drawing in future empty space
        const rightOffset = typeof timeScale.rightOffset === 'function' ? timeScale.rightOffset() : 0;
        const maxCandlePixel = tsWidth - Math.max(0, rightOffset) * barSpacing;

        // 1. Determine valid visible time span and pixel boundaries
        const span = findValidTimeSpan(coordToTime, tsWidth, maxCandlePixel);
        if (!span) {
          ctx.restore();
          return;
        }

        // Calculate bar interval tolerance (e.g. 1800s for 1h, 30s for 1m)
        const visibleBarsCount = Math.max(1, Math.round((span.maxX - span.minX) / Math.max(1, barSpacing)));
        const barIntervalSec = Math.max(1, Math.round((span.maxT - span.minT) / visibleBarsCount));
        const toleranceSec = Math.max(1, Math.floor(barIntervalSec * 0.5));

        const lastLoadedBarSec =
          payload.bars && payload.bars.length > 0
            ? (() => {
                const rawLast = payload.bars[payload.bars.length - 1].time;
                return barTimeToSeconds(rawLast);
              })()
            : Infinity;

        // Price and time coordinate mapping helpers
        const calculateY = (price: number | null | undefined): number | null => {
          if (price === null || price === undefined || !Number.isFinite(price)) return null;
          if (pTop === null || pBot === null || pTop === pBot) return null;
          let y: number;
          if (mode === 1 && pTop > 0 && pBot > 0 && price > 0) {
            y = (paneHeight * (Math.log(pTop) - Math.log(price))) / (Math.log(pTop) - Math.log(pBot));
          } else {
            y = (paneHeight * (pTop - price)) / (pTop - pBot);
          }
          if (inverted) y = paneHeight - y;
          if (paneHeight > 0 && Math.abs(bounds.height - paneHeight) > 1) {
            y = (y / paneHeight) * bounds.height;
          }
          return y;
        };

        const getTimeFromBarIndex = (barIdx: number): number => {
          if (payload.bars && payload.bars.length > 0) {
            const toSec = barTimeToSeconds;
            let intervalSec = 60;
            if (payload.bars.length >= 2) {
              const tPrev = toSec(payload.bars[payload.bars.length - 2].time);
              const tLast = toSec(payload.bars[payload.bars.length - 1].time);
              intervalSec = Math.max(1, tLast - tPrev);
            }
            if (barIdx >= 0 && barIdx < payload.bars.length) {
              return toSec(payload.bars[barIdx].time);
            } else if (barIdx < 0) {
              const t0 = toSec(payload.bars[0].time);
              return Math.floor(t0 + barIdx * intervalSec);
            } else {
              const tLast = toSec(payload.bars[payload.bars.length - 1].time);
              const diff = barIdx - (payload.bars.length - 1);
              return Math.floor(tLast + diff * intervalSec);
            }
          }
          return 0;
        };

        const calculateXFromTime = (targetSec: number, allowExtrapolate = false): number | null => {
          if (targetSec > lastLoadedBarSec + toleranceSec && payload.bars.length > 0) {
            const futureBars = Math.round((targetSec - lastLoadedBarSec) / Math.max(1, barIntervalSec));
            if (futureBars > 0 && (allowExtrapolate || futureBars <= 120)) {
              const projectedX = maxCandlePixel + futureBars * barSpacing;
              if (allowExtrapolate) return projectedX;
              if (maxCandlePixel >= 0 && maxCandlePixel <= bounds.width) {
                return Math.min(projectedX, Math.max(maxCandlePixel, bounds.width - 56));
              }
            }
          } else {
            if (targetSec >= span.minT - toleranceSec && targetSec <= span.maxT + toleranceSec) {
              const x = findCandleCenter(targetSec, span.minX, span.maxX, coordToTime, toleranceSec);
              if (x !== null && (allowExtrapolate || x <= maxCandlePixel + barSpacing * 0.6)) {
                return x;
              }
              if (allowExtrapolate) {
                const tSpan = Math.max(1, span.maxT - span.minT);
                return span.minX + ((targetSec - span.minT) / tSpan) * (span.maxX - span.minX);
              }
            }
            if (allowExtrapolate) {
              if (targetSec < span.minT) {
                const diffSec = targetSec - span.minT;
                const diffBars = diffSec / Math.max(1, barIntervalSec);
                return span.minX + diffBars * barSpacing;
              } else if (targetSec > span.maxT) {
                const diffSec = targetSec - span.maxT;
                const diffBars = diffSec / Math.max(1, barIntervalSec);
                return span.maxX + diffBars * barSpacing;
              }
            }
          }
          return null;
        };

        const calculateXFromBarIndex = (barIdx: number, allowExtrapolate = false): number | null => {
          const tSec = getTimeFromBarIndex(barIdx);
          return calculateXFromTime(tSec, allowExtrapolate);
        };

        // --- LAYER 1: bgcolor() vertical background strips ---
        if (hasBgColors && payload.bars && payload.bars.length > 0) {
          const startBarIdx = Math.max(0, findClosestBarIndex(payload.bars, span.minT) - 2);
          const endBarIdx = Math.min(payload.bars.length - 1, findClosestBarIndex(payload.bars, span.maxT) + 2);

          for (let i = startBarIdx; i <= endBarIdx; i++) {
            const col = payload.bgColors[i];
            if (!col) continue;

            const bar = payload.bars[i];
            const tSec = barTimeToSeconds(bar.time);
            const x = calculateXFromTime(tSec, false);
            if (x === null) continue;

            ctx.fillStyle = col;
            const stripW = Math.max(1, barSpacing + 0.5);
            ctx.fillRect(x - barSpacing / 2, 0, stripW, bounds.height);
          }
        }

        // --- LAYER 2: fill() bands (series ribbons and hline bands) ---
        if (hasFills && payload.fills && payload.fills.length > 0) {
          for (const f of payload.fills) {
            ctx.fillStyle = f.color || 'rgba(41, 98, 255, 0.2)';

            // Case A: Fill between two horizontal lines
            if (f.hlinePrice1 !== undefined && f.hlinePrice2 !== undefined) {
              const y1 = calculateY(f.hlinePrice1);
              const y2 = calculateY(f.hlinePrice2);
              if (y1 !== null && y2 !== null) {
                const topY = Math.min(y1, y2);
                const h = Math.abs(y2 - y1);
                ctx.fillRect(0, topY, bounds.width, h);
              }
              continue;
            }

            // Case B: Fill between series (or series and hline), splitting cleanly at NaN gaps & per-bar colors
            if (
              (f.series1 || f.hlinePrice1 !== undefined) &&
              (f.series2 || f.hlinePrice2 !== undefined) &&
              payload.bars &&
              payload.bars.length > 0
            ) {
              const startBarIdx = Math.max(0, findClosestBarIndex(payload.bars, span.minT) - 2);
              const endBarIdx = Math.min(payload.bars.length - 1, findClosestBarIndex(payload.bars, span.maxT) + 2);

              let seg1: Array<{ x: number; y: number }> = [];
              let seg2: Array<{ x: number; y: number }> = [];
              let segColor: string = f.color || 'rgba(41, 98, 255, 0.2)';

              const flushSegment = () => {
                if (seg1.length >= 2) {
                  ctx.fillStyle = segColor;
                  ctx.beginPath();
                  ctx.moveTo(seg1[0].x, seg1[0].y);
                  for (let k = 1; k < seg1.length; k++) {
                    ctx.lineTo(seg1[k].x, seg1[k].y);
                  }
                  for (let k = seg2.length - 1; k >= 0; k--) {
                    ctx.lineTo(seg2[k].x, seg2[k].y);
                  }
                  ctx.closePath();
                  ctx.fill();
                }
                seg1 = [];
                seg2 = [];
              };

              for (let i = startBarIdx; i <= endBarIdx; i++) {
                const bar = payload.bars[i];
                const tSec = barTimeToSeconds(bar.time);
                const x = calculateXFromTime(tSec, false);
                if (x === null) continue;

                const val1 = f.series1 ? f.series1[i] : f.hlinePrice1;
                const val2 = f.series2 ? f.series2[i] : f.hlinePrice2;
                const barCol = (f.colors && f.colors[i]) || f.color || 'rgba(41, 98, 255, 0.2)';

                if (
                  val1 !== null &&
                  val1 !== undefined &&
                  !Number.isNaN(val1) &&
                  val2 !== null &&
                  val2 !== undefined &&
                  !Number.isNaN(val2)
                ) {
                  const y1 = calculateY(val1);
                  const y2 = calculateY(val2);
                  if (y1 !== null && y2 !== null) {
                    if (seg1.length > 0 && barCol !== segColor) {
                      // Bridge smoothly across color transition
                      seg1.push({ x, y: y1 });
                      seg2.push({ x, y: y2 });
                      flushSegment();
                      segColor = barCol;
                      seg1.push({ x, y: y1 });
                      seg2.push({ x, y: y2 });
                    } else {
                      if (seg1.length === 0) segColor = barCol;
                      seg1.push({ x, y: y1 });
                      seg2.push({ x, y: y2 });
                    }
                    continue;
                  }
                }
                flushSegment();
              }
              flushSegment();
            }
          }
        }

        // --- LAYER 2.5: line.new() and polyline drawings with extend ('none' | 'left' | 'right' | 'both') ---
        if (hasLines && payload.lines && payload.lines.length > 0) {
          for (const ln of payload.lines) {
            const x1 = mapPineDrawingX(ln.x1, ln.xloc, calculateXFromTime, calculateXFromBarIndex, true);
            const x2 = mapPineDrawingX(ln.x2, ln.xloc, calculateXFromTime, calculateXFromBarIndex, true);
            if (x1 === null || x2 === null) continue;

            const y1 = calculateY(ln.y1);
            const y2 = calculateY(ln.y2);
            if (y1 === null || y2 === null) continue;

            let drawX1 = x1;
            let drawY1 = y1;
            let drawX2 = x2;
            let drawY2 = y2;

            const ext = ln.extend || 'none';
            if (ext !== 'none') {
              const dx = x2 - x1;
              const dy = y2 - y1;
              if (Math.abs(dx) < 0.001) {
                if (ext === 'both' || ext === 'left') drawY1 = -10;
                if (ext === 'both' || ext === 'right') drawY2 = bounds.height + 10;
              } else {
                const slope = dy / dx;
                const leftFirst = x1 <= x2;
                let lx = leftFirst ? x1 : x2;
                let ly = leftFirst ? y1 : y2;
                let rx = leftFirst ? x2 : x1;
                let ry = leftFirst ? y2 : y1;
                if (ext === 'left' || ext === 'both') {
                  const targetX = -10;
                  ly = ly + slope * (targetX - lx);
                  lx = targetX;
                }
                if (ext === 'right' || ext === 'both') {
                  const targetX = bounds.width + 10;
                  ry = ry + slope * (targetX - rx);
                  rx = targetX;
                }
                drawX1 = lx;
                drawY1 = ly;
                drawX2 = rx;
                drawY2 = ry;
              }
            }

            if (Math.max(drawX1, drawX2) < -20 || Math.min(drawX1, drawX2) > bounds.width + 20) continue;
            if (Math.max(drawY1, drawY2) < -20 || Math.min(drawY1, drawY2) > bounds.height + 20) continue;

            ctx.save();
            if (ln.style === 'dashed') {
              ctx.setLineDash([6, 4]);
            } else if (ln.style === 'dotted') {
              ctx.setLineDash([2, 3]);
            } else {
              ctx.setLineDash([]);
            }
            ctx.strokeStyle = ln.color || '#2962ff';
            ctx.lineWidth = ln.width || 1;
            ctx.beginPath();
            ctx.moveTo(drawX1, drawY1);
            ctx.lineTo(drawX2, drawY2);
            ctx.stroke();
            ctx.restore();
          }
        }

        // --- LAYER 3: box.new() drawings with extend ('none' | 'left' | 'right' | 'both') ---
        if (hasBoxes && payload.boxes && payload.boxes.length > 0) {
          for (const box of payload.boxes) {
            let x1: number | null = null;
            let x2: number | null = null;

            if (box.xloc === 'bar_time') {
              x1 = mapPineDrawingX(box.x1, box.xloc, calculateXFromTime, calculateXFromBarIndex, true);
              x2 = mapPineDrawingX(box.x2, box.xloc, calculateXFromTime, calculateXFromBarIndex, true);
            } else {
              x1 = mapPineDrawingX(box.x1, box.xloc, calculateXFromTime, calculateXFromBarIndex, true);
              x2 = mapPineDrawingX(box.x2, box.xloc, calculateXFromTime, calculateXFromBarIndex, true);
            }

            if (x1 === null || x2 === null) continue;

            let leftX = Math.min(x1, x2);
            let rightX = Math.max(x1, x2);

            // Extend handling
            if (box.extend === 'left' || box.extend === 'both') {
              leftX = -10;
            }
            if (box.extend === 'right' || box.extend === 'both') {
              rightX = bounds.width + 10;
            }

            const y1 = calculateY(box.y1);
            const y2 = calculateY(box.y2);
            if (y1 === null || y2 === null) continue;

            const topY = Math.min(y1, y2);
            const boxH = Math.abs(y2 - y1);
            const boxW = Math.max(1, rightX - leftX);

            ctx.save();

            if (box.style === 'dashed') {
              ctx.setLineDash([6, 6]);
            } else if (box.style === 'dotted') {
              ctx.setLineDash([2, 2]);
            } else {
              ctx.setLineDash([]);
            }

            ctx.fillStyle = box.bgcolor || 'rgba(41, 98, 255, 0.2)';
            ctx.fillRect(leftX, topY, boxW, boxH);

            ctx.strokeStyle = box.color || '#2962ff';
            ctx.lineWidth = box.width || 1;
            ctx.strokeRect(leftX, topY, boxW, boxH);

            if (box.text) {
              ctx.fillStyle = box.textColor || '#ffffff';
              ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              const cx = Math.max(10, Math.min(bounds.width - 10, leftX + boxW / 2));
              const cy = topY + boxH / 2;
              ctx.fillText(box.text, cx, cy);
            }

            ctx.restore();
          }
        }

        // --- LAYER 3.5: plotshape() / plotchar() / plotarrow() signals ---
        if (hasShapes && payload.shapes && payload.shapes.length > 0) {
          for (const shp of payload.shapes) {
            const x = calculateXFromTime(shp.time, false);
            if (x === null || x < -40 || x > bounds.width + 40) continue;
            const y = calculateY(shp.price);
            if (y === null || y < -40 || y > bounds.height + 40) continue;

            const sName = (shp.shape || 'triangle_up').toLowerCase();
            const color = shp.color || '#2962ff';
            const sizeKey = (shp.size || 'small').toLowerCase();
            const r =
              sizeKey.includes('tiny')
                ? 3.5
                : sizeKey.includes('small')
                  ? 5
                  : sizeKey.includes('large')
                    ? 8.5
                    : sizeKey.includes('huge')
                      ? 11
                      : 6.5;

            ctx.save();
            ctx.fillStyle = color;
            ctx.strokeStyle = color;
            ctx.lineWidth = 1.6;

            if (sName === 'char') {
              const ch = shp.char || shp.text || '•';
              ctx.font = `700 ${Math.round(r * 2.2)}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(ch, x, y);
            } else if (sName.includes('circle')) {
              ctx.beginPath();
              ctx.arc(x, y, r, 0, Math.PI * 2);
              ctx.fill();
            } else if (sName.includes('square')) {
              ctx.fillRect(x - r, y - r, r * 2, r * 2);
            } else if (sName.includes('diamond')) {
              ctx.beginPath();
              ctx.moveTo(x, y - r * 1.15);
              ctx.lineTo(x + r * 1.15, y);
              ctx.lineTo(x, y + r * 1.15);
              ctx.lineTo(x - r * 1.15, y);
              ctx.closePath();
              ctx.fill();
            } else if (sName.includes('xcross')) {
              ctx.beginPath();
              ctx.moveTo(x - r, y - r);
              ctx.lineTo(x + r, y + r);
              ctx.moveTo(x + r, y - r);
              ctx.lineTo(x - r, y + r);
              ctx.stroke();
            } else if (sName.includes('cross')) {
              ctx.beginPath();
              ctx.moveTo(x - r, y);
              ctx.lineTo(x + r, y);
              ctx.moveTo(x, y - r);
              ctx.lineTo(x, y + r);
              ctx.stroke();
            } else if (sName.includes('triangledown') || sName.includes('triangle_down') || sName.includes('arrowdown') || sName.includes('arrow_down') || sName.includes('labeldown') || sName.includes('label_down')) {
              ctx.beginPath();
              ctx.moveTo(x, y + r);
              ctx.lineTo(x - r, y - r * 0.85);
              ctx.lineTo(x + r, y - r * 0.85);
              ctx.closePath();
              ctx.fill();
            } else {
              // triangle_up / arrow_up / label_up / flag default
              ctx.beginPath();
              ctx.moveTo(x, y - r);
              ctx.lineTo(x - r, y + r * 0.85);
              ctx.lineTo(x + r, y + r * 0.85);
              ctx.closePath();
              ctx.fill();
            }

            if (shp.text && sName !== 'char') {
              ctx.fillStyle = shp.textColor || color;
              ctx.font = '600 10px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
              ctx.textAlign = 'center';
              const isBelow = shp.location === 'belowbar' || shp.location === 'bottom' || sName.includes('up');
              ctx.textBaseline = isBelow ? 'top' : 'bottom';
              ctx.fillText(shp.text, x, isBelow ? y + r + 2 : y - r - 2);
            }
            ctx.restore();
          }
        }

        // --- LAYER 4: label.new() callouts on top ---
        // Priority helper for multi-indicator divergence labels (e.g. 7 > 4 > 2 > 1)
        const getLabelPriority = (text: string): number => {
          if (!text) return 1;
          const lines = text.trim().split('\n');
          const lastNum = parseInt(lines[lines.length - 1], 10);
          if (!Number.isNaN(lastNum) && lastNum > 0) {
            return lastNum * 10 + lines.length;
          }
          return lines.length;
        };

        interface CandidateLabel {
          lbl: PineOverlayLabel;
          x: number;
          y: number;
          effectiveBarIndex: number;
          priority: number;
          isUp: boolean;
          isDown: boolean;
        }

        const upCandidates: CandidateLabel[] = [];
        const downCandidates: CandidateLabel[] = [];

        // Pre-filter candidate labels
        if (hasLabels && payload.labels && payload.labels.length > 0) {
          for (const lbl of payload.labels) {
            // PineOverlayLabel.time is normalized to Unix seconds by the bridge.
            const targetSec = lbl.time;
            const x = calculateXFromTime(targetSec, false);
            if (x === null || x < -60 || x > bounds.width + 60) continue;

            const y = calculateY(lbl.price);
            if (y === null || y < -100 || y > bounds.height + 100) continue;

            const isUp = lbl.style === 'label_up';
            const isDown =
              lbl.style === 'label_down' ||
              (!isUp &&
                lbl.style !== 'label_left' &&
                lbl.style !== 'label_right' &&
                lbl.style !== 'none');

            const effectiveBarIndex =
              lbl.barIndex >= 0 ? lbl.barIndex : Math.floor(targetSec / Math.max(1, barIntervalSec));

            const candidate: CandidateLabel = {
              lbl,
              x,
              y,
              effectiveBarIndex,
              priority: getLabelPriority(lbl.text),
              isUp,
              isDown,
            };

            if (isUp) {
              upCandidates.push(candidate);
            } else {
              downCandidates.push(candidate);
            }
          }
        }

        // Deterministic candle-locked rendering: Every label created by Pine Script is anchored
        // directly to its bar and price. Only deduplicate exact duplicates at the same bar, direction, and price.
        const byBarKey = new Map<string, CandidateLabel>();
        for (const item of [...upCandidates, ...downCandidates]) {
          const priceBucket = Number.isFinite(item.lbl.price) ? item.lbl.price.toFixed(4) : Math.round(item.y);
          const key = `${item.effectiveBarIndex}_${item.isUp ? 'u' : 'd'}_${priceBucket}`;
          const existing = byBarKey.get(key);
          if (!existing || item.priority > existing.priority) {
            byBarKey.set(key, item);
          }
        }
        const visibleCandidates = Array.from(byBarKey.values());
        // Sort by priority ascending so higher-priority labels draw on top if they overlap
        visibleCandidates.sort((a, b) => a.priority - b.priority);

        for (const item of visibleCandidates) {
          const { lbl, x, y, isUp, isDown } = item;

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

          ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Trebuchet MS", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';

          const lines = (lbl.text || '').split('\n');
          const lineHeight = fontSize + 4;
          let maxTextWidth = 0;
          for (const line of lines) {
            const m = ctx.measureText(line);
            if (m.width > maxTextWidth) maxTextWidth = m.width;
          }

          const paddingX = 8;
          const paddingY = 5;
          const boxW = Math.max(28, Math.ceil(maxTextWidth + paddingX * 2));
          const boxH = Math.ceil(lines.length * lineHeight + paddingY * 2);
          const pointerH = 6; // STRICTLY FIXED 6px pointer height
          const pointerW = 10;
          const radius = 4;

          // Every label is strictly locked to its candle high/low. ZERO vertical jumping!
          let boxY = 0;
          if (isDown) {
            boxY = Math.round(y - pointerH - boxH);
          } else if (isUp) {
            boxY = Math.round(y + pointerH);
          } else {
            boxY = Math.round(y - boxH / 2);
          }

          const boxX = Math.round(x - boxW / 2);

          // Shadow
          ctx.save();
          ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
          ctx.shadowBlur = 4;
          ctx.shadowOffsetY = 1;

          // Rounded bubble body
          ctx.fillStyle = lbl.color || '#2962ff';
          roundRect(ctx, boxX, boxY, boxW, boxH, radius);
          ctx.fill();

          // Triangle pointer locked to candle (x, y) with fixed 6px height
          if (isDown) {
            ctx.beginPath();
            ctx.moveTo(x - pointerW / 2, boxY + boxH - 0.5);
            ctx.lineTo(x + pointerW / 2, boxY + boxH - 0.5);
            ctx.lineTo(x, y);
            ctx.closePath();
            ctx.fill();
          } else if (isUp) {
            ctx.beginPath();
            ctx.moveTo(x - pointerW / 2, boxY + 0.5);
            ctx.lineTo(x + pointerW / 2, boxY + 0.5);
            ctx.lineTo(x, y);
            ctx.closePath();
            ctx.fill();
          }
          ctx.restore();

          // Render centered text lines
          ctx.fillStyle = lbl.textColor || '#ffffff';
          const textStartY = boxY + paddingY + lineHeight / 2;
          for (let i = 0; i < lines.length; i++) {
            ctx.fillText(lines[i], x, textStartY + i * lineHeight);
          }
        }

        ctx.restore();
      } catch {
        // Suppress transient chart resizing errors
      }
    };

    const invalidate = () => {
      if (!active || rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        render();
      });
    };
    const unsubscribePayload = pineStudyBridge.subscribeLabelChanges(next => {
      payloadRef.current = next;
      invalidate();
    });
    const subscriptions: Array<() => void> = [];
    try {
      const chart = widget.activeChart();
      const timeScale = chart.getTimeScale();
      for (const subscription of [timeScale.rightOffsetChanged(), timeScale.barSpacingChanged(), chart.onVisibleRangeChanged(), chart.onDataLoaded()]) {
        subscription.subscribe(null, invalidate);
        subscriptions.push(() => subscription.unsubscribe(null, invalidate));
      }
    } catch {}

    const host = containerRef.current;
    const iframe = host?.querySelector('iframe');
    const pointerMove = (event: PointerEvent) => { if (event.buttons) invalidate(); };
    let iframeDoc: Document | null = null;
    const detach = () => {
      iframeDoc?.removeEventListener('pointermove', pointerMove);
      iframeDoc?.removeEventListener('pointerup', invalidate);
      iframeDoc?.removeEventListener('touchmove', invalidate);
      iframeDoc?.removeEventListener('wheel', invalidate);
    };
    const attach = () => {
      detach();
      iframeDoc = iframe?.contentDocument ?? null;
      iframeDoc?.addEventListener('pointermove', pointerMove, { passive: true });
      iframeDoc?.addEventListener('pointerup', invalidate, { passive: true });
      iframeDoc?.addEventListener('touchmove', invalidate, { passive: true });
      iframeDoc?.addEventListener('wheel', invalidate, { passive: true });
      invalidate();
    };
    attach();
    iframe?.addEventListener('load', attach);
    const resize = new ResizeObserver(invalidate);
    if (host) resize.observe(host);
    window.addEventListener('resize', invalidate);

    return () => {
      active = false;
      window.cancelAnimationFrame(rafId);
      unsubscribePayload();
      for (const unsubscribe of subscriptions) {
        try { unsubscribe(); } catch {}
      }
      detach();
      iframe?.removeEventListener('load', attach);
      resize.disconnect();
      window.removeEventListener('resize', invalidate);
    };
  }, [widget, isReady, containerRef]);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none absolute z-[12] select-none"
      style={{ left: 0, top: 0, width: 0, height: 0 }}
    />
  );
};
