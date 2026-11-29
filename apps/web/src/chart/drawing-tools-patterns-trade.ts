/**
 * TradingView v29.4.0 Parity — D08 Patterns, Waves & Cycles + D09 Trade Risk/Reward
 * & Projections + D10 Anchored VWAP & Fixed Range Volume Profile.
 *
 * Exact formulas verified against TradingView v29.4.0 bundles:
 * - `library.6ef314468a2a940f40f4.js` (module 46367 AnchoredVWAP, module 7370 VolumeProfileBase,
 *   module 43789 VolumeByPriceExpr `_calculateValueArea`)
 * - `1667.756eb4aeaff140cf152d.js` (`LineToolRiskRewardBase`)
 * - `charting_library.d.ts` (overrides & `SupportedLineTools`)
 */

import type { Bar } from '@tradingopen/shared';
import { barTimeToSeconds } from './bar-time';
import type { DrawingPoint } from './DrawingToolbar';
import type { DrawingHit, DrawingProjection, ScreenPoint } from './drawing-interaction';
import type { ShapeNoteViewport } from './drawing-tools-shapes-notes';

export const PATTERN_WAVE_CYCLE_TOOL_IDS = [
  'xabcd_pattern',
  'cypher_pattern',
  'head_and_shoulders',
  'triangle_pattern',
  '3divers_pattern',
  'elliott_impulse_wave',
  'elliott_correction',
  'elliott_triangle_wave',
  'elliott_double_combo',
  'elliott_triple_combo',
  'cyclic_lines',
  'time_cycles',
  'sine_line',
] as const;

export const TRADE_PROJECTION_TOOL_IDS = [
  'long_position',
  'short_position',
  'forecast',
  'bars_pattern',
  'ghost_feed',
  'projection',
] as const;

export const VOLUME_VWAP_TOOL_IDS = [
  'anchored_vwap',
  'fixed_range_volume_profile',
] as const;

export const PATTERN_TRADE_TOOL_IDS = [
  ...PATTERN_WAVE_CYCLE_TOOL_IDS,
  ...TRADE_PROJECTION_TOOL_IDS,
  ...VOLUME_VWAP_TOOL_IDS,
] as const;

export type PatternWaveCycleToolId = (typeof PATTERN_WAVE_CYCLE_TOOL_IDS)[number];
export type TradeProjectionToolId = (typeof TRADE_PROJECTION_TOOL_IDS)[number];
export type VolumeVwapToolId = (typeof VOLUME_VWAP_TOOL_IDS)[number];
export type PatternTradeToolId = (typeof PATTERN_TRADE_TOOL_IDS)[number];

export type VwapPriceSource = 'open' | 'high' | 'low' | 'close' | 'hl2' | 'hlc3' | 'ohlc4';

export interface RiskRewardOptions {
  /** Account equity in quote currency (TV default: 1000). */
  accountSize?: number;
  /** Risk amount: percentage of accountSize when riskDisplayMode === 'percents', or fixed currency when 'money' (TV default: 25). */
  risk?: number;
  riskDisplayMode?: 'percents' | 'money';
  /** Explicit position quantity; if omitted, derived from risk / |entry - stop|. */
  qty?: number;
  /** Lot size multiplier (TV default: 1). */
  lotSize?: number;
  /** Minimum price tick for tick-distance calculation (default: 0.01). */
  minTick?: number;
}

export interface RiskRewardMetrics {
  side: 'long' | 'short';
  entryPrice: number;
  targetPrice: number;
  stopPrice: number;
  /** Signed favorable move (>0 when target is on the profitable side). */
  rewardDistance: number;
  /** Signed adverse move (>0 when stop is on the losing side). */
  riskDistance: number;
  /** Risk/Reward ratio = rewardDistance / riskDistance (NaN if riskDistance <= 0). */
  riskRewardRatio: number;
  /** Target move as percentage of entry price. */
  targetPercent: number;
  /** Stop move as percentage of entry price (positive magnitude when valid). */
  stopPercent: number;
  /** Target distance in ticks (`rewardDistance / minTick`). */
  targetTicks: number;
  /** Stop distance in ticks (`riskDistance / minTick`). */
  stopTicks: number;
  /** Position quantity (units). */
  qty: number;
  /** Dollar risk at stop (`qty * riskDistance * lotSize`). */
  riskAmount: number;
  /** Projected PnL at target (`qty * rewardDistance * lotSize`). */
  targetPnl: number;
  /** Projected PnL at stop (`-qty * riskDistance * lotSize`). */
  stopPnl: number;
  /** Account equity at target (`accountSize + targetPnl`). */
  accountAtTarget: number;
  /** Account equity at stop (`accountSize + stopPnl`). */
  accountAtStop: number;
}

export interface XabcdRatios {
  xab: number;
  abc: number;
  bcd: number;
  xad: number;
}

export interface CypherRatios {
  xab: number;
  xac: number;
  xcd: number;
}

export interface ThreeDrivesRatios {
  drive1Retrace: number;
  drive2Ext: number;
  drive2Retrace: number;
  drive3Ext: number;
}

export interface AnchoredVwapOptions {
  /** Price source (TV default: 'hlc3'). */
  source?: VwapPriceSource;
  /** Band calculation mode (TV default: 'Standard Deviation'). */
  bandsMode?: 'Standard Deviation' | 'Percentage';
  /** Show ±band 1 (TV default: true, mult 1). */
  showBand1?: boolean;
  band1Multiplier?: number;
  /** Show ±band 2 (TV default: false, mult 2). */
  showBand2?: boolean;
  band2Multiplier?: number;
  /** Show ±band 3 (TV default: false, mult 3). */
  showBand3?: boolean;
  band3Multiplier?: number;
}

export interface AnchoredVwapPoint {
  timeSec: number;
  barIndex: number;
  vwap: number;
  stdev: number;
  upper1: number | null;
  lower1: number | null;
  upper2: number | null;
  lower2: number | null;
  upper3: number | null;
  lower3: number | null;
}

export interface VolumeProfileOptions {
  /** Number of horizontal price rows (TV default: 24). */
  rowCount?: number;
  /** Value Area percentage of total volume (TV default: 70). */
  valueAreaPercent?: number;
  /** Minimum tick width floor per row (TV default: 1e-8). */
  minTick?: number;
}

export interface VolumeProfileRow {
  index: number;
  priceLow: number;
  priceHigh: number;
  priceMid: number;
  upVolume: number;
  downVolume: number;
  totalVolume: number;
  inValueArea: boolean;
  isPoc: boolean;
}

export interface FixedRangeVolumeProfileResult {
  startTimeSec: number;
  endTimeSec: number;
  minPrice: number;
  maxPrice: number;
  rowWidth: number;
  totalVolume: number;
  rows: VolumeProfileRow[];
  pocIndex: number;
  pocPrice: number;
  vaStartIndex: number;
  vaEndIndex: number;
  valPrice: number;
  vahPrice: number;
  vaVolume: number;
  maxRowVolume: number;
}

