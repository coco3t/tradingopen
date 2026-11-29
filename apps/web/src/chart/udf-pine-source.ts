import type { PineMarketRequest } from '@tradingopen/pine-engine';
import type { ResolutionString } from 'datafeed-api';
import type { UdfDatafeed } from './udf-datafeed';
import { resolutionToSeconds } from './rust-chart-data-session';

/** One loader is bound to one feed; caller owns its chart-scoped lifetime. */
export function createUdfPineSource(feed: Pick<UdfDatafeed, 'resolvePrivateSymbol' | 'fetchPrivateHistory'>) {
  return async ({ exchange, symbol, timeframe, from, to, countBack, signal }: PineMarketRequest) => {
    signal?.throwIfAborted();
    const ticker = exchange ? `${exchange}:${symbol}` : symbol;
    const info = await feed.resolvePrivateSymbol(ticker, signal);
    signal?.throwIfAborted();
    // Pine uses milliseconds with an inclusive upper bound; UDF uses seconds.
    const end = to === undefined ? Math.floor(Date.now() / 1000) : Math.floor(to / 1000) + 1;
    const start = from === undefined ? Math.min(0, end - resolutionToSeconds(timeframe) * (countBack ?? 1000)) : Math.floor(from / 1000);
    if (end < start) return [];
    const { bars } = await feed.fetchPrivateHistory(info, timeframe as ResolutionString, {
      from: start, to: end, countBack,
    }, signal);
    signal?.throwIfAborted();
    return bars.map(bar => ({ ...bar, volume: bar.volume ?? Number.NaN }));
  };
}
