/**
 * TradingView v29.4.0 Widget Event Bus & ChartActionId Registry
 * Reference: charting_library.d.ts SubscribeEventsMap (L26492–26681) & ChartActionId (L28735)
 */

export type WidgetEntityId = string;

export type EditObjectDialogObjectType = 'mainSeries' | 'drawing' | 'study' | 'other';

export interface EditObjectDialogEventParams {
  objectType: EditObjectDialogObjectType;
  scriptTitle: string;
}

export interface MouseEventParams {
  clientX: number;
  clientY: number;
  pageX: number;
  pageY: number;
  screenX: number;
  screenY: number;
}

export interface StudyOrDrawingAddedToChartEventParams {
  value: string;
}

export interface UndoRedoState {
  readonly enableUndo: boolean;
  readonly undoText: string | undefined;
  readonly enableRedo: boolean;
  readonly redoText: string | undefined;
  readonly originalUndoText: string | undefined;
  readonly originalRedoText: string | undefined;
}

export interface WidgetBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface PlusClickParams extends MouseEventParams {
  symbol: string | null;
  price: number;
}

export type WidgetLayoutType = string;

export type SeriesEventType = 'price_scale_changed';

export type StudyEventType = 'create' | 'remove' | 'price_scale_changed' | 'paste_study';

export type DrawingEventType =
  | 'click'
  | 'move'
  | 'remove'
  | 'hide'
  | 'show'
  | 'create'
  | 'properties_changed'
  | 'points_changed';

export interface WidgetRangeOptions {
  val: { type: 'period-back'; value: string } | { type: 'time-range'; from: number; to: number };
  res: string;
}

export interface DragStartParams {
  preventDefault: () => void;
  hoveredSourceId: WidgetEntityId | null;
  exportData?: () => unknown;
}

export type EmptyCallback = () => void;

/**
 * All 40 official IChartingLibraryWidget SubscribeEventsMap events (TV v29.4.0).
 */
export interface WidgetSubscribeEventsMap {
  toggle_sidebar: (isHidden: boolean) => void;
  indicators_dialog: EmptyCallback;
  toggle_header: (isHidden: boolean) => void;
  edit_object_dialog: (params: EditObjectDialogEventParams) => void;
  chart_load_requested: (savedData: object) => void;
  chart_loaded: EmptyCallback;
  mouse_down: (params: MouseEventParams) => void;
  mouse_up: (params: MouseEventParams) => void;
  drawing: (params: StudyOrDrawingAddedToChartEventParams) => void;
  study: (params: StudyOrDrawingAddedToChartEventParams) => void;
  undo: EmptyCallback;
  redo: EmptyCallback;
  undo_redo_state_changed: (state: UndoRedoState) => void;
  reset_scales: EmptyCallback;
  compare_add: EmptyCallback;
  add_compare: EmptyCallback;
  load_study_template: EmptyCallback;
  onTick: (tick: WidgetBar) => void;
  onAutoSaveNeeded: EmptyCallback;
  onScreenshotReady: (url: string) => void;
  onMarkClick: (markId: string | number) => void;
  onPlusClick: (params: PlusClickParams) => void;
  onTimescaleMarkClick: (markId: string | number) => void;
  onSelectedLineToolChanged: EmptyCallback;
  layout_about_to_be_changed: (newLayoutType: WidgetLayoutType) => void;
  layout_changed: EmptyCallback;
  activeChartChanged: (chartIndex: number) => void;
  series_event: (seriesEventType: SeriesEventType) => void;
  study_event: (entityId: WidgetEntityId, studyEventType: StudyEventType) => void;
  drawing_event: (sourceId: WidgetEntityId, drawingEventType: DrawingEventType) => void;
  study_properties_changed: (id: WidgetEntityId) => void;
  series_properties_changed: (id: WidgetEntityId) => void;
  panes_height_changed: EmptyCallback;
  panes_order_changed: EmptyCallback;
  widgetbar_visibility_changed: (isVisible: boolean) => void;
  study_dialog_save_defaults: (id: WidgetEntityId) => void;
  timeframe_interval: (range: WidgetRangeOptions) => void;
  dragStart: (params: DragStartParams) => void;
  dragEnd: EmptyCallback;
  chart_theme_changed: (themeName: string, isStandardTheme: boolean, onlyActiveChart: boolean) => void;
}

export type WidgetEventName = keyof WidgetSubscribeEventsMap;

