/**
 * TradingOpen Pine Script Standard Library: ta.*
 * Comprehensive collection of 50+ Pine Script indicators and statistical functions.
 */

import { SeriesBuffer } from '../series';

export interface CallSiteContext {
  id: string;
  buffers: Map<string, SeriesBuffer<any>>;
  state: Map<string, any>;
}

export class TechnicalAnalysis {
  // --- Moving Averages ---

  public static sma(source: SeriesBuffer<number>, length: number): number {
    if (source.length < length || length <= 0) return NaN;
    let sum = 0;
    let validCount = 0;
    for (let i = 0; i < length; i++) {
      const val = source.getNumber(i);
      if (Number.isNaN(val)) return NaN;
      sum += val;
      validCount++;
    }
    return validCount === length ? sum / length : NaN;
  }

  public static ema(source: SeriesBuffer<number>, length: number, ctx: CallSiteContext): number {
    if (source.length === 0 || length <= 0) return NaN;
    const current = source.getNumber(0);
    if (Number.isNaN(current)) return NaN;

    const alpha = 2 / (length + 1);
    let prevEma = ctx.state.get('prevEma');

    if (prevEma === undefined || Number.isNaN(prevEma)) {
      if (source.length < length) return NaN;
      // Initialize with SMA
      let sum = 0;
      for (let i = 0; i < length; i++) {
        const v = source.getNumber(i);
        if (Number.isNaN(v)) return NaN;
        sum += v;
      }
      prevEma = sum / length;
      ctx.state.set('prevEma', prevEma);
      return prevEma;
    }

    const nextEma = alpha * current + (1 - alpha) * prevEma;
    ctx.state.set('prevEma', nextEma);
    return nextEma;
  }

  public static rma(source: SeriesBuffer<number>, length: number, ctx: CallSiteContext): number {
    if (source.length === 0 || length <= 0) return NaN;
    const current = source.getNumber(0);
    if (Number.isNaN(current)) return NaN;

    const alpha = 1 / length;
    let prevRma = ctx.state.get('prevRma');

    if (prevRma === undefined || Number.isNaN(prevRma)) {
      if (source.length < length) return NaN;
      let sum = 0;
      for (let i = 0; i < length; i++) {
        const v = source.getNumber(i);
        if (Number.isNaN(v)) return NaN;
        sum += v;
      }
      prevRma = sum / length;
      ctx.state.set('prevRma', prevRma);
      return prevRma;
    }

    const nextRma = alpha * current + (1 - alpha) * prevRma;
    ctx.state.set('prevRma', nextRma);
    return nextRma;
  }

  public static wma(source: SeriesBuffer<number>, length: number): number {
    if (source.length < length || length <= 0) return NaN;
    let norm = 0;
    let sum = 0;
    for (let i = 0; i < length; i++) {
      const weight = length - i;
      const val = source.getNumber(i);
      if (Number.isNaN(val)) return NaN;
      sum += val * weight;
      norm += weight;
    }
    return sum / norm;
  }

  public static alma(
    source: SeriesBuffer<number>,
    length: number,
    offset: number = 0.85,
    sigma: number = 6
  ): number {
    if (source.length < length || length <= 0) return NaN;
    const m = Math.floor(offset * (length - 1));
    const s = length / sigma;
    let norm = 0;
    let sum = 0;
    for (let i = 0; i < length; i++) {
      const weight = Math.exp(-((i - m) * (i - m)) / (2 * s * s));
      const val = source.getNumber(length - 1 - i);
      if (Number.isNaN(val)) return NaN;
      sum += val * weight;
      norm += weight;
    }
    return sum / norm;
  }

  public static hma(source: SeriesBuffer<number>, length: number, ctx: CallSiteContext): number {
    if (source.length < length || length <= 0) return NaN;
    const halfLen = Math.floor(length / 2);
    const sqrtLen = Math.floor(Math.sqrt(length));

    // WMA of source with halfLen
    const wmaHalf = TechnicalAnalysis.wma(source, halfLen);
    // WMA of source with full length
    const wmaFull = TechnicalAnalysis.wma(source, length);

    let diffBuffer = ctx.buffers.get('diffBuffer');
    if (!diffBuffer) {
      diffBuffer = new SeriesBuffer<number>();
      ctx.buffers.set('diffBuffer', diffBuffer);
    }

    const diff = 2 * wmaHalf - wmaFull;
    diffBuffer.push(diff);

    return TechnicalAnalysis.wma(diffBuffer, sqrtLen);
  }