export interface GhostBar {
  timeSec: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface PatternTradeDrawing {
  id: string;
  type: PatternTradeToolId;
  points: DrawingPoint[];
  color: string;
  lineWidth?: number;
  lineStyle?: 'solid' | 'dashed' | 'dotted';
  text?: string;
  locked?: boolean;
  hidden?: boolean;
  fillColor?: string;
  /** Risk/Reward configuration for `long_position` / `short_position`. */
  riskReward?: RiskRewardOptions;
  /** Profit zone color (default `#08998133`). */
  profitColor?: string;
  /** Stop/Loss zone color (default `#F2364533`). */
  stopColor?: string;
  /** Anchored VWAP options. */
  vwapOptions?: AnchoredVwapOptions;
  /** Fixed Range Volume Profile options. */
  volumeProfileOptions?: VolumeProfileOptions;
  /** Elliott wave degree label style (e.g., '(1)' vs '1' vs 'I'). */
  elliottDegree?: 'cycle' | 'primary' | 'intermediate' | 'minor';
}

export interface PatternTradeToolMeta {
  id: PatternTradeToolId;
  tvId: string;
  category: 'patterns' | 'waves' | 'cycles' | 'trade' | 'volume';
  pointCount: number;
  defaultColor: string;
  defaultFillColor?: string;
  defaultLineWidth: number;
}

export const PATTERN_TRADE_TOOL_REGISTRY: Readonly<Record<PatternTradeToolId, PatternTradeToolMeta>> = {
  xabcd_pattern: {
    id: 'xabcd_pattern',
    tvId: 'LineTool5PointsPattern',
    category: 'patterns',
    pointCount: 5,
    defaultColor: '#2962FF',
    defaultFillColor: 'rgba(41, 98, 255, 0.2)',
    defaultLineWidth: 2,
  },
  cypher_pattern: {
    id: 'cypher_pattern',
    tvId: 'LineToolCypherPattern',
    category: 'patterns',
    pointCount: 5,
    defaultColor: '#9c27b0',
    defaultFillColor: 'rgba(156, 39, 176, 0.2)',
    defaultLineWidth: 2,
  },
  head_and_shoulders: {
    id: 'head_and_shoulders',
    tvId: 'LineToolHeadAndShoulders',
    category: 'patterns',
    pointCount: 7,
    defaultColor: '#2962FF',
    defaultFillColor: 'rgba(41, 98, 255, 0.18)',
    defaultLineWidth: 2,
  },
  triangle_pattern: {
    id: 'triangle_pattern',
    tvId: 'LineToolTrianglePattern',
    category: 'patterns',
    pointCount: 4,
    defaultColor: '#9c27b0',
    defaultFillColor: 'rgba(156, 39, 176, 0.2)',
    defaultLineWidth: 2,
  },
  '3divers_pattern': {
    id: '3divers_pattern',
    tvId: 'LineToolThreeDrivers',
    category: 'patterns',
    pointCount: 7,
    defaultColor: '#9c27b0',
    defaultFillColor: 'rgba(156, 39, 176, 0.18)',
    defaultLineWidth: 2,
  },
  elliott_impulse_wave: {
    id: 'elliott_impulse_wave',
    tvId: 'LineToolElliottImpulse',
    category: 'waves',
    pointCount: 6,
    defaultColor: '#2962FF',
    defaultLineWidth: 2,
  },
  elliott_correction: {
    id: 'elliott_correction',
    tvId: 'LineToolElliottCorrection',
    category: 'waves',
    pointCount: 4,
    defaultColor: '#2962FF',
    defaultLineWidth: 2,
  },
  elliott_triangle_wave: {
    id: 'elliott_triangle_wave',
    tvId: 'LineToolElliottTriangle',
    category: 'waves',
    pointCount: 6,
    defaultColor: '#2962FF',
    defaultLineWidth: 2,
  },
  elliott_double_combo: {
    id: 'elliott_double_combo',
    tvId: 'LineToolElliottDoubleCombo',
    category: 'waves',
    pointCount: 4,
    defaultColor: '#2962FF',
    defaultLineWidth: 2,
  },
  elliott_triple_combo: {
    id: 'elliott_triple_combo',
    tvId: 'LineToolElliottTripleCombo',
    category: 'waves',
    pointCount: 6,
    defaultColor: '#2962FF',
    defaultLineWidth: 2,
  },
  cyclic_lines: {
    id: 'cyclic_lines',
    tvId: 'LineToolCircleLines',
    category: 'cycles',
    pointCount: 2,
    defaultColor: '#2962FF',
    defaultLineWidth: 1,
  },
  time_cycles: {
    id: 'time_cycles',
    tvId: 'LineToolTimeCycles',
    category: 'cycles',
    pointCount: 2,
    defaultColor: '#2962FF',
    defaultFillColor: 'rgba(41, 98, 255, 0.12)',
    defaultLineWidth: 1,
  },
  sine_line: {
    id: 'sine_line',
    tvId: 'LineToolSineLine',
    category: 'cycles',
    pointCount: 2,
    defaultColor: '#2962FF',
    defaultLineWidth: 2,
  },
  long_position: {
    id: 'long_position',
    tvId: 'LineToolRiskRewardLong',
    category: 'trade',
    pointCount: 3,
    defaultColor: '#808080',
    defaultFillColor: '#08998133',
    defaultLineWidth: 1,
  },
  short_position: {
    id: 'short_position',
    tvId: 'LineToolRiskRewardShort',
    category: 'trade',
    pointCount: 3,
    defaultColor: '#808080',
    defaultFillColor: '#F2364533',
    defaultLineWidth: 1,
  },
  forecast: {
    id: 'forecast',
    tvId: 'LineToolPrediction',
    category: 'trade',
    pointCount: 2,
    defaultColor: '#2962FF',
    defaultFillColor: 'rgba(41, 98, 255, 0.15)',
    defaultLineWidth: 2,
  },
  bars_pattern: {
    id: 'bars_pattern',
    tvId: 'LineToolBarsPattern',
    category: 'trade',
    pointCount: 3,
    defaultColor: '#2962FF',
    defaultLineWidth: 1,
  },
  ghost_feed: {
    id: 'ghost_feed',
    tvId: 'LineToolGhostFeed',
    category: 'trade',
    pointCount: 2,
    defaultColor: '#089981',
    defaultLineWidth: 1,
  },
  projection: {
    id: 'projection',
    tvId: 'LineToolProjection',
    category: 'trade',
    pointCount: 3,
    defaultColor: '#2962FF',
    defaultFillColor: 'rgba(41, 98, 255, 0.2)',
    defaultLineWidth: 2,
  },
  anchored_vwap: {
    id: 'anchored_vwap',
    tvId: 'LineToolAnchoredVWAP',
    category: 'volume',
    pointCount: 1,
    defaultColor: '#1e88e5',
    defaultFillColor: 'rgba(76, 175, 80, 0.08)',
    defaultLineWidth: 2,
  },
  fixed_range_volume_profile: {
    id: 'fixed_range_volume_profile',
    tvId: 'LineToolFixedRangeVolumeProfile',
    category: 'volume',
    pointCount: 2,
    defaultColor: '#2962FF',
    defaultFillColor: 'rgba(41, 98, 255, 0.35)',
    defaultLineWidth: 1,
  },
};

const PATTERN_TRADE_SET = new Set<string>(PATTERN_TRADE_TOOL_IDS);

export function isPatternTradeTool(type: string): type is PatternTradeToolId {
  return PATTERN_TRADE_SET.has(type);
}

export function patternTradePointCount(tool: PatternTradeToolId): number {
  return PATTERN_TRADE_TOOL_REGISTRY[tool].pointCount;
}

// ---------------------------------------------------------------------------
// Pure Mathematical Calculations (TradingView v29.4.0 Parity)
// ---------------------------------------------------------------------------

/** XABCD harmonic ratios: XAB = |B-A|/|A-X|, ABC = |C-B|/|B-A|, BCD = |D-C|/|C-B|, XAD = |D-A|/|A-X|. */
export function computeXabcdRatios(points: readonly DrawingPoint[]): XabcdRatios | null {
  if (points.length < 5) return null;
  const [x, a, b, c, d] = points;
  const xa = Math.abs(a.price - x.price);
  const ab = Math.abs(b.price - a.price);
  const bc = Math.abs(c.price - b.price);
  const cd = Math.abs(d.price - c.price);
  const ad = Math.abs(d.price - a.price);
  return {
    xab: xa > 0 ? ab / xa : 0,
    abc: ab > 0 ? bc / ab : 0,
    bcd: bc > 0 ? cd / bc : 0,
    xad: xa > 0 ? ad / xa : 0,
  };
}

/** Cypher harmonic ratios: XAB = |B-A|/|A-X|, XAC = |C-A|/|A-X|, XCD = |D-C|/|C-X|. */
export function computeCypherRatios(points: readonly DrawingPoint[]): CypherRatios | null {
  if (points.length < 5) return null;
  const [x, a, b, c, d] = points;
  const xa = Math.abs(a.price - x.price);
  const ab = Math.abs(b.price - a.price);
  const ac = Math.abs(c.price - a.price);
  const xc = Math.abs(c.price - x.price);
  const cd = Math.abs(d.price - c.price);
  return {
    xab: xa > 0 ? ab / xa : 0,
    xac: xa > 0 ? ac / xa : 0,
    xcd: xc > 0 ? cd / xc : 0,
  };
}

/** Three Drives harmonic ratios from 7 points (0..6). */
export function computeThreeDrivesRatios(points: readonly DrawingPoint[]): ThreeDrivesRatios | null {
  if (points.length < 7) return null;
  const [p0, p1, p2, p3, p4, p5, p6] = points;
  const d1 = Math.abs(p1.price - p0.price);
  const r1 = Math.abs(p2.price - p1.price);
  const d2 = Math.abs(p3.price - p2.price);
  const r2 = Math.abs(p4.price - p3.price);
  const d3 = Math.abs(p5.price - p4.price);
  return {
    drive1Retrace: d1 > 0 ? r1 / d1 : 0,
    drive2Ext: r1 > 0 ? d2 / r1 : 0,
    drive2Retrace: d2 > 0 ? r2 / d2 : 0,
    drive3Ext: r2 > 0 ? d3 / r2 : 0,
  };
}

/**
 * Exact TradingView `LineToolRiskRewardLong` / `LineToolRiskRewardShort` metrics.
 * - Long: profit when `targetPrice > entryPrice`, loss when `stopPrice < entryPrice`.
 * - Short: profit when `targetPrice < entryPrice`, loss when `stopPrice > entryPrice`.
 */
export function computeRiskRewardMetrics(
  side: 'long' | 'short',
  entryPrice: number,
  targetPrice: number,
  stopPrice: number,
  options: RiskRewardOptions = {},
): RiskRewardMetrics {
  const accountSize = options.accountSize ?? 1000;
  const riskInput = options.risk ?? 25;
  const riskDisplayMode = options.riskDisplayMode ?? 'percents';
  const lotSize = options.lotSize ?? 1;
  const minTick = options.minTick && options.minTick > 0 ? options.minTick : 0.01;

  const rewardDistance =
    side === 'long' ? targetPrice - entryPrice : entryPrice - targetPrice;
  const riskDistance =
    side === 'long' ? entryPrice - stopPrice : stopPrice - entryPrice;

  const riskRewardRatio =
    riskDistance > 0 && Number.isFinite(rewardDistance)
      ? rewardDistance / riskDistance
      : Number.NaN;

  const entryBase = Math.abs(entryPrice);
  const targetPercent = entryBase > 0 ? (rewardDistance / entryBase) * 100 : 0;
  const stopPercent = entryBase > 0 ? (riskDistance / entryBase) * 100 : 0;

  const targetTicks = rewardDistance / minTick;
  const stopTicks = riskDistance / minTick;

  const plannedRiskMoney =
    riskDisplayMode === 'money' ? riskInput : (accountSize * riskInput) / 100;

  const qty =
    typeof options.qty === 'number' && Number.isFinite(options.qty)
      ? Math.max(0, options.qty)
      : riskDistance > 0 && lotSize > 0
        ? plannedRiskMoney / (riskDistance * lotSize)
        : 0;

  const riskAmount = qty * Math.max(0, riskDistance) * lotSize;
  const targetPnl = qty * rewardDistance * lotSize;
  const stopPnl = -qty * riskDistance * lotSize;

  return {
    side,
    entryPrice,
    targetPrice,
    stopPrice,
    rewardDistance,
    riskDistance,
    riskRewardRatio,
    targetPercent,
    stopPercent,
    targetTicks,
    stopTicks,
    qty,
    riskAmount,
    targetPnl,
    stopPnl,
    accountAtTarget: accountSize + targetPnl,
    accountAtStop: accountSize + stopPnl,
  };
}

function barSourcePrice(bar: Bar, source: VwapPriceSource): number {
  switch (source) {
    case 'open':
      return bar.open;
    case 'high':
      return bar.high;
    case 'low':
      return bar.low;
    case 'close':
      return bar.close;
    case 'hl2':
      return (bar.high + bar.low) / 2;
    case 'ohlc4':
      return (bar.open + bar.high + bar.low + bar.close) / 4;
    case 'hlc3':
    default:
      return (bar.high + bar.low + bar.close) / 3;
  }
}

/**
 * Exact TradingView `AnchoredVWAP` calculation (from `library.6ef314468a2a940f40f4.js` module 46367):
 * - Starts accumulating at the first bar with `barTimeSec >= anchorTimeSec`.
 * - `cumTPV += src * vol`, `cumVol += vol`, `cumTP2V += src * src * vol`
 * - `vwap = cumTPV / cumVol`
 * - `stdev = sqrt(max(0, cumTP2V / cumVol - vwap * vwap))`
 * - Missing / `NaN` / non-finite / negative volumes are safely treated as 0 (never poisons sum with NaN).
 *   If cumulative volume is still 0 on a bar, falls back to unweighted cumulative mean of `src` so a valid line is still drawn.
 */
export function computeAnchoredVwap(
  bars: readonly Bar[],
  anchorTimeSec: number,
  options: AnchoredVwapOptions = {},
): AnchoredVwapPoint[] {
  if (!bars.length || !Number.isFinite(anchorTimeSec)) return [];
  const source: VwapPriceSource = options.source ?? 'hlc3';
  const bandsMode = options.bandsMode ?? 'Standard Deviation';
  const show1 = options.showBand1 ?? true;
  const mult1 = options.band1Multiplier ?? 1;
  const show2 = options.showBand2 ?? false;
  const mult2 = options.band2Multiplier ?? 2;
  const show3 = options.showBand3 ?? false;
  const mult3 = options.band3Multiplier ?? 3;

  let cumTPV = 0;
  let cumVol = 0;
  let cumTP2V = 0;
  let unweightedSum = 0;
  let unweightedSumSq = 0;
  let unweightedCount = 0;

  const result: AnchoredVwapPoint[] = [];

  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    const tSec = barTimeToSeconds(bar.time);
    if (!Number.isFinite(tSec) || tSec < anchorTimeSec) continue;

    const src = barSourcePrice(bar, source);
    if (!Number.isFinite(src)) continue;

    const rawVol = bar.volume;
    const vol = typeof rawVol === 'number' && Number.isFinite(rawVol) && rawVol > 0 ? rawVol : 0;

    cumTPV += src * vol;
    cumVol += vol;
    cumTP2V += src * src * vol;
    unweightedSum += src;
    unweightedSumSq += src * src;
    unweightedCount += 1;

    let vwap: number;
    let variance: number;
    if (cumVol > 0) {
      vwap = cumTPV / cumVol;
      variance = cumTP2V / cumVol - vwap * vwap;
    } else {
      vwap = unweightedSum / unweightedCount;
      variance = unweightedSumSq / unweightedCount - vwap * vwap;
    }

    const stdev = Math.sqrt(Math.max(0, variance));
    const bandDist = bandsMode === 'Percentage' ? 0.01 * vwap : stdev;

    result.push({
      timeSec: tSec,
      barIndex: i,
      vwap,
      stdev,
      upper1: show1 ? vwap + bandDist * mult1 : null,
      lower1: show1 ? vwap - bandDist * mult1 : null,
      upper2: show2 ? vwap + bandDist * mult2 : null,
      lower2: show2 ? vwap - bandDist * mult2 : null,
      upper3: show3 ? vwap + bandDist * mult3 : null,
      lower3: show3 ? vwap - bandDist * mult3 : null,
    });
  }

