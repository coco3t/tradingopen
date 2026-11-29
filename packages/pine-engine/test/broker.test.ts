import { describe, it, expect } from 'vitest';
import { StrategyBroker } from '../src/broker';
import { Bar } from '../src/types';

describe('Strategy Broker Emulator', () => {
  const bars: Bar[] = [
    { time: 1000, open: 100, high: 105, low: 98, close: 104 },
    { time: 2000, open: 104, high: 110, low: 102, close: 108 },
    { time: 3000, open: 108, high: 115, low: 106, close: 112 },
    { time: 4000, open: 112, high: 114, low: 95, close: 96 },
    { time: 5000, open: 96, high: 100, low: 92, close: 94 },
  ];

  it('handles long entry and take profit / stop loss exit', () => {
    const broker = new StrategyBroker({
      initialCapital: 10000,
      defaultQtyType: 'contracts',
      defaultQtyValue: 10,
      commissionValue: 0,
      slippage: 0,
    });

    // Bar 0: Enter long
    broker.entry('L1', 'long', 10);
    broker.onBar(bars[0], 0);

    expect(broker.openPositions.length).toBe(1);
    expect(broker.openPositions[0].entryPrice).toBe(104);

    // Bar 1: Set exit with profit target at 110
    broker.exit('Exit_L1', 'L1', 10, undefined, 110);
    broker.onBar(bars[1], 1); // bars[1].high is 110 -> filled!

    expect(broker.openPositions.length).toBe(0);
    expect(broker.closedTrades.length).toBe(1);

    const trade = broker.closedTrades[0];
    expect(trade.exitPrice).toBe(110);
    expect(trade.pnl).toBe((110 - 104) * 10); // 60
    expect(trade.pnlPercent).toBeCloseTo(((110 - 104) / 104) * 100, 2);

    const report = broker.generateReport();
    expect(report.metrics.totalTrades).toBe(1);
    expect(report.metrics.winningTrades).toBe(1);
    expect(report.metrics.winRate).toBe(1.0);
    expect(report.metrics.netProfit).toBe(60);
  });

  it('tracks equity curve and calculates drawdown', () => {
    const broker = new StrategyBroker({
      initialCapital: 10000,
      defaultQtyType: 'contracts',
      defaultQtyValue: 10,
      commissionValue: 0,
      slippage: 0,
    });

    broker.entry('L1', 'long', 10);
    for (let i = 0; i < bars.length; i++) {
      broker.onBar(bars[i], i);
    }

    const report = broker.generateReport();
    expect(report.metrics.equityCurve.length).toBe(bars.length);
    // Drawdown should be tracked when price dropped from 112 to 96
    expect(report.metrics.maxDrawdown).toBeGreaterThan(0);
  });
});