export const WIDGET_EVENT_NAMES: readonly WidgetEventName[] = [
  'toggle_sidebar',
  'indicators_dialog',
  'toggle_header',
  'edit_object_dialog',
  'chart_load_requested',
  'chart_loaded',
  'mouse_down',
  'mouse_up',
  'drawing',
  'study',
  'undo',
  'redo',
  'undo_redo_state_changed',
  'reset_scales',
  'compare_add',
  'add_compare',
  'load_study_template',
  'onTick',
  'onAutoSaveNeeded',
  'onScreenshotReady',
  'onMarkClick',
  'onPlusClick',
  'onTimescaleMarkClick',
  'onSelectedLineToolChanged',
  'layout_about_to_be_changed',
  'layout_changed',
  'activeChartChanged',
  'series_event',
  'study_event',
  'drawing_event',
  'study_properties_changed',
  'series_properties_changed',
  'panes_height_changed',
  'panes_order_changed',
  'widgetbar_visibility_changed',
  'study_dialog_save_defaults',
  'timeframe_interval',
  'dragStart',
  'dragEnd',
  'chart_theme_changed',
] as const;

export interface WidgetEventBusOptions {
  onListenerError?: (event: WidgetEventName, error: unknown) => void;
}

/**
 * Type-safe TradingView Widget event bus with per-listener exception isolation
 * and deterministic disposal.
 */
export class WidgetEventBus {
  private readonly listeners = new Map<WidgetEventName, Set<(...args: any[]) => void>>();
  private readonly onListenerError: (event: WidgetEventName, error: unknown) => void;
  private disposed = false;

  constructor(options: WidgetEventBusOptions = {}) {
    this.onListenerError =
      options.onListenerError ??
      ((event, error) => {
        console.error(`[WidgetEventBus] Listener for "${event}" failed`, error);
      });
  }

  subscribe<K extends WidgetEventName>(event: K, callback: WidgetSubscribeEventsMap[K]): void {
    if (this.disposed) return;
    let bucket = this.listeners.get(event);
    if (!bucket) {
      bucket = new Set();
      this.listeners.set(event, bucket);
    }
    bucket.add(callback as (...args: any[]) => void);
  }

  unsubscribe<K extends WidgetEventName>(event: K, callback: WidgetSubscribeEventsMap[K]): void {
    const bucket = this.listeners.get(event);
    if (!bucket) return;
    bucket.delete(callback as (...args: any[]) => void);
    if (bucket.size === 0) {
      this.listeners.delete(event);
    }
  }

  emit<K extends WidgetEventName>(
    event: K,
    ...args: Parameters<WidgetSubscribeEventsMap[K]>
  ): void {
    if (this.disposed) return;
    const bucket = this.listeners.get(event);
    if (!bucket || bucket.size === 0) return;

    for (const listener of [...bucket]) {
      if (this.disposed) break;
      if (!bucket.has(listener)) continue;
      try {
        listener(...args);
      } catch (error) {
        this.onListenerError(event, error);
      }
    }
  }

  listenerCount(event?: WidgetEventName): number {
    if (event !== undefined) {
      return this.listeners.get(event)?.size ?? 0;
    }
    let total = 0;
    for (const bucket of this.listeners.values()) {
      total += bucket.size;
    }
    return total;
  }

  hasListeners(event?: WidgetEventName): boolean {
    return this.listenerCount(event) > 0;
  }

  isDisposed(): boolean {
    return this.disposed;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.listeners.clear();
  }
}

export function createWidgetEventBus(options?: WidgetEventBusOptions): WidgetEventBus {
  return new WidgetEventBus(options);
}

// ============================================================================
// ChartActionId Checkable-State & Dispatcher Registry (26 official TV actions)
// ============================================================================

export type ChartActionId =
  | 'chartProperties'
  | 'compareOrAdd'
  | 'scalesProperties'
  | 'paneObjectTree'
  | 'insertIndicator'
  | 'symbolSearch'
  | 'changeInterval'
  | 'timeScaleReset'
  | 'chartReset'
  | 'seriesHide'
  | 'studyHide'
  | 'lineToggleLock'
  | 'lineHide'
  | 'scaleSeriesOnly'
  | 'drawingToolbarAction'
  | 'stayInDrawingModeAction'
  | 'hideAllMarks'
  | 'showCountdown'
  | 'showSeriesLastValue'
  | 'showSymbolLabelsAction'
  | 'showStudyLastValue'
  | 'showStudyPlotNamesAction'
  | 'undo'
  | 'redo'
  | 'paneRemoveAllStudiesDrawingTools'
  | 'showSymbolInfoDialog';

