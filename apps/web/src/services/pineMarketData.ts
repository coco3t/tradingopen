import { aggregatePineMarketBars, getPineBarCloseTime, getPineMarketFetchPlan, type PineMarketRequest } from '@tradingopen/pine-engine';
import type { Bar, ExchangeId } from '@tradingopen/shared';

const exchanges = new Set<string>(['BINANCE', 'OKX', 'MOCK']);
const PAGE_SIZE = 300;
const MAX_BARS = 100_000;
const LIVE_PAGE_TTL = 2_000;
const HISTORICAL_PAGE_TTL = 5 * 60_000;
const MAX_CACHED_PAGES = 256;

type CachedPage = { bars: Promise<Bar[]>; expiresAt: number };
const candlePages = new Map<string, CachedPage>();

export function parseMarketChartSymbol(ticker: string, defaultExchange?: ExchangeId): { symbol: string; exchange: ExchangeId } {
  const normalized = ticker.trim().toUpperCase();
  const separator = normalized.indexOf(':');
  const symbol = normalized.slice(separator + 1);
  const exchange = separator < 0 ? defaultExchange ?? (symbol.includes('-') ? 'OKX' : 'BINANCE') : normalized.slice(0, separator);
  if (!symbol || !exchanges.has(exchange)) throw new Error(`Unsupported chart market: ${ticker}`);
  return { symbol, exchange: exchange as ExchangeId };
}

export function marketChartSymbol(ticker: string, defaultExchange?: ExchangeId): string {
  try {
    const { symbol, exchange } = parseMarketChartSymbol(ticker, defaultExchange);
    return exchange === 'BINANCE' ? symbol : `${exchange}:${symbol}`;
  } catch {
    return ticker.trim().toUpperCase();
  }
}

/** Load the requested venue and timeframe directly, with no simulated fallback on live markets. */
export async function loadPineMarketBars({ exchange, symbol, timeframe, from, to, countBack, signal }: PineMarketRequest): Promise<Bar[]> {
  const plan = getPineMarketFetchPlan(timeframe, from);
  const count = countBack === undefined ? undefined : countBack * plan.ratio;
  if (count !== undefined && count > MAX_BARS) throw new Error(`Pine candle request exceeds available history for ${timeframe}.`);
  const nativeBars = await loadNativeBars({ exchange, symbol, timeframe: plan.native, from: plan.from, to, countBack: count, signal });
  const bars = plan.ratio === 1 ? nativeBars : aggregatePineMarketBars(nativeBars, timeframe, plan.native);
  return countBack === undefined ? bars : bars.slice(-countBack);
}

async function loadNativeBars({ exchange, symbol, timeframe, from, to, countBack, signal }: PineMarketRequest): Promise<Bar[]> {
  const bars = new Map<number, Bar>();
  const limit = Math.min(countBack ?? MAX_BARS, MAX_BARS);
  let cursor = to ?? Date.now();
  while (bars.size < limit && (from === undefined || cursor >= from)) {
    signal?.throwIfAborted();
    const page = await waitForPage(getCandlePage(exchange, symbol, timeframe, cursor, Math.min(PAGE_SIZE, limit - bars.size)), signal);
    if (page.length === 0) break;

    let earliest = Infinity;
    for (const bar of page) {
      earliest = Math.min(earliest, bar.time);
      if (bar.time <= cursor && (from === undefined || bar.time >= from)) bars.set(bar.time, bar);
    }
    if (earliest > cursor || (from !== undefined && earliest <= from)) break;
    cursor = earliest - 1;
  }
  if (countBack === undefined && bars.size >= limit && from !== undefined && cursor > from) {
    throw new Error(`Pine candle request exceeds available history for ${timeframe}.`);
  }

  return [...bars.values()].sort((a, b) => a.time - b.time);
}

function getCandlePage(exchange: ExchangeId, symbol: string, timeframe: string, to: number, countBack: number): Promise<Bar[]> {
  const params = new URLSearchParams({ exchange, symbol, resolution: timeframe, to: String(to), countBack: String(countBack) });
  const key = params.toString();
  const now = Date.now();
  const saved = candlePages.get(key);
  if (saved && saved.expiresAt > now) return saved.bars;

  const bars = (async () => {
    const response = await fetch(`/api/market/pine-bars?${params}`, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      throw new Error(error?.error || `Pine market request failed (${response.status}).`);
    }
    return (await response.json()).bars as Bar[];
  })();
  const entry: CachedPage = { bars, expiresAt: Infinity };
  candlePages.delete(key);
  candlePages.set(key, entry);
  if (candlePages.size > MAX_CACHED_PAGES) {
    const oldest = candlePages.keys().next().value;
    if (oldest !== undefined) candlePages.delete(oldest);
  }
  void bars.then((page) => {
    const closedHistory = page.length > 0 && to < getPineMarketFetchPlan(timeframe, now).from! &&
      page.every((bar) => bar.isClosed !== false && getPineBarCloseTime(bar, timeframe) <= now);
    entry.expiresAt = Date.now() + (closedHistory ? HISTORICAL_PAGE_TTL : LIVE_PAGE_TTL);
  }, () => {
    if (candlePages.get(key) === entry) candlePages.delete(key);
  });
  return bars;
}

/** Cancelling one run must leave a shared page available to other runs. */
async function waitForPage(data: Promise<Bar[]>, signal?: AbortSignal): Promise<Bar[]> {
  if (!signal) return data;
  signal.throwIfAborted();
  return new Promise<Bar[]>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    void data.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}
