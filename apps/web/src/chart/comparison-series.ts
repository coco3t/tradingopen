import type { Bar, ExchangeId, ResolutionString } from '@tradingopen/shared';
import { barTimeToSeconds } from './bar-time';
import type { ChartSymbolMetadata } from './chart-bars-bridge';
import {
  evaluateSpreadBars,
  parseSpreadExpression,
  type ParsedSpreadExpression,
  type SpreadSymbolRef,
} from './spread-expression';
import { api } from '../services/api';
import { marketWs } from '../services/ws';

export interface ComparisonMarket { exchange: ExchangeId; symbol: string; source?: 'udf'; sourceId?: string }
export function comparisonMarketKey(market: ComparisonMarket): string {
  return market.source === 'udf' ? JSON.stringify(['udf', market.sourceId, market.symbol]) : `${market.exchange}:${market.symbol.trim().toUpperCase()}`;
}
export interface ComparisonRange { resolution: ResolutionString; from: number; to: number; countBack?: number }
export type ComparisonStatus = 'loading' | 'ready' | 'empty' | 'error';
export type ComparisonHistoryStatus = 'loading' | 'ready' | 'empty' | 'error';
export type ComparisonSubscriptionStatus = 'connecting' | 'active' | 'error';
export type ComparisonPriceSource = 'open' | 'high' | 'low' | 'close' | 'hl2' | 'hlc3' | 'ohlc4';
export const COMPARISON_PRICE_SOURCES: ComparisonPriceSource[] = ['open', 'high', 'low', 'close', 'hl2', 'hlc3', 'ohlc4'];
export function comparisonSourceValue(bar: Bar, source: ComparisonPriceSource = 'close'): number {
  switch (source) {
    case 'hl2': return (bar.high + bar.low) / 2;
    case 'hlc3': return (bar.high + bar.low + bar.close) / 3;
    case 'ohlc4': return (bar.open + bar.high + bar.low + bar.close) / 4;
    default: return bar[source];
  }
}
export interface ComparisonSeries {
  id: string; market: ComparisonMarket; color: string; status: ComparisonStatus;
  priceSource?: ComparisonPriceSource;
  priceScale?: 'main' | 'new-right';
  historyStatus?: ComparisonHistoryStatus; subscriptionStatus?: ComparisonSubscriptionStatus;
  historyError?: string; subscriptionError?: string;
  error?: string; source?: string | null; metadata?: ChartSymbolMetadata | null; bars: Bar[];
}
export interface ComparisonPoint { time: number; price: number | null; changePercent: number | null }
export interface ComparisonLegend { id: string; market: ComparisonMarket; color: string; status: ComparisonStatus; error?: string; price: number | null; changePercent: number | null; metadata?: ChartSymbolMetadata | null }
export interface ComparisonAligned { id: string; color: string; points: ComparisonPoint[]; legend: ComparisonLegend }
export function comparisonVisibleRange(chart: { has_visible_data(): boolean; visible_from_time(): number; visible_to_time(): number }): { from: number; to: number } {
  return chart.has_visible_data()
    ? { from: chart.visible_from_time(), to: chart.visible_to_time() }
    : { from: Infinity, to: -Infinity };
}
export interface ComparisonDataSource {
  /** Optional feed-specific symbol normalization and identity. */
  normalizeMarket?(market: ComparisonMarket): ComparisonMarket;
  key?(market: ComparisonMarket): string;
  history(market: ComparisonMarket, range: ComparisonRange): Promise<{ bars: Bar[]; source: string | null; metadata?: ChartSymbolMetadata | null }>;
  subscribe(market: ComparisonMarket, resolution: ResolutionString, callback: (bar: Bar) => void, onError?: (error: Error) => void): () => void;
}
export const defaultComparisonSource: ComparisonDataSource = {
  history: (market, range) => api.getHistoryWithSource(market.symbol, range.resolution, range.from, range.to, market.exchange, range.countBack),
  subscribe: (market, resolution, callback) => marketWs.subscribeBars(market.exchange, market.symbol, resolution, callback),
};
/** Fail closed for feeds whose symbols cannot be represented by exchange comparisons. */
export const unsupportedComparisonSource: ComparisonDataSource = {
  history: async () => { throw new Error('Comparison symbols are unavailable for this data source'); },
  subscribe: () => () => {},
};
const keyFor = comparisonMarketKey;
const second = barTimeToSeconds;
const valid = (bar: Bar) => Number.isFinite(bar.time) && Number.isFinite(bar.close);

