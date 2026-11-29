import { afterEach, describe, expect, it, vi } from 'vitest';
import { drawMainSeriesStatusSnapshot } from './snapshot-main-series';

const baseStyle = {
  display: 'block', visibility: 'visible', opacity: '1', overflow: 'visible', overflowX: 'visible', overflowY: 'visible',
  color: '#111', fontStyle: 'normal', fontWeight: '400', fontSize: '11px', fontFamily: 'sans-serif', textOverflow: 'clip',
};

function element(rect: { left: number; top: number; width: number; height: number }, extra: Record<string, unknown> = {}) {
  return {
    getBoundingClientRect: () => rect,
    parentElement: null,
    dataset: {},
    style: { ...baseStyle },
    querySelector: () => null,
    querySelectorAll: () => [],
    ...extra,
  } as any;
}

function fixture() {
  const pane = element({ left: 80, top: 30, width: 400, height: 300 }, { dataset: { rustChartPane: 'pane-a' } });
  const status = element({ left: 100, top: 45, width: 180, height: 20 }, { parentElement: pane, dataset: { snapshotMainSeries: '' } });
  status.style.opacity = '0.5';
  const line = element({ left: 100, top: 45, width: 180, height: 20 }, { parentElement: status });
  const symbol = element({ left: 104, top: 47, width: 34, height: 16 }, { parentElement: line, textContent: 'BTCUSDT' });
  symbol.style.color = '#202124';
  symbol.style.fontWeight = '600';
  const values = element({ left: 142, top: 47, width: 90, height: 16 }, { parentElement: line, textContent: 'O 10 H 12 L 9 C 11' });
  values.style.color = '#16a34a';
  values.style.opacity = '0.5';
  status.querySelectorAll = (selector: string) => selector === 'span' ? [symbol, values] : [];
  pane.querySelector = (selector: string) => selector === '[data-snapshot-main-series]' ? status : null;
  const canvas = element({ left: 90, top: 40, width: 200, height: 150 }, { closest: () => pane });
  const colors: string[] = [];
  const fonts: string[] = [];
  const ctx = {
    canvas: { width: 400, height: 300 },
    save: vi.fn(), restore: vi.fn(), scale: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(),
    fillText: vi.fn(), fillRect: vi.fn(), measureText: vi.fn((value: string) => ({ width: Array.from(value).length * 6 })),
  } as any;
  Object.defineProperty(ctx, 'fillStyle', { set(value: string) { colors.push(value); } });
  Object.defineProperty(ctx, 'font', { set(value: string) { fonts.push(value); } });
  vi.stubGlobal('getComputedStyle', (el: any) => el.style);
  return { pane, status, line, symbol, values, canvas, ctx, colors, fonts };
}

afterEach(() => vi.unstubAllGlobals());

describe('main-series screenshot snapshot', () => {
  it('draws status segments at their DOM positions with CSS font, color, opacity and canvas scale', () => {
    const { canvas, ctx, colors, fonts } = fixture();

    drawMainSeriesStatusSnapshot(ctx, canvas, 'pane-a');

    expect(ctx.scale).toHaveBeenCalledWith(2, 2);
    expect(ctx.fillText.mock.calls).toEqual([
      ['BTCUSDT', 14, 15],
      ['O 10 H 12 L 9 C 11', 52, 15],
    ]);
    expect(colors).toEqual(['#202124', '#16a34a']);
    expect(fonts).toEqual(['normal 600 11px sans-serif', 'normal 400 11px sans-serif']);
    expect(ctx.globalAlpha).toBe(0.25);
    expect(ctx.rect).toHaveBeenCalledWith(10, 5, 180, 20);
    expect(ctx.rect).toHaveBeenCalledWith(14, 7, 34, 16);
    expect(ctx.rect).toHaveBeenCalledWith(52, 7, 90, 16);
  });

  it('keeps status snapshots scoped to their pane and skips hidden or absent status rows', () => {
    const { canvas, ctx, pane, status } = fixture();

    drawMainSeriesStatusSnapshot(ctx, canvas, 'pane-b');
    expect(ctx.save).not.toHaveBeenCalled();
    status.style.display = 'none';
    drawMainSeriesStatusSnapshot(ctx, canvas, 'pane-a');
    expect(ctx.save).not.toHaveBeenCalled();
    pane.querySelector = () => null;
    drawMainSeriesStatusSnapshot(ctx, canvas, 'pane-a');
    expect(ctx.save).not.toHaveBeenCalled();
  });

  it('clips text to the status row and respects ellipsis widths', () => {
    const { canvas, ctx, status, symbol } = fixture();
    symbol.getBoundingClientRect = () => ({ left: 104, top: 47, width: 18, height: 16 });
    symbol.textContent = 'BTCUSDT';
    symbol.style.textOverflow = 'ellipsis';
    status.style.overflow = 'hidden';

    drawMainSeriesStatusSnapshot(ctx, canvas, 'pane-a');

    expect(ctx.fillText).toHaveBeenCalledWith('BT…', 14, 15);
    expect(ctx.rect).toHaveBeenCalledWith(10, 5, 180, 20);
  });

  it('paints the status background behind text inside the pane', () => {
    const { canvas, ctx, status, colors } = fixture();
    status.style.backgroundColor = 'rgba(16, 20, 24, 0.9)';
    drawMainSeriesStatusSnapshot(ctx, canvas, 'pane-a');
    expect(ctx.fillRect).toHaveBeenCalledWith(10, 5, 180, 20);
    expect(colors[0]).toBe('rgba(16, 20, 24, 0.9)');
    expect(ctx.fillRect.mock.invocationCallOrder[0]).toBeLessThan(ctx.fillText.mock.invocationCallOrder[0]);
  });
});