  return result;
}

/**
 * Exact TradingView `FixedRangeVolumeProfile` calculation (from `library.6ef314468a2a940f40f4.js`
 * module 7370 `VolumeProfileBase` + module 43789 `VolumeByPriceExpr._calculateValueArea`):
 * - Filters bars inside `[min(startTimeSec, endTimeSec), max(startTimeSec, endTimeSec)]`.
 * - Buckets price range `[minPrice, maxPrice]` into `N` rows (default 24).
 * - Distributes each bar's valid volume across covered rows `[indexLow..indexHigh]`, splitting into
 *   `upVolume` (`close >= open`) and `downVolume` (`close < open`).
 * - POC = row with highest total volume.
 * - Value Area (default 70%) expands outward from POC row, greedily choosing the neighbor row
 *   (`vaStart` below vs `vaEnd` above) with larger volume (tie-breaking by closer distance to POC,
 *   then upward per TV `_calculateValueArea`).
 */
export function computeFixedRangeVolumeProfile(
  bars: readonly Bar[],
  startTimeSec: number,
  endTimeSec: number,
  options: VolumeProfileOptions = {},
): FixedRangeVolumeProfileResult | null {
  if (!bars.length || !Number.isFinite(startTimeSec) || !Number.isFinite(endTimeSec)) {
    return null;
  }
  const t0 = Math.min(startTimeSec, endTimeSec);
  const t1 = Math.max(startTimeSec, endTimeSec);
  const rowCount = Math.max(1, Math.min(6000, Math.floor(options.rowCount ?? 24)));
  const vaPercent = Math.max(1, Math.min(100, options.valueAreaPercent ?? 70));
  const minTick = options.minTick && options.minTick > 0 ? options.minTick : 1e-8;

  const rangeBars: Bar[] = [];
  let minPrice = Number.POSITIVE_INFINITY;
  let maxPrice = Number.NEGATIVE_INFINITY;

  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    const tSec = barTimeToSeconds(bar.time);
    if (!Number.isFinite(tSec) || tSec < t0 || tSec > t1) continue;
    if (!Number.isFinite(bar.low) || !Number.isFinite(bar.high)) continue;
    rangeBars.push(bar);
    if (bar.low < minPrice) minPrice = bar.low;
    if (bar.high > maxPrice) maxPrice = bar.high;
  }

  if (rangeBars.length === 0 || !Number.isFinite(minPrice) || !Number.isFinite(maxPrice)) {
    return null;
  }

  const rowWidth = Math.max((maxPrice - minPrice) / rowCount, minTick);
  const upVols = new Float64Array(rowCount);
  const downVols = new Float64Array(rowCount);

  for (let i = 0; i < rangeBars.length; i++) {
    const bar = rangeBars[i];
    const rawVol = bar.volume;
    const vol = typeof rawVol === 'number' && Number.isFinite(rawVol) && rawVol > 0 ? rawVol : 0;
    if (vol <= 0) continue;

    let idxLow = Math.floor((bar.low - minPrice) / rowWidth);
    let idxHigh = Math.ceil((bar.high - minPrice) / rowWidth) - 1;
    idxLow = Math.max(0, idxLow);
    idxHigh = Math.min(rowCount - 1, Math.max(0, idxHigh));
    idxLow = Math.min(idxLow, idxHigh);

    const span = idxHigh - idxLow + 1;
    const perRow = vol / span;
    const isUp = bar.close >= bar.open;
    for (let r = idxLow; r <= idxHigh; r++) {
      if (isUp) upVols[r] += perRow;
      else downVols[r] += perRow;
    }
  }

  const rows: VolumeProfileRow[] = new Array(rowCount);
  let totalVolume = 0;
  let pocIndex = 0;
  let maxRowVolume = -1;

  for (let r = 0; r < rowCount; r++) {
    const priceLow = minPrice + r * rowWidth;
    const priceHigh = priceLow + rowWidth;
    const upVolume = upVols[r];
    const downVolume = downVols[r];
    const rowTotal = upVolume + downVolume;
    totalVolume += rowTotal;
    if (rowTotal > maxRowVolume) {
      maxRowVolume = rowTotal;
      pocIndex = r;
    }
    rows[r] = {
      index: r,
      priceLow,
      priceHigh,
      priceMid: (priceLow + priceHigh) * 0.5,
      upVolume,
      downVolume,
      totalVolume: rowTotal,
      inValueArea: false,
      isPoc: false,
    };
  }

  rows[pocIndex].isPoc = true;

  // TradingView `_calculateValueArea` exact expansion from POC
  const targetVaVol = totalVolume * (vaPercent * 0.01);
  let vaStart = pocIndex - 1;
  let vaEnd = pocIndex + 1;
  let vaVolume = rows[pocIndex].totalVolume;
  let nextAdd = 0;
  let dir: 0 | 1 | null = null;

  while (vaVolume + nextAdd <= targetVaVol || dir === null) {
    if (dir !== null) {
      vaVolume += nextAdd;
      if (dir === 0) vaStart--;
      else vaEnd++;
    }
    if (vaStart < 0 && vaEnd >= rowCount) break;
    if (vaVolume >= targetVaVol) break;

    if (vaStart >= 0 && vaEnd < rowCount) {
      const belowVol = rows[vaStart].totalVolume;
      const aboveVol = rows[vaEnd].totalVolume;
      if (belowVol > aboveVol) {
        nextAdd = belowVol;
        dir = 0;
      } else if (aboveVol > belowVol) {
        nextAdd = aboveVol;
        dir = 1;
      } else {
        const distBelow = Math.abs(pocIndex - vaStart);
        const distAbove = Math.abs(pocIndex - vaEnd);
        if (distBelow < distAbove) {
          nextAdd = belowVol;
          dir = 0;
        } else {
          nextAdd = aboveVol;
          dir = 1;
        }
      }
    } else if (vaStart >= 0) {
      nextAdd = rows[vaStart].totalVolume;
      dir = 0;
    } else {
      nextAdd = rows[vaEnd].totalVolume;
      dir = 1;
    }

    // If adding nextAdd exceeds targetVaVol, include that crossing row so VA >= target (standard & TV inclusive behavior when needed).
    if (vaVolume + nextAdd > targetVaVol) {
      vaVolume += nextAdd;
      if (dir === 0) vaStart--;
      else vaEnd++;
      break;
    }
  }

  const finalVaStart = Math.max(0, Math.min(pocIndex, vaStart + 1));
  const finalVaEnd = Math.min(rowCount - 1, Math.max(pocIndex, vaEnd - 1));
  for (let r = finalVaStart; r <= finalVaEnd; r++) {
    rows[r].inValueArea = true;
  }

  return {
    startTimeSec: t0,
    endTimeSec: t1,
    minPrice,
    maxPrice,
    rowWidth,
    totalVolume,
    rows,
    pocIndex,
    pocPrice: rows[pocIndex].priceMid,
    vaStartIndex: finalVaStart,
    vaEndIndex: finalVaEnd,
    valPrice: rows[finalVaStart].priceLow,
    vahPrice: rows[finalVaEnd].priceHigh,
    vaVolume,
    maxRowVolume: Math.max(0, maxRowVolume),
  };
}