export const CHART_ACTION_IDS: readonly ChartActionId[] = [
  'chartProperties',
  'compareOrAdd',
  'scalesProperties',
  'paneObjectTree',
  'insertIndicator',
  'symbolSearch',
  'changeInterval',
  'timeScaleReset',
  'chartReset',
  'seriesHide',
  'studyHide',
  'lineToggleLock',
  'lineHide',
  'scaleSeriesOnly',
  'drawingToolbarAction',
  'stayInDrawingModeAction',
  'hideAllMarks',
  'showCountdown',
  'showSeriesLastValue',
  'showSymbolLabelsAction',
  'showStudyLastValue',
  'showStudyPlotNamesAction',
  'undo',
  'redo',
  'paneRemoveAllStudiesDrawingTools',
  'showSymbolInfoDialog',
] as const;

export interface ChartActionDefinition {
  readonly id: ChartActionId;
  readonly checkable: boolean;
  readonly defaultChecked: boolean;
  readonly label: string;
}

export const CHART_ACTION_DEFINITIONS: Readonly<Record<ChartActionId, ChartActionDefinition>> = {
  chartProperties: { id: 'chartProperties', checkable: false, defaultChecked: false, label: 'Chart Properties' },
  compareOrAdd: { id: 'compareOrAdd', checkable: false, defaultChecked: false, label: 'Compare or Add Symbol' },
  scalesProperties: { id: 'scalesProperties', checkable: false, defaultChecked: false, label: 'Scales Properties' },
  paneObjectTree: { id: 'paneObjectTree', checkable: false, defaultChecked: false, label: 'Object Tree' },
  insertIndicator: { id: 'insertIndicator', checkable: false, defaultChecked: false, label: 'Insert Indicator' },
  symbolSearch: { id: 'symbolSearch', checkable: false, defaultChecked: false, label: 'Symbol Search' },
  changeInterval: { id: 'changeInterval', checkable: false, defaultChecked: false, label: 'Change Interval' },
  timeScaleReset: { id: 'timeScaleReset', checkable: false, defaultChecked: false, label: 'Reset Time Scale' },
  chartReset: { id: 'chartReset', checkable: false, defaultChecked: false, label: 'Reset Chart View' },
  seriesHide: { id: 'seriesHide', checkable: true, defaultChecked: false, label: 'Hide Series' },
  studyHide: { id: 'studyHide', checkable: true, defaultChecked: false, label: 'Hide Studies' },
  lineToggleLock: { id: 'lineToggleLock', checkable: true, defaultChecked: false, label: 'Lock All Drawing Tools' },
  lineHide: { id: 'lineHide', checkable: true, defaultChecked: false, label: 'Hide All Drawings' },
  scaleSeriesOnly: { id: 'scaleSeriesOnly', checkable: true, defaultChecked: false, label: 'Scale Price Chart Only' },
  drawingToolbarAction: { id: 'drawingToolbarAction', checkable: true, defaultChecked: true, label: 'Drawing Toolbar' },
  stayInDrawingModeAction: { id: 'stayInDrawingModeAction', checkable: true, defaultChecked: false, label: 'Stay in Drawing Mode' },
  hideAllMarks: { id: 'hideAllMarks', checkable: true, defaultChecked: false, label: 'Hide Marks on Bars' },
  showCountdown: { id: 'showCountdown', checkable: true, defaultChecked: false, label: 'Countdown to Bar Close' },
  showSeriesLastValue: { id: 'showSeriesLastValue', checkable: true, defaultChecked: true, label: 'Symbol Last Price Label' },
  showSymbolLabelsAction: { id: 'showSymbolLabelsAction', checkable: true, defaultChecked: true, label: 'Symbol Name Label' },
  showStudyLastValue: { id: 'showStudyLastValue', checkable: true, defaultChecked: true, label: 'Indicator Last Value Label' },
  showStudyPlotNamesAction: { id: 'showStudyPlotNamesAction', checkable: true, defaultChecked: false, label: 'Indicator Name Label' },
  undo: { id: 'undo', checkable: false, defaultChecked: false, label: 'Undo' },
  redo: { id: 'redo', checkable: false, defaultChecked: false, label: 'Redo' },
  paneRemoveAllStudiesDrawingTools: {
    id: 'paneRemoveAllStudiesDrawingTools',
    checkable: false,
    defaultChecked: false,
    label: 'Remove All Studies & Drawing Tools',
  },
  showSymbolInfoDialog: { id: 'showSymbolInfoDialog', checkable: false, defaultChecked: false, label: 'Symbol Info' },
};

