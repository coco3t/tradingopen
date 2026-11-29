import { describe, expect, it } from 'vitest';
import { getKeyboardMarkTooltipTarget, getMarkTooltipText, MarkTooltipController, positionMarkTooltip, type MarkTooltipSurface } from '../src/chart/mark-tooltip';
import type { BarMark, TimescaleMark } from '../src/chart/mark-session';

const bounds = { x: 10, y: 20, width: 200, height: 120 };
const bar = (text: string): { channel: 'bar'; mark: Pick<BarMark, 'text'> } => ({ channel: 'bar', mark: { text } });
const axis = (tooltip: string[]): { channel: 'timescale'; mark: Pick<TimescaleMark, 'tooltip'> } => ({ channel: 'timescale', mark: { tooltip } });

function fakeSurface(width = 80, height = 30) {
  const surface: MarkTooltipSurface = {
    textContent: '', hidden: true, style: {} as CSSStyleDeclaration,
    getBoundingClientRect: () => ({ width, height }),
  };
  return surface;
}

describe('mark tooltip', () => {
  it('extracts bar text and joins time-scale tooltip lines as plain text', () => {
    expect(getMarkTooltipText(bar('first\nsecond'))).toBe('first\nsecond');
    expect(getMarkTooltipText(axis(['date', 'event']))).toBe('date\nevent');
    expect(getMarkTooltipText(axis(['date', undefined as unknown as string, 'event']))).toBe('date\nevent');
  });

  it('adds keyboard-only label or ID text for empty tooltips without changing provider text', () => {
    const rich = bar('provider text');
    expect(getKeyboardMarkTooltipTarget(rich, 'Quarterly earnings', 17, 'en')).toBe(rich);
    expect(getMarkTooltipText(getKeyboardMarkTooltipTarget(bar(''), '', 17, 'en'))).toBe('Marker ID 17');
    expect(getMarkTooltipText(getKeyboardMarkTooltipTarget(axis([]), 'Split', 'evt-2', 'zh'))).toBe('Split（编号 evt-2）');
  });

  it('flips above the anchor and clamps both edges to the supplied bounds', () => {
    expect(positionMarkTooltip({ x: 185, y: 128 }, { width: 80, height: 30 }, bounds)).toEqual({ x: 124, y: 88 });
    expect(positionMarkTooltip({ x: -100, y: -100 }, { width: 80, height: 30 }, bounds)).toEqual({ x: 16, y: 26 });
    expect(positionMarkTooltip({ x: 0, y: 0 }, { width: 1000, height: 1000 }, bounds)).toEqual({ x: 16, y: 26 });
    expect(positionMarkTooltip({ x: NaN, y: 0 }, { width: 1, height: 1 }, bounds)).toBeNull();
  });

  it('shows literal text for pointer or keyboard triggers and hides on leave, blur, and Escape', () => {
    const surface = fakeSurface();
    const controller = new MarkTooltipController(surface);

    expect(controller.showFromPointer(bar('<img src=x onerror=alert(1)>\nnext'), { x: 30, y: 40 }, bounds)).toBe(true);
    expect(surface.textContent).toBe('<img src=x onerror=alert(1)>\nnext');
    expect(surface.style.visibility).toBe('visible');
    expect(surface.hidden).toBe(false);

    expect(controller.handleKeyDown('Enter')).toBe(false);
    expect(controller.showFromKeyboard(axis(['line 1', 'line 2']), { x: 40, y: 45 }, bounds)).toBe(true);
    expect(surface.textContent).toBe('line 1\nline 2');
    expect(controller.handleKeyDown('Escape')).toBe(true);
    expect(surface.hidden).toBe(true);
    expect(surface.textContent).toBe('');

    controller.showFromPointer(bar('visible'), { x: 40, y: 45 }, bounds);
    controller.handlePointerLeave();
    expect(surface.hidden).toBe(true);
    controller.showFromKeyboard(bar('visible'), { x: 40, y: 45 }, bounds);
    controller.handleBlur();
    expect(surface.hidden).toBe(true);
  });

  it('hides and clears stale content for empty or whitespace-only text', () => {
    const surface = fakeSurface();
    const controller = new MarkTooltipController(surface);
    controller.showFromPointer(bar('text'), { x: 30, y: 40 }, bounds);
    expect(controller.showFromPointer(bar(' \n  '), { x: 30, y: 40 }, bounds)).toBe(false);
    expect(surface.hidden).toBe(true);
    expect(surface.textContent).toBe('');
    expect(controller.showFromKeyboard(axis([]), { x: 30, y: 40 }, bounds)).toBe(false);
  });
});