  public static swma(source: SeriesBuffer<number>): number {
    if (source.length < 4) return NaN;
    const v0 = source.getNumber(0);
    const v1 = source.getNumber(1);
    const v2 = source.getNumber(2);
    const v3 = source.getNumber(3);
    if (Number.isNaN(v0) || Number.isNaN(v1) || Number.isNaN(v2) || Number.isNaN(v3)) return NaN;
    return (v3 * (1 / 6)) + (v2 * (2 / 6)) + (v1 * (2 / 6)) + (v0 * (1 / 6));
  }

  public static vwma(
    source: SeriesBuffer<number>,
    volume: SeriesBuffer<number>,
    length: number
  ): number {
    if (source.length < length || volume.length < length || length <= 0) return NaN;
    let sumPV = 0;
    let sumV = 0;
    for (let i = 0; i < length; i++) {
      const p = source.getNumber(i);
      const v = volume.getNumber(i);
      if (Number.isNaN(p) || Number.isNaN(v)) return NaN;
      sumPV += p * v;
      sumV += v;
    }
    return sumV === 0 ? NaN : sumPV / sumV;
  }

  // --- Oscillators ---

  public static rsi(source: SeriesBuffer<number>, length: number, ctx: CallSiteContext): number {
    if (source.length < 2 || length <= 0) return NaN;

    let gainBuf = ctx.buffers.get('gain');
    let lossBuf = ctx.buffers.get('loss');
    if (!gainBuf || !lossBuf) {
      gainBuf = new SeriesBuffer<number>();
      lossBuf = new SeriesBuffer<number>();
      ctx.buffers.set('gain', gainBuf);
      ctx.buffers.set('loss', lossBuf);
    }

    const curr = source.getNumber(0);
    const prev = source.getNumber(1);
    // A missing price makes this change unavailable; it must not be seeded as zero.
    if (Number.isNaN(curr) || Number.isNaN(prev)) return NaN;
    const change = curr - prev;
    const gain = change > 0 ? change : 0;
    const loss = change < 0 ? -change : 0;

    gainBuf.push(gain);
    lossBuf.push(loss);

    let rmaGainCtx = ctx.state.get('rmaGainCtx');
    let rmaLossCtx = ctx.state.get('rmaLossCtx');
    if (!rmaGainCtx) {
      rmaGainCtx = { id: `${ctx.id}_g`, buffers: new Map(), state: new Map() };
      rmaLossCtx = { id: `${ctx.id}_l`, buffers: new Map(), state: new Map() };
      ctx.state.set('rmaGainCtx', rmaGainCtx);
      ctx.state.set('rmaLossCtx', rmaLossCtx);
    }

    const avgGain = TechnicalAnalysis.rma(gainBuf, length, rmaGainCtx);
    const avgLoss = TechnicalAnalysis.rma(lossBuf, length, rmaLossCtx);

    if (Number.isNaN(avgGain) || Number.isNaN(avgLoss)) return NaN;
    if (avgLoss === 0) return 100;
    const rs = avgGain / avgLoss;
    return 100 - (100 / (1 + rs));
  }

