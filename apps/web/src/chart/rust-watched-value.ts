/**
 * TradingView v29.4.0 compatible reactive & API primitives for RustChartAdapter:
 * - IWatchedValue<T> / IWatchedValueReadonly<T> (charting_library.d.ts:14417-14446)
 * - ISelectionApi (charting_library.d.ts:13740-13785)
 * - IShapesGroupControllerApi (charting_library.d.ts:13847-13987)
 * - IWatermarkApi (charting_library.d.ts:14450-14465)
 * - IOrderLineAdapter & IPositionLineAdapter (charting_library.d.ts:12878-13622)
 */

import type { EntityId } from 'charting_library';
import { createChartSubscription } from './rust-chart-events';
import type { RustChartOverlayLine } from './rust-chart-adapter';

export interface WatchedValueSubscribeOptions {
  once?: boolean;
  callWithLast?: boolean;
  highestPriority?: boolean;
}

export interface RustWatchedValueReadonly<T> {
  value(): T;
  subscribe(callback: (value: T) => void, options?: WatchedValueSubscribeOptions): void;
  unsubscribe(callback?: ((value: T) => void) | null): void;
  when(callback: (value: T) => void): void;
}

export interface RustWatchedValue<T> extends RustWatchedValueReadonly<T> {
  setValue(value: T, forceUpdate?: boolean): void;
  readonly(): RustWatchedValueReadonly<T>;
  clear(): void;
}

export function createWatchedValue<T>(
  initialValue: T,
  onChange?: (next: T, prev: T) => void,
): RustWatchedValue<T> {
  let current = initialValue;
  const listeners: Array<{ cb: (value: T) => void; once: boolean }> = [];

  const api: RustWatchedValue<T> = {
    value: () => current,
    setValue(next: T, forceUpdate = false) {
      const prev = current;
      if (!forceUpdate && Object.is(prev, next)) return;
      current = next;
      onChange?.(next, prev);
      for (const entry of [...listeners]) {
        if (!listeners.includes(entry)) continue;
        if (entry.once) {
          const idx = listeners.indexOf(entry);
          if (idx >= 0) listeners.splice(idx, 1);
        }
        try {
          entry.cb(current);
        } catch (err) {
          console.error('WatchedValue listener failed', err);
        }
      }
    },
    subscribe(callback: (value: T) => void, options?: WatchedValueSubscribeOptions) {
      if (typeof callback !== 'function') return;
      if (options?.callWithLast) {
        try {
          callback(current);
        } catch (err) {
          console.error('WatchedValue immediate listener failed', err);
        }
        if (options.once) return;
      }
      if (!listeners.some(l => l.cb === callback)) {
        const entry = { cb: callback, once: Boolean(options?.once) };
        if (options?.highestPriority) listeners.unshift(entry);
        else listeners.push(entry);
      }
    },
    unsubscribe(callback?: ((value: T) => void) | null) {
      if (!callback) {
        listeners.length = 0;
        return;
      }
      const idx = listeners.findIndex(l => l.cb === callback);
      if (idx >= 0) listeners.splice(idx, 1);
    },
    when(callback: (value: T) => void) {
      if (current) {
        try { callback(current); } catch (err) { console.error('WatchedValue when listener failed', err); }
        return;
      }
      const wrapper = (val: T) => {
        if (val) {
          api.unsubscribe(wrapper);
          callback(val);
        }
      };
      api.subscribe(wrapper);
    },
    readonly(): RustWatchedValueReadonly<T> {
      return {
        value: api.value,
        subscribe: api.subscribe,
        unsubscribe: api.unsubscribe,
        when: api.when,
      };
    },
    clear() {
      listeners.length = 0;
    },
  };
  return api;
}

export function createSelectionApi(canSelect: (entity: EntityId) => boolean) {
  const selected = new Set<EntityId>();
  const changed = createChartSubscription();

  const normalize = (entities: EntityId[] | EntityId): EntityId[] =>
    Array.isArray(entities) ? entities : [entities];

  return {
    add(entities: EntityId[] | EntityId) {
      let dirty = false;
      for (const id of normalize(entities)) {
        if (canSelect(id) && !selected.has(id)) {
          selected.add(id);
          dirty = true;
        }
      }
      if (dirty) changed.emit();
    },
    set(entities: EntityId[] | EntityId) {
      const next = normalize(entities).filter(canSelect);
      const same = next.length === selected.size && next.every(id => selected.has(id));
      if (same) return;
      selected.clear();
      for (const id of next) selected.add(id);
      changed.emit();
    },
    remove(entities: EntityId[]) {
      let dirty = false;
      for (const id of entities) {
        if (selected.delete(id)) dirty = true;
      }
      if (dirty) changed.emit();
    },
    contains: (entity: EntityId) => selected.has(entity),
    allSources: () => Array.from(selected),
    isEmpty: () => selected.size === 0,
    clear() {
      if (selected.size === 0) return;
      selected.clear();
      changed.emit();
    },
    onChanged: () => changed,
    canBeAddedToSelection: (entity: EntityId) => canSelect(entity),
    dispose() {
      selected.clear();
      changed.clear();
    },
  };
}

