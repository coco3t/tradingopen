import { describe, expect, it } from 'vitest';
import { PineEngine } from '../src/engine';

const bars = [100, 100, 70, 110, 120, 125, 130].map((price, i) => ({
  time: Date.UTC(2024, 0, 1) + i * 60_000,
  open: price,
  high: price + 1,
  low: price - 1,
  close: price,
  volume: 10,
  isClosed: true,
}));

const script = `//@version=6
strategy("Equity", initial_capital=1000, margin_long=0)
if bar_index == 0
    strategy.entry("L", strategy.long, qty=1)
if bar_index == 4
    strategy.close("L")
plot(strategy.equity, "Pine equity")`;

describe('Pine strategy report', () => {
  it('reports mark-to-market equity and drawdown before a profitable exit', async () => {
    const result = await PineEngine.execute(script, bars, { timeframe: '1' });
    const report = result.strategyReport!;
    expect(report.trades).toMatchObject([{ entryPrice: 100, exitPrice: 125, pnl: 25 }]);
    expect(report.metrics.winRate).toBe(1);
    expect(report.metrics.equityCurve.map((point) => point.equity)).toEqual([1000, 1000, 970, 1010, 1020, 1025, 1025]);
    expect(report.metrics.equityCurve[2]).toMatchObject({ barIndex: 2, equity: 970, drawdown: 30, drawdownPercent: 3 });
  });

  it('does not close a trade using candles after a historical cutoff', async () => {
    const endTime = bars[4].time + 60_000;
    const result = await PineEngine.execute(script, bars, { timeframe: '1', endTime });
    expect(result.strategyReport?.trades).toEqual([]);
    expect(result.strategyReport?.metrics.equityCurve.map((point) => point.equity)).toEqual([1000, 1000, 970, 1010, 1020]);
  });
});
