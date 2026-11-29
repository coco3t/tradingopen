import { describe, expect, it, vi } from 'vitest';
const { fetchMock } = vi.hoisted(() => ({ fetchMock: vi.fn() }));
vi.mock('undici', async (original) => ({ ...(await original<typeof import('undici')>()), fetch: fetchMock }));
import { parsePriceIncrement } from '../src/market/price-increment';
import { BinanceMarketProvider } from '../src/market/binance-provider';
import { OkxMarketProvider } from '../src/market/okx-provider';

describe('exchange price increments', () => {
  it.each([
    ['0.25', 25, 100], ['000.2500', 25, 100], ['.0050', 5, 1000],
    ['1e-8', 1, 100000000], ['2.5E+1', 25, 1], ['00050.00', 50, 1],
    ['9007199254740991', 9007199254740991, 1], ['0.000000000000001', 1, 1000000000000000],
  ])('parses %s exactly', (input, minmov, pricescale) => {
    expect(parsePriceIncrement(input)).toEqual({ minmov, pricescale });
  });
  it.each([undefined, '', '0', '-0.1', 'NaN', 'Infinity', '1x', '1e9999', '1e-16', '9007199254740992', 0.25])('rejects unsupported increment %s', (input) => {
    expect(parsePriceIncrement(input)).toBeNull();
  });
  it('applies the exact increment and skips missing or invalid values for both providers', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ symbols: [
      { status: 'TRADING', symbol: 'GOOD', baseAsset: 'A', quoteAsset: 'B', filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.25' }] },
      { status: 'TRADING', symbol: 'BAD', filters: [] },
      { status: 'TRADING', symbol: 'ZERO', filters: [{ filterType: 'PRICE_FILTER', tickSize: '0' }] },
    ] }) });
    const binance = Object.create(BinanceMarketProvider.prototype) as BinanceMarketProvider;
    const b = await binance.getSymbols();
    expect(b.map(({ ticker, minmov, pricescale }) => ({ ticker, minmov, pricescale }))).toEqual([{ ticker: 'GOOD', minmov: 25, pricescale: 100 }]);
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ code: '0', data: [
      { state: 'live', instId: 'A-B', baseCcy: 'A', quoteCcy: 'B', tickSz: '2.5e-1' },
      { state: 'live', instId: 'BAD', tickSz: '' },
    ] }) });
    const okx = Object.create(OkxMarketProvider.prototype) as OkxMarketProvider;
    const o = await okx.getSymbols();
    expect(o.map(({ ticker, minmov, pricescale }) => ({ ticker, minmov, pricescale }))).toEqual([{ ticker: 'A-B', minmov: 25, pricescale: 100 }]);
  });
});