/**
 * Copy source bars in `[startTimeSec, endTimeSec]` and translate them onto
 * `(placementTimeSec, placementPrice)` preserving relative time & price deltas.
 */
export function extractBarsPatternGhost(
  bars: readonly Bar[],
  startTimeSec: number,
  endTimeSec: number,
  placementTimeSec: number,
  placementPrice: number,
): GhostBar[] {
  const t0 = Math.min(startTimeSec, endTimeSec);
  const t1 = Math.max(startTimeSec, endTimeSec);
  const src: Array<{ bar: Bar; tSec: number }> = [];
  for (const bar of bars) {
    const tSec = barTimeToSeconds(bar.time);
    if (Number.isFinite(tSec) && tSec >= t0 && tSec <= t1) {
      src.push({ bar, tSec });
    }
  }
  if (src.length === 0) return [];
  const baseTime = src[0].tSec;
  const basePrice = src[0].bar.open;
  return src.map(({ bar, tSec }) => ({
    timeSec: placementTimeSec + (tSec - baseTime),
    open: placementPrice + (bar.open - basePrice),
    high: placementPrice + (bar.high - basePrice),
    low: placementPrice + (bar.low - basePrice),
    close: placementPrice + (bar.close - basePrice),
  }));
}

// ---------------------------------------------------------------------------
// Internal Helpers for Hit-Testing & Rendering
// ---------------------------------------------------------------------------

const isFiniteNum = (v: number | null | undefined): v is number =>
  typeof v === 'number' && Number.isFinite(v);

const dist = (a: ScreenPoint, b: ScreenPoint): number =>
  Math.hypot(a.x - b.x, a.y - b.y);

function segmentDist(
  p: ScreenPoint,
  a: ScreenPoint,
  b: ScreenPoint,
  mode: 'segment' | 'line' = 'segment',
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return dist(p, a);
  const raw = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  const t = mode === 'line' ? raw : Math.max(0, Math.min(1, raw));
  return dist(p, { x: a.x + t * dx, y: a.y + t * dy });
}

function projectPoint(p: DrawingPoint, projection: DrawingProjection): ScreenPoint | null {
  const x = projection.timeToX(p.timeSec);
  const y = projection.priceToY(p.price);
  return isFiniteNum(x) && isFiniteNum(y) ? { x, y } : null;
}

function projectAll(
  points: readonly DrawingPoint[],
  projection: DrawingProjection,
): ScreenPoint[] {
  const out: ScreenPoint[] = [];
  for (const p of points) {
    const sp = projectPoint(p, projection);
    if (sp) out.push(sp);
  }
  return out;
}

function polylineDist(p: ScreenPoint, pts: readonly ScreenPoint[], closed = false): number {
  let min = Number.POSITIVE_INFINITY;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = segmentDist(p, pts[i], pts[i + 1]);
    if (d < min) min = d;
  }
  if (closed && pts.length >= 3) {
    const d = segmentDist(p, pts[pts.length - 1], pts[0]);
    if (d < min) min = d;
  }
  return min;
}

