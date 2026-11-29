import type { LibrarySymbolInfo, ResolutionString } from 'datafeed-api';
import type { ComparisonDataSource, ComparisonMarket } from './comparison-series';
import type { UdfDatafeed } from './udf-datafeed';
import { getReplayBars } from './replay-datafeed';
import { comparisonMarketKey, defaultComparisonSource, unsupportedComparisonSource } from './comparison-series';

let nextSubscription = 0;

/**
 * A source bound to one UDF feed. Create one per chart; never share its replay
 * cutoff across charts. Callers must recreate comparison requests when the
 * replay boundary changes, and must not use exchange-only saved identities.
 */
export function createUdfComparisonSource(
  feed: Pick<UdfDatafeed, 'resolveSymbol' | 'fetchPrivateHistory' | 'subscribeBars' | 'unsubscribeBars'>,
  options: { replayCutoff?: () => number | undefined; onReset?: () => void } = {},
): ComparisonDataSource {
  const resolves = new Map<string, Promise<LibrarySymbolInfo>>();
  const resolve = (market: ComparisonMarket) => {
    const symbol = market.symbol;
    let pending = resolves.get(symbol);
    if (!pending) {
      pending = new Promise<LibrarySymbolInfo>((ok, fail) => feed.resolveSymbol(symbol, ok, message => fail(new Error(message))));
      resolves.set(symbol, pending);
      void pending.catch(() => { if (resolves.get(symbol) === pending) resolves.delete(symbol); });
    }
    return pending;
  };
  return {
    normalizeMarket: market => ({ ...market, symbol: market.symbol.trim() }),
    key: comparisonMarketKey,
    async history(market, range) {
      const symbol = await resolve(market);
      const cutoff = options.replayCutoff?.();
      const to = cutoff === undefined ? range.to : Math.min(range.to, cutoff);
      if (to < range.from) return { bars: [], source: 'udf', metadata: symbol };
      const { bars } = await feed.fetchPrivateHistory(symbol, range.resolution as ResolutionString, {
        from: range.from, to, countBack: range.countBack ?? 0, firstDataRequest: true,
      });
      const currentCutoff = options.replayCutoff?.();
      const limit = currentCutoff === undefined ? to : Math.min(to, currentCutoff);
      const converted = bars.filter(bar => bar.time / 1000 <= limit).map(bar => ({ ...bar, volume: bar.volume ?? Number.NaN }));
      return { bars: currentCutoff === undefined ? converted : getReplayBars(converted, range.resolution, currentCutoff * 1000), source: 'udf', metadata: symbol };
    },
    subscribe(market, resolution, callback, onError) {
      const id = `udf-comparison-${++nextSubscription}`;
      let active = true;
      let subscribed = false;
      void resolve(market).then(symbol => {
        if (!active) return;
        subscribed = true;
        feed.subscribeBars(symbol, resolution as ResolutionString, bar => {
          // Replay advances through explicit history reloads, never through live ticks.
          if (active && options.replayCutoff?.() === undefined) callback({ ...bar, volume: bar.volume ?? Number.NaN });
        }, id, () => { if (active) options.onReset?.(); });
      }).catch(error => { if (active) onError?.(error instanceof Error ? error : new Error(String(error))); });
      return () => { active = false; if (subscribed) feed.unsubscribeBars(id); };
    },
  };
}

/** Reject saved comparisons from a different feed, including legacy exchange entries. */
export function createChartComparisonSource(feed: UdfDatafeed | undefined, supportsExchange: boolean, options: { replayCutoff?: () => number | undefined; onReset?: () => void } = {}): ComparisonDataSource {
  const udf = feed && createUdfComparisonSource(feed, options);
  const select = (market: ComparisonMarket) => market.source === 'udf'
    ? (udf && market.sourceId === feed?.comparisonSourceId ? udf : unsupportedComparisonSource)
    : (supportsExchange ? defaultComparisonSource : unsupportedComparisonSource);
  return {
    normalizeMarket: market => ({ ...market, symbol: market.source === 'udf' ? market.symbol.trim() : market.symbol.trim().toUpperCase() }),
    key: comparisonMarketKey,
    history: (market, range) => select(market).history(market, range),
    subscribe: (market, resolution, callback, onError) => select(market).subscribe(market, resolution, callback, onError),
  };
}
