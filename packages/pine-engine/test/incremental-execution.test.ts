import { describe, expect, it } from 'vitest';
import { PineEngine, PineExecutionSession, type Bar } from '../src';

const start = 1_735_689_600_000;
const all = Array.from({ length: 320 }, (_, index): Bar => {
  const close = 100 + 8 * Math.sin(index / 5) + index / 10;
  return {
    time: start + index * 60_000, closeTime: start + (index + 1) * 60_000,
    open: close - 1, high: close + 2, low: close - 3, close, volume: 100 + index,
    isClosed: true,
  };
});
const forming = (bar: Bar, change = 0): Bar => ({
  ...bar,
  close: bar.close + change,
  high: Math.max(bar.high, bar.close + change),
  low: Math.min(bar.low, bar.close + change),
  volume: bar.volume + Math.abs(change),
  isClosed: false,
});

describe('Pine indicator tail execution', () => {
  it.each([
    ['EMA', 'length = input.int(9)\nplot(ta.ema(close, length))'],
    ['SMA', 'plot(ta.sma(close, 14))'],
    ['Bollinger Bands', '[basis, upper, lower] = ta.bb(close, 20, 2)\nplot(basis)\nplot(upper)\nplot(lower)'],
    ['RSI', 'plot(ta.rsi(close, 14))'],
    ['Supertrend', '[value, direction] = ta.supertrend(3, 10)\nplot(direction < 0 ? value : na, "Up", color = color.green)\nplot(direction > 0 ? value : na, "Down", color = color.red)'],
  ])('matches a clean full run for %s', async (_name, body) => {
    const code = '//@version=6\nindicator("Tail")\n' + body;
    const program = PineEngine.compile(code);
    const options = { timeframe: '1' };
    const session = new PineExecutionSession(program, options, true);
    const compare = async (bars: Bar[], previousLength?: number) => {
      const { result, tailFrom } = await session.run(bars, previousLength === undefined ? undefined : previousLength - 1);
      const expected = await PineEngine.executeCompiled(program, bars, options);
      if (previousLength === undefined) {
        expect(tailFrom).toBeUndefined();
        expect(result.plotsData).toEqual(expected.plotsData);
      } else {
        expect(tailFrom).toBe(previousLength - 1);
        expect(Object.keys(result.plotsData)).toEqual(Object.keys(expected.plotsData));
        for (const id in result.plotsData) {
          expect(result.plotsData[id]).toEqual(expected.plotsData[id].slice(tailFrom));
          expect(result.plotColorsData?.[id]).toEqual(expected.plotColorsData?.[id].slice(tailFrom));
        }
      }
    };

    for (const length of [6, 260]) {
      const prefix = all.slice(0, length - 1);
      const bar = all[length - 1];
      await compare([...prefix, forming(bar)]);
      await compare([...prefix, forming(bar, 25)], length);
      await compare([...prefix, forming(bar, -12)], length);
      const closed = { ...forming(bar, 5), isClosed: true };
      await compare([...prefix, closed], length);
      await compare([...prefix, closed, forming(all[length], 8)], length);
      await compare([...prefix, closed, forming(all[length], -19)], length + 1);
    }

    // A history correction and a left-window eviction require a new warmup.
    await compare(all.slice(10, 270));
    await compare(all.slice(11, 271));
  });

  it.each([
    'varip float value = 0\nvalue += close\nplot(value)',
    'plot(close, offset=-1)',
    'plot(close, show_last=5)',
    'plot(request.security(syminfo.tickerid, timeframe.period, close))',
    'alert(str.tostring(close))\nplot(close)',
    'line.new(bar_index, open, bar_index + 1, close)\nplot(close)',
    'plot(barstate.isconfirmed ? 1 : 0)',
  ])('uses full execution for %s', async body => {
    const code = '//@version=6\nindicator("Full")\n' + body;
    const program = PineEngine.compile(code);
    const options = { timeframe: '1' };
    const session = new PineExecutionSession(program, options, true);
    await session.run(all.slice(0, 10));
    const bars = [...all.slice(0, 9), forming(all[9], 8)];
    const output = await session.run(bars, 9);
    expect(output.tailFrom).toBeUndefined();
    expect(output.result.plotsData).toEqual((await PineEngine.executeCompiled(program, bars, options)).plotsData);
  });

  it('retains the replay boundary on an otherwise eligible indicator', async () => {
    const program = PineEngine.compile('//@version=6\nindicator("Replay")\nplot(ta.ema(close, 9))');
    const replay = new PineExecutionSession(program, { timeframe: '1', endTime: all[30].closeTime }, true);
    await replay.run(all.slice(0, 32));
    const output = await replay.run(all.slice(0, 33), 31);
    expect(output.tailFrom).toBeUndefined();
    expect(Object.values(output.result.plotsData)[0]).toHaveLength(31);
  });
});
