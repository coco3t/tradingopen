import type { Bar, DatafeedConfiguration, HistoryMetadata, LibrarySymbolInfo, SearchSymbolResultItem, QuoteData, Mark, TimescaleMark } from 'datafeed-api';

/** HTTP-only UDF building block. Request times and wire nextTime are Unix seconds; returned bar and metadata times are milliseconds. */
export type UdfConfiguration = DatafeedConfiguration & { supports_search?: boolean; supports_group_request?: boolean };
export interface UdfPeriod { from: number; to: number; countBack?: number }
export interface UdfHistory { bars: Bar[]; meta: HistoryMetadata }
export interface UdfLimitedHistory { maxResponseLength: number; expectedOrder: 'earliestFirst' | 'latestFirst' }
type ObjectResponse = Record<string, any>;

export class UdfClient {
  private configPromise?: Promise<UdfConfiguration>;
  private groupsPromise?: Promise<LibrarySymbolInfo[]>;
  constructor(private readonly baseUrl: string, private readonly fetcher: typeof fetch = fetch, private readonly limitedHistory?: UdfLimitedHistory, private readonly groups: string[] = ['NYSE', 'FOREX', 'AMEX']) {
    if (limitedHistory && (!Number.isInteger(limitedHistory.maxResponseLength) || limitedHistory.maxResponseLength < 1)) throw new Error('UDF history: invalid page limit');
  }

