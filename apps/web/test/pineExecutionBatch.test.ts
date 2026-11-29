import { expect, it, vi } from 'vitest';
import type { Bar } from '@tradingopen/shared';
import { comparePineBars } from '../src/services/pineBarUpdate';
import { PineBatchExecutor, type PineBatchRequest, type PineStudyRequest } from '../src/services/pineExecutionBatch';
import { RUST_RSI_STUDY_CODE } from '../src/chart/rust-rsi-study';

const bars = Array.from({ length: 40 }, (_, i): Bar => ({
  time: 1_735_689_600_000 + i * 60_000, open: 100 + i, high: 102 + i, low: 99 + i, close: 101 + i,
  volume: 1, isClosed: i < 39,
}));
const changedBar = { ...bars[39], close: 103, isClosed: true };
const closed = [...bars.slice(0, -1), changedBar];
const append = [...closed, { ...bars[39], time: bars[39].time + 60_000 }];
const ema = (id: string, baseBatch?: number, length = 9): PineStudyRequest => ({
  id,
  baseBatch,
  code: '//@version=6\nindicator("EMA")\nlength = input.int(9, "Length")\nplot(ta.ema(close, length))',
  inputs: { length },
  styles: {},
});
const request = (id: number, update: PineBatchRequest['update'], studies: PineStudyRequest[], generation = 1): PineBatchRequest => ({
  id, update, studies, mode: 'incremental', activeIds: ['a', 'b'],
  context: { generation, symbol: 'BTCUSDT', exchange: 'BINANCE', timeframe: '1' },
});

it('transmits close and append tails and replaces history on correction or eviction', () => {
  expect(comparePineBars(undefined, bars)).toEqual({ bars });
  expect(comparePineBars(bars, closed)).toEqual({ from: 39, bars: [changedBar] });
  expect(comparePineBars(closed, append)).toEqual({ from: 39, bars: append.slice(-2) });
  const corrected = [{ ...closed[0], volume: 20 }, ...closed.slice(1)];
  expect(comparePineBars(closed, corrected)).toEqual({ bars: corrected });
  const evicted = append.slice(1);
  expect(comparePineBars(closed, evicted)).toEqual({ bars: evicted });
});

it('uses a tail only for studies applied in the previous batch with the same inputs and context', async () => {
  const executor = new PineBatchExecutor();
  const first = await executor.run(request(1, { bars }, [ema('a'), ema('b')]));
  expect(first.studies.map(study => study.error)).toEqual([undefined, undefined]);
  const second = await executor.run(request(2, comparePineBars(bars, closed), [ema('a', 1)]));
  expect(second.studies[0].tailFrom).toBe(39);
  const third = await executor.run(request(3, comparePineBars(closed, append), [ema('a', 2, 20), ema('b', 1)]));
  expect(third.studies.map(study => study.tailFrom)).toEqual([undefined, undefined]);
  expect(third.studies.map(study => study.error)).toEqual([undefined, undefined]);
  const reset = await executor.run(request(4, { bars }, [ema('a', 3)], 2));
  expect(reset.studies[0].tailFrom).toBeUndefined();
  const next = await executor.run(request(5, comparePineBars(bars, closed), [ema('a', 4)], 2));
  expect(next.studies[0].tailFrom).toBe(39);
  expect(Object.values(next.studies[0].result!.plotsData)[0]).toHaveLength(1);
});

it('isolates a failed script and keeps executing the other studies in its batch', async () => {
  const executor = new PineBatchExecutor();
  const broken = { ...ema('b'), code: '//@version=6\nindicator("Invalid")\nplot(' };
  const response = await executor.run(request(1, { bars }, [broken, ema('a')]));
  expect(response.studies[0].compiled?.diagnostics.some(diagnostic => diagnostic.severity === 'error')).toBe(true);
  expect(response.studies[1].result?.plotsData).toBeDefined();
});

