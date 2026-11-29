import { describe, expect, it, vi } from 'vitest';
import { executeChartAction, registerChartActions } from '../src/chart/chart-action-bus';
import {
  createTimeAxisActionHandlers,
  DEFAULT_TIME_AXIS_BAR_SPACING,
  DEFAULT_TIME_AXIS_RIGHT_OFFSET,
  TIME_AXIS_ZOOM_FACTOR,
  TIME_AXIS_ACTION_IDS,
} from '../src/chart/time-axis-actions';

describe('time axis actions', () => {
  it('returns to the latest bars with the conventional offset and keeps the current spacing', () => {
    const setBarSpacing = vi.fn();
    const setRightOffset = vi.fn();
    const saveViewport = vi.fn();
    const scheduleRender = vi.fn();
    const stop = registerChartActions('axis-latest', createTimeAxisActionHandlers(
      () => ({ set_bar_spacing: setBarSpacing, set_right_offset: setRightOffset }),
      saveViewport,
      scheduleRender,
    ));

    try {
      executeChartAction('axis-latest', TIME_AXIS_ACTION_IDS.goToLatest);
      expect(setRightOffset).toHaveBeenCalledOnce();
      expect(setRightOffset).toHaveBeenCalledWith(DEFAULT_TIME_AXIS_RIGHT_OFFSET);
      expect(setBarSpacing).not.toHaveBeenCalled();
      expect(saveViewport).toHaveBeenCalledOnce();
      expect(scheduleRender).toHaveBeenCalledOnce();
    } finally {
      stop();
    }
  });

  it('resets bar spacing and right offset without calling the full chart reset', () => {
    const calls: string[] = [];
    const saveViewport = vi.fn(() => calls.push('save'));
    const scheduleRender = vi.fn(() => calls.push('render'));
    const setBarSpacing = vi.fn((spacing: number) => { calls.push(`spacing:${spacing}`); return true; });
    const setRightOffset = vi.fn((offset: number) => { calls.push(`offset:${offset}`); return true; });
    const stop = registerChartActions('axis-reset', createTimeAxisActionHandlers(
      () => ({ set_bar_spacing: setBarSpacing, set_right_offset: setRightOffset }),
      saveViewport,
      scheduleRender,
    ));

    try {
      executeChartAction('axis-reset', TIME_AXIS_ACTION_IDS.reset);
      expect(calls).toEqual([
        `spacing:${DEFAULT_TIME_AXIS_BAR_SPACING}`,
        `offset:${DEFAULT_TIME_AXIS_RIGHT_OFFSET}`,
        'save',
        'render',
      ]);
      expect(setBarSpacing).toHaveBeenCalledOnce();
      expect(setBarSpacing).toHaveBeenCalledWith(DEFAULT_TIME_AXIS_BAR_SPACING);
      expect(setRightOffset).toHaveBeenCalledOnce();
      expect(setRightOffset).toHaveBeenCalledWith(DEFAULT_TIME_AXIS_RIGHT_OFFSET);
    } finally {
      stop();
    }
  });

  it('zooms the live time axis in and out by one consistent step and persists each change', () => {
    const setBarSpacing = vi.fn(() => true);
    const saveViewport = vi.fn();
    const scheduleRender = vi.fn();
    const chart = {
      get_bar_spacing: vi.fn(() => 10),
      set_bar_spacing: setBarSpacing,
      set_right_offset: vi.fn(() => true),
    };
    const stop = registerChartActions('axis-zoom', createTimeAxisActionHandlers(
      () => chart,
      saveViewport,
      scheduleRender,
    ));

    try {
      executeChartAction('axis-zoom', TIME_AXIS_ACTION_IDS.zoomIn);
      executeChartAction('axis-zoom', TIME_AXIS_ACTION_IDS.zoomOut);
      expect(setBarSpacing).toHaveBeenNthCalledWith(1, 10 * TIME_AXIS_ZOOM_FACTOR);
      expect(setBarSpacing).toHaveBeenNthCalledWith(2, 10 / TIME_AXIS_ZOOM_FACTOR);
      expect(saveViewport).toHaveBeenCalledTimes(2);
      expect(scheduleRender).toHaveBeenCalledTimes(2);
    } finally {
      stop();
    }
  });

  it('resolves the live chart when invoked and fails cleanly while unavailable', () => {
    const first = { get_bar_spacing: vi.fn(() => 6), set_bar_spacing: vi.fn(() => true), set_right_offset: vi.fn(() => true) };
    const current = { get_bar_spacing: vi.fn(() => 6), set_bar_spacing: vi.fn(() => true), set_right_offset: vi.fn(() => true) };
    let chart = first;
    const handlers = createTimeAxisActionHandlers(() => chart, vi.fn(), vi.fn());
    chart = current;
    handlers[TIME_AXIS_ACTION_IDS.goToLatest]();
    expect(first.set_right_offset).not.toHaveBeenCalled();
    expect(current.set_right_offset).toHaveBeenCalledOnce();
    expect(current.set_right_offset).toHaveBeenCalledWith(DEFAULT_TIME_AXIS_RIGHT_OFFSET);

    const unavailable = createTimeAxisActionHandlers(() => null, vi.fn(), vi.fn());
    expect(() => unavailable[TIME_AXIS_ACTION_IDS.reset]()).toThrow('Chart is not ready');
  });
});
