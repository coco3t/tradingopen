import { describe, expect, it, vi } from 'vitest';
const { fetchMock } = vi.hoisted(() => ({ fetchMock: vi.fn() }));
vi.mock('undici', async (importOriginal) => ({ ...(await importOriginal<typeof import('undici')>()), fetch: fetchMock }));
import { BinanceMarketProvider } from '../src/market/binance-provider';
import { OkxMarketProvider } from '../src/market/okx-provider';

describe('OKX history errors', () => {
  it.each([false, true])('rejects exchange errors for historical=%s', async (historical) => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ code: '51001', msg: 'instrument does not exist', data: [] }) });
    const provider = Object.create(OkxMarketProvider.prototype) as OkxMarketProvider;
    await expect(provider.getBars('UNKNOWN', '1', 1, 2, 1, historical)).rejects.toThrow('instrument does not exist');
  });
  it('returns a valid empty result', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ code: '0', data: [] }) });
    const provider = Object.create(OkxMarketProvider.prototype) as OkxMarketProvider;
    await expect(provider.getBars('BTC-USDT', '1', 1, 2, 1)).resolves.toEqual([]);
  });
  it('does not replace failed exchange symbol requests with canned symbols', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 503 });
    const binance = Object.create(BinanceMarketProvider.prototype) as BinanceMarketProvider;
    await expect(binance.getSymbols()).rejects.toThrow('503');
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ code: '50000', msg: 'unavailable', data: [] }) });
    const okx = Object.create(OkxMarketProvider.prototype) as OkxMarketProvider;
    await expect(okx.getSymbols()).rejects.toThrow('unavailable');
  });

});