/**
 * Known single-symbol hyphenated tickers (e.g. `BTC-USDT`, `ETH-USD-SWAP`, `BRK-B`)
 * that must remain single-leg symbols rather than being split on `-`.
 */
const SINGLE_HYPHENATED_TICKER_RE =
  /^(?:[A-Z0-9]+:)?(?:[A-Z0-9]+-(?:USDT|USDC|USD|BUSD|BTC|ETH|EUR|GBP|JPY|PERP|SWAP)(?:-[A-Z0-9]+)?|[A-Z]{1,5}-[A-Z])$/i;
const SPREAD_OPERATOR_OR_SYNTAX_RE = /[+*/()^%&|=!<>,;?~]/;

/**
 * Returns true if the comparison symbol should be parsed and evaluated as a
 * spread/ratio expression (including malformed expressions so they surface clear errors).
 */
export function isComparisonSpreadExpression(symbol: string): boolean {
  const trimmed = symbol.trim();
  if (!trimmed) return false;
  if (SPREAD_OPERATOR_OR_SYNTAX_RE.test(trimmed)) return true;
  if (trimmed.startsWith('-')) return true;
  if (trimmed.includes('-')) {
    if (/\s-\s|-\s|\s-/.test(trimmed)) return true;
    return !SINGLE_HYPHENATED_TICKER_RE.test(trimmed);
  }
  return false;
}

/** Keep legacy UI status useful while retaining the independent source states. */
function updateComparisonStatus(value: ComparisonSeries): void {
  const errors = [...new Set([value.historyError, value.subscriptionError].filter((message): message is string => !!message))];
  value.error = errors.length ? errors.join('; ') : undefined;
  if (errors.length) value.status = 'error';
  else if (value.bars.length) value.status = 'ready';
  else value.status = value.historyStatus ?? 'loading';
}

/** Owns subscriptions for one chart. Late history responses are ignored after removal or disposal. */
export class ComparisonSeriesManager {
  private entries = new Map<string, { value: ComparisonSeries; unsubscribe: () => void; token: object; live: Map<number, Bar> }>();
  private disposed = false;
  private revision = 0;
  private changed(): void { this.revision++; this.onChange(); }
  getRevision(): number { return this.revision; }
  constructor(private readonly onChange: () => void, private readonly source: ComparisonDataSource = defaultComparisonSource, private readonly visibleBars: (bars: Bar[]) => Bar[] = bars => bars) {}
  getSeries(): ComparisonSeries[] { return [...this.entries.values()].map(entry => ({ ...entry.value, bars: this.visibleBars([...entry.value.bars]) })); }
  add(market: ComparisonMarket, range: ComparisonRange, color = '#ff9800', priceSource: ComparisonPriceSource = 'close', priceScale: 'main' | 'new-right' = 'main'): string {
    if (this.disposed) throw new Error('Comparison manager is disposed');
    market = this.source.normalizeMarket?.(market) ?? { exchange: market.exchange, symbol: market.symbol.trim().toUpperCase() };
    if (!market.symbol) throw new Error('Comparison symbol is empty');
    const id = this.source.key?.(market) ?? keyFor(market);
    this.remove(id);
    const token = {};
    const entry: { value: ComparisonSeries; unsubscribe: () => void; token: object; live: Map<number, Bar> } = { value: { id, market, color, priceSource, priceScale, status: 'loading', historyStatus: 'loading', subscriptionStatus: 'connecting', bars: [] }, unsubscribe: () => {}, token, live: new Map<number, Bar>() };
    this.entries.set(id, entry);

    if (market.source !== 'udf' && isComparisonSpreadExpression(market.symbol)) {
      this.addSpreadExpression(id, entry, market, range, token);
      this.changed();
      return id;
    }

    try {
      entry.unsubscribe = this.source.subscribe(market, range.resolution, bar => {
        if (this.entries.get(id)?.token !== token || !valid(bar)) return;
        entry.live.set(second(bar.time), bar);
        entry.value.bars = mergeBars(entry.value.bars, [bar]);
        entry.value.subscriptionStatus = 'active';
        entry.value.subscriptionError = undefined;
        updateComparisonStatus(entry.value);
        this.changed();
      }, error => {
        if (this.entries.get(id)?.token !== token) return;
        entry.value.subscriptionStatus = 'error';
        entry.value.subscriptionError = error.message;
        updateComparisonStatus(entry.value);
        this.changed();
      });
    } catch (error) {
      entry.value.subscriptionStatus = 'error';
      entry.value.subscriptionError = error instanceof Error ? error.message : String(error);
      updateComparisonStatus(entry.value);
    }
    // Historical data is still useful when a feed cannot establish its live
    // subscription. Keep the two operations independent so a sync subscribe
    // failure does not prevent the initial series from loading.
    try {
      void Promise.resolve(this.source.history(market, range)).then(({ bars, source, metadata }) => {
        if (this.entries.get(id)?.token !== token) return;
        entry.value.bars = mergeBars(bars, [...entry.live.values()]);
        entry.value.historyStatus = entry.value.bars.length ? 'ready' : 'empty';
        entry.value.historyError = undefined;
        Object.assign(entry.value, { source, metadata });
        updateComparisonStatus(entry.value);
        this.changed();
      }).catch(error => {
        if (this.entries.get(id)?.token !== token) return;
        entry.value.historyStatus = 'error';
        entry.value.historyError = error instanceof Error ? error.message : String(error);
        updateComparisonStatus(entry.value);
        this.changed();
      });
    } catch (error) {
      if (this.entries.get(id)?.token === token) {
        entry.value.historyStatus = 'error';
        entry.value.historyError = error instanceof Error ? error.message : String(error);
        updateComparisonStatus(entry.value);
      }
    }
    this.changed();
    return id;
  }

