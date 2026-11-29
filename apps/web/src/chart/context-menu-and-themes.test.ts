import React from 'react';
import { describe, expect, it, vi } from 'vitest';
vi.mock('../services/api', () => ({ api: {} }));
vi.mock('../services/ws', () => ({ marketWs: {} }));
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ChartContextMenu,
  PRICE_SCALE_MODE,
  buildContextMenuItems,
  clampMenuPosition,
  getNextFocusableMenuIndex,
  nextMagnetMode,
  type ChartContextMenuItem,
} from '../components/ChartContextMenu';
import {
  CUSTOM_THEMES_STORAGE_KEY,
  PRESET_THEMES,
  createCustomThemesApi,
  createPresetCustomThemes,
  customThemesToOverrides,
  customThemesToRustChartTheme,
  isValidColor,
  parseColorToRgba,
  validateCustomThemes,
} from './custom-themes';
import {
  createDrawingSyncHub,
  isEligibleDrawingSyncTarget,
  type DrawingSyncEvent,
} from './drawing-sync';
import {
  ComparisonSeriesManager,
  isComparisonSpreadExpression,
  type ComparisonDataSource,
} from './comparison-series';
import type { Bar } from '@tradingopen/shared';
import type { ChartDrawing } from './DrawingToolbar';

function makeDrawing(id: string, price = 100): ChartDrawing {
  return {
    id,
    type: 'trendline',
    points: [
      { timeSec: 1_700_000_000, price },
      { timeSec: 1_700_003_600, price: price + 5 },
    ],
    color: '#2962FF',
    lineWidth: 2,
    lineStyle: 'solid',
  };
}

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

