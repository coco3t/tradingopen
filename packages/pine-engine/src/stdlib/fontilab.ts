/**
 * Built-in adapter for TradingView community library `Fontiramisu/fontilab`
 * Implements `getDeviationPivots` and `getInterTrend` used by Range Detector Indicator [Misu].
 */

export interface FontilabState {
  initialized: boolean;
  lastHigh: number;
  lastLow: number;
  lastHighBar: number;
  lastLowBar: number;
  trendDir: number; // 1 = up, -1 = down
  lastPivotPrice: number;
  lastPivotBar: number;
  prevPivotBar: number;
  rangeTop: number;
  rangeBot: number;
  rangeMid: number;
  strikeCount: number;
  dirUp: boolean;
}

export class PineFontilab {
  public static createState(): FontilabState {
    return {
      initialized: false,
      lastHigh: 0,
      lastLow: 0,
      lastHighBar: 0,
      lastLowBar: 0,
      trendDir: 1,
      lastPivotPrice: 0,
      lastPivotBar: 0,
      prevPivotBar: 0,
      rangeTop: 0,
      rangeBot: 0,
      rangeMid: 0,
      strikeCount: 0,
      dirUp: true,
    };
  }

  public static getDeviationPivots(
    state: FontilabState,
    barIndex: number,
    thresholdMultiplier: number,
    depth: number,
    lineLast: any,
    _isHighLast: boolean,
    iLast: number,
    pLast: number,
    _drawLine: boolean,
    close: number,
    high: number,
    low: number
  ): [any, boolean | null, number, number, number, number, number] {
    const devPct = Math.max(0.1, Number.isFinite(thresholdMultiplier) ? thresholdMultiplier : 2.5) / 100;
    const minDepth = Math.max(4, Math.round(Number.isFinite(depth) ? depth : 50));

    if (!state.initialized) {
      state.initialized = true;
      state.lastHigh = high;
      state.lastLow = low;
      state.lastHighBar = barIndex;
      state.lastLowBar = barIndex;
      state.lastPivotPrice = close;
      state.lastPivotBar = barIndex;
      state.prevPivotBar = barIndex;
      state.trendDir = 1;
      return [lineLast, true, barIndex, barIndex, close, high, low];
    }

    if (high > state.lastHigh) {
      state.lastHigh = high;
      state.lastHighBar = barIndex;
    }
    if (low < state.lastLow) {
      state.lastLow = low;
      state.lastLowBar = barIndex;
    }

    let dupIsHighLast: boolean | null = null;
    const barsSincePivot = barIndex - state.lastPivotBar;
    const requiredBars = Math.max(6, Math.floor(minDepth * 0.45));

    if (state.trendDir === 1) {
      const dropFromHigh = state.lastHigh > 0 ? (state.lastHigh - low) / state.lastHigh : 0;
      if (dropFromHigh >= devPct && barsSincePivot >= requiredBars) {
        state.prevPivotBar = state.lastPivotBar;
        state.lastPivotBar = state.lastHighBar;
        state.lastPivotPrice = state.lastHigh;
        state.trendDir = -1;
        state.lastLow = low;
        state.lastLowBar = barIndex;
        dupIsHighLast = true;
      }
    } else {
      const riseFromLow = state.lastLow > 0 ? (high - state.lastLow) / state.lastLow : 0;
      if (riseFromLow >= devPct && barsSincePivot >= requiredBars) {
        state.prevPivotBar = state.lastPivotBar;
        state.lastPivotBar = state.lastLowBar;
        state.lastPivotPrice = state.lastLow;
        state.trendDir = 1;
        state.lastHigh = high;
        state.lastHighBar = barIndex;
        dupIsHighLast = false;
      }
    }

    if (dupIsHighLast !== null) {
      return [
        lineLast,
        dupIsHighLast,
        state.prevPivotBar,
        state.lastPivotBar,
        state.lastPivotPrice,
        state.lastHigh,
        state.lastLow,
      ];
    }

    return [lineLast, null, state.prevPivotBar, iLast, pLast, state.lastHigh, state.lastLow];
  }

  public static getInterTrend(
    state: FontilabState,
    src: number,
    upB: number,
    lowB: number,
    pLast: number,
    tDirUp: boolean | number,
    pDirStrike: number,
    isPivotFound: boolean,
    isHighLast: boolean,
    nStrike: number,
    rPerOffset: number,
    _depth: number
  ): [number, number, number, number, number] {
    const pct = Math.max(0.1, Number.isFinite(rPerOffset) ? rPerOffset : 0.5) / 100;
    const anchor = Number.isFinite(pLast) && pLast > 0 ? pLast : src;

    if (state.rangeMid <= 0) {
      state.rangeMid = anchor;
      state.rangeTop = anchor * (1 + pct);
      state.rangeBot = anchor * (1 - pct);
      state.dirUp = Boolean(tDirUp);
      state.strikeCount = Number(pDirStrike) || 0;
    }

    // Keep flat step-wise horizontal bands between pivots just like TradingView's Misu Range Detector
    if (isPivotFound) {
      state.rangeMid = anchor;
      state.rangeTop = anchor * (1 + pct * 2);
      state.rangeBot = anchor * (1 - pct * 2);

      const newDirUp = !isHighLast;
      if (newDirUp === state.dirUp) {
        state.strikeCount = Math.min(nStrike + 2, state.strikeCount + 1);
      } else {
        state.dirUp = newDirUp;
        state.strikeCount = 1;
      }
    } else if (src > state.rangeTop && !state.dirUp) {
      state.dirUp = true;
      state.strikeCount = nStrike;
      state.rangeMid = src;
      state.rangeTop = src * (1 + pct * 2);
      state.rangeBot = src * (1 - pct * 2);
    } else if (src < state.rangeBot && state.dirUp) {
      state.dirUp = false;
      state.strikeCount = nStrike;
      state.rangeMid = src;
      state.rangeTop = src * (1 + pct * 2);
      state.rangeBot = src * (1 - pct * 2);
    }

    const upper = state.rangeTop > 0 ? state.rangeTop : upB;
    const lower = state.rangeBot > 0 ? state.rangeBot : lowB;
    const mid = state.rangeMid > 0 ? state.rangeMid : (upper + lower) / 2;

    return [mid, upper, lower, state.strikeCount, state.dirUp ? 1 : 0];
  }
}