  private addSpreadExpression(
    id: string,
    entry: { value: ComparisonSeries; unsubscribe: () => void; token: object; live: Map<number, Bar> },
    market: ComparisonMarket,
    range: ComparisonRange,
    token: object,
  ): void {
    let parsed: ParsedSpreadExpression;
    try {
      parsed = parseSpreadExpression(market.symbol);
      if (parsed.symbols.length === 0) {
        throw new Error('Spread expression must reference at least one symbol');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      entry.value.historyStatus = 'error';
      entry.value.subscriptionStatus = 'error';
      entry.value.historyError = message;
      updateComparisonStatus(entry.value);
      return;
    }

    const legs: Array<{ ref: SpreadSymbolRef; market: ComparisonMarket }> = parsed.symbols.map((ref) => ({
      ref,
      market: {
        exchange: (ref.exchange as ExchangeId | null) ?? market.exchange,
        symbol: ref.symbol,
      },
    }));

    const legHistory = new Map<string, Bar[]>();
    const legLive = new Map<string, Map<number, Bar>>();
    const legSubscriptionErrors = new Map<string, string>();
    const updateSpreadSubscription = (receivedUpdate = false): void => {
      if (legSubscriptionErrors.size) {
        entry.value.subscriptionStatus = 'error';
        entry.value.subscriptionError = [...legSubscriptionErrors.values()].join('; ');
      } else if (receivedUpdate) {
        entry.value.subscriptionStatus = 'active';
        entry.value.subscriptionError = undefined;
      }
      updateComparisonStatus(entry.value);
    };
    for (const leg of legs) {
      legHistory.set(leg.ref.key, []);
      legLive.set(leg.ref.key, new Map());
    }

    const recomputeSpread = (): void => {
      const barsBySymbol = new Map<string, Bar[]>();
      for (const leg of legs) {
        const hist = legHistory.get(leg.ref.key) ?? [];
        const live = [...(legLive.get(leg.ref.key)?.values() ?? [])];
        barsBySymbol.set(leg.ref.key, mergeBars(hist, live));
      }
      const evaluated = evaluateSpreadBars(parsed, barsBySymbol, { mode: 'ohlc' });
      entry.value.bars = evaluated.bars.slice(-10000);
    };

    const unsubscribers: Array<() => void> = [];
    for (const leg of legs) {
      try {
        const unsub = this.source.subscribe(
          leg.market,
          range.resolution,
          (bar) => {
            if (this.entries.get(id)?.token !== token || !valid(bar)) return;
            legLive.get(leg.ref.key)?.set(second(bar.time), bar);
            legSubscriptionErrors.delete(leg.ref.key);
            recomputeSpread();
            updateSpreadSubscription(true);
            this.changed();
          },
          (error) => {
            if (this.entries.get(id)?.token !== token) return;
            legSubscriptionErrors.set(leg.ref.key, error.message);
            updateSpreadSubscription();
            this.changed();
          },
        );
        unsubscribers.push(unsub);
      } catch (error) {
        legSubscriptionErrors.set(leg.ref.key, error instanceof Error ? error.message : String(error));
        updateSpreadSubscription();
      }
    }
    entry.unsubscribe = () => {
      for (const unsub of unsubscribers) unsub();
    };

    try {
      void Promise.all(
        legs.map(async (leg) => ({
          key: leg.ref.key,
          result: await Promise.resolve(this.source.history(leg.market, range)),
        })),
      )
        .then((responses) => {
          if (this.entries.get(id)?.token !== token) return;
          for (const { key, result } of responses) {
            legHistory.set(key, result.bars);
          }
          recomputeSpread();
          entry.value.historyStatus = entry.value.bars.length ? 'ready' : 'empty';
          entry.value.historyError = undefined;
          entry.value.source = responses[0]?.result.source ?? 'spread';
          updateComparisonStatus(entry.value);
          this.changed();
        })
        .catch((error) => {
          if (this.entries.get(id)?.token !== token) return;
          entry.value.historyStatus = 'error';
          entry.value.historyError = error instanceof Error ? error.message : String(error);
          updateComparisonStatus(entry.value);
          this.changed();
        });
    } catch (error) {
      if (this.entries.get(id)?.token === token) {
        entry.value.historyStatus = 'error';
        entry.value.historyError = error instanceof Error ? error.message : String(error);
        updateComparisonStatus(entry.value);
      }
    }
  }
  remove(id: string): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    this.entries.delete(id);
    entry.unsubscribe();
    this.changed();
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const entry of this.entries.values()) entry.unsubscribe();
    this.entries.clear();
  }
}