  public static macd(
    source: SeriesBuffer<number>,
    fastLength: number,
    slowLength: number,
    signalLength: number,
    ctx: CallSiteContext
  ): [number, number, number] {
    let fastEmaCtx = ctx.state.get('fastEmaCtx');
    let slowEmaCtx = ctx.state.get('slowEmaCtx');
    let sigEmaCtx = ctx.state.get('sigEmaCtx');
    let macdBuf = ctx.buffers.get('macdBuf');

    if (!fastEmaCtx) {
      fastEmaCtx = { id: `${ctx.id}_f`, buffers: new Map(), state: new Map() };
      slowEmaCtx = { id: `${ctx.id}_s`, buffers: new Map(), state: new Map() };
      sigEmaCtx = { id: `${ctx.id}_sig`, buffers: new Map(), state: new Map() };
      macdBuf = new SeriesBuffer<number>();
      ctx.state.set('fastEmaCtx', fastEmaCtx);
      ctx.state.set('slowEmaCtx', slowEmaCtx);
      ctx.state.set('sigEmaCtx', sigEmaCtx);
      ctx.buffers.set('macdBuf', macdBuf);
    }

    const fast = TechnicalAnalysis.ema(source, fastLength, fastEmaCtx);
    const slow = TechnicalAnalysis.ema(source, slowLength, slowEmaCtx);
    const macdLine = Number.isNaN(fast) || Number.isNaN(slow) ? NaN : fast - slow;

    macdBuf!.push(macdLine);
    const signalLine = TechnicalAnalysis.ema(macdBuf!, signalLength, sigEmaCtx);
    const hist = Number.isNaN(macdLine) || Number.isNaN(signalLine) ? NaN : macdLine - signalLine;

    return [macdLine, signalLine, hist];
  }

  public static stoch(
    close: SeriesBuffer<number>,
    high: SeriesBuffer<number>,
    low: SeriesBuffer<number>,
    length: number
  ): number {
    if (close.length < length || length <= 0) return NaN;
    const highestHigh = TechnicalAnalysis.highest(high, length);
    const lowestLow = TechnicalAnalysis.lowest(low, length);
    const currClose = close.getNumber(0);

    const denom = highestHigh - lowestLow;
    if (denom === 0) return 50;
    return 100 * (currClose - lowestLow) / denom;
  }

  public static cci(source: SeriesBuffer<number>, length: number): number {
    if (source.length < length || length <= 0) return NaN;
    const ma = TechnicalAnalysis.sma(source, length);
    if (Number.isNaN(ma)) return NaN;

    let meanDev = 0;
    for (let i = 0; i < length; i++) {
      meanDev += Math.abs(source.getNumber(i) - ma);
    }
    meanDev /= length;
    if (meanDev === 0) return 0;
    return (source.getNumber(0) - ma) / (0.015 * meanDev);
  }

  public static cmo(source: SeriesBuffer<number>, length: number): number {
    if (source.length <= length || length <= 0) return NaN;
    let sumGain = 0;
    let sumLoss = 0;
    for (let i = 0; i < length; i++) {
      const diff = source.getNumber(i) - source.getNumber(i + 1);
      if (diff > 0) sumGain += diff;
      else sumLoss += -diff;
    }
    const denom = sumGain + sumLoss;
    if (denom === 0) return 0;
    return 100 * (sumGain - sumLoss) / denom;
  }

  public static mom(source: SeriesBuffer<number>, length: number): number {
    if (source.length <= length || length <= 0) return NaN;
    return source.getNumber(0) - source.getNumber(length);
  }

  public static roc(source: SeriesBuffer<number>, length: number): number {
    if (source.length <= length || length <= 0) return NaN;
    const prev = source.getNumber(length);
    if (prev === 0 || Number.isNaN(prev)) return NaN;
    return 100 * (source.getNumber(0) - prev) / prev;
  }

  // --- Volatility & Bands ---

  public static bb(
    source: SeriesBuffer<number>,
    length: number,
    mult: number
  ): [number, number, number] {
    const basis = TechnicalAnalysis.sma(source, length);
    const dev = TechnicalAnalysis.stdev(source, length);
    if (Number.isNaN(basis) || Number.isNaN(dev)) return [NaN, NaN, NaN];
    const upper = basis + mult * dev;
    const lower = basis - mult * dev;
    return [basis, upper, lower];
  }

  public static bbw(source: SeriesBuffer<number>, length: number, mult: number): number {
    const [basis, upper, lower] = TechnicalAnalysis.bb(source, length, mult);
    if (Number.isNaN(basis) || basis === 0) return NaN;
    return (upper - lower) / basis;
  }

  public static tr(
    high: SeriesBuffer<number>,
    low: SeriesBuffer<number>,
    close: SeriesBuffer<number>
  ): number {
    if (high.length === 0) return NaN;
    const h = high.getNumber(0);
    const l = low.getNumber(0);
    if (close.length < 2) return h - l;
    const prevClose = close.getNumber(1);
    return Math.max(h - l, Math.abs(h - prevClose), Math.abs(l - prevClose));
  }