describe('ChartContextMenu (INTER06 + AXIS06)', () => {
  it('clamps menu position within viewport boundaries and flips on overflow', () => {
    // Normal placement within viewport
    expect(
      clampMenuPosition({ x: 100, y: 120 }, { width: 220, height: 260 }, { width: 1280, height: 720 }, 8),
    ).toEqual({ left: 100, top: 120 });

    // Overflow right & bottom -> flips left and up
    expect(
      clampMenuPosition({ x: 1200, y: 680 }, { width: 220, height: 260 }, { width: 1280, height: 720 }, 8),
    ).toEqual({ left: 980, top: 420 });

    // Tiny viewport -> clamps to margin and sets maxHeight
    const tiny = clampMenuPosition({ x: 50, y: 50 }, { width: 240, height: 400 }, { width: 300, height: 200 }, 8);
    expect(tiny.left).toBe(50);
    expect(tiny.top).toBe(8);
    expect(tiny.maxHeight).toBe(184);
  });

  it('cycles magnet mode Off -> Weak -> Strong -> Off', () => {
    expect(nextMagnetMode('off')).toBe('weak');
    expect(nextMagnetMode('weak')).toBe('strong');
    expect(nextMagnetMode('strong')).toBe('off');
  });

  it('builds pane hit-zone items with price formatting and disabled guards', () => {
    const emptyPane = buildContextMenuItems('pane', {
      contextPrice: null,
      magnetMode: 'off',
      canPasteDrawings: false,
      hasDrawings: false,
      hasIndicators: false,
    });
    expect(emptyPane.find((i) => i.id === 'copy-price')?.disabled).toBe(true);
    expect(emptyPane.find((i) => i.id === 'paste-drawings')?.disabled).toBe(true);
    expect(emptyPane.find((i) => i.id === 'remove-all-drawings')?.disabled).toBe(true);
    expect(emptyPane.find((i) => i.id === 'remove-all-indicators')?.disabled).toBe(true);
    expect(emptyPane.find((i) => i.id === 'toggle-magnet')).toMatchObject({
      kind: 'checkbox',
      checked: false,
      label: 'Magnet Mode: Off',
    });

    const activePane = buildContextMenuItems('pane', {
      contextPrice: 123.45,
      magnetMode: 'strong',
      canPasteDrawings: true,
      hasDrawings: true,
      hasIndicators: true,
    });
    expect(activePane.find((i) => i.id === 'add-alert-at-price')?.label).toBe('Add Alert at 123.45');
    expect(activePane.find((i) => i.id === 'copy-price')?.disabled).toBe(false);
    expect(activePane.find((i) => i.id === 'toggle-magnet')).toMatchObject({
      checked: true,
      label: 'Magnet Mode: Strong',
    });

    const zhPane = buildContextMenuItems('pane', {
      contextPrice: 72.18,
      magnetMode: 'off',
    }, 'zh');
    expect(zhPane.find((i) => i.id === 'reset-chart-view')?.label).toBe('重置图表视图');
    expect(zhPane.find((i) => i.id === 'add-alert-at-price')?.label).toBe('在 72.18 添加警报');
    expect(zhPane.find((i) => i.id === 'copy-price')?.label).toBe('复制价格 (72.18)');
    expect(zhPane.find((i) => i.id === 'toggle-magnet')?.label).toBe('磁铁模式：关闭');
    expect(zhPane.find((i) => i.id === 'open-settings')?.label).toBe('设置…');
  });

  it('builds price-axis hit-zone items aligned to TV PriceScaleMode', () => {
    const items = buildContextMenuItems('price-axis', {
      priceScaleMode: PRICE_SCALE_MODE.Logarithmic,
      invertedScale: true,
      autoScale: false,
      lockPriceToBarRatio: true,
    });
    expect(items.find((i) => i.id === 'price-scale-regular')?.checked).toBe(false);
    expect(items.find((i) => i.id === 'price-scale-log')?.checked).toBe(true);
    expect(items.find((i) => i.id === 'price-scale-percentage')?.checked).toBe(false);
    expect(items.find((i) => i.id === 'price-scale-indexed-100')?.checked).toBe(false);
    expect(items.find((i) => i.id === 'invert-scale')?.checked).toBe(true);
    expect(items.find((i) => i.id === 'auto-scale')?.checked).toBe(false);
    expect(items.find((i) => i.id === 'lock-price-to-bar-ratio')?.checked).toBe(true);
    expect(items.find((i) => i.id === 'reset-price-scale')?.action).toBe('reset-price-scale');
  });

  it('builds time-axis and drawing hit-zone items with lock/hide states', () => {
    const timeItems = buildContextMenuItems('time-axis', { timezone: 'America/New_York' });
    expect(timeItems.map((i) => i.action).filter(Boolean)).toEqual([
      'reset-time-scale',
      'go-to-date',
      'open-timezone-selector',
    ]);
    expect(timeItems.find((i) => i.id === 'open-timezone-selector')?.label).toBe('Timezone (America/New_York)');

    const lockedDrawing = buildContextMenuItems('drawing', { drawingLocked: true, drawingHidden: true });
    expect(lockedDrawing.find((i) => i.id === 'drawing-toggle-lock')).toMatchObject({
      label: 'Unlock',
      checked: true,
    });
    expect(lockedDrawing.find((i) => i.id === 'drawing-hide')).toMatchObject({
      label: 'Show',
      checked: true,
    });
    expect(lockedDrawing.find((i) => i.id === 'drawing-delete')?.disabled).toBe(true);
  });

  it('navigates keyboard focus across focusable items skipping separators and disabled items', () => {
    const items: ChartContextMenuItem[] = [
      { id: 'a', kind: 'action', label: 'A', action: 'reset-chart-view' },
      { id: 's1', kind: 'separator' },
      { id: 'b', kind: 'action', label: 'B', action: 'copy-price', disabled: true },
      { id: 'c', kind: 'checkbox', label: 'C', action: 'toggle-magnet', checked: true },
    ];
    expect(getNextFocusableMenuIndex(items, -1, 'first')).toBe(0);
    expect(getNextFocusableMenuIndex(items, 0, 'next')).toBe(3);
    expect(getNextFocusableMenuIndex(items, 3, 'next')).toBe(0);
    expect(getNextFocusableMenuIndex(items, 0, 'prev')).toBe(3);
    expect(getNextFocusableMenuIndex(items, -1, 'last')).toBe(3);
  });

  it('renders accessible ARIA menu markup for open menus and nothing when closed', () => {
    const closedMarkup = renderToStaticMarkup(
      React.createElement(ChartContextMenu, {
        open: false,
        zone: 'pane',
        position: { x: 10, y: 10 },
        onAction: vi.fn(),
        onClose: vi.fn(),
      }),
    );
    expect(closedMarkup).toBe('');

    const openMarkup = renderToStaticMarkup(
      React.createElement(ChartContextMenu, {
        open: true,
        zone: 'price-axis',
        position: { x: 400, y: 200 },
        state: { priceScaleMode: PRICE_SCALE_MODE.Percentage, invertedScale: true, autoScale: true },
        theme: 'dark',
        locale: 'en',
        viewport: { width: 1280, height: 720 },
        onAction: vi.fn(),
        onClose: vi.fn(),
      }),
    );
    expect(openMarkup).toContain('role="menu"');
    expect(openMarkup).toContain('aria-label="Price scale menu"');
    expect(openMarkup).toContain('role="menuitemcheckbox"');
    expect(openMarkup).toContain('aria-checked="true"');
    expect(openMarkup).toContain('role="separator"');
    expect(openMarkup).toContain('role="menuitem"');
    expect(openMarkup).toContain('Indexed to 100');
    expect(openMarkup).toContain('Lock Price to Bar Ratio');
  });
});