function mergeBars(history: Bar[], live: Bar[]): Bar[] {
  const byTime = new Map<number, Bar>();
  for (const bar of [...history, ...live]) if (valid(bar)) byTime.set(second(bar.time), bar);
  return [...byTime.values()].sort((a, b) => second(a.time) - second(b.time)).slice(-10000);
}

/** Adopt comparison values continuously onto the primary time scale. */
export function alignComparisonSeries(primary: Bar[], series: ComparisonSeries[], visibleRange?: { from: number; to: number }, primarySource: 'open' | 'high' | 'low' | 'close' = 'close'): ComparisonAligned[] {
  const visible = (bar: Bar) => !visibleRange || (second(bar.time) >= visibleRange.from && second(bar.time) <= visibleRange.to);
  const primaryBase = primary.find(bar => valid(bar) && Number.isFinite(bar[primarySource]) && visible(bar))?.[primarySource];
  return series.map(item => {
    const sourceValue = (bar: Bar) => comparisonSourceValue(bar, item.priceSource);
    const comparison = item.bars.filter(bar => valid(bar) && Number.isFinite(sourceValue(bar))).slice().sort((a, b) => second(a.time) - second(b.time));
    let next = 0;
    let latest: Bar | undefined;
    const adopted = primary.map(bar => {
      while (next < comparison.length && second(comparison[next].time) <= second(bar.time)) latest = comparison[next++];
      return latest;
    });
    const firstIndex = primary.findIndex((bar, index) => visible(bar) && adopted[index] !== undefined);
    const base = firstIndex < 0 ? null : sourceValue(adopted[firstIndex]!);
    const points = primary.map((bar, index) => {
      const match = adopted[index];
      const change = base !== null && match ? (sourceValue(match) - base) / (Math.abs(base) || 1) * 100 : null;
      return {
        time: second(bar.time),
        price: primaryBase !== undefined && change !== null ? primaryBase + change / 100 * Math.abs(primaryBase) : null,
        changePercent: change,
      };
    });
    const lastPoint = [...points].reverse().find(point => point.changePercent !== null);
    const lastBar = adopted.at(-1);
    return { id: item.id, color: item.color, points, legend: { id: item.id, market: item.market, color: item.color, status: item.status, error: item.error, metadata: item.metadata, price: lastBar ? sourceValue(lastBar) : null, changePercent: lastPoint?.changePercent ?? null } };
  });
}

/** Call in the existing clipped, CSS-pixel overlay coordinate system. */
export function drawComparisonSeries(ctx: CanvasRenderingContext2D, series: ComparisonAligned[], timeToX: (seconds: number) => number | null, priceToY: (price: number) => number | null): void {
  for (const item of series) {
    ctx.save(); ctx.strokeStyle = item.color; ctx.lineWidth = 2; ctx.beginPath();
    let started = false;
    for (const point of item.points) {
      const x = timeToX(point.time);
      const y = point.price === null ? null : priceToY(point.price);
      if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) { started = false; continue; }
      if (started) ctx.lineTo(x, y); else { ctx.moveTo(x, y); started = true; }
    }
    ctx.stroke(); ctx.restore();
  }
}