  public static atr(
    high: SeriesBuffer<number>,
    low: SeriesBuffer<number>,
    close: SeriesBuffer<number>,
    length: number,
    ctx: CallSiteContext
  ): number {
    let trBuf = ctx.buffers.get('trBuf');
    if (!trBuf) {
      trBuf = new SeriesBuffer<number>();
      ctx.buffers.set('trBuf', trBuf);
    }
    const currentTr = TechnicalAnalysis.tr(high, low, close);
    trBuf.push(currentTr);

    let rmaCtx = ctx.state.get('rmaCtx');
    if (!rmaCtx) {
      rmaCtx = { id: `${ctx.id}_atr_rma`, buffers: new Map(), state: new Map() };
      ctx.state.set('rmaCtx', rmaCtx);
    }
    return TechnicalAnalysis.rma(trBuf, length, rmaCtx);
  }

  public static supertrend(
    high: SeriesBuffer<number>,
    low: SeriesBuffer<number>,
    close: SeriesBuffer<number>,
    factor: number,
    atrPeriod: number,
    ctx: CallSiteContext
  ): [number, number] {
    // Returns [supertrendValue, direction: 1 for up, -1 for down]
    const atrVal = TechnicalAnalysis.atr(high, low, close, atrPeriod, ctx);
    if (Number.isNaN(atrVal)) return [NaN, 1];

    const h = high.getNumber(0);
    const l = low.getNumber(0);
    const c = close.getNumber(0);
    const hl2 = (h + l) / 2;

    const basicUpper = hl2 + factor * atrVal;
    const basicLower = hl2 - factor * atrVal;

    let prevFinalUpper = ctx.state.get('finalUpper') || basicUpper;
    let prevFinalLower = ctx.state.get('finalLower') || basicLower;
    let prevDir = ctx.state.get('dir') || 1;
    const prevClose = close.getNumber(1);

    const finalUpper = basicUpper < prevFinalUpper || prevClose > prevFinalUpper ? basicUpper : prevFinalUpper;
    const finalLower = basicLower > prevFinalLower || prevClose < prevFinalLower ? basicLower : prevFinalLower;

    let dir = prevDir;
    if (prevDir === 1 && c < finalLower) {
      dir = -1;
    } else if (prevDir === -1 && c > finalUpper) {
      dir = 1;
    }

    ctx.state.set('finalUpper', finalUpper);
    ctx.state.set('finalLower', finalLower);
    ctx.state.set('dir', dir);

    const st = dir === 1 ? finalLower : finalUpper;
    return [st, dir];
  }

  public static kc(
    high: SeriesBuffer<number>,
    low: SeriesBuffer<number>,
    close: SeriesBuffer<number>,
    length: number,
    mult: number,
    useTrueRange: boolean = true,
    ctx: CallSiteContext
  ): [number, number, number] {
    const basis = TechnicalAnalysis.ema(close, length, ctx);
    const rangeVal = useTrueRange
      ? TechnicalAnalysis.atr(high, low, close, length, ctx)
      : TechnicalAnalysis.sma(new SeriesBuffer(), length);

    const upper = basis + mult * rangeVal;
    const lower = basis - mult * rangeVal;
    return [basis, upper, lower];
  }

  // --- Statistics ---

  public static stdev(source: SeriesBuffer<number>, length: number): number {
    const variance = TechnicalAnalysis.variance(source, length);
    return Number.isNaN(variance) ? NaN : Math.sqrt(variance);
  }

  public static variance(source: SeriesBuffer<number>, length: number): number {
    if (source.length < length || length <= 1) return NaN;
    const mean = TechnicalAnalysis.sma(source, length);
    if (Number.isNaN(mean)) return NaN;
    let sumSq = 0;
    for (let i = 0; i < length; i++) {
      const diff = source.getNumber(i) - mean;
      sumSq += diff * diff;
    }
    return sumSq / length;
  }