/** Resolve Long/Short Position points: supports 3 points `[entry, target, stop]` or 2 points `[entry, rightEdge]`. */
function resolveRiskRewardPrices(drawing: PatternTradeDrawing): {
  entryPoint: DrawingPoint;
  endTimeSec: number;
  targetPrice: number;
  stopPrice: number;
} | null {
  if (drawing.points.length === 0) return null;
  const entry = drawing.points[0];
  const isLong = drawing.type === 'long_position';
  const defaultSpan = Math.max(Math.abs(entry.price) * 0.02, 1);

  if (drawing.points.length >= 3) {
    const targetPt = drawing.points[1];
    const stopPt = drawing.points[2];
    const endTimeSec = Math.max(entry.timeSec, targetPt.timeSec, stopPt.timeSec);
    return {
      entryPoint: entry,
      endTimeSec: endTimeSec === entry.timeSec ? entry.timeSec + 3600 : endTimeSec,
      targetPrice: targetPt.price,
      stopPrice: stopPt.price,
    };
  }
  if (drawing.points.length === 2) {
    const second = drawing.points[1];
    const span = Math.abs(second.price - entry.price) || defaultSpan;
    return {
      entryPoint: entry,
      endTimeSec: second.timeSec,
      targetPrice: isLong ? entry.price + span : entry.price - span,
      stopPrice: isLong ? entry.price - span * 0.5 : entry.price + span * 0.5,
    };
  }
  return {
    entryPoint: entry,
    endTimeSec: entry.timeSec + 3600,
    targetPrice: isLong ? entry.price + defaultSpan : entry.price - defaultSpan,
    stopPrice: isLong ? entry.price - defaultSpan * 0.5 : entry.price + defaultSpan * 0.5,
  };
}

function elliottLabels(tool: PatternTradeToolId): readonly string[] {
  switch (tool) {
    case 'elliott_impulse_wave':
      return ['(0)', '(1)', '(2)', '(3)', '(4)', '(5)'];
    case 'elliott_correction':
      return ['(0)', '(A)', '(B)', '(C)'];
    case 'elliott_triangle_wave':
      return ['(0)', '(A)', '(B)', '(C)', '(D)', '(E)'];
    case 'elliott_double_combo':
      return ['(0)', '(W)', '(X)', '(Y)'];
    case 'elliott_triple_combo':
      return ['(0)', '(W)', '(X)', '(Y)', '(X)', '(Z)'];
    default:
      return [];
  }
}

// ---------------------------------------------------------------------------
// Hit Testing
// ---------------------------------------------------------------------------

export function hitTestPatternTradeDrawing(
  drawing: PatternTradeDrawing,
  point: ScreenPoint,
  projection: DrawingProjection,
  tolerance: number,
  viewport?: ShapeNoteViewport,
  bars?: readonly Bar[],
  markerScale = 1,
): DrawingHit | null {
  if (
    drawing.hidden ||
    !isFiniteNum(point.x) ||
    !isFiniteNum(point.y) ||
    !isFiniteNum(tolerance) ||
    tolerance < 0
  ) {
    return null;
  }

  const dpr = viewport?.dpr ?? markerScale;
  const screenPts = projectAll(drawing.points, projection);
  if (screenPts.length === 0) return null;

  if (!drawing.locked) {
    for (let i = 0; i < screenPts.length; i++) {
      if (dist(point, screenPts[i]) <= tolerance) {
        return { id: drawing.id, part: 'anchor', anchorIndex: i };
      }
    }
  }

  let hit = false;
  switch (drawing.type) {
    case 'xabcd_pattern':
    case 'cypher_pattern':
    case 'head_and_shoulders':
    case 'triangle_pattern':
    case '3divers_pattern':
    case 'elliott_impulse_wave':
    case 'elliott_correction':
    case 'elliott_triangle_wave':
    case 'elliott_double_combo':
    case 'elliott_triple_combo': {
      hit = polylineDist(point, screenPts, drawing.type === 'triangle_pattern') <= tolerance;
      if (!hit && drawing.type === 'head_and_shoulders' && screenPts.length >= 5) {
        hit = segmentDist(point, screenPts[2], screenPts[4], 'line') <= tolerance;
      }
      if (!hit && (drawing.type === 'xabcd_pattern' || drawing.type === 'cypher_pattern') && screenPts.length >= 5) {
        hit =
          segmentDist(point, screenPts[0], screenPts[2]) <= tolerance ||
          segmentDist(point, screenPts[2], screenPts[4]) <= tolerance ||
          segmentDist(point, screenPts[0], screenPts[4]) <= tolerance;
      }
      break;
    }
    case 'cyclic_lines': {
      if (screenPts.length >= 2) {
        const step = Math.abs(screenPts[1].x - screenPts[0].x);
        if (step >= 2) {
          const offset = Math.abs((point.x - screenPts[0].x) % step);
          const distToLine = Math.min(offset, step - offset);
          hit = distToLine <= tolerance;
        } else {
          hit = Math.abs(point.x - screenPts[0].x) <= tolerance;
        }
      }
      break;
    }
    case 'time_cycles': {
      if (screenPts.length >= 2) {
        const step = Math.abs(screenPts[1].x - screenPts[0].x);
        const baseY = viewport ? viewport.y + viewport.height : screenPts[0].y;
        if (step >= 2) {
          const r = step * 0.5;
          const idx = Math.floor((point.x - screenPts[0].x) / step);
          const cx = screenPts[0].x + (idx + 0.5) * step;
          const d = Math.abs(Math.hypot(point.x - cx, point.y - baseY) - r);
          hit = point.y <= baseY + tolerance && d <= tolerance;
        }
      }
      break;
    }
    case 'sine_line': {
      if (screenPts.length >= 2) {
        const [p0, p1] = screenPts;
        const halfPeriod = Math.abs(p1.x - p0.x);
        const midY = (p0.y + p1.y) * 0.5;
        const amp = (p0.y - p1.y) * 0.5;
        if (halfPeriod >= 2) {
          const phase = ((point.x - p0.x) / halfPeriod) * Math.PI + Math.PI / 2;
          const sineY = midY + amp * Math.sin(phase);
          hit = Math.abs(point.y - sineY) <= tolerance + 2 * dpr;
        }
      }
      break;
    }
    case 'long_position':
    case 'short_position': {
      const rr = resolveRiskRewardPrices(drawing);
      if (rr) {
        const x0 = projection.timeToX(rr.entryPoint.timeSec);
        const x1 = projection.timeToX(rr.endTimeSec);
        const yEntry = projection.priceToY(rr.entryPoint.price);
        const yTarget = projection.priceToY(rr.targetPrice);
        const yStop = projection.priceToY(rr.stopPrice);
        if (isFiniteNum(x0) && isFiniteNum(yEntry) && isFiniteNum(yTarget) && isFiniteNum(yStop)) {
          const left = isFiniteNum(x1) ? Math.min(x0, x1) : x0;
          const right = isFiniteNum(x1) ? Math.max(x0, x1, left + 80 * dpr) : x0 + 120 * dpr;
          const top = Math.min(yEntry, yTarget, yStop);
          const bottom = Math.max(yEntry, yTarget, yStop);
          hit =
            point.x >= left - tolerance &&
            point.x <= right + tolerance &&
            point.y >= top - tolerance &&
            point.y <= bottom + tolerance;
        }
      }
      break;
    }
    case 'forecast': {
      if (screenPts.length >= 2) {
        const [p0, p1] = screenPts;
        const left = Math.min(p0.x, p1.x);
        const right = Math.max(p0.x, p1.x);
        const top = Math.min(p0.y, p1.y);
        const bottom = Math.max(p0.y, p1.y);
        hit =
          segmentDist(point, p0, p1) <= tolerance ||
          (point.x >= left - tolerance &&
            point.x <= right + tolerance &&
            point.y >= top - tolerance &&
            point.y <= bottom + tolerance);
      }
      break;
    }
    case 'bars_pattern':
    case 'ghost_feed':
    case 'projection': {
      if (screenPts.length >= 2) {
        hit = polylineDist(point, screenPts, drawing.type === 'projection' && screenPts.length >= 3) <= tolerance;
      }
      break;
    }
    case 'anchored_vwap': {
      if (bars && bars.length > 0 && drawing.points[0]) {
        const vwapPts = computeAnchoredVwap(bars, drawing.points[0].timeSec, drawing.vwapOptions);
        const projected: ScreenPoint[] = [];
        for (const vp of vwapPts) {
          const x = projection.timeToX(vp.timeSec);
          const y = projection.priceToY(vp.vwap);
          if (isFiniteNum(x) && isFiniteNum(y)) projected.push({ x, y });
        }
        hit = projected.length >= 2 && polylineDist(point, projected, false) <= tolerance;
      } else if (screenPts[0]) {
        hit = dist(point, screenPts[0]) <= tolerance;
      }
      break;
    }
    case 'fixed_range_volume_profile': {
      if (screenPts.length >= 2) {
        const left = Math.min(screenPts[0].x, screenPts[1].x);
        const right = Math.max(screenPts[0].x, screenPts[1].x);
        if (bars && bars.length > 0 && drawing.points.length >= 2) {
          const vp = computeFixedRangeVolumeProfile(
            bars,
            drawing.points[0].timeSec,
            drawing.points[1].timeSec,
            drawing.volumeProfileOptions,
          );
          if (vp) {
            const yTop = projection.priceToY(vp.maxPrice);
            const yBottom = projection.priceToY(vp.minPrice);
            if (isFiniteNum(yTop) && isFiniteNum(yBottom)) {
              hit =
                point.x >= left - tolerance &&
                point.x <= right + tolerance &&
                point.y >= Math.min(yTop, yBottom) - tolerance &&
                point.y <= Math.max(yTop, yBottom) + tolerance;
              break;
            }
          }
        }
        hit = point.x >= left - tolerance && point.x <= right + tolerance;
      }
      break;
    }
  }

  return hit ? { id: drawing.id, part: 'body' } : null;
}