export interface ShapesGroupRecord {
  id: string;
  name: string;
  shapes: EntityId[];
  visible: boolean;
  locked: boolean;
}

export function createShapesGroupController(deps: {
  getSelection: () => EntityId[];
  hasShape: (id: EntityId) => boolean;
  availableZOrder: (sources: EntityId[]) => {
    bringForwardEnabled: boolean;
    bringToFrontEnabled: boolean;
    sendBackwardEnabled: boolean;
    sendToBackEnabled: boolean;
  };
  bringToFront: (sources: EntityId[]) => void;
  sendToBack: (sources: EntityId[]) => void;
  bringForward: (sources: EntityId[]) => void;
  sendBackward: (sources: EntityId[]) => void;
  onInvalidate: () => void;
}) {
  let seq = 0;
  const groups = new Map<string, ShapesGroupRecord>();

  const requireGroup = (groupId: string) => {
    const rec = groups.get(groupId);
    if (!rec) throw new Error(`Shapes group not found: ${groupId}`);
    return rec;
  };

  return {
    createGroupFromSelection(): string {
      const ids = deps.getSelection();
      if (ids.length === 0 || ids.some(id => !deps.hasShape(id))) {
        throw new Error('Selection must contain at least one drawing shape');
      }
      const id = `group_${++seq}`;
      groups.set(id, { id, name: `Group ${seq}`, shapes: [...ids], visible: true, locked: false });
      deps.onInvalidate();
      return id;
    },
    removeGroup(groupId: string) {
      groups.delete(groupId);
      deps.onInvalidate();
    },
    groups: (): readonly string[] => Array.from(groups.keys()),
    shapesInGroup: (groupId: string): readonly EntityId[] => [...requireGroup(groupId).shapes],
    excludeShapeFromGroup(groupId: string, shapeId: EntityId) {
      const rec = requireGroup(groupId);
      rec.shapes = rec.shapes.filter(id => id !== shapeId);
      if (rec.shapes.length === 0) groups.delete(groupId);
      deps.onInvalidate();
    },
    addShapeToGroup(groupId: string, shapeId: EntityId) {
      const rec = requireGroup(groupId);
      if (!deps.hasShape(shapeId)) throw new Error(`Shape not found: ${String(shapeId)}`);
      if (!rec.shapes.includes(shapeId)) rec.shapes.push(shapeId);
      deps.onInvalidate();
    },
    availableZOrderOperations: (groupId: string) => deps.availableZOrder(requireGroup(groupId).shapes),
    bringToFront: (groupId: string) => deps.bringToFront(requireGroup(groupId).shapes),
    sendToBack: (groupId: string) => deps.sendToBack(requireGroup(groupId).shapes),
    bringForward: (groupId: string) => deps.bringForward(requireGroup(groupId).shapes),
    sendBackward: (groupId: string) => deps.sendBackward(requireGroup(groupId).shapes),
    setGroupVisibility(groupId: string, value: boolean) {
      requireGroup(groupId).visible = Boolean(value);
      deps.onInvalidate();
    },
    groupVisibility: (groupId: string) => (requireGroup(groupId).visible ? 'Visible' : 'Invisible'),
    setGroupLock(groupId: string, value: boolean) {
      requireGroup(groupId).locked = Boolean(value);
      deps.onInvalidate();
    },
    groupLock: (groupId: string) => (requireGroup(groupId).locked ? 'Locked' : 'Unlocked'),
    getGroupName: (groupId: string) => requireGroup(groupId).name,
    setGroupName(groupId: string, name: string) {
      requireGroup(groupId).name = String(name);
      deps.onInvalidate();
    },
    canBeGroupped: (shapes: EntityId[]) => shapes.length > 0 && shapes.every(deps.hasShape),
    clear() {
      groups.clear();
    },
  };
}

export function createWatermarkApi(onInvalidate: () => void) {
  const color = createWatchedValue<string>('rgba(152, 152, 152, 0.25)', () => onInvalidate());
  const visibility = createWatchedValue<boolean>(false, () => onInvalidate());
  let contentProvider: ((...args: any[]) => any) | null = null;
  return {
    color: () => color,
    visibility: () => visibility,
    setContentProvider(provider: ((...args: any[]) => any) | null) {
      contentProvider = provider;
      onInvalidate();
    },
    getContentProvider: () => contentProvider,
    dispose() {
      color.clear();
      visibility.clear();
      contentProvider = null;
    },
  };
}