it.each([
  ['built-in RSI', RUST_RSI_STUDY_CODE],
  ['dynamic plot fill', '//@version=5\nindicator("Fill", overlay=false)\na = plot(close)\nb = plot(open)\nfill(a, b, color=close > open ? color.green : color.red)'],
])('fully recomputes %s fill on tail updates and stale batch recovery', async (_name, code) => {
  const executor = new PineBatchExecutor();
  const initial = bars.map(bar => ({ ...bar, volume: NaN }));
  const revised = [...initial.slice(0, -1), { ...initial[39], close: initial[39].open - 2 }];
  const extended = [...revised, { ...initial[39], time: initial[39].time + 60_000 }];
  const study = (baseBatch?: number): PineStudyRequest => ({ id: 'a', code, inputs: {}, styles: {}, baseBatch });
  const first = await executor.run(request(1, { bars: initial }, [study()]));
  const firstFill = first.studies[0].result!.drawings.commands.find(c => c.type === 'fill');
  expect(firstFill).toBeDefined();
  for (const [id, before, after, base] of [[2, initial, revised, 1], [3, revised, extended, 2], [4, extended, revised, 1]] as const) {
    const update = comparePineBars(before, after);
    const output = (await executor.run(request(id, update, [study(base)]))).studies[0];
    expect(output.error).toBeUndefined();
    expect(output.tailFrom).toBeUndefined();
    const full = (await new PineBatchExecutor().run(request(100 + id, { bars: after }, [study()]))).studies[0];
    const fill = output.result!.drawings.commands.find(c => c.type === 'fill');
    const expected = full.result!.drawings.commands.find(c => c.type === 'fill');
    expect(fill).toEqual(expected);
    expect((fill!.raw as any).colors).toHaveLength(after.length);
    expect((fill!.raw as any).plot1).toBeTruthy();
    expect((fill!.raw as any).plot2).toBeTruthy();
  }
});

it('never uses crypto secondary data for an external chart, even with a crypto-like symbol', async () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  const executor = new PineBatchExecutor();
  const study = { ...ema('a'), code: '//@version=6\nindicator("External")\nplot(request.security("OKX:BTCUSDT", "1", close))' };
  const req = request(1, { bars }, [study]);
  req.context.externalMarket = true;
  const response = await executor.run(req);
  expect(response.studies[0].error).toContain('current chart feed');
  expect(fetchSpy).not.toHaveBeenCalled();
  fetchSpy.mockRestore();
});


it.each(['legacy', 'full', 'incremental'] as const)(
  'returns tentative per-study dependencies only on successful full %s executions', async mode => {
    const loader = vi.fn(async (input: { symbol: string }) => {
      if (input.symbol === 'FAIL') throw new Error('offline');
      return bars;
    });
    const executor = new PineBatchExecutor(loader);
    const security = (id: string, symbol: string): PineStudyRequest => ({
      id, code: `//@version=6\nindicator("Secondary")\nplot(request.security("NYSE:${symbol}", "1", close))`, inputs: {}, styles: {},
    });
    const req = request(10, { bars }, [security('a', 'XYZ'), security('b', 'FAIL'), ema('c')]);
    req.mode = mode;
    req.activeIds = ['a', 'b', 'c'];
    req.context = { ...req.context, symbol: 'NYSE:ABC', externalMarket: true };
    const result = await executor.run(req);
    expect(result.studies[0].secondaryDependencies).toEqual([{ exchange: 'NYSE', symbol: 'XYZ', timeframe: '1' }]);
    expect(result.studies[1].error).toContain('offline');
    expect(result.studies[1].secondaryDependencies).toBeUndefined();
    expect(result.studies[2].secondaryDependencies).toEqual([]);
    expect(structuredClone(result).studies[0].secondaryDependencies).toEqual(result.studies[0].secondaryDependencies);
  },
);

it('does not offer a dependency replacement from an incremental tail', async () => {
  const executor = new PineBatchExecutor();
  const first = await executor.run(request(1, { bars }, [ema('a')]));
  expect(first.studies[0].secondaryDependencies).toEqual([]);
  const second = await executor.run(request(2, comparePineBars(bars, closed), [ema('a', 1)]));
  expect(second.studies[0].tailFrom).toBe(39);
  expect(second.studies[0].secondaryDependencies).toBeUndefined();
});


it('recollects dependencies on each fresh execution even when the study session is cached', async () => {
  const executor = new PineBatchExecutor(async () => bars);
  const study: PineStudyRequest = { id: 'a', code: '//@version=6\nindicator("S")\nplot(request.security("NYSE:XYZ", "1", close))', inputs: {}, styles: {} };
  const make = (id: number) => {
    const req = request(id, { bars }, [study]);
    req.context = { ...req.context, symbol: 'NYSE:ABC', externalMarket: true };
    return req;
  };
  const first = await executor.run(make(1));
  const second = await executor.run(make(2));
  const expected = [{ exchange: 'NYSE', symbol: 'XYZ', timeframe: '1' }];
  expect(first.studies[0].secondaryDependencies).toEqual(expected);
  expect(second.studies[0].secondaryDependencies).toEqual(expected);
});