export interface ChartActionState {
  readonly id: ChartActionId;
  readonly label: string;
  readonly checkable: boolean;
  readonly checked: boolean;
  readonly enabled: boolean;
  readonly hasHandler: boolean;
}

export interface ChartActionExecutionResult {
  readonly executed: boolean;
  readonly actionId: ChartActionId;
  readonly checked?: boolean;
  readonly reason?: 'disposed' | 'disabled' | 'unhandled';
}

export type ChartActionHandler = (info: {
  actionId: ChartActionId;
  checked: boolean;
  context?: unknown;
}) => boolean | void;

export class ChartActionRegistry {
  private readonly handlers = new Map<ChartActionId, ChartActionHandler>();
  private readonly checkedState = new Map<ChartActionId, boolean>();
  private readonly enabledState = new Map<ChartActionId, boolean>();
  private disposed = false;

  constructor(initialChecked?: Partial<Record<ChartActionId, boolean>>) {
    for (const id of CHART_ACTION_IDS) {
      const def = CHART_ACTION_DEFINITIONS[id];
      this.checkedState.set(id, def.checkable ? (initialChecked?.[id] ?? def.defaultChecked) : false);
      this.enabledState.set(id, true);
    }
  }

  registerHandler(actionId: ChartActionId, handler: ChartActionHandler): () => void {
    if (this.disposed) return () => {};
    this.handlers.set(actionId, handler);
    return () => {
      if (this.handlers.get(actionId) === handler) {
        this.handlers.delete(actionId);
      }
    };
  }

  unregisterHandler(actionId: ChartActionId): void {
    this.handlers.delete(actionId);
  }

  isCheckable(actionId: ChartActionId): boolean {
    return CHART_ACTION_DEFINITIONS[actionId].checkable;
  }

  isChecked(actionId: ChartActionId): boolean {
    return this.checkedState.get(actionId) ?? false;
  }

  setChecked(actionId: ChartActionId, checked: boolean): boolean {
    if (this.disposed || !this.isCheckable(actionId)) return false;
    this.checkedState.set(actionId, checked);
    return true;
  }

  isEnabled(actionId: ChartActionId): boolean {
    return this.enabledState.get(actionId) ?? false;
  }

  setEnabled(actionId: ChartActionId, enabled: boolean): void {
    if (this.disposed) return;
    this.enabledState.set(actionId, enabled);
  }

  getActionState(actionId: ChartActionId): ChartActionState {
    const def = CHART_ACTION_DEFINITIONS[actionId];
    return {
      id: def.id,
      label: def.label,
      checkable: def.checkable,
      checked: this.isChecked(actionId),
      enabled: this.isEnabled(actionId),
      hasHandler: this.handlers.has(actionId),
    };
  }

  listActions(): ChartActionState[] {
    return CHART_ACTION_IDS.map((id) => this.getActionState(id));
  }

  executeActionById(actionId: ChartActionId, context?: unknown): ChartActionExecutionResult {
    if (this.disposed) {
      return { executed: false, actionId, reason: 'disposed' };
    }
    if (!this.isEnabled(actionId)) {
      return { executed: false, actionId, reason: 'disabled' };
    }

    const def = CHART_ACTION_DEFINITIONS[actionId];
    const handler = this.handlers.get(actionId);
    if (!handler && !def.checkable) {
      return { executed: false, actionId, reason: 'unhandled' };
    }

    let nextChecked = this.isChecked(actionId);
    if (def.checkable) {
      nextChecked = !nextChecked;
      this.checkedState.set(actionId, nextChecked);
    }

    if (handler) {
      const result = handler({ actionId, checked: nextChecked, context });
      if (def.checkable && typeof result === 'boolean') {
        nextChecked = result;
        this.checkedState.set(actionId, nextChecked);
      }
    }

    return def.checkable
      ? { executed: true, actionId, checked: nextChecked }
      : { executed: true, actionId };
  }

  isDisposed(): boolean {
    return this.disposed;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.handlers.clear();
  }
}

export function createChartActionRegistry(
  initialChecked?: Partial<Record<ChartActionId, boolean>>,
): ChartActionRegistry {
  return new ChartActionRegistry(initialChecked);
}