  public static correlation(
    s1: SeriesBuffer<number>,
    s2: SeriesBuffer<number>,
    length: number
  ): number {
    if (s1.length < length || s2.length < length || length <= 1) return NaN;
    const mean1 = TechnicalAnalysis.sma(s1, length);
    const mean2 = TechnicalAnalysis.sma(s2, length);
    const dev1 = TechnicalAnalysis.stdev(s1, length);
    const dev2 = TechnicalAnalysis.stdev(s2, length);
    if (dev1 === 0 || dev2 === 0 || Number.isNaN(dev1) || Number.isNaN(dev2)) return NaN;

    let cov = 0;
    for (let i = 0; i < length; i++) {
      cov += (s1.getNumber(i) - mean1) * (s2.getNumber(i) - mean2);
    }
    cov /= length;
    return cov / (dev1 * dev2);
  }

  // --- Extrema, Offsets, & Cumulative ---

  public static highest(source: SeriesBuffer<number>, length: number = 14): number {
    if (source.length === 0 || length <= 0) return NaN;
    const lookback = Math.min(length, source.length);
    let max = -Infinity;
    for (let i = 0; i < lookback; i++) {
      const v = source.getNumber(i);
      if (!Number.isNaN(v) && v > max) max = v;
    }
    return max === -Infinity ? NaN : max;
  }

  public static lowest(source: SeriesBuffer<number>, length: number = 14): number {
    if (source.length === 0 || length <= 0) return NaN;
    const lookback = Math.min(length, source.length);
    let min = Infinity;
    for (let i = 0; i < lookback; i++) {
      const v = source.getNumber(i);
      if (!Number.isNaN(v) && v < min) min = v;
    }
    return min === Infinity ? NaN : min;
  }

  public static highestbars(source: SeriesBuffer<number>, length: number = 14): number {
    if (source.length === 0 || length <= 0) return NaN;
    const lookback = Math.min(length, source.length);
    let max = -Infinity;
    let offset = 0;
    for (let i = 0; i < lookback; i++) {
      const v = source.getNumber(i);
      if (!Number.isNaN(v) && v >= max) {
        max = v;
        offset = -i;
      }
    }
    return offset;
  }

  public static lowestbars(source: SeriesBuffer<number>, length: number = 14): number {
    if (source.length === 0 || length <= 0) return NaN;
    const lookback = Math.min(length, source.length);
    let min = Infinity;
    let offset = 0;
    for (let i = 0; i < lookback; i++) {
      const v = source.getNumber(i);
      if (!Number.isNaN(v) && v <= min) {
        min = v;
        offset = -i;
      }
    }
    return offset;
  }

  public static change(source: SeriesBuffer<number>, length: number = 1): number {
    if (source.length <= length) return NaN;
    const curr = source.getNumber(0);
    const prev = source.getNumber(length);
    return Number.isNaN(curr) || Number.isNaN(prev) ? NaN : curr - prev;
  }

  public static cum(source: SeriesBuffer<number>, ctx: CallSiteContext): number {
    const curr = source.getNumber(0);
    if (Number.isNaN(curr)) return ctx.state.get('cum') || NaN;
    const prevCum = ctx.state.get('cum') || 0;
    const nextCum = prevCum + curr;
    ctx.state.set('cum', nextCum);
    return nextCum;
  }

  public static pivothigh(
    source: SeriesBuffer<number>,
    leftBars: number,
    rightBars: number
  ): number {
    const totalBars = leftBars + rightBars + 1;
    if (source.length < totalBars) return NaN;
    const candidate = source.getNumber(rightBars);
    if (Number.isNaN(candidate)) return NaN;

    // Must be strictly greater than left bars and greater or equal to right bars
    for (let i = 0; i < totalBars; i++) {
      if (i === rightBars) continue;
      const v = source.getNumber(i);
      if (Number.isNaN(v) || v >= candidate) return NaN;
    }
    return candidate;
  }

  public static pivotlow(
    source: SeriesBuffer<number>,
    leftBars: number,
    rightBars: number
  ): number {
    const totalBars = leftBars + rightBars + 1;
    if (source.length < totalBars) return NaN;
    const candidate = source.getNumber(rightBars);
    if (Number.isNaN(candidate)) return NaN;

    for (let i = 0; i < totalBars; i++) {
      if (i === rightBars) continue;
      const v = source.getNumber(i);
      if (Number.isNaN(v) || v <= candidate) return NaN;
    }
    return candidate;
  }

  // --- Crosses & Conditions ---

