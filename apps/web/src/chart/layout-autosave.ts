/**
 * Layout Auto-Save Debouncer (SAVE10)
 * Reference: charting_library.d.ts ChartingLibraryWidgetOptions.auto_save_delay (L4568)
 *            and SubscribeEventsMap.onAutoSaveNeeded (L26570)
 */

import type { WidgetEventBus } from './widget-event-bus';

/** Default TradingView auto_save_delay is 5 seconds. */
export const DEFAULT_AUTO_SAVE_DELAY_SECONDS = 5;

export interface LayoutAutoSaveOptions {
  /** Debounce delay in seconds (defaults to 5, matching TradingView's auto_save_delay). */
  autoSaveDelaySeconds?: number;
  /** Persist callback receiving the monotonic revision number and an AbortSignal. */
  save: (revision: number, signal: AbortSignal) => Promise<void> | void;
  /** Optional widget event bus on which `onAutoSaveNeeded` will be emitted. */
  eventBus?: Pick<WidgetEventBus, 'emit'>;
  /** Optional direct callback invoked whenever `onAutoSaveNeeded` fires. */
  onAutoSaveNeeded?: () => void;
  /** Invoked when a save completes and advances `savedRevision`. */
  onSaveSuccess?: (revision: number) => void;
  /** Invoked when a non-stale save rejects or throws. */
  onSaveError?: (error: unknown, revision: number) => void;
  /** Invoked when an older in-flight save finishes after a newer revision already saved. */
  onStaleSaveDropped?: (staleRevision: number, latestSavedRevision: number) => void;
}

export interface LayoutAutoSaveState {
  readonly currentRevision: number;
  readonly savedRevision: number;
  readonly inFlightRevision: number | null;
  readonly hasPendingTimer: boolean;
  readonly isDirty: boolean;
  readonly disposed: boolean;
}

export class LayoutAutoSaveController {
  private delayMs: number;
  private readonly saveFn: (revision: number, signal: AbortSignal) => Promise<void> | void;
  private readonly eventBus?: Pick<WidgetEventBus, 'emit'>;
  private readonly onAutoSaveNeeded?: () => void;
  private readonly onSaveSuccess?: (revision: number) => void;
  private readonly onSaveError?: (error: unknown, revision: number) => void;
  private readonly onStaleSaveDropped?: (staleRevision: number, latestSavedRevision: number) => void;

  private currentRevision = 0;
  private savedRevision = 0;
  private inFlightRevision: number | null = null;
  private activeAbortController: AbortController | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(options: LayoutAutoSaveOptions) {
    const delaySeconds = options.autoSaveDelaySeconds ?? DEFAULT_AUTO_SAVE_DELAY_SECONDS;
    this.delayMs = Math.max(0, delaySeconds) * 1000;
    this.saveFn = options.save;
    this.eventBus = options.eventBus;
    this.onAutoSaveNeeded = options.onAutoSaveNeeded;
    this.onSaveSuccess = options.onSaveSuccess;
    this.onSaveError = options.onSaveError;
    this.onStaleSaveDropped = options.onStaleSaveDropped;
  }

  /**
   * Marks the layout dirty, advancing the monotonic revision and resetting the
   * debounce timer so rapid edits (e.g. dragging a drawing) coalesce into one save.
   */
  markDirty(): number {
    if (this.disposed) return this.currentRevision;
    this.currentRevision += 1;
    this.scheduleTimer();
    return this.currentRevision;
  }

  /**
   * Updates the debounce delay in seconds (clamped to >= 0).
   */
  setDelaySeconds(seconds: number): void {
    this.delayMs = Math.max(0, seconds) * 1000;
  }

  /**
   * Immediately flushes any pending dirty revision, cancelling the debounce timer.
   * Resolves to `true` if this call saved and advanced `savedRevision`, `false` otherwise.
   */
  async flushNow(): Promise<boolean> {
    if (this.disposed) return false;
    this.clearTimer();
    if (this.currentRevision <= this.savedRevision) {
      return false;
    }
    return this.executeSave(this.currentRevision);
  }

  getState(): LayoutAutoSaveState {
    return {
      currentRevision: this.currentRevision,
      savedRevision: this.savedRevision,
      inFlightRevision: this.inFlightRevision,
      hasPendingTimer: this.timer !== null,
      isDirty: this.currentRevision > this.savedRevision,
      disposed: this.disposed,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearTimer();
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }
    this.inFlightRevision = null;
  }

  private scheduleTimer(): void {
    this.clearTimer();
    if (this.disposed) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.disposed || this.currentRevision <= this.savedRevision) return;
      void this.executeSave(this.currentRevision);
    }, this.delayMs);
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private async executeSave(targetRevision: number): Promise<boolean> {
    if (this.disposed || targetRevision <= this.savedRevision) {
      return false;
    }

    const abortController = new AbortController();
    this.activeAbortController = abortController;
    this.inFlightRevision = targetRevision;

    this.eventBus?.emit('onAutoSaveNeeded');
    this.onAutoSaveNeeded?.();

    try {
      await this.saveFn(targetRevision, abortController.signal);

      if (this.disposed) {
        return false;
      }

      if (targetRevision <= this.savedRevision) {
        this.onStaleSaveDropped?.(targetRevision, this.savedRevision);
        return false;
      }

      this.savedRevision = targetRevision;
      this.onSaveSuccess?.(targetRevision);
      return true;
    } catch (error) {
      if (!this.disposed && targetRevision > this.savedRevision) {
        this.onSaveError?.(error, targetRevision);
      }
      return false;
    } finally {
      if (this.inFlightRevision === targetRevision) {
        this.inFlightRevision = null;
      }
      if (this.activeAbortController === abortController) {
        this.activeAbortController = null;
      }
      if (!this.disposed && this.currentRevision > this.savedRevision && this.timer === null) {
        this.scheduleTimer();
      }
    }
  }
}

export function createLayoutAutoSaveController(
  options: LayoutAutoSaveOptions,
): LayoutAutoSaveController {
  return new LayoutAutoSaveController(options);
}