describe('custom-themes (SET02 — TV ICustomThemesApi)', () => {
  it('validates hex/rgb/rgba colors and rejects unsafe or out-of-range inputs', () => {
    expect(isValidColor('#fff')).toBe(true);
    expect(isValidColor('#131722')).toBe(true);
    expect(isValidColor('#13172280')).toBe(true);
    expect(isValidColor('rgb(19, 23, 34)')).toBe(true);
    expect(isValidColor('rgba(19, 23, 34, 0.5)')).toBe(true);

    expect(isValidColor('rgb(256, 0, 0)')).toBe(false);
    expect(isValidColor('rgba(10, 20, 30, 1.5)')).toBe(false);
    expect(isValidColor('rgb(10, 20, 30, 0.5)')).toBe(false);
    expect(isValidColor('rgba(10, 20, 30)')).toBe(false);
    expect(isValidColor('url(javascript:alert(1))')).toBe(false);
    expect(isValidColor('#123456; background: red')).toBe(false);

    const parsed = parseColorToRgba('#131722');
    expect(parsed).toEqual([0x13 / 255, 0x17 / 255, 0x22 / 255, 1]);
    expect(parseColorToRgba('rgba(255, 0, 128, 0.25)')).toEqual([1, 0, 128 / 255, 0.25]);
  });

  it('matches Rust ChartTheme default dark and light palettes exactly', () => {
    const darkRust = customThemesToRustChartTheme(null, 'dark', 'dark');
    expect(darkRust.background).toEqual([0x13 / 255, 0x17 / 255, 0x22 / 255, 1]);
    expect(darkRust.surface).toEqual([0x1e / 255, 0x22 / 255, 0x2d / 255, 1]);
    expect(darkRust.up_candle).toEqual([0x08 / 255, 0x99 / 255, 0x81 / 255, 1]);
    expect(darkRust.down_candle).toEqual([0xf2 / 255, 0x36 / 255, 0x45 / 255, 1]);
    expect(darkRust.font_size).toBe(12);

    const lightRust = customThemesToRustChartTheme(null, 'light', 'light');
    expect(lightRust.background).toEqual([1, 1, 1, 1]);
    expect(lightRust.grid).toEqual([0xf0 / 255, 0xf3 / 255, 0xfa / 255, 1]);
    expect(lightRust.border).toEqual([0xe0 / 255, 0xe3 / 255, 0xeb / 255, 1]);

    const hcOverrides = customThemesToOverrides(null, 'dark', 'high-contrast');
    expect(hcOverrides['paneProperties.background']).toBe(PRESET_THEMES['high-contrast'].background);
    expect(hcOverrides['mainSeriesProperties.candleStyle.upColor']).toBe('#00E676');
  });

  it('implements ICustomThemesApi apply/reset, validation, persistence, and listener notifications', async () => {
    const storage = createMemoryStorage();
    const api = createCustomThemesApi({ initialMode: 'dark', storage });
    const listener = vi.fn();
    const unsubscribe = api.subscribe(listener);

    const custom = createPresetCustomThemes('high-contrast');
    custom.dark.black = '#0A0E17';
    expect(validateCustomThemes(custom).valid).toBe(true);

    await api.applyCustomThemes(custom);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(api.getOverrides()['paneProperties.background']).toBe('#0A0E17');
    expect(storage.map.has(CUSTOM_THEMES_STORAGE_KEY)).toBe(true);

    // Reload into a fresh instance to verify persistence
    const reloaded = createCustomThemesApi({ initialMode: 'light', storage });
    expect(reloaded.getThemeMode()).toBe('dark');
    expect(reloaded.getOverrides()['paneProperties.background']).toBe('#0A0E17');

    // Invalid custom themes throw and do not overwrite state
    const bad = createPresetCustomThemes('dark');
    (bad.dark.color1 as unknown as string[])[0] = 'expression(alert(1))';
    await expect(api.applyCustomThemes(bad)).rejects.toThrow(/Invalid custom themes/);
    expect(api.getOverrides()['paneProperties.background']).toBe('#0A0E17');

    // Reset restores defaults
    await api.resetCustomThemes();
    expect(api.getCustomThemes()).toBeNull();
    expect(api.getOverrides()['paneProperties.background']).toBe('#131722');

    // Corrupted localStorage falls back cleanly
    storage.setItem(CUSTOM_THEMES_STORAGE_KEY, '{not-valid-json');
    const recovered = createCustomThemesApi({ initialMode: 'light', storage });
    expect(recovered.getThemeMode()).toBe('light');
    expect(recovered.getCustomThemes()).toBeNull();

    unsubscribe();
  });
});