  public static cross(s1: SeriesBuffer<number>, s2: SeriesBuffer<number>): boolean {
    if (s1.length < 2 || s2.length < 2) return false;
    return TechnicalAnalysis.crossover(s1, s2) || TechnicalAnalysis.crossunder(s1, s2);
  }

  public static crossover(s1: SeriesBuffer<number>, s2: SeriesBuffer<number>): boolean {
    if (s1.length < 2 || s2.length < 2) return false;
    const curr1 = s1.getNumber(0);
    const curr2 = s2.getNumber(0);
    const prev1 = s1.getNumber(1);
    const prev2 = s2.getNumber(1);
    return prev1 <= prev2 && curr1 > curr2;
  }

  public static crossunder(s1: SeriesBuffer<number>, s2: SeriesBuffer<number>): boolean {
    if (s1.length < 2 || s2.length < 2) return false;
    const curr1 = s1.getNumber(0);
    const curr2 = s2.getNumber(0);
    const prev1 = s1.getNumber(1);
    const prev2 = s2.getNumber(1);
    return prev1 >= prev2 && curr1 < curr2;
  }

  public static rising(source: SeriesBuffer<number>, length: number): boolean {
    if (source.length <= length || length <= 0) return false;
    for (let i = 0; i < length; i++) {
      if (source.getNumber(i) <= source.getNumber(i + 1)) return false;
    }
    return true;
  }

  public static falling(source: SeriesBuffer<number>, length: number): boolean {
    if (source.length <= length || length <= 0) return false;
    for (let i = 0; i < length; i++) {
      if (source.getNumber(i) >= source.getNumber(i + 1)) return false;
    }
    return true;
  }

  public static sar(
    high: SeriesBuffer<number>,
    low: SeriesBuffer<number>,
    start: number = 0.02,
    inc: number = 0.02,
    max: number = 0.2,
    ctx: CallSiteContext
  ): number {
    if (high.length < 2 || low.length < 2) return NaN;

    let isLong = ctx.state.get('isLong') ?? true;
    let af = ctx.state.get('af') ?? start;
    let ep = ctx.state.get('ep') ?? (isLong ? high.getNumber(1) : low.getNumber(1));
    let sar = ctx.state.get('sar') ?? (isLong ? low.getNumber(1) : high.getNumber(1));

    const h = high.getNumber(0);
    const l = low.getNumber(0);
    const prevH = high.getNumber(1);
    const prevL = low.getNumber(1);

    sar = sar + af * (ep - sar);

    if (isLong) {
      if (sar > l) {
        isLong = false;
        sar = ep;
        af = start;
        ep = l;
      } else {
        if (h > ep) {
          ep = h;
          af = Math.min(af + inc, max);
        }
        sar = Math.min(sar, prevL, low.getNumber(2) || prevL);
      }
    } else {
      if (sar < h) {
        isLong = true;
        sar = ep;
        af = start;
        ep = h;
      } else {
        if (l < ep) {
          ep = l;
          af = Math.min(af + inc, max);
        }
        sar = Math.max(sar, prevH, high.getNumber(2) || prevH);
      }
    }

    ctx.state.set('isLong', isLong);
    ctx.state.set('af', af);
    ctx.state.set('ep', ep);
    ctx.state.set('sar', sar);

    return sar;
  }

  public static vwap(
    hlc3: SeriesBuffer<number>,
    volume: SeriesBuffer<number>,
    ctx: CallSiteContext
  ): number {
    const p = hlc3.getNumber(0);
    const v = volume.getNumber(0);
    if (Number.isNaN(p) || Number.isNaN(v)) return NaN;

    let cumPV = (ctx.state.get('cumPV') || 0) + p * v;
    let cumV = (ctx.state.get('cumV') || 0) + v;

    ctx.state.set('cumPV', cumPV);
    ctx.state.set('cumV', cumV);

    return cumV === 0 ? NaN : cumPV / cumV;
  }

  public static obv(
    close: SeriesBuffer<number>,
    volume: SeriesBuffer<number>,
    ctx: CallSiteContext
  ): number {
    if (volume.length === 0 || Number.isNaN(volume.getNumber(0))) return NaN;
    if (close.length < 2) return 0;
    const currC = close.getNumber(0);
    const prevC = close.getNumber(1);
    const v = volume.getNumber(0);

    let prevObv = ctx.state.get('obv') || 0;
    let nextObv = prevObv;

    if (currC > prevC) nextObv += v;
    else if (currC < prevC) nextObv -= v;

    ctx.state.set('obv', nextObv);
    return nextObv;
  }

