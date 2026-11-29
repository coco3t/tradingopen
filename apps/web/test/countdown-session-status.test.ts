import { expect, it, vi } from 'vitest';
import type { LibrarySymbolInfo } from 'datafeed-api';
import { RustChartDataSession, type RustChartSessionFeed } from '../src/chart/rust-chart-data-session';
import type { UdfPollStatus } from '../src/chart/udf-bar-poller';

it('routes polling status to the matching chart subscription and stops on disposal', () => {
  const observers = new Map<string, (status: UdfPollStatus) => void>();
  const unsubscribed: string[] = [];
  const feed: RustChartSessionFeed = {
    resolveSymbol: (_symbol, ok) => ok({ session: '24x7' } as LibrarySymbolInfo),
    getBars: (_info, _resolution, _period, ok) => ok([], { noData: true }),
    subscribeBars: () => {}, unsubscribeBars: id => { unsubscribed.push(id); },
    subscribeBarPollingStatus: (id, observer) => {
      observers.set(id, observer); observer({ status: 'pending' });
      return () => { observers.delete(id); };
    },
  };
  const first = vi.fn(), second = vi.fn();
  const make = (id: string, onPollingStatus: (status: UdfPollStatus) => void) => new RustChartDataSession({
    id, symbol: 'BTC', resolution: '1', feed, onPollingStatus, onUpdate: () => {}, onError: () => {},
  });
  const a = make('a', first), b = make('b', second);
  a.start(); b.start();
  const [[idA, sendA], [idB, sendB]] = [...observers];
  expect(idA).not.toBe(idB);
  sendA({ status: 'ready' });
  expect(first).toHaveBeenCalledTimes(2);
  expect(second).toHaveBeenCalledTimes(1);
  a.dispose(); sendA({ status: 'error', error: new Error('late') }); sendB({ status: 'ready' });
  expect(first).toHaveBeenCalledTimes(2);
  expect(second).toHaveBeenCalledTimes(2);
  expect(unsubscribed).toContain(idA);
  b.dispose();
  expect(observers.size).toBe(0);
});