  private async request(path: string, params: Record<string, string | number | undefined> = {}, signal?: AbortSignal): Promise<any> {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value !== undefined) query.set(key, String(value));
    const response = await this.fetcher(`${this.baseUrl.replace(/\/$/, '')}/${path}${query.size ? `?${query}` : ''}`, { credentials: 'same-origin', signal });
    if (!response.ok) throw new Error(`UDF ${path}: HTTP ${response.status}`);
    let body: any;
    try { body = await response.json(); } catch { throw new Error(`UDF ${path}: invalid JSON`); }
    if (body && !Array.isArray(body) && body.s === 'error') throw new Error(body.errmsg || `UDF ${path}: error`);
    return body;
  }

  /** A shared configuration request is cached, while failures can be retried. */
  configuration(): Promise<UdfConfiguration> {
    if (!this.configPromise) {
      this.configPromise = this.request('config').then((value) => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('UDF config: invalid response');
        return { ...value, exchanges: value.exchanges ?? [] } as UdfConfiguration;
      }).catch((error) => { this.configPromise = undefined; throw error; });
    }
    return this.configPromise;
  }

  async search(query: string, exchange = '', type = '', signal?: AbortSignal): Promise<SearchSymbolResultItem[]> {
    const response = await this.request('search', { limit: 30, query: query.toUpperCase(), type, exchange }, signal);
    if (!Array.isArray(response)) throw new Error('UDF search: invalid response');
    return response;
  }

  async resolve(symbol: string, extension: { currencyCode?: string; unitId?: string } = {}, signal?: AbortSignal): Promise<LibrarySymbolInfo> {
    const [response, config] = await Promise.all([this.request('symbols', { symbol, ...extension }, signal), this.configuration()]);
    if (!response || typeof response !== 'object' || Array.isArray(response) || response.s !== undefined || typeof response.name !== 'string') throw new Error('unknown_symbol');
    const r: ObjectResponse = response;
    return normalizeSymbol(r, config);
  }

  private async groupedSymbols(signal?: AbortSignal): Promise<LibrarySymbolInfo[]> {
    const load = async () => {
      const [config, responses] = await Promise.all([
        this.configuration(),
        Promise.all([...new Set(this.groups)].map(async (group) => {
          try { return await this.request('symbol_info', { group }, signal); }
          catch (error) { signal?.throwIfAborted(); return undefined; }
        })),
      ]);
      signal?.throwIfAborted();
        const result: LibrarySymbolInfo[] = [];
        for (const data of responses) {
          if (data === undefined) continue;
          if (!data || !Array.isArray(data.symbol)) throw new Error('UDF symbol_info: invalid response');
          data.symbol.forEach((name: unknown, index: number) => {
            if (typeof name !== 'string') throw new Error('UDF symbol_info: invalid symbol');
            const record: ObjectResponse = { name };
            for (const [key, value] of Object.entries(data)) {
              if (key === 'symbol') continue;
              const arrayField = ['supported-resolutions', 'intraday-multipliers', 'unit-conversion-types'].includes(key);
              record[key] = Array.isArray(value) && (!arrayField || Array.isArray(value[0])) ? value[index] : value;
            }
            record.ticker ??= name;
            result.push(normalizeSymbol(record, config));
          });
        }
        return { result, incomplete: responses.some((data) => data === undefined) };
      };
    signal?.throwIfAborted();
    // A cancellable caller owns its group requests; it must not cancel or poison
    // the shared cache used by chart searches and symbol resolution.
    if (signal) return (await load()).result;
    if (!this.groupsPromise) {
      this.groupsPromise = load().then(({ result, incomplete }) => {
        if (incomplete) this.groupsPromise = undefined;
        return result;
      }).catch((error) => { this.groupsPromise = undefined; throw error; });
    }
    return this.groupsPromise;
  }

  async searchGroups(query: string, exchange = '', type = '', signal?: AbortSignal): Promise<SearchSymbolResultItem[]> {
    const text = query.toUpperCase();
    const symbols = await this.groupedSymbols(signal);
    signal?.throwIfAborted();
    return symbols.filter((s) => (!exchange || s.exchange === exchange) && (!type || s.type === type))
      .map((s) => ({ s, name: s.name.toUpperCase().indexOf(text), description: (s.description ?? '').toUpperCase().indexOf(text) }))
      .filter((v) => v.name >= 0 || v.description >= 0)
      .sort((a, b) => (a.name >= 0 ? a.name : 8000 + a.description) - (b.name >= 0 ? b.name : 8000 + b.description))
      .slice(0, 30).map(({ s }) => ({ symbol: s.name, full_name: `${s.exchange}:${s.name}`, description: s.description, exchange: s.exchange, type: s.type, ticker: s.name }));
  }

  async resolveGroup(symbol: string, extension: { currencyCode?: string; unitId?: string } = {}, signal?: AbortSignal): Promise<LibrarySymbolInfo> {
    const symbols = await this.groupedSymbols(signal);
    signal?.throwIfAborted();
    const result = symbols.find((s) => (s.name === symbol || s.ticker === symbol || `${s.exchange}:${s.name}` === symbol)
      && (extension.currencyCode === undefined || s.currency_code === extension.currencyCode) && (extension.unitId === undefined || s.unit_id === extension.unitId));
    if (!result) throw new Error('invalid symbol');
    return result;
  }

  async marks(path: 'marks', symbol: LibrarySymbolInfo, from: number, to: number, resolution: string): Promise<Mark[]>;
  async marks(path: 'timescale_marks', symbol: LibrarySymbolInfo, from: number, to: number, resolution: string): Promise<TimescaleMark[]>;
  async marks(path: 'marks' | 'timescale_marks', symbol: LibrarySymbolInfo, from: number, to: number, resolution: string): Promise<Mark[] | TimescaleMark[]> {
    const response = await this.request(path, { symbol: symbol.ticker || '', from, to, resolution });
    const fields = path === 'marks'
      ? ['id', 'time', 'color', 'text', 'label', 'labelFontColor', 'minSize', 'borderWidth', 'hoveredBorderWidth', 'imageUrl', 'showLabelWhenImageLoaded']
      : ['id', 'time', 'color', 'label', 'tooltip', 'labelFontColor', 'shape', 'imageUrl', 'showLabelWhenImageLoaded'];
    let rows: Record<string, any>[];
    if (Array.isArray(response)) {
      rows = response;
    } else if (response && typeof response === 'object' && Array.isArray(response.id)) {
      const count = response.id.length;
      for (const field of fields) {
        if (Array.isArray(response[field]) && response[field].length !== count) throw new Error(`UDF ${path}: invalid ${field} array`);
      }
      rows = response.id.map((_: unknown, index: number) => Object.fromEntries(fields.map(field => [field, Array.isArray(response[field]) ? response[field][index] : response[field]])));
    } else throw new Error(`UDF ${path}: invalid response`);
    return rows.map(row => {
      if (!row || typeof row !== 'object' || Array.isArray(row) ||
          !(typeof row.id === 'string' || (typeof row.id === 'number' && Number.isFinite(row.id))) ||
          typeof row.time !== 'number' || !Number.isFinite(row.time)) throw new Error(`UDF ${path}: invalid mark`);
      return path === 'marks'
        ? { ...row, color: row.color ?? 'red', text: row.text ?? '', label: row.label ?? '', labelFontColor: row.labelFontColor ?? 'white', minSize: row.minSize ?? 14 } as Mark
        : { ...row, color: row.color ?? 'red', label: row.label ?? '', tooltip: row.tooltip ?? [] } as TimescaleMark;
    }) as Mark[] | TimescaleMark[];
  }

  async quotes(symbols: string[], signal?: AbortSignal): Promise<QuoteData[]> {
    const response = await this.request('quotes', { symbols: symbols.join(',') }, signal);
    if (response?.s !== 'ok' || !Array.isArray(response.d)) throw new Error('UDF quotes: invalid response');
    return response.d;
  }

  /** UDF /time returns the server's Unix timestamp in whole seconds. */
  async serverTime(signal?: AbortSignal): Promise<number> {
    const response: unknown = await this.request('time', {}, signal);
    const time = typeof response === 'number' || (typeof response === 'string' && response.trim() !== '')
      ? Number(response)
      : Number.NaN;
    if (!Number.isSafeInteger(time)) throw new Error('UDF time: invalid response');
    return time;
  }


  async history(symbol: Pick<LibrarySymbolInfo, 'ticker' | 'currency_code' | 'unit_id'>, resolution: string, period: UdfPeriod, signal?: AbortSignal): Promise<UdfHistory> {
    const page = { ...period };
    let result = await this.historyPage(symbol, resolution, page, signal);
    const limit = this.limitedHistory;
    if (!limit || result.meta.noData) return result;
    let previous = result.bars;
    while (previous.length === limit.maxResponseLength && page.from < page.to) {
      const boundary = (limit.expectedOrder === 'earliestFirst' ? previous[previous.length - 1] : previous[0]).time / 1000;
      if (limit.expectedOrder === 'earliestFirst') {
        if (boundary >= page.to) break;
        // The first countBack page can start before the requested `from`.
        // Subsequent pages must advance strictly from the previous boundary.
        if (boundary <= page.from && (page.countBack === undefined || previous !== result.bars || boundary === page.from)) break;
        page.from = boundary;
      } else {
        if (boundary >= page.to) break;
        // countBack takes precedence over from, so a server can legitimately
        // return its first page entirely before the requested range.
        if (boundary <= page.from) {
          if (page.countBack === undefined || !Number.isSafeInteger(boundary - 1)) break;
          page.from = boundary - 1;
        }
        page.to = boundary;
      }
      if (page.countBack !== undefined) {
        const remaining = period.countBack! - result.bars.length;
        if (remaining <= 0) break;
        // Some servers include the boundary bar in the next page.
        page.countBack = remaining + 1;
      }
      let next: UdfHistory;
      try { next = await this.historyPage(symbol, resolution, page, signal); }
      catch (error) {
        if (signal?.aborted) throw error;
        // TradingView's UDF HistoryProvider keeps the valid initial page when
        // a truncated follow-up fails; callers can render the available range
        // and retry the missing portion on a later request.
        break;
      }
      if (next.meta.noData) {
        result = { bars: result.bars, meta: { noData: false, nextTime: next.meta.nextTime } };
        break;
      }
      previous = next.bars;
      const seen = new Set(result.bars.map((bar) => bar.time));
      const fresh = previous.filter((bar) => !seen.has(bar.time));
      if (!fresh.length) {
        if (previous.length < limit.maxResponseLength) break;
        throw new Error('UDF history: pagination made no progress');
      }
      result.bars = limit.expectedOrder === 'earliestFirst' ? [...result.bars, ...fresh] : [...fresh, ...result.bars];
    }
    return result;
  }

  private async historyPage(symbol: Pick<LibrarySymbolInfo, 'ticker' | 'currency_code' | 'unit_id'>, resolution: string, period: UdfPeriod, signal?: AbortSignal): Promise<UdfHistory> {
    const r = await this.request('history', { symbol: symbol.ticker ?? '', resolution, from: period.from, to: period.to,
      countback: period.countBack, currencyCode: symbol.currency_code, unitId: symbol.unit_id }, signal);
    if (r?.s === 'no_data') return { bars: [], meta: { noData: true, nextTime: udfNextTimeToMilliseconds(r.nextTime) } };
    if (r?.s !== 'ok' || !Array.isArray(r.t) || !Array.isArray(r.c)) throw new Error('UDF history: invalid response');
    const count = r.t.length;
    const hasOhl = r.o !== undefined || r.h !== undefined || r.l !== undefined;
    for (const key of ['c', ...(hasOhl ? ['o', 'h', 'l'] : []), ...(r.v !== undefined ? ['v'] : [])]) {
      if (!Array.isArray(r[key]) || r[key].length !== count) throw new Error(`UDF history: invalid ${key} array`);
    }
    const number = (value: unknown): number => {
      if ((typeof value !== 'number' && typeof value !== 'string') || (typeof value === 'string' && !value.trim())) throw new Error('UDF history: invalid number');
      const n = Number(value); if (!Number.isFinite(n)) throw new Error('UDF history: invalid number'); return n;
    };
    const bars: Bar[] = r.t.map((time: unknown, i: number) => {
      const close = number(r.c[i]);
      const seconds = number(time);
      if (!Number.isSafeInteger(seconds) || !Number.isSafeInteger(seconds * 1000)) throw new Error('UDF history: invalid time');
      const bar: Bar = { time: seconds * 1000, close, open: hasOhl ? number(r.o[i]) : close, high: hasOhl ? number(r.h[i]) : close, low: hasOhl ? number(r.l[i]) : close };
      if (r.v?.[i] != null) bar.volume = number(r.v[i]);
      return bar;
    });
    for (let index = 1; index < bars.length; index++) {
      if (bars[index].time <= bars[index - 1].time) throw new Error('UDF history: bars must be strictly ascending by time');
    }
    return { bars, meta: { noData: false } };
  }
}




