/**
 * TradingOpen Pine Script Standard Library: request.security
 * Multi-timeframe bar aggregation and lookahead_off historical alignment.
 */

import { Bar } from '../types';
import { SeriesBuffer } from '../series';

export interface SecurityContext {
  symbolBars: Map<string, Bar[]>; // symbol:timeframe -> bars
}

export function parseTimeframeToMinutes(tf: string): number {
  if (!tf || tf === '' || tf === 'D' || tf === '1D') return 1440;
  if (tf === 'W' || tf === '1W') return 10080;
  if (tf === 'M' || tf === '1M') return 43200;

  const num = parseInt(tf, 10);
  if (isNaN(num)) return 1440;

  if (tf.endsWith('h') || tf.endsWith('H')) return num * 60;
  if (tf.endsWith('d') || tf.endsWith('D')) return num * 1440;
  if (tf.endsWith('w') || tf.endsWith('W')) return num * 10080;
  if (tf.endsWith('m') || tf.endsWith('M')) return num;

  // Raw number is minutes
  return num;
}

export function aggregateBars(baseBars: Bar[], targetMinutes: number): Bar[] {
  if (baseBars.length === 0) return [];
  const targetMs = targetMinutes * 60 * 1000;
  const result: Bar[] = [];

  let currentBar: Bar | null = null;
  let currentBucketTime = 0;

  for (const bar of baseBars) {
    const bucketTime = Math.floor(bar.time / targetMs) * targetMs;

    if (!currentBar || bucketTime !== currentBucketTime) {
      if (currentBar) {
        result.push(currentBar);
      }
      currentBucketTime = bucketTime;
      currentBar = {
        time: bucketTime,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume ?? NaN,
      };
    } else {
      currentBar.high = Math.max(currentBar.high, bar.high);
      currentBar.low = Math.min(currentBar.low, bar.low);
      currentBar.close = bar.close;
      currentBar.volume = (currentBar.volume ?? NaN) + (bar.volume ?? NaN);
    }
  }

  if (currentBar) {
    result.push(currentBar);
  }

  return result;
}

export class SecurityManager {
  /**
   * Resamples and aligns values from higher timeframe to base chart bars with lookahead_off semantics.
   */
  public static alignMultiTimeframe(
    baseBars: Bar[],
    targetTf: string,
    extractor: (higherBar: Bar) => number,
    lookahead: 'lookahead_off' | 'lookahead_on' = 'lookahead_off'
  ): number[] {
    const targetMinutes = parseTimeframeToMinutes(targetTf);
    const higherBars = aggregateBars(baseBars, targetMinutes);
    const targetMs = targetMinutes * 60 * 1000;

    const aligned: number[] = [];

    // Map bucket start time to index in higherBars
    const hBarMap = new Map<number, number>();
    higherBars.forEach((hb, idx) => {
      hBarMap.set(hb.time, idx);
    });

    for (let i = 0; i < baseBars.length; i++) {
      const b = baseBars[i];
      const bucketTime = Math.floor(b.time / targetMs) * targetMs;
      const hIdx = hBarMap.get(bucketTime);

      if (hIdx === undefined) {
        aligned.push(NaN);
        continue;
      }

      if (lookahead === 'lookahead_off') {
        // Only return closed higher bar (previous one) unless baseBar is at or after bucket end
        if (hIdx > 0) {
          const prevHigherBar = higherBars[hIdx - 1];
          aligned.push(extractor(prevHigherBar));
        } else {
          aligned.push(NaN);
        }
      } else {
        // Lookahead on
        aligned.push(extractor(higherBars[hIdx]));
      }
    }

    return aligned;
  }
}