// ---------------------------------------------------------------------------
// Canvas2D Renderer
// ---------------------------------------------------------------------------

export interface PatternTradeRenderOptions {
  selected?: boolean;
  isDraft?: boolean;
  theme?: 'dark' | 'light';
  bars?: readonly Bar[];
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  bgColor: string,
  textColor: string,
  dpr: number,
): void {
  ctx.save();
  const fontSize = 11 * dpr;
  ctx.font = `600 ${fontSize}px Inter, system-ui, sans-serif`;
  const textW = ctx.measureText(text).width;
  const padX = 5 * dpr;
  const padY = 3 * dpr;
  const w = textW + padX * 2;
  const h = fontSize + padY * 2;
  ctx.fillStyle = bgColor;
  ctx.fillRect(x - w * 0.5, y - h * 0.5, w, h);
  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
  ctx.restore();
}

function drawHandles(
  ctx: CanvasRenderingContext2D,
  pts: readonly ScreenPoint[],
  color: string,
  dpr: number,
): void {
  ctx.save();
  ctx.setLineDash([]);
  for (const pt of pts) {
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 4 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 1.5 * dpr;
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  ctx.restore();
}

function fmtPrice(p: number): string {
  if (!Number.isFinite(p)) return '0';
  const abs = Math.abs(p);
  if (abs >= 1000) return p.toFixed(2);
  if (abs >= 1) return p.toFixed(4);
  return p.toFixed(5);
}

export function renderPatternTradeDrawing(
  ctx: CanvasRenderingContext2D,
  drawing: PatternTradeDrawing,
  projection: DrawingProjection,
  viewport: ShapeNoteViewport,
  options: PatternTradeRenderOptions = {},
): boolean {
  if (drawing.hidden) return false;
  const meta = PATTERN_TRADE_TOOL_REGISTRY[drawing.type];
  if (!meta) return false;

  const dpr = viewport.dpr ?? 1;
  const screenPts = projectAll(drawing.points, projection);
  if (screenPts.length === 0) return false;

  const strokeColor = drawing.color || meta.defaultColor;
  const fillColor = drawing.fillColor ?? meta.defaultFillColor ?? 'rgba(41, 98, 255, 0.2)';
  const lineWidth = (drawing.lineWidth ?? meta.defaultLineWidth) * dpr;
  const bars = options.bars ?? [];

  ctx.save();
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  switch (drawing.type) {
    case 'xabcd_pattern':
    case 'cypher_pattern': {
      // Shaded triangles: X-A-B and B-C-D
      if (screenPts.length >= 3) {
        ctx.beginPath();
        ctx.moveTo(screenPts[0].x, screenPts[0].y);
        ctx.lineTo(screenPts[1].x, screenPts[1].y);
        ctx.lineTo(screenPts[2].x, screenPts[2].y);
        ctx.closePath();
        ctx.fillStyle = fillColor;
        ctx.fill();
      }
      if (screenPts.length >= 5) {
        ctx.beginPath();
        ctx.moveTo(screenPts[2].x, screenPts[2].y);
        ctx.lineTo(screenPts[3].x, screenPts[3].y);
        ctx.lineTo(screenPts[4].x, screenPts[4].y);
        ctx.closePath();
        ctx.fillStyle = fillColor;
        ctx.fill();
      }
      // Main legs
      ctx.beginPath();
      ctx.moveTo(screenPts[0].x, screenPts[0].y);
      for (let i = 1; i < screenPts.length; i++) ctx.lineTo(screenPts[i].x, screenPts[i].y);
      ctx.stroke();

      // Dashed diagonals & Fibonacci ratio labels
      ctx.save();
      ctx.setLineDash([4 * dpr, 4 * dpr]);
      ctx.lineWidth = 1 * dpr;
      const diagPairs: Array<[number, number, string]> = [];
      if (drawing.type === 'xabcd_pattern') {
        const r = computeXabcdRatios(drawing.points);
        if (screenPts.length >= 3) diagPairs.push([0, 2, r ? r.xab.toFixed(3) : '']);
        if (screenPts.length >= 4) diagPairs.push([1, 3, r ? r.abc.toFixed(3) : '']);
        if (screenPts.length >= 5) {
          diagPairs.push([2, 4, r ? r.bcd.toFixed(3) : '']);
          diagPairs.push([0, 4, r ? r.xad.toFixed(3) : '']);
        }
      } else {
        const r = computeCypherRatios(drawing.points);
        if (screenPts.length >= 3) diagPairs.push([0, 2, r ? r.xab.toFixed(3) : '']);
        if (screenPts.length >= 4) diagPairs.push([0, 3, r ? r.xac.toFixed(3) : '']);
        if (screenPts.length >= 5) diagPairs.push([2, 4, r ? r.xcd.toFixed(3) : '']);
      }
      for (const [i0, i1, label] of diagPairs) {
        const a = screenPts[i0];
        const b = screenPts[i1];
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        if (label) {
          drawPill(ctx, (a.x + b.x) * 0.5, (a.y + b.y) * 0.5, label, strokeColor, '#ffffff', dpr);
        }
      }
      ctx.restore();

      const vertexNames = ['X', 'A', 'B', 'C', 'D'];
      for (let i = 0; i < Math.min(screenPts.length, 5); i++) {
        drawPill(ctx, screenPts[i].x, screenPts[i].y - 12 * dpr, vertexNames[i], strokeColor, '#ffffff', dpr);
      }
      break;
    }

    case 'head_and_shoulders': {
      // Shaded Left Shoulder (0-1-2), Head (2-3-4), Right Shoulder (4-5-6)
      const triIndices: Array<[number, number, number]> = [
        [0, 1, 2],
        [2, 3, 4],
        [4, 5, 6],
      ];
      for (const [a, b, c] of triIndices) {
        if (screenPts.length > c) {
          ctx.beginPath();
          ctx.moveTo(screenPts[a].x, screenPts[a].y);
          ctx.lineTo(screenPts[b].x, screenPts[b].y);
          ctx.lineTo(screenPts[c].x, screenPts[c].y);
          ctx.closePath();
          ctx.fillStyle = fillColor;
          ctx.fill();
        }
      }
      ctx.beginPath();
      ctx.moveTo(screenPts[0].x, screenPts[0].y);
      for (let i = 1; i < screenPts.length; i++) ctx.lineTo(screenPts[i].x, screenPts[i].y);
      ctx.stroke();

      // Extended neckline through P2 & P4
      if (screenPts.length >= 5) {
        const n0 = screenPts[2];
        const n1 = screenPts[4];
        const dx = n1.x - n0.x;
        const dy = n1.y - n0.y;
        ctx.save();
        ctx.setLineDash([5 * dpr, 4 * dpr]);
        ctx.beginPath();
        ctx.moveTo(n0.x - dx * 0.4, n0.y - dy * 0.4);
        ctx.lineTo(n1.x + dx * 0.6, n1.y + dy * 0.6);
        ctx.stroke();
        ctx.restore();
      }
      const hsLabels: Array<[number, string]> = [
        [1, 'L. Shoulder'],
        [3, 'Head'],
        [5, 'R. Shoulder'],
      ];
      for (const [idx, lbl] of hsLabels) {
        if (screenPts[idx]) {
          drawPill(ctx, screenPts[idx].x, screenPts[idx].y - 12 * dpr, lbl, strokeColor, '#ffffff', dpr);
        }
      }
      break;
    }

    case 'triangle_pattern': {
      if (screenPts.length >= 3) {
        ctx.beginPath();
        ctx.moveTo(screenPts[0].x, screenPts[0].y);
        for (let i = 1; i < screenPts.length; i++) ctx.lineTo(screenPts[i].x, screenPts[i].y);
        ctx.closePath();
        ctx.fillStyle = fillColor;
        ctx.fill();
        ctx.stroke();
      } else if (screenPts.length === 2) {
        ctx.beginPath();
        ctx.moveTo(screenPts[0].x, screenPts[0].y);
        ctx.lineTo(screenPts[1].x, screenPts[1].y);
        ctx.stroke();
      }
      const tNames = ['A', 'B', 'C', 'D'];
      for (let i = 0; i < Math.min(screenPts.length, 4); i++) {
        drawPill(ctx, screenPts[i].x, screenPts[i].y - 12 * dpr, tNames[i], strokeColor, '#ffffff', dpr);
      }
      break;
    }

    case '3divers_pattern': {
      const drives: Array<[number, number, number]> = [
        [0, 1, 2],
        [2, 3, 4],
        [4, 5, 6],
      ];
      for (const [a, b, c] of drives) {
        if (screenPts.length > c) {
          ctx.beginPath();
          ctx.moveTo(screenPts[a].x, screenPts[a].y);
          ctx.lineTo(screenPts[b].x, screenPts[b].y);
          ctx.lineTo(screenPts[c].x, screenPts[c].y);
          ctx.closePath();
          ctx.fillStyle = fillColor;
          ctx.fill();
        }
      }
      ctx.beginPath();
      ctx.moveTo(screenPts[0].x, screenPts[0].y);
      for (let i = 1; i < screenPts.length; i++) ctx.lineTo(screenPts[i].x, screenPts[i].y);
      ctx.stroke();
      for (const [idx, lbl] of [[1, '1'], [3, '2'], [5, '3']] as const) {
        if (screenPts[idx]) {
          drawPill(ctx, screenPts[idx].x, screenPts[idx].y - 12 * dpr, lbl, strokeColor, '#ffffff', dpr);
        }
      }
      break;
    }

    case 'elliott_impulse_wave':
    case 'elliott_correction':
    case 'elliott_triangle_wave':
    case 'elliott_double_combo':
    case 'elliott_triple_combo': {
      ctx.beginPath();
      ctx.moveTo(screenPts[0].x, screenPts[0].y);
      for (let i = 1; i < screenPts.length; i++) ctx.lineTo(screenPts[i].x, screenPts[i].y);
      ctx.stroke();
      const labels = elliottLabels(drawing.type);
      for (let i = 0; i < Math.min(screenPts.length, labels.length); i++) {
        drawPill(ctx, screenPts[i].x, screenPts[i].y - 12 * dpr, labels[i], strokeColor, '#ffffff', dpr);
      }
      break;
    }

    case 'cyclic_lines': {
      if (screenPts.length >= 2) {
        const step = Math.abs(screenPts[1].x - screenPts[0].x);
        if (step >= 2) {
          const minX = viewport.x;
          const maxX = viewport.x + viewport.width;
          const firstIdx = Math.floor((minX - screenPts[0].x) / step);
          const lastIdx = Math.ceil((maxX - screenPts[0].x) / step);
          ctx.beginPath();
          for (let k = firstIdx; k <= lastIdx; k++) {
            const x = screenPts[0].x + k * step;
            ctx.moveTo(x, viewport.y);
            ctx.lineTo(x, viewport.y + viewport.height);
          }
          ctx.stroke();
        }
      }
      break;
    }

    case 'time_cycles': {
      if (screenPts.length >= 2) {
        const step = Math.abs(screenPts[1].x - screenPts[0].x);
        if (step >= 2) {
          const r = step * 0.5;
          const baseY = viewport.y + viewport.height;
          const firstIdx = Math.floor((viewport.x - screenPts[0].x) / step) - 1;
          const lastIdx = Math.ceil((viewport.x + viewport.width - screenPts[0].x) / step) + 1;
          for (let k = firstIdx; k <= lastIdx; k++) {
            const cx = screenPts[0].x + (k + 0.5) * step;
            ctx.beginPath();
            ctx.arc(cx, baseY, r, Math.PI, 0, false);
            ctx.fillStyle = fillColor;
            ctx.fill();
            ctx.stroke();
          }
        }
      }
      break;
    }

    case 'sine_line': {
      if (screenPts.length >= 2) {
        const [p0, p1] = screenPts;
        const halfPeriod = Math.abs(p1.x - p0.x);
        if (halfPeriod >= 2) {
          const midY = (p0.y + p1.y) * 0.5;
          const amp = (p0.y - p1.y) * 0.5;
          const startX = viewport.x;
          const endX = viewport.x + viewport.width;
          const stepPx = Math.max(2 * dpr, 2);
          ctx.beginPath();
          for (let x = startX; x <= endX; x += stepPx) {
            const phase = ((x - p0.x) / halfPeriod) * Math.PI + Math.PI / 2;
            const y = midY + amp * Math.sin(phase);
            if (x === startX) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      }
      break;
    }

    case 'long_position':
    case 'short_position': {
      const rr = resolveRiskRewardPrices(drawing);
      if (rr) {
        const side = drawing.type === 'long_position' ? 'long' : 'short';
        const metrics = computeRiskRewardMetrics(
          side,
          rr.entryPoint.price,
          rr.targetPrice,
          rr.stopPrice,
          drawing.riskReward,
        );
        const x0 = projection.timeToX(rr.entryPoint.timeSec);
        const x1 = projection.timeToX(rr.endTimeSec);
        const yEntry = projection.priceToY(rr.entryPoint.price);
        const yTarget = projection.priceToY(rr.targetPrice);
        const yStop = projection.priceToY(rr.stopPrice);

        if (isFiniteNum(x0) && isFiniteNum(yEntry) && isFiniteNum(yTarget) && isFiniteNum(yStop)) {
          const left = isFiniteNum(x1) ? Math.min(x0, x1) : x0;
          const right = isFiniteNum(x1) ? Math.max(x0, x1, left + 100 * dpr) : x0 + 140 * dpr;
          const w = right - left;

          // Profit zone (#08998133)
          ctx.fillStyle = drawing.profitColor ?? '#08998133';
          ctx.fillRect(left, Math.min(yEntry, yTarget), w, Math.abs(yTarget - yEntry));

          // Stop/Loss zone (#F2364533)
          ctx.fillStyle = drawing.stopColor ?? '#F2364533';
          ctx.fillRect(left, Math.min(yEntry, yStop), w, Math.abs(yStop - yEntry));

          // Entry divider line
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = 1.25 * dpr;
          ctx.beginPath();
          ctx.moveTo(left, yEntry);
          ctx.lineTo(right, yEntry);
          ctx.stroke();

          // Stats badges
          const cx = left + w * 0.5;
          const rrStr = Number.isFinite(metrics.riskRewardRatio)
            ? metrics.riskRewardRatio.toFixed(2)
            : '—';
          drawPill(
            ctx,
            cx,
            yTarget,
            `Target: ${fmtPrice(rr.targetPrice)} (${metrics.targetPercent >= 0 ? '+' : ''}${metrics.targetPercent.toFixed(2)}%)`,
            '#089981',
            '#ffffff',
            dpr,
          );
          drawPill(
            ctx,
            cx,
            yEntry,
            `R:R ${rrStr} | Qty ${metrics.qty.toFixed(2)}`,
            '#585858',
            '#ffffff',
            dpr,
          );
          drawPill(
            ctx,
            cx,
            yStop,
            `Stop: ${fmtPrice(rr.stopPrice)} (-${Math.abs(metrics.stopPercent).toFixed(2)}%)`,
            '#F23645',
            '#ffffff',
            dpr,
          );
        }
      }
      break;
    }

    case 'forecast': {
      if (screenPts.length >= 2) {
        const [p0, p1] = screenPts;
        const left = Math.min(p0.x, p1.x);
        const top = Math.min(p0.y, p1.y);
        const w = Math.abs(p1.x - p0.x);
        const h = Math.abs(p1.y - p0.y);
        ctx.fillStyle = fillColor;
        ctx.fillRect(left, top, w, h);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();

        const dPrice = drawing.points[1].price - drawing.points[0].price;
        const pct = drawing.points[0].price !== 0 ? (dPrice / drawing.points[0].price) * 100 : 0;
        drawPill(
          ctx,
          p1.x,
          p1.y - 12 * dpr,
          `${dPrice >= 0 ? '+' : ''}${fmtPrice(dPrice)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`,
          strokeColor,
          '#ffffff',
          dpr,
        );
      }
      break;
    }

    case 'bars_pattern': {
      if (drawing.points.length >= 2 && bars.length > 0) {
        const placement = drawing.points[2] ?? drawing.points[1];
        const ghosts = extractBarsPatternGhost(
          bars,
          drawing.points[0].timeSec,
          drawing.points[1].timeSec,
          placement.timeSec,
          placement.price,
        );
        ctx.save();
        ctx.globalAlpha = 0.55;
        for (const gb of ghosts) {
          const x = projection.timeToX(gb.timeSec);
          const yO = projection.priceToY(gb.open);
          const yH = projection.priceToY(gb.high);
          const yL = projection.priceToY(gb.low);
          const yC = projection.priceToY(gb.close);
          if (!isFiniteNum(x) || !isFiniteNum(yO) || !isFiniteNum(yH) || !isFiniteNum(yL) || !isFiniteNum(yC)) continue;
          const up = gb.close >= gb.open;
          ctx.strokeStyle = up ? '#089981' : '#F23645';
          ctx.fillStyle = up ? '#089981' : '#F23645';
          ctx.beginPath();
          ctx.moveTo(x, yH);
          ctx.lineTo(x, yL);
          ctx.stroke();
          ctx.fillRect(x - 2.5 * dpr, Math.min(yO, yC), 5 * dpr, Math.max(1 * dpr, Math.abs(yC - yO)));
        }
        ctx.restore();
      }
      break;
    }

    case 'ghost_feed': {
      if (screenPts.length >= 2) {
        const [p0, p1] = screenPts;
        const steps = Math.max(4, Math.min(24, Math.floor(Math.abs(p1.x - p0.x) / (10 * dpr))));
        ctx.save();
        ctx.globalAlpha = 0.55;
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const x = p0.x + (p1.x - p0.x) * t;
          const y = p0.y + (p1.y - p0.y) * t;
          const bodyH = 6 * dpr;
          const up = p1.y <= p0.y;
          ctx.strokeStyle = up ? '#089981' : '#F23645';
          ctx.fillStyle = up ? '#089981' : '#F23645';
          ctx.beginPath();
          ctx.moveTo(x, y - bodyH * 1.4);
          ctx.lineTo(x, y + bodyH * 1.4);
          ctx.stroke();
          ctx.fillRect(x - 2.5 * dpr, y - bodyH * 0.5, 5 * dpr, bodyH);
        }
        ctx.restore();
      }
      break;
    }

    case 'projection': {
      if (screenPts.length >= 3) {
        const [p0, p1, p2] = screenPts;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.closePath();
        ctx.fillStyle = fillColor;
        ctx.fill();
        ctx.stroke();
      } else if (screenPts.length === 2) {
        ctx.beginPath();
        ctx.moveTo(screenPts[0].x, screenPts[0].y);
        ctx.lineTo(screenPts[1].x, screenPts[1].y);
        ctx.stroke();
      }
      break;
    }

    case 'anchored_vwap': {
      if (bars.length > 0 && drawing.points[0]) {
        const series = computeAnchoredVwap(bars, drawing.points[0].timeSec, drawing.vwapOptions);
        const drawLine = (getter: (pt: AnchoredVwapPoint) => number | null, color: string, width: number) => {
          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = width;
          ctx.beginPath();
          let started = false;
          for (const pt of series) {
            const val = getter(pt);
            if (val === null) continue;
            const x = projection.timeToX(pt.timeSec);
            const y = projection.priceToY(val);
            if (!isFiniteNum(x) || !isFiniteNum(y)) continue;
            if (!started) {
              ctx.moveTo(x, y);
              started = true;
            } else {
              ctx.lineTo(x, y);
            }
          }
          if (started) ctx.stroke();
          ctx.restore();
        };

        drawLine((p) => p.vwap, strokeColor, lineWidth);
        drawLine((p) => p.upper1, '#4caf50', 1 * dpr);
        drawLine((p) => p.lower1, '#4caf50', 1 * dpr);
        drawLine((p) => p.upper2, '#808000', 1 * dpr);
        drawLine((p) => p.lower2, '#808000', 1 * dpr);
        drawLine((p) => p.upper3, '#00897b', 1 * dpr);
        drawLine((p) => p.lower3, '#00897b', 1 * dpr);
      }
      break;
    }

    case 'fixed_range_volume_profile': {
      if (drawing.points.length >= 2 && bars.length > 0) {
        const vp = computeFixedRangeVolumeProfile(
          bars,
          drawing.points[0].timeSec,
          drawing.points[1].timeSec,
          drawing.volumeProfileOptions,
        );
        if (vp && vp.maxRowVolume > 0) {
          const xStart = projection.timeToX(vp.startTimeSec);
          const xEnd = projection.timeToX(vp.endTimeSec);
          if (isFiniteNum(xStart) && isFiniteNum(xEnd)) {
            const left = Math.min(xStart, xEnd);
            const right = Math.max(xStart, xEnd);
            const maxBarWidth = Math.max(12 * dpr, (right - left) * 0.7);

            // Range boundary guides
            ctx.save();
            ctx.strokeStyle = 'rgba(120, 123, 134, 0.35)';
            ctx.setLineDash([4 * dpr, 4 * dpr]);
            ctx.beginPath();
            ctx.moveTo(left, viewport.y);
            ctx.lineTo(left, viewport.y + viewport.height);
            ctx.moveTo(right, viewport.y);
            ctx.lineTo(right, viewport.y + viewport.height);
            ctx.stroke();
            ctx.restore();

            for (const row of vp.rows) {
              const yTop = projection.priceToY(row.priceHigh);
              const yBot = projection.priceToY(row.priceLow);
              if (!isFiniteNum(yTop) || !isFiniteNum(yBot)) continue;
              const h = Math.max(1 * dpr, Math.abs(yBot - yTop) - 1 * dpr);
              const top = Math.min(yTop, yBot);

              const upW = (row.upVolume / vp.maxRowVolume) * maxBarWidth;
              const downW = (row.downVolume / vp.maxRowVolume) * maxBarWidth;
              const alpha = row.inValueArea ? 0.78 : 0.32;

              ctx.fillStyle = `rgba(38, 166, 154, ${alpha})`;
              ctx.fillRect(left, top, upW, h);
              ctx.fillStyle = `rgba(239, 83, 80, ${alpha})`;
              ctx.fillRect(left + upW, top, downW, h);
            }

            // POC line
            const yPoc = projection.priceToY(vp.pocPrice);
            if (isFiniteNum(yPoc)) {
              ctx.save();
              ctx.strokeStyle = '#ff5252';
              ctx.lineWidth = 2 * dpr;
              ctx.beginPath();
              ctx.moveTo(left, yPoc);
              ctx.lineTo(right, yPoc);
              ctx.stroke();
              ctx.restore();
            }

            // VAH & VAL lines
            const yVah = projection.priceToY(vp.vahPrice);
            const yVal = projection.priceToY(vp.valPrice);
            ctx.save();
            ctx.strokeStyle = '#2962FF';
            ctx.setLineDash([3 * dpr, 3 * dpr]);
            ctx.lineWidth = 1 * dpr;
            if (isFiniteNum(yVah)) {
              ctx.beginPath();
              ctx.moveTo(left, yVah);
              ctx.lineTo(right, yVah);
              ctx.stroke();
            }
            if (isFiniteNum(yVal)) {
              ctx.beginPath();
              ctx.moveTo(left, yVal);
              ctx.lineTo(right, yVal);
              ctx.stroke();
            }
            ctx.restore();
          }
        }
      }
      break;
    }
  }

  if (options.selected || options.isDraft) {
    drawHandles(ctx, screenPts, strokeColor, dpr);
  }

  ctx.restore();
  return true;
}