type LineCallbackEntry = { data: unknown; hasData: boolean; callback: (...args: any[]) => void };

function parseLineCallback(arg1: any, arg2?: any): LineCallbackEntry {
  if (typeof arg2 === 'function') return { data: arg1, hasData: true, callback: arg2 };
  return { data: undefined, hasData: false, callback: arg1 };
}

/**
 * Complete TradingView IOrderLineAdapter / IPositionLineAdapter state & fluent API
 * matching charting_library.d.ts:12878-13622.
 */
export function createFluentTradingLineAdapter(
  kind: 'position' | 'order',
  id: string,
  linesStore: Map<string, RustChartOverlayLine>,
  onInvalidate: () => void,
) {
  const entry: RustChartOverlayLine = {
    id,
    price: 0,
    text: '',
    quantity: '',
    color: kind === 'position' ? '#089981' : '#2962ff',
    lineStyle: kind === 'order' ? 1 : 0,
    lineWidth: 1,
    kind,
  };
  linesStore.set(id, entry);

  const meta = {
    tooltip: '',
    modifyTooltip: '',
    cancelTooltip: '',
    protectTooltip: '',
    closeTooltip: '',
    reverseTooltip: '',
    editable: true,
    cancellable: true,
    extendLeft: true,
    lineLength: 0,
    lineLengthUnit: 'percentage' as 'percentage' | 'pixel',
    bodyFont: 'bold 12px Trebuchet MS',
    quantityFont: 'bold 12px Trebuchet MS',
    quantityBorderColor: entry.color,
    quantityBackgroundColor: entry.color,
    quantityTextColor: '#ffffff',
    cancelButtonBorderColor: entry.color,
    cancelButtonBackgroundColor: 'rgba(255,255,255,0.75)',
    cancelButtonIconColor: entry.color,
    reverseButtonBorderColor: entry.color,
    reverseButtonBackgroundColor: 'rgba(255,255,255,0.75)',
    reverseButtonIconColor: entry.color,
    closeButtonBorderColor: entry.color,
    closeButtonBackgroundColor: 'rgba(255,255,255,0.75)',
    closeButtonIconColor: entry.color,
  };

  const callbacks: Record<string, LineCallbackEntry | undefined> = {};
  const invokeCallback = (name: string) => {
    const cb = callbacks[name];
    if (!cb || typeof cb.callback !== 'function') return;
    if (cb.hasData) cb.callback.call(adapter, cb.data);
    else cb.callback.call(adapter);
  };

  const adapter: any = {
    // Callbacks (both 1-arg and 2-arg TradingView overloads)
    onModify(a: any, b?: any) { callbacks.modify = parseLineCallback(a, b); return adapter; },
    onMove(a: any, b?: any) { callbacks.move = parseLineCallback(a, b); return adapter; },
    onMoving(a: any, b?: any) { callbacks.moving = parseLineCallback(a, b); return adapter; },
    onCancel(a: any, b?: any) { callbacks.cancel = parseLineCallback(a, b); return adapter; },
    onClose(a: any, b?: any) { callbacks.close = parseLineCallback(a, b); return adapter; },
    onReverse(a: any, b?: any) { callbacks.reverse = parseLineCallback(a, b); return adapter; },
    _trigger: invokeCallback,

    getPrice: () => entry.price,
    setPrice(p: number) { entry.price = p; onInvalidate(); return adapter; },
    getText: () => entry.text,
    setText(txt: string) { entry.text = txt; onInvalidate(); return adapter; },
    getTooltip: () => meta.tooltip,
    setTooltip(v: string) { meta.tooltip = v; return adapter; },
    getModifyTooltip: () => meta.modifyTooltip,
    setModifyTooltip(v: string) { meta.modifyTooltip = v; return adapter; },
    getCancelTooltip: () => meta.cancelTooltip,
    setCancelTooltip(v: string) { meta.cancelTooltip = v; return adapter; },
    getProtectTooltip: () => meta.protectTooltip,
    setProtectTooltip(v: string) { meta.protectTooltip = v; return adapter; },
    getCloseTooltip: () => meta.closeTooltip,
    setCloseTooltip(v: string) { meta.closeTooltip = v; return adapter; },
    getReverseTooltip: () => meta.reverseTooltip,
    setReverseTooltip(v: string) { meta.reverseTooltip = v; return adapter; },
    getQuantity: () => entry.quantity ?? '',
    setQuantity(quantity: string) { entry.quantity = quantity; onInvalidate(); return adapter; },
    getEditable: () => meta.editable,
    setEditable(v: boolean) { meta.editable = Boolean(v); return adapter; },
    getCancellable: () => meta.cancellable,
    setCancellable(v: boolean) { meta.cancellable = Boolean(v); return adapter; },
    getExtendLeft: () => meta.extendLeft,
    setExtendLeft(v: boolean) { meta.extendLeft = Boolean(v); onInvalidate(); return adapter; },
    getLineLength: () => meta.lineLength,
    getLineLengthUnit: () => meta.lineLengthUnit,
    setLineLength(v: number, unit: 'percentage' | 'pixel' = 'percentage') {
      meta.lineLength = v;
      meta.lineLengthUnit = unit;
      onInvalidate();
      return adapter;
    },
    getLineStyle: () => entry.lineStyle,
    setLineStyle(style: number) { entry.lineStyle = style; onInvalidate(); return adapter; },
    getLineWidth: () => entry.lineWidth,
    setLineWidth(w: number) { entry.lineWidth = w; onInvalidate(); return adapter; },
    getBodyFont: () => meta.bodyFont,
    setBodyFont(v: string) { meta.bodyFont = v; onInvalidate(); return adapter; },
    getQuantityFont: () => meta.quantityFont,
    setQuantityFont(v: string) { meta.quantityFont = v; onInvalidate(); return adapter; },
    getLineColor: () => entry.color,
    setLineColor(c: string) { entry.color = c; onInvalidate(); return adapter; },
    getBodyBorderColor: () => entry.bodyBorderColor ?? entry.color,
    setBodyBorderColor(color: string) { entry.bodyBorderColor = color; onInvalidate(); return adapter; },
    getBodyBackgroundColor: () => entry.bodyBackgroundColor ?? entry.color,
    setBodyBackgroundColor(color: string) { entry.bodyBackgroundColor = color; onInvalidate(); return adapter; },
    getBodyTextColor: () => entry.bodyTextColor ?? '#ffffff',
    setBodyTextColor(color: string) { entry.bodyTextColor = color; onInvalidate(); return adapter; },
    getQuantityBorderColor: () => meta.quantityBorderColor,
    setQuantityBorderColor(c: string) { meta.quantityBorderColor = c; onInvalidate(); return adapter; },
    getQuantityBackgroundColor: () => meta.quantityBackgroundColor,
    setQuantityBackgroundColor(c: string) { meta.quantityBackgroundColor = c; onInvalidate(); return adapter; },
    getQuantityTextColor: () => meta.quantityTextColor,
    setQuantityTextColor(c: string) { meta.quantityTextColor = c; onInvalidate(); return adapter; },
    getCancelButtonBorderColor: () => meta.cancelButtonBorderColor,
    setCancelButtonBorderColor(c: string) { meta.cancelButtonBorderColor = c; onInvalidate(); return adapter; },
    getCancelButtonBackgroundColor: () => meta.cancelButtonBackgroundColor,
    setCancelButtonBackgroundColor(c: string) { meta.cancelButtonBackgroundColor = c; onInvalidate(); return adapter; },
    getCancelButtonIconColor: () => meta.cancelButtonIconColor,
    setCancelButtonIconColor(c: string) { meta.cancelButtonIconColor = c; onInvalidate(); return adapter; },
    getReverseButtonBorderColor: () => meta.reverseButtonBorderColor,
    setReverseButtonBorderColor(c: string) { meta.reverseButtonBorderColor = c; onInvalidate(); return adapter; },
    getReverseButtonBackgroundColor: () => meta.reverseButtonBackgroundColor,
    setReverseButtonBackgroundColor(c: string) { meta.reverseButtonBackgroundColor = c; onInvalidate(); return adapter; },
    getReverseButtonIconColor: () => meta.reverseButtonIconColor,
    setReverseButtonIconColor(c: string) { meta.reverseButtonIconColor = c; onInvalidate(); return adapter; },
    getCloseButtonBorderColor: () => meta.closeButtonBorderColor,
    setCloseButtonBorderColor(c: string) { meta.closeButtonBorderColor = c; onInvalidate(); return adapter; },
    getCloseButtonBackgroundColor: () => meta.closeButtonBackgroundColor,
    setCloseButtonBackgroundColor(c: string) { meta.closeButtonBackgroundColor = c; onInvalidate(); return adapter; },
    getCloseButtonIconColor: () => meta.closeButtonIconColor,
    setCloseButtonIconColor(c: string) { meta.closeButtonIconColor = c; onInvalidate(); return adapter; },
    remove() {
      linesStore.delete(id);
      onInvalidate();
    },
  };

  return adapter;
}
