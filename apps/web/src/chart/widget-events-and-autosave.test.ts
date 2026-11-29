import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  WIDGET_EVENT_NAMES,
  CHART_ACTION_IDS,
  CHART_ACTION_DEFINITIONS,
  createWidgetEventBus,
  createChartActionRegistry,
} from './widget-event-bus';
import {
  DEFAULT_AUTO_SAVE_DELAY_SECONDS,
  createLayoutAutoSaveController,
} from './layout-autosave';

describe('WidgetEventBus', () => {
  it('lists all 40 official TradingView IChartingLibraryWidget events', () => {
    expect(WIDGET_EVENT_NAMES).toHaveLength(40);
    expect(new Set(WIDGET_EVENT_NAMES).size).toBe(40);
  });

  it('subscribes, emits typed payloads, and unsubscribes cleanly', () => {
    const bus = createWidgetEventBus();
    const sidebarFn = vi.fn();
    const themeFn = vi.fn();
    const drawingEventFn = vi.fn();

    bus.subscribe('toggle_sidebar', sidebarFn);
    bus.subscribe('chart_theme_changed', themeFn);
    bus.subscribe('drawing_event', drawingEventFn);

    bus.emit('toggle_sidebar', true);
    bus.emit('chart_theme_changed', 'dark', true, false);
    bus.emit('drawing_event', 'shape-1', 'move');

    expect(sidebarFn).toHaveBeenCalledTimes(1);
    expect(sidebarFn).toHaveBeenCalledWith(true);
    expect(themeFn).toHaveBeenCalledWith('dark', true, false);
    expect(drawingEventFn).toHaveBeenCalledWith('shape-1', 'move');

    bus.unsubscribe('toggle_sidebar', sidebarFn);
    bus.emit('toggle_sidebar', false);
    expect(sidebarFn).toHaveBeenCalledTimes(1);
    expect(bus.listenerCount('toggle_sidebar')).toBe(0);
    expect(bus.listenerCount()).toBe(2);
  });

  it('deduplicates identical listener registrations for the same event', () => {
    const bus = createWidgetEventBus();
    const fn = vi.fn();

    bus.subscribe('chart_loaded', fn);
    bus.subscribe('chart_loaded', fn);
    bus.emit('chart_loaded');

    expect(fn).toHaveBeenCalledTimes(1);
    expect(bus.listenerCount('chart_loaded')).toBe(1);
  });

  it('isolates exceptions per listener so subsequent listeners still run', () => {
    const onListenerError = vi.fn();
    const bus = createWidgetEventBus({ onListenerError });
    const badListener = vi.fn(() => {
      throw new Error('boom');
    });
    const goodListener = vi.fn();

    bus.subscribe('undo', badListener);
    bus.subscribe('undo', goodListener);
    bus.emit('undo');

    expect(badListener).toHaveBeenCalledTimes(1);
    expect(goodListener).toHaveBeenCalledTimes(1);
    expect(onListenerError).toHaveBeenCalledTimes(1);
    expect(onListenerError.mock.calls[0][0]).toBe('undo');
  });

  it('handles unsubscribe during emit without skipping or calling removed listeners', () => {
    const bus = createWidgetEventBus();
    const second = vi.fn();
    const first = vi.fn(() => {
      bus.unsubscribe('reset_scales', second);
    });

    bus.subscribe('reset_scales', first);
    bus.subscribe('reset_scales', second);
    bus.emit('reset_scales');

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
  });

  it('clears all listeners on dispose() and ignores subsequent subscribe/emit', () => {
    const bus = createWidgetEventBus();
    const fn = vi.fn();
    bus.subscribe('onAutoSaveNeeded', fn);
    expect(bus.hasListeners('onAutoSaveNeeded')).toBe(true);

    bus.dispose();
    expect(bus.isDisposed()).toBe(true);
    expect(bus.hasListeners()).toBe(false);

    bus.subscribe('onAutoSaveNeeded', fn);
    bus.emit('onAutoSaveNeeded');
    expect(fn).not.toHaveBeenCalled();
  });
});