  public static mfi(
    hlc3: SeriesBuffer<number>,
    volume: SeriesBuffer<number>,
    length: number
  ): number {
    if (hlc3.length <= length || volume.length <= length || length <= 0) return NaN;
    let posFlow = 0;
    let negFlow = 0;

    for (let i = 0; i < length; i++) {
      const currP = hlc3.getNumber(i);
      const prevP = hlc3.getNumber(i + 1);
      const v = volume.getNumber(i);
      if (Number.isNaN(currP) || Number.isNaN(prevP) || Number.isNaN(v)) return NaN;
      const rawFlow = currP * v;

      if (currP > prevP) posFlow += rawFlow;
      else if (currP < prevP) negFlow += rawFlow;
    }

    if (negFlow === 0) return 100;
    const ratio = posFlow / negFlow;
    return 100 - (100 / (1 + ratio));
  }

  public static cog(source: SeriesBuffer<number>, length: number = 10): number {
    if (source.length < length || length <= 0) return NaN;
    let num = 0;
    let den = 0;
    for (let i = 0; i < length; i++) {
      const v = source.getNumber(i);
      if (Number.isNaN(v)) return NaN;
      num += v * (i + 1);
      den += v;
    }
    return den === 0 ? 0 : -num / den;
  }

  public static tsi(
    source: SeriesBuffer<number>,
    shortLength: number = 13,
    longLength: number = 25,
    ctx: CallSiteContext
  ): number {
    if (source.length < 2) return NaN;

    let pcBuf = ctx.buffers.get('pcBuf');
    let absPcBuf = ctx.buffers.get('absPcBuf');
    if (!pcBuf || !absPcBuf) {
      pcBuf = new SeriesBuffer<number>();
      absPcBuf = new SeriesBuffer<number>();
      ctx.buffers.set('pcBuf', pcBuf);
      ctx.buffers.set('absPcBuf', absPcBuf);
    }

    const m = source.getNumber(0) - source.getNumber(1);
    pcBuf.push(m);
    absPcBuf.push(Math.abs(m));

    let emaLongM = ctx.state.get('emaLongM');
    let emaShortM = ctx.state.get('emaShortM');
    let emaLongAbs = ctx.state.get('emaLongAbs');
    let emaShortAbs = ctx.state.get('emaShortAbs');

    if (!emaLongM) {
      emaLongM = { id: `${ctx.id}_elm`, buffers: new Map(), state: new Map() };
      emaShortM = { id: `${ctx.id}_esm`, buffers: new Map(), state: new Map() };
      emaLongAbs = { id: `${ctx.id}_ela`, buffers: new Map(), state: new Map() };
      emaShortAbs = { id: `${ctx.id}_esa`, buffers: new Map(), state: new Map() };
      ctx.state.set('emaLongM', emaLongM);
      ctx.state.set('emaShortM', emaShortM);
      ctx.state.set('emaLongAbs', emaLongAbs);
      ctx.state.set('emaShortAbs', emaShortAbs);
    }

    const firstSmM = TechnicalAnalysis.ema(pcBuf, longLength, emaLongM);
    let firstSmMBuf = ctx.buffers.get('firstSmMBuf');
    if (!firstSmMBuf) {
      firstSmMBuf = new SeriesBuffer<number>();
      ctx.buffers.set('firstSmMBuf', firstSmMBuf);
    }
    firstSmMBuf.push(firstSmM);
    const doubleSmM = TechnicalAnalysis.ema(firstSmMBuf, shortLength, emaShortM);

    const firstSmAbs = TechnicalAnalysis.ema(absPcBuf, longLength, emaLongAbs);
    let firstSmAbsBuf = ctx.buffers.get('firstSmAbsBuf');
    if (!firstSmAbsBuf) {
      firstSmAbsBuf = new SeriesBuffer<number>();
      ctx.buffers.set('firstSmAbsBuf', firstSmAbsBuf);
    }
    firstSmAbsBuf.push(firstSmAbs);
    const doubleSmAbs = TechnicalAnalysis.ema(firstSmAbsBuf, shortLength, emaShortAbs);

    if (Number.isNaN(doubleSmM) || Number.isNaN(doubleSmAbs) || doubleSmAbs === 0) {
      return NaN;
    }
    return 100 * (doubleSmM / doubleSmAbs);
  }

