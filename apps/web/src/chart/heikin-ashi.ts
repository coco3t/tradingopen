import type { Bar } from '@tradingopen/shared';

/**
 * Mirrors rust-charts/src/core/chart.rs::heiken_ashi.
 * Keeps source order and timestamps so synthetic values remain aligned with
 * raw bars (and Pine output) at the same millisecond precision.
 */
export function toHeikinAshiBars(bars: readonly Bar[]): Bar[] {
  const result: Bar[] = [];

  for (const bar of bars) {
    const close = (bar.open + bar.high + bar.low + bar.close) / 4;
    const previous = result.at(-1);
    const open = previous
      ? (previous.open + previous.close) / 2
      : (bar.open + bar.close) / 2;

    result.push({
      time: bar.time,
      open,
      high: Math.max(bar.high, open, close),
      low: Math.min(bar.low, open, close),
      close,
      volume: bar.volume,
    });
  }

  return result;
}