describe('drawing-sync (PANE06 — cross-chart drawing synchronization)', () => {
  it('checks target eligibility across off, same-symbol, and all-charts modes', () => {
    expect(isEligibleDrawingSyncTarget('off', 'c1', 'AAPL', 'c2', 'AAPL')).toBe(false);
    expect(isEligibleDrawingSyncTarget('same-symbol', 'c1', 'aapl', 'c2', 'AAPL')).toBe(true);
    expect(isEligibleDrawingSyncTarget('same-symbol', 'c1', 'AAPL', 'c2', 'MSFT')).toBe(false);
    expect(isEligibleDrawingSyncTarget('same-symbol', 'c1', 'AAPL', 'c1', 'AAPL')).toBe(false);
    expect(isEligibleDrawingSyncTarget('all-charts', 'c1', 'AAPL', 'c2', 'MSFT')).toBe(true);
    expect(isEligibleDrawingSyncTarget('all-charts', 'c1', 'AAPL', 'c1', 'AAPL')).toBe(false);
  });

  it('replicates edits, deletes, and undos to matching charts without event loops', () => {
    const hub = createDrawingSyncHub('same-symbol');
    const eventsA: DrawingSyncEvent[] = [];
    const eventsB: DrawingSyncEvent[] = [];
    const eventsC: DrawingSyncEvent[] = [];

    const unsubA = hub.registerChart('chart-a', 'BTCUSD', (e) => {
      eventsA.push(e);
    });
    // Chart B tries to re-publish synchronously inside its onSync callback -> must be suppressed!
    const unsubB = hub.registerChart('chart-b', 'btcusd', (e) => {
      eventsB.push(e);
      const loopAttempt = hub.publish('chart-b', 'btcusd', 'upsert', e.drawings);
      expect(loopAttempt).toBeNull();
    });
    const unsubC = hub.registerChart('chart-c', 'ETHUSD', (e) => {
      eventsC.push(e);
    });

    const d1 = makeDrawing('d-1', 50_000);
    const ev1 = hub.publish('chart-a', 'BTCUSD', 'upsert', [d1], ['d-1']);
    expect(ev1?.revision).toBe(1);
    expect(hub.getRevision()).toBe(1);
    expect(eventsA).toHaveLength(0);
    expect(eventsB).toHaveLength(1);
    expect(eventsB[0].revision).toBe(1);
    expect(eventsB[0].drawings[0].id).toBe('d-1');
    expect(eventsC).toHaveLength(0);

    // Deep-clone isolation: mutating source drawing must not mutate peer's received drawing
    d1.points[0].price = 99_999;
    expect(eventsB[0].drawings[0].points[0].price).toBe(50_000);

    // Delete propagates
    const ev2 = hub.publish('chart-a', 'BTCUSD', 'delete', [], ['d-1']);
    expect(ev2?.revision).toBe(2);
    expect(eventsB).toHaveLength(2);
    expect(eventsB[1].kind).toBe('delete');
    expect(eventsB[1].drawings).toEqual([]);

    // Undo restores drawing on peer
    const ev3 = hub.publish('chart-a', 'BTCUSD', 'undo', [makeDrawing('d-1', 50_000)], ['d-1']);
    expect(ev3?.revision).toBe(3);
    expect(eventsB).toHaveLength(3);
    expect(eventsB[2].kind).toBe('undo');
    expect(eventsB[2].drawings).toHaveLength(1);

    // Switch mode to all-charts -> chart C now receives updates
    hub.setMode('all-charts');
    hub.publish('chart-a', 'BTCUSD', 'upsert', [makeDrawing('d-2', 51_000)], ['d-2']);
    expect(eventsC).toHaveLength(1);
    expect(eventsC[0].revision).toBe(4);
    expect(eventsC[0].drawings[0].id).toBe('d-2');

    // Switch mode to off -> no events emitted
    hub.setMode('off');
    expect(hub.publish('chart-a', 'BTCUSD', 'delete', [])).toBeNull();
    expect(eventsB).toHaveLength(4);
    expect(eventsC).toHaveLength(1);

    // Snapshot lookup by symbol works
    const snap = hub.getLatestSnapshotForSymbol('btcusd');
    expect(snap?.revision).toBe(4);
    expect(snap?.drawings[0].id).toBe('d-2');

    unsubA();
    unsubB();
    unsubC();
  });
});

