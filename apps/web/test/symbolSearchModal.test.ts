import { describe, expect, it, vi } from 'vitest';

const { getSymbols } = vi.hoisted(() => ({ getSymbols: vi.fn() }));
vi.mock('../src/services/api', () => ({ api: { getSymbols } }));
vi.mock('../src/stores/chartStore', () => ({ useChartStore: vi.fn() }));
vi.mock('../src/stores/watchlistStore', () => ({ useWatchlistStore: vi.fn() }));
import { loadSymbolCatalog } from '../src/components/SymbolSearchModal';

describe('symbol search modal catalog', () => {
  it('keeps successful exchange results and identifies failed exchanges', async () => {
    getSymbols.mockReset();
    getSymbols.mockImplementation((exchange: string) => exchange === 'OKX'
      ? Promise.reject(new Error('offline'))
      : Promise.resolve([{ name: 'BTCUSDT' }]));
    const result = await loadSymbolCatalog(new AbortController().signal);
    expect(result).toEqual({ lists: [[{ name: 'BTCUSDT' }], []], failed: ['OKX'] });
  });

  it('discards late catalog results after the dialog closes', async () => {
    getSymbols.mockReset();
    let finish!: (value: any[]) => void;
    const shared = new Promise<any[]>((resolve) => { finish = resolve; });
    getSymbols.mockReturnValue(shared);
    const controller = new AbortController();
    const pending = loadSymbolCatalog(controller.signal);
    expect(getSymbols).toHaveBeenNthCalledWith(1, 'BINANCE', undefined, controller.signal);
    expect(getSymbols).toHaveBeenNthCalledWith(2, 'OKX', undefined, controller.signal);
    controller.abort();
    finish([{ name: 'BTCUSDT' }]);
    expect(await pending).toBeNull();
  });
});