describe('ChartActionRegistry', () => {
  it('covers all 26 official ChartActionId entries', () => {
    expect(CHART_ACTION_IDS).toHaveLength(26);
    expect(new Set(CHART_ACTION_IDS).size).toBe(26);
    expect(Object.keys(CHART_ACTION_DEFINITIONS)).toHaveLength(26);

    const registry = createChartActionRegistry();
    expect(registry.listActions()).toHaveLength(26);
  });

  it('toggles checkable actions and invokes registered handlers', () => {
    const registry = createChartActionRegistry();
    const handler = vi.fn();

    expect(registry.isCheckable('stayInDrawingModeAction')).toBe(true);
    expect(registry.isChecked('stayInDrawingModeAction')).toBe(false);

    const unregister = registry.registerHandler('stayInDrawingModeAction', handler);
    const r1 = registry.executeActionById('stayInDrawingModeAction', { source: 'toolbar' });
    expect(r1).toEqual({ executed: true, actionId: 'stayInDrawingModeAction', checked: true });
    expect(handler).toHaveBeenCalledWith({
      actionId: 'stayInDrawingModeAction',
      checked: true,
      context: { source: 'toolbar' },
    });

    const r2 = registry.executeActionById('stayInDrawingModeAction');
    expect(r2).toEqual({ executed: true, actionId: 'stayInDrawingModeAction', checked: false });

    unregister();
    expect(registry.getActionState('stayInDrawingModeAction').hasHandler).toBe(false);
  });

  it('returns unhandled for non-checkable actions without a handler and executes when registered', () => {
    const registry = createChartActionRegistry();

    expect(registry.executeActionById('chartProperties')).toEqual({
      executed: false,
      actionId: 'chartProperties',
      reason: 'unhandled',
    });

    const openProps = vi.fn();
    registry.registerHandler('chartProperties', openProps);
    expect(registry.executeActionById('chartProperties')).toEqual({
      executed: true,
      actionId: 'chartProperties',
    });
    expect(openProps).toHaveBeenCalledTimes(1);
  });

  it('respects disabled state and dispose()', () => {
    const registry = createChartActionRegistry();
    const fn = vi.fn();
    registry.registerHandler('undo', fn);

    registry.setEnabled('undo', false);
    expect(registry.executeActionById('undo')).toEqual({
      executed: false,
      actionId: 'undo',
      reason: 'disabled',
    });
    expect(fn).not.toHaveBeenCalled();

    registry.setEnabled('undo', true);
    registry.dispose();
    expect(registry.isDisposed()).toBe(true);
    expect(registry.executeActionById('undo')).toEqual({
      executed: false,
      actionId: 'undo',
      reason: 'disposed',
    });
  });
});