/** UDF protocol timestamps are seconds; IDatafeedChartApi metadata uses milliseconds. */
function udfNextTimeToMilliseconds(value: unknown): number | null | undefined {
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || !Number.isSafeInteger(value * 1000)) return undefined;
  return value * 1000;
}

function normalizeSymbol(r: ObjectResponse, config: UdfConfiguration): LibrarySymbolInfo {
  const listed = r.listed_exchange ?? r['exchange-listed'];
    return { ...r, base_name: [`${listed}:${r.name}`], listed_exchange: listed, exchange: r.exchange ?? r['exchange-traded'],
      currency_code: r.currency_code ?? r['currency-code'], original_currency_code: r.original_currency_code ?? r['original-currency-code'],
      base_currency: r.base_currency ?? r['base-currency'] ?? r.basecurrency,
      unit_id: r.unit_id ?? r['unit-id'], original_unit_id: r.original_unit_id ?? r['original-unit-id'],
      unit_conversion_types: r.unit_conversion_types ?? r['unit-conversion-types'], has_intraday: r.has_intraday ?? r['has-intraday'] ?? false,
      visible_plots_set: r.visible_plots_set ?? r['visible-plots-set'], minmov: r.minmovement ?? r['minmovement'] ?? r.minmov ?? 0,
      minmove2: r.minmovement2 ?? r.minmove2, session: r.session ?? r['session-regular'], session_holidays: r.session_holidays ?? r['session-holidays'],
      supported_resolutions: r.supported_resolutions ?? r['supported-resolutions'] ?? config.supported_resolutions ?? [],
      has_daily: r.has_daily ?? r['has-daily'] ?? true, intraday_multipliers: r.intraday_multipliers ?? r['intraday-multipliers'] ?? ['1', '5', '15', '30', '60'],
      has_weekly_and_monthly: r.has_weekly_and_monthly ?? r['has-weekly-and-monthly'], has_empty_bars: r.has_empty_bars ?? r['has-empty-bars'],
      volume_precision: r.volume_precision ?? r['volume-precision'] ?? 0, format: r.format ?? 'price' } as unknown as LibrarySymbolInfo & { base_currency?: string };
  }



