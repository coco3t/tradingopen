import { describe, expect, it } from 'vitest';
import { PineEngine, type Bar } from '../src';

const bars: Bar[] = [{ time: 1735689600000, closeTime: 1735689660000, open: 1, high: 2, low: 1, close: 2, volume: 1, isClosed: true }];

describe('alert call site identity', () => {
  it('preserves distinct call sites and invocation ordinals across full recalculations', async () => {
    const script = `//@version=6
indicator("Alerts")
alertcondition(close > 0, "first", "same")
alertcondition(close > 0, "second", "same")
for i = 0 to 1
    alert("same", alert.freq_all)
alert("same", alert.freq_all)`;
    const program = PineEngine.compile(script);
    const first = await PineEngine.executeCompiled(program, bars, { timeframe: '1' });
    const second = await PineEngine.executeCompiled(program, bars, { timeframe: '1' });
    const identity = (result: typeof first) => result.alerts.map(({ callsiteId, occurrence, message, freq }) => ({ callsiteId, occurrence, message, freq }));
    expect(identity(first)).toEqual(identity(second));
    expect(first.alerts).toHaveLength(5);
    const [a, b, c, d, e] = first.alerts;
    expect(a.callsiteId).toBeTruthy();
    expect(b.callsiteId).toBeTruthy();
    expect(a.callsiteId).not.toBe(b.callsiteId);
    expect(c.callsiteId).toBeTruthy();
    expect(c.callsiteId).toBe(d.callsiteId);
    expect([c.occurrence, d.occurrence]).toEqual([0, 1]);
    expect(e.callsiteId).not.toBe(c.callsiteId);
    expect([c.freq, d.freq, e.freq]).toEqual(['all', 'all', 'all']);
  });

  it('preserves effective frequency and separate sites for once-per-bar alerts', async () => {
    const program = PineEngine.compile(`//@version=6
indicator("Frequency")
alert("bar", alert.freq_once_per_bar)
alert("close", alert.freq_once_per_bar_close)`);
    const closed = await PineEngine.executeCompiled(program, bars, { timeframe: '1' });
    expect(closed.alerts.map(a => a.freq)).toEqual(['once_per_bar', 'once_per_bar_close']);
    expect(closed.alerts[0].callsiteId).toBeTruthy();
    expect(closed.alerts[0].callsiteId).not.toBe(closed.alerts[1].callsiteId);
    const forming = await PineEngine.executeCompiled(program, [{ ...bars[0], isClosed: false }], { timeframe: '1' });
    expect(forming.alerts.map(a => a.freq)).toEqual(['once_per_bar']);
  });
});
