import { describe, expect, it, vi } from 'vitest';
import { activateNavigableMarkByKey, MarkKeyboardNavigator, markFitsClip, type NavigableMark } from '../src/chart/mark-keyboard-navigation';

const marks: NavigableMark<string>[] = [
  { channel: 'timescale', id: 'event', time: 20, value: 'event tooltip' },
  { channel: 'bar', id: 2, time: 10, value: 'second bar' },
  { channel: 'bar', id: 1, time: 10, value: 'first bar' },
];

describe('mark keyboard navigation', () => {
  it('orders marks chronologically and moves across both mark channels', () => {
    const navigator = new MarkKeyboardNavigator<string>();
    navigator.setItems(marks);

    expect(navigator.handleKey('ArrowRight')).toEqual({ handled: true, item: marks[1] });
    expect(navigator.handleKey('ArrowDown')).toEqual({ handled: true, item: marks[2] });
    expect(navigator.handleKey('ArrowRight')).toEqual({ handled: true, item: marks[0] });
    expect(navigator.getActive()).toEqual(marks[0]);
  });

  it('supports Home and End and keeps the cursor within the available marks', () => {
    const navigator = new MarkKeyboardNavigator<string>();
    navigator.setItems(marks);

    expect(navigator.handleKey('End')).toEqual({ handled: true, item: marks[0] });
    expect(navigator.handleKey('ArrowRight')).toEqual({ handled: true, item: marks[0] });
    expect(navigator.handleKey('Home')).toEqual({ handled: true, item: marks[1] });
    expect(navigator.handleKey('ArrowLeft')).toEqual({ handled: true, item: marks[1] });
  });

  it('distinguishes the same ID in different channels and drops invalid or duplicate entries', () => {
    const navigator = new MarkKeyboardNavigator<string>();
    navigator.setItems([
      { channel: 'bar', id: 'same', time: 1, value: 'bar' },
      { channel: 'timescale', id: 'same', time: 1, value: 'axis' },
      { channel: 'bar', id: 'same', time: 2, value: 'duplicate' },
      { channel: 'bar', id: 'bad', time: Number.NaN, value: 'invalid' },
    ]);

    expect(navigator.handleKey('Home')).toEqual({
      handled: true,
      item: { channel: 'bar', id: 'same', time: 1, value: 'bar' },
    });
    expect(navigator.handleKey('ArrowRight')).toEqual({
      handled: true,
      item: { channel: 'timescale', id: 'same', time: 1, value: 'axis' },
    });
    expect(navigator.handleKey('ArrowRight')).toEqual({
      handled: true,
      item: { channel: 'timescale', id: 'same', time: 1, value: 'axis' },
    });
  });

  it('keeps distinct marks at the same time as separate keyboard stops', () => {
    const navigator = new MarkKeyboardNavigator<string>();
    const overlapping = [
      { channel: 'timescale' as const, id: 'earnings', time: 10, value: 'Earnings' },
      { channel: 'timescale' as const, id: 'split', time: 10, value: 'Split' },
    ];
    navigator.setItems(overlapping);

    expect(navigator.handleKey('Home')).toEqual({ handled: true, item: overlapping[0] });
    expect(navigator.handleKey('ArrowRight')).toEqual({ handled: true, item: overlapping[1] });
  });

  it('includes only marks fully within the painted clip', () => {
    const clip = { x: 0, y: 0, width: 100, height: 20 };
    expect(markFitsClip(8, 10, 8, clip)).toBe(true);
    expect(markFitsClip(0, 10, 8, clip)).toBe(false);
    expect(markFitsClip(100, 10, 8, clip)).toBe(false);
    expect(markFitsClip(-9, 10, 8, clip)).toBe(false);
    expect(markFitsClip(40, 40, 8, clip)).toBe(false);
    expect(markFitsClip(Number.NaN, 10, 8, clip)).toBe(false);
  });

  it('activates the original typed ID and channel with Enter or Space', () => {
    const dispatch = vi.fn(() => true);
    const item = { channel: 'timescale' as const, id: 0, time: 10, value: 'same-coordinate mark' };
    expect(activateNavigableMarkByKey('Enter', item, dispatch)).toEqual({ handled: true, dispatched: true });
    expect(activateNavigableMarkByKey(' ', item, dispatch)).toEqual({ handled: true, dispatched: true });
    expect(activateNavigableMarkByKey('Tab', item, dispatch)).toEqual({ handled: false, dispatched: false });
    expect(activateNavigableMarkByKey('Enter', null, dispatch)).toEqual({ handled: false, dispatched: false });
    expect(dispatch).toHaveBeenCalledWith('timescale', 0);
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  it('preserves a still-present active mark across refresh and clears removed marks', () => {
    const navigator = new MarkKeyboardNavigator<string>();
    navigator.setItems(marks);
    navigator.handleKey('End');
    navigator.setItems([{ ...marks[0], value: 'updated tooltip' }, marks[1]]);
    expect(navigator.getActive()?.value).toBe('updated tooltip');

    navigator.setItems([marks[1]]);
    expect(navigator.getActive()).toBeNull();
    expect(navigator.handleKey('Escape')).toEqual({ handled: false });
  });

  it('clears active navigation on Escape and ignores unrelated keys or empty lists', () => {
    const navigator = new MarkKeyboardNavigator<string>();
    expect(navigator.handleKey('ArrowRight')).toEqual({ handled: false });
    navigator.setItems(marks);
    expect(navigator.handleKey('Tab')).toEqual({ handled: false });
    navigator.handleKey('Home');
    expect(navigator.handleKey('Escape')).toEqual({ handled: true, item: null });
    expect(navigator.getActive()).toBeNull();
  });
});