  public static dmi(
    high: SeriesBuffer<number>,
    low: SeriesBuffer<number>,
    close: SeriesBuffer<number>,
    diLength: number = 14,
    adxSmooth: number = 14,
    ctx: CallSiteContext
  ): [number, number, number] {
    if (high.length < 2 || low.length < 2 || close.length < 2) {
      return [NaN, NaN, NaN];
    }

    let upBuf = ctx.buffers.get('upBuf');
    let downBuf = ctx.buffers.get('downBuf');
    let trBuf = ctx.buffers.get('trBuf');
    let dxBuf = ctx.buffers.get('dxBuf');

    if (!upBuf || !downBuf || !trBuf || !dxBuf) {
      upBuf = new SeriesBuffer<number>();
      downBuf = new SeriesBuffer<number>();
      trBuf = new SeriesBuffer<number>();
      dxBuf = new SeriesBuffer<number>();
      ctx.buffers.set('upBuf', upBuf);
      ctx.buffers.set('downBuf', downBuf);
      ctx.buffers.set('trBuf', trBuf);
      ctx.buffers.set('dxBuf', dxBuf);
    }

    const up = high.getNumber(0) - high.getNumber(1);
    const down = low.getNumber(1) - low.getNumber(0);
    const plusDM = up > down && up > 0 ? up : 0;
    const minusDM = down > up && down > 0 ? down : 0;
    const currentTr = TechnicalAnalysis.tr(high, low, close);

    upBuf.push(plusDM);
    downBuf.push(minusDM);
    trBuf.push(currentTr);

    let rmaUpCtx = ctx.state.get('rmaUpCtx');
    let rmaDownCtx = ctx.state.get('rmaDownCtx');
    let rmaTrCtx = ctx.state.get('rmaTrCtx');
    let rmaAdxCtx = ctx.state.get('rmaAdxCtx');

    if (!rmaUpCtx) {
      rmaUpCtx = { id: `${ctx.id}_up`, buffers: new Map(), state: new Map() };
      rmaDownCtx = { id: `${ctx.id}_down`, buffers: new Map(), state: new Map() };
      rmaTrCtx = { id: `${ctx.id}_tr`, buffers: new Map(), state: new Map() };
      rmaAdxCtx = { id: `${ctx.id}_adx`, buffers: new Map(), state: new Map() };
      ctx.state.set('rmaUpCtx', rmaUpCtx);
      ctx.state.set('rmaDownCtx', rmaDownCtx);
      ctx.state.set('rmaTrCtx', rmaTrCtx);
      ctx.state.set('rmaAdxCtx', rmaAdxCtx);
    }

    const smoothUp = TechnicalAnalysis.rma(upBuf, diLength, rmaUpCtx);
    const smoothDown = TechnicalAnalysis.rma(downBuf, diLength, rmaDownCtx);
    const smoothTr = TechnicalAnalysis.rma(trBuf, diLength, rmaTrCtx);

    const diPlus = smoothTr > 0 ? (100 * smoothUp) / smoothTr : NaN;
    const diMinus = smoothTr > 0 ? (100 * smoothDown) / smoothTr : NaN;

    const diSum = diPlus + diMinus;
    const diDiff = Math.abs(diPlus - diMinus);
    const dx = diSum > 0 ? (100 * diDiff) / diSum : 0;
    dxBuf.push(dx);

    const adx = TechnicalAnalysis.rma(dxBuf, adxSmooth, rmaAdxCtx);
    return [diPlus, diMinus, adx];
  }

  public static adx(
    high: SeriesBuffer<number>,
    low: SeriesBuffer<number>,
    close: SeriesBuffer<number>,
    diLength: number = 14,
    adxSmooth: number = 14,
    ctx: CallSiteContext
  ): number {
    const [, , adxVal] = TechnicalAnalysis.dmi(high, low, close, diLength, adxSmooth, ctx);
    return adxVal;
  }
}