describe('LayoutAutoSaveController (SAVE10)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('defaults to 5s auto_save_delay, coalesces rapid edits, and emits onAutoSaveNeeded', async () => {
    expect(DEFAULT_AUTO_SAVE_DELAY_SECONDS).toBe(5);
    const bus = createWidgetEventBus();
    const autoSaveEvent = vi.fn();
    bus.subscribe('onAutoSaveNeeded', autoSaveEvent);

    const savedRevisions: number[] = [];
    const controller = createLayoutAutoSaveController({
      eventBus: bus,
      save: async (rev) => {
        savedRevisions.push(rev);
      },
    });

    // Simulate rapid drag/drawing edits over 3 seconds
    controller.markDirty();
    await vi.advanceTimersByTimeAsync(1000);
    controller.markDirty();
    await vi.advanceTimersByTimeAsync(1000);
    controller.markDirty();
    await vi.advanceTimersByTimeAsync(4999);

    expect(savedRevisions).toEqual([]);
    expect(autoSaveEvent).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(savedRevisions).toEqual([3]);
    expect(autoSaveEvent).toHaveBeenCalledTimes(1);
    expect(controller.getState().savedRevision).toBe(3);
    expect(controller.getState().isDirty).toBe(false);
  });

  it('drops stale async completions when a newer revision already saved', async () => {
    const resolvers = new Map<number, () => void>();
    const onSaveSuccess = vi.fn();
    const onStaleSaveDropped = vi.fn();

    const controller = createLayoutAutoSaveController({
      autoSaveDelaySeconds: 1,
      save: (rev) =>
        new Promise<void>((resolve) => {
          resolvers.set(rev, resolve);
        }),
      onSaveSuccess,
      onStaleSaveDropped,
    });

    // Start rev 1 via flushNow (remains in-flight)
    controller.markDirty();
    const p1 = controller.flushNow();

    // New edit rev 2 arrives and flushes immediately, completing BEFORE rev 1
    controller.markDirty();
    const p2 = controller.flushNow();

    resolvers.get(2)!();
    expect(await p2).toBe(true);
    expect(controller.getState().savedRevision).toBe(2);

    // Now stale rev 1 finally resolves — must be dropped
    resolvers.get(1)!();
    expect(await p1).toBe(false);
    expect(controller.getState().savedRevision).toBe(2);
    expect(onSaveSuccess).toHaveBeenCalledTimes(1);
    expect(onSaveSuccess).toHaveBeenCalledWith(2);
    expect(onStaleSaveDropped).toHaveBeenCalledWith(1, 2);
  });

  it('schedules a follow-up save if a new edit arrives while a save is in-flight', async () => {
    let resolveFirst!: () => void;
    const saved: number[] = [];

    const controller = createLayoutAutoSaveController({
      autoSaveDelaySeconds: 2,
      save: async (rev) => {
        if (rev === 1) {
          await new Promise<void>((r) => {
            resolveFirst = r;
          });
        }
        saved.push(rev);
      },
    });

    controller.markDirty(); // rev 1
    await vi.advanceTimersByTimeAsync(2000);
    expect(controller.getState().inFlightRevision).toBe(1);

    // Edit arrives while rev 1 is still saving
    controller.markDirty(); // rev 2
    resolveFirst();
    await Promise.resolve();
    await Promise.resolve();

    expect(saved).toEqual([1]);
    expect(controller.getState().isDirty).toBe(true);

    await vi.advanceTimersByTimeAsync(2000);
    expect(saved).toEqual([1, 2]);
    expect(controller.getState().isDirty).toBe(false);
  });

  it('supports flushNow() and cancels pending timer', async () => {
    const save = vi.fn();
    const controller = createLayoutAutoSaveController({
      autoSaveDelaySeconds: 5,
      save,
    });

    controller.markDirty();
    expect(controller.getState().hasPendingTimer).toBe(true);

    const flushed = await controller.flushNow();
    expect(flushed).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    expect(controller.getState().hasPendingTimer).toBe(false);

    // Advancing timer should not trigger a duplicate save
    await vi.advanceTimersByTimeAsync(10000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('cancels pending timers, aborts in-flight saves, and ignores late completions on dispose()', async () => {
    let capturedSignal: AbortSignal | undefined;
    let resolveInFlight!: () => void;
    const onSaveSuccess = vi.fn();

    const controller = createLayoutAutoSaveController({
      autoSaveDelaySeconds: 5,
      save: (_rev, signal) => {
        capturedSignal = signal;
        return new Promise<void>((r) => {
          resolveInFlight = r;
        });
      },
      onSaveSuccess,
    });

    controller.markDirty();
    const p = controller.flushNow();
    expect(capturedSignal?.aborted).toBe(false);

    controller.dispose();
    expect(capturedSignal?.aborted).toBe(true);
    expect(controller.getState().disposed).toBe(true);

    resolveInFlight();
    expect(await p).toBe(false);
    expect(onSaveSuccess).not.toHaveBeenCalled();

    // Post-dispose markDirty/flushNow are no-ops
    controller.markDirty();
    expect(await controller.flushNow()).toBe(false);
  });

  it('reports save errors via onSaveError without throwing', async () => {
    const onSaveError = vi.fn();
    const controller = createLayoutAutoSaveController({
      autoSaveDelaySeconds: 1,
      save: async () => {
        throw new Error('network down');
      },
      onSaveError,
    });

    controller.markDirty();
    const ok = await controller.flushNow();
    expect(ok).toBe(false);
    expect(onSaveError).toHaveBeenCalledTimes(1);
    expect((onSaveError.mock.calls[0][0] as Error).message).toBe('network down');
    expect(onSaveError.mock.calls[0][1]).toBe(1);
  });
});