describe('comparison-series spread integration (Wave 2A)', () => {
  const bar = (time: number, close: number): Bar => ({
    time,
    open: close,
    high: close,
    low: close,
    close,
    volume: 1,
  });
  const range = { resolution: '1' as const, from: 0, to: 1_000_000, countBack: 10 };

  it('distinguishes spread expressions from hyphenated single-symbol tickers', () => {
    expect(isComparisonSpreadExpression('BTC-USDT')).toBe(false);
    expect(isComparisonSpreadExpression('ETH-USD-SWAP')).toBe(false);
    expect(isComparisonSpreadExpression('BRK-B')).toBe(false);
    expect(isComparisonSpreadExpression('BTCUSDT')).toBe(false);

    expect(isComparisonSpreadExpression('BTCUSDT/ETHUSDT')).toBe(true);
    expect(isComparisonSpreadExpression('BTCUSDT-ETHUSDT*20')).toBe(true);
    expect(isComparisonSpreadExpression('BTCUSDT-ETHUSDT')).toBe(true);
    expect(isComparisonSpreadExpression('BTCUSDT + ETHUSDT')).toBe(true);
    expect(isComparisonSpreadExpression('BTCUSDT/')).toBe(true);
  });

  it('fetches multi-leg history, evaluates spread without silent zero-fill, and surfaces invalid expressions', async () => {
    const requestedSymbols: string[] = [];
    const source: ComparisonDataSource = {
      history: async (market) => {
        requestedSymbols.push(`${market.exchange}:${market.symbol}`);
        if (market.symbol === 'BTCUSDT') {
          return { bars: [bar(60_000, 60_000), bar(120_000, 62_000), bar(180_000, 64_000)], source: 'exchange' };
        }
        if (market.symbol === 'ETHUSDT') {
          // Missing timestamp 120_000 -> must be skipped, never zero-filled!
          return { bars: [bar(60_000, 3_000), bar(180_000, 3_200)], source: 'exchange' };
        }
        return { bars: [], source: 'exchange' };
      },
      subscribe: () => () => {},
    };

    const manager = new ComparisonSeriesManager(() => {}, source);
    manager.add({ exchange: 'BINANCE', symbol: 'BTCUSDT/ETHUSDT' }, range);
    await new Promise((r) => setTimeout(r, 0));

    expect(requestedSymbols).toEqual(['BINANCE:BTCUSDT', 'BINANCE:ETHUSDT']);
    const [spreadSeries] = manager.getSeries();
    expect(spreadSeries.status).toBe('ready');
    expect(spreadSeries.bars.map((b) => [b.time, b.close])).toEqual([
      [60_000, 20],
      [180_000, 20],
    ]);

    // Invalid expression surfaces a clear error without fetching legs
    manager.add({ exchange: 'BINANCE', symbol: 'BTCUSDT/*ETHUSDT' }, range);
    const invalidSeries = manager.getSeries().find((s) => s.market.symbol === 'BTCUSDT/*ETHUSDT');
    expect(invalidSeries?.status).toBe('error');
    expect(invalidSeries?.error).toBeTruthy();
    expect(invalidSeries?.bars).toEqual([]);

    manager.dispose();
  });
});
