import { describe, expect, it, vi } from 'vitest';
import { executeChartAction, registerChartActions } from '../src/chart/chart-action-bus';

describe('chart action bus', () => {
  it('dispatches to the requested chart and reports unsupported actions', () => {
    const first = vi.fn();
    const second = vi.fn();
    const stopFirst = registerChartActions('first', { undo: first });
    const stopSecond = registerChartActions('second', { undo: second });
    try {
      executeChartAction('second', 'undo');
      expect(second).toHaveBeenCalledOnce();
      expect(first).not.toHaveBeenCalled();
      expect(() => executeChartAction('first', 'redo')).toThrow('Unknown chart action');
      expect(() => executeChartAction('first', 'toString')).toThrow('Unknown chart action');
      expect(() => executeChartAction('missing', 'undo')).toThrow('unavailable');
    } finally { stopFirst(); stopSecond(); }
  });

  it('never sends commands to an old instance or lets old cleanup remove a replacement', () => {
    const old = vi.fn();
    const current = vi.fn();
    const stopOld = registerChartActions('chart', { undo: old });
    const stopCurrent = registerChartActions('chart', { undo: current });
    stopOld();
    executeChartAction('chart', 'undo');
    expect(old).not.toHaveBeenCalled();
    expect(current).toHaveBeenCalledOnce();
    stopCurrent();
    expect(() => executeChartAction('chart', 'undo')).toThrow('unavailable');
  });

  it('copies handlers and propagates action failures', () => {
    const failure = new Error('cannot reset');
    const handlers = { chartReset: () => { throw failure; } };
    const stop = registerChartActions('chart', handlers);
    handlers.chartReset = () => {};
    try { expect(() => executeChartAction('chart', 'chartReset')).toThrow(failure); }
    finally { stop(); }
    expect(() => registerChartActions('', {})).toThrow('chart ID');
  });
});
