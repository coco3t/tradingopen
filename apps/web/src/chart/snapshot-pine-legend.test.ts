import { afterEach, describe, expect, it, vi } from 'vitest';
import { drawPineLegendSnapshot } from './snapshot-pine-legend';

const style = { display: 'block', visibility: 'visible', opacity: '1', overflow: 'visible', overflowX: 'visible', overflowY: 'visible', backgroundColor: '#fff', borderTopWidth: '1px', borderTopColor: '#000', borderTopLeftRadius: '4px', color: '#111', fontStyle: 'normal', fontWeight: '500', fontSize: '12px', fontFamily: 'sans-serif', textOverflow: 'clip' };
function element(rect: { left: number; top: number; width: number; height: number }, extra: Record<string, unknown> = {}) {
  return { getBoundingClientRect: () => rect, parentElement: null, dataset: {}, style: { ...style }, querySelector: () => null, querySelectorAll: () => [], ...extra } as any;
}
function fixture() {
  const pane = element({ left: 80, top: 30, width: 400, height: 300 }, { dataset: { rustChartPane: 'chart-1' } });
  const legend = element({ left: 100, top: 50, width: 100, height: 40 }, { parentElement: pane });
  const row = element({ left: 100, top: 50, width: 100, height: 20 }, { parentElement: legend });
  const label = element({ left: 106, top: 52, width: 24, height: 16 }, { parentElement: row, textContent: 'long text', style: { ...style, textOverflow: 'ellipsis' } });
  row.querySelectorAll = () => [label];
  legend.querySelectorAll = () => [row];
  pane.querySelector = () => legend;
  const canvas = element({ left: 90, top: 40, width: 200, height: 150 }, { closest: () => pane });
  const ctx = { canvas: { width: 400, height: 300 }, save: vi.fn(), restore: vi.fn(), scale: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), roundRect: vi.fn(), fill: vi.fn(), stroke: vi.fn(), fillText: vi.fn(), measureText: vi.fn((s: string) => ({ width: Array.from(s).length * 6 })), moveTo: vi.fn(), lineTo: vi.fn() } as unknown as CanvasRenderingContext2D;
  vi.stubGlobal('getComputedStyle', (el: any) => el.style);
  return { pane, legend, row, label, canvas, ctx };
}
afterEach(() => vi.unstubAllGlobals());
describe('Pine legend screenshot', () => {
  it('uses the target canvas CSS origin and physical-pixel scale, clipping long text', () => {
    const { canvas, ctx } = fixture();
    drawPineLegendSnapshot(ctx, canvas, 'chart-1');
    expect(ctx.scale).toHaveBeenCalledWith(2, 2);
    expect(ctx.roundRect).toHaveBeenCalledWith(10, 10, 100, 20, 4);
    expect(ctx.fillText).toHaveBeenCalledWith('lon…', 16, 20);
    expect(ctx.rect).toHaveBeenCalledWith(16, 12, 24, 16);
    expect(ctx.save).toHaveBeenCalledTimes(2);
    expect(ctx.restore).toHaveBeenCalledTimes(2);
  });
  it('does not include another chart or a missing or hidden legend', () => {
    const { canvas, ctx, pane, legend } = fixture();
    drawPineLegendSnapshot(ctx, canvas, 'chart-2');
    expect(ctx.save).not.toHaveBeenCalled();
    legend.style.display = 'none';
    drawPineLegendSnapshot(ctx, canvas, 'chart-1');
    expect(ctx.save).not.toHaveBeenCalled();
    pane.querySelector = () => null;
    drawPineLegendSnapshot(ctx, canvas, 'chart-1');
    expect(ctx.save).not.toHaveBeenCalled();
  });
  it('represents collapsed legends without drawing absent rows', () => {
    const { legend, canvas, ctx } = fixture();
    const toggle = element({ left: 100, top: 50, width: 32, height: 20 }, { parentElement: legend, dataset: { snapshotLegendCollapse: 'collapsed' } });
    const count = element({ left: 120, top: 52, width: 8, height: 16 }, { parentElement: toggle, textContent: '3' });
    toggle.querySelectorAll = () => [count];
    legend.querySelectorAll = () => [];
    legend.querySelector = () => toggle;
    drawPineLegendSnapshot(ctx, canvas, 'chart-1');
    expect(ctx.fillText).toHaveBeenCalledWith('3', 30, 20);
    expect(ctx.lineTo).toHaveBeenCalled();
  });
  it('preserves row visibility opacity', () => {
    const { row, canvas, ctx } = fixture();
    row.style.opacity = '0.5';
    drawPineLegendSnapshot(ctx, canvas, 'chart-1');
    expect(ctx.globalAlpha).toBe(0.5);
  });
});
