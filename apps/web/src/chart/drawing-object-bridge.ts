import { commitDrawings, deleteDrawings, type DrawingHistory } from './drawing-interaction';
import { supportsDrawingFillProperties, supportsDrawingLineProperties, supportsDrawingProperties, type ChartDrawing } from './DrawingToolbar';

export type DrawingObjectCommand =
  | { type: 'select'; drawingId: string | null }
  | { type: 'edit-properties'; drawingId: string }
  | { type: 'delete'; drawingId: string }
  | { type: 'toggle-visibility'; drawingId: string }
  | { type: 'toggle-lock'; drawingId: string }
  | { type: 'bring-to-front'; drawingId: string }
  | { type: 'send-to-back'; drawingId: string }
  | { type: 'bring-forward'; drawingId: string }
  | { type: 'send-backward'; drawingId: string }
  | { type: 'align-to-45'; drawingId: string }
  | { type: 'toggle-anchor'; drawingId: string; anchor?: { x: number; y: number } }
  | { type: 'set-group-visibility'; drawingIds: string[]; hidden: boolean }
  | { type: 'set-group-lock'; drawingIds: string[]; locked: boolean }
  | { type: 'delete-group-drawings'; drawingIds: string[] }
  | { type: 'set-group-color'; drawingIds: string[]; color: string };

/** Missing IDs are ignored. Locked drawings are retained on deletion; group membership
 * is kept separately so undo restores deleted members to their original group. */
export function applyDrawingObjectEdit(
  history: DrawingHistory<ChartDrawing>, command: Exclude<DrawingObjectCommand, { type: 'select' | 'edit-properties' }>,
): DrawingHistory<ChartDrawing> {
  if (command.type === 'bring-to-front' || command.type === 'send-to-back' || command.type === 'bring-forward' || command.type === 'send-backward') {
    const idx = history.present.findIndex(drawing => drawing.id === command.drawingId);
    if (idx < 0) return history;
    if (command.type === 'bring-to-front') {
      if (idx === history.present.length - 1) return history;
      const reordered = [...history.present.slice(0, idx), ...history.present.slice(idx + 1), history.present[idx]];
      return commitDrawings(history, reordered);
    }
    if (command.type === 'send-to-back') {
      if (idx === 0) return history;
      const reordered = [history.present[idx], ...history.present.slice(0, idx), ...history.present.slice(idx + 1)];
      return commitDrawings(history, reordered);
    }
    const step = command.type === 'bring-forward' ? 1 : -1;
    const neighbor = idx + step;
    if (neighbor < 0 || neighbor >= history.present.length) return history;
    const reordered = [...history.present];
    [reordered[idx], reordered[neighbor]] = [reordered[neighbor], reordered[idx]];
    return commitDrawings(history, reordered);
  }
  if (command.type === 'align-to-45') {
    const idx = history.present.findIndex(drawing => drawing.id === command.drawingId);
    if (idx < 0) return history;
    const aligned = alignDrawingTo45(history.present[idx]);
    if (!aligned) return history;
    const next = history.present.map((drawing, drawingIndex) => drawingIndex === idx ? aligned : drawing);
    return commitDrawings(history, next);
  }
  if (command.type === 'toggle-anchor') {
    const idx = history.present.findIndex(drawing => drawing.id === command.drawingId);
    if (idx < 0) return history;
    const drawing = history.present[idx];
    if (drawing.locked || (drawing.type !== 'anchored_text' && drawing.type !== 'anchored_note')) return history;
    const hasAnchor = Number.isFinite(drawing.anchorXPercent) && Number.isFinite(drawing.anchorYPercent);
    if (hasAnchor) {
      const next = history.present.map((item, itemIndex) => itemIndex === idx
        ? (() => { const { anchorXPercent: _x, anchorYPercent: _y, ...rest } = item; return rest; })()
        : item);
      return commitDrawings(history, next);
    }
    const anchor = command.anchor;
    if (!anchor || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.y) || anchor.x < 0 || anchor.x > 1 || anchor.y < 0 || anchor.y > 1) return history;
    return commitDrawings(history, history.present.map((item, itemIndex) => itemIndex === idx
      ? { ...item, anchorXPercent: anchor.x, anchorYPercent: anchor.y }
      : item));
  }
  const ids = new Set('drawingIds' in command ? command.drawingIds : [command.drawingId]);
  if (command.type === 'delete' || command.type === 'delete-group-drawings') return deleteDrawings(history, ids);
  if (command.type === 'set-group-color') {
    if (!/^#[0-9a-f]{6}$/i.test(command.color)) return history;
    return commitDrawings(history, history.present.map(drawing => ids.has(drawing.id) && !drawing.locked
      ? { ...drawing, color: command.color }
      : drawing));
  }
  return commitDrawings(history, history.present.map(drawing => {
    if (!ids.has(drawing.id)) return drawing;
    if (command.type === 'toggle-visibility') return { ...drawing, hidden: !drawing.hidden };
    if (command.type === 'toggle-lock') return { ...drawing, locked: !drawing.locked };
    if (command.type === 'set-group-visibility') return !!drawing.hidden === command.hidden ? drawing : { ...drawing, hidden: command.hidden };
    return !!drawing.locked === command.locked ? drawing : { ...drawing, locked: command.locked };
  }));
}

const ALIGN_45_TYPES = new Set<ChartDrawing['type']>([
  'trendline', 'horizontal_ray', 'extended', 'ray', 'arrow', 'arrow_marker', 'info_line', 'trend_angle',
]);

/** True when the selected drawing has the two data anchors needed by the 45-degree action. */
export function canAlignDrawingTo45(drawing: ChartDrawing): boolean {
  return !drawing.locked && ALIGN_45_TYPES.has(drawing.type) && drawing.points.length === 2 && drawing.points.every(point => Number.isFinite(point.timeSec) && Number.isFinite(point.price)) &&
    drawing.points[0].timeSec !== drawing.points[1].timeSec;
}

/**
 * Align a two-anchor drawing in data coordinates while preserving its first anchor.
 * TradingView applies the equivalent screen-space constraint; the Rust canvas has no
 * viewport in the object bridge, so equal absolute time/price deltas are the stable
 * serializable representation and remain undoable/persistable across resizes.
 */
export function alignDrawingTo45(drawing: ChartDrawing): ChartDrawing | null {
  if (!canAlignDrawingTo45(drawing)) return null;
  const [first, second] = drawing.points;
  const deltaTime = second.timeSec - first.timeSec;
  const deltaPrice = second.price - first.price;
  const alignedPrice = first.price + Math.sign(deltaPrice || 1) * Math.abs(deltaTime);
  if (!Number.isFinite(alignedPrice) || alignedPrice === second.price) return null;
  return { ...drawing, points: [first, { ...second, price: alignedPrice }] };
}

/** Apply only editable fields to the current object, never a stale draft's geometry. */
export function commitDrawingProperties(history: DrawingHistory<ChartDrawing>, draft: ChartDrawing): DrawingHistory<ChartDrawing> {
  const current = history.present.find(item => item.id === draft.id);
  const textStyleTypes = new Set<ChartDrawing['type']>(['text_note', 'text', 'anchored_text', 'note', 'anchored_note', 'callout', 'comment', 'balloon', 'price_note', 'signpost']);
  const validFontSizes = [8, 10, 11, 12, 14, 16, 18, 20, 22, 24, 28, 32, 40];
  const hasFillStyle = current ? supportsDrawingFillProperties(current.type) : false;
  if (!current || current.locked || !supportsDrawingProperties(current) || !/^#[0-9a-f]{6}$/i.test(draft.color) ||
      (draft.lineWidth !== undefined && ![1, 1.6, 2, 3, 4].includes(draft.lineWidth)) ||
      (draft.lineStyle !== undefined && !['solid', 'dashed', 'dotted'].includes(draft.lineStyle)) ||
      (textStyleTypes.has(current.type) && draft.textColor !== undefined && !/^#[0-9a-f]{6}$/i.test(draft.textColor)) ||
      ((textStyleTypes.has(current.type) || hasFillStyle) && draft.backgroundColor !== undefined && !/^#[0-9a-f]{6}$/i.test(draft.backgroundColor)) ||
      (hasFillStyle && draft.backgroundOpacity !== undefined && (typeof draft.backgroundOpacity !== 'number' || !Number.isFinite(draft.backgroundOpacity) || draft.backgroundOpacity < 0 || draft.backgroundOpacity > 1)) ||
      (textStyleTypes.has(current.type) && draft.fontSize !== undefined && !validFontSizes.includes(draft.fontSize)) ||
      (current.type === 'text_note' && (!draft.text?.trim() || draft.text.length > 160 || draft.text.split('\n').length > 4))) return history;
  const updated = { ...current, color: draft.color,
    ...(supportsDrawingLineProperties(current.type) ? { lineWidth: draft.lineWidth, lineStyle: draft.lineStyle } : {}),
    ...(current.type === 'text_note' ? { text: draft.text } : {}),
    ...(hasFillStyle ? {
      ...(draft.backgroundColor !== undefined ? { backgroundColor: draft.backgroundColor } : {}),
      ...(draft.backgroundOpacity !== undefined ? { backgroundOpacity: draft.backgroundOpacity } : {}),
    } : {}),
    ...(textStyleTypes.has(current.type) ? {
      ...(draft.textColor !== undefined ? { textColor: draft.textColor } : {}),
      ...(draft.backgroundColor !== undefined ? { backgroundColor: draft.backgroundColor } : {}),
      ...(draft.fontSize !== undefined ? { fontSize: draft.fontSize } : {}),
    } : {}) };
  return commitDrawings(history, history.present.map(item => item.id === current.id ? updated : item));
}

export type DrawingObjectCommandListener = (command: DrawingObjectCommand) => void;
export type DrawingObjectBridgeStatusListener = (available: boolean) => void;

const commandListeners = new Map<string, Set<DrawingObjectCommandListener>>();
const statusListeners = new Map<string, Set<DrawingObjectBridgeStatusListener>>();
const selectionListeners = new Map<string, Set<(drawingId: string | null) => void>>();
const selectionIdsListeners = new Map<string, Set<(drawingIds: string[]) => void>>();
const selectedByChart = new Map<string, string | null>();
const selectedIdsByChart = new Map<string, string[]>();

function notifyBridgeStatus(chartId: string): void {
  const available = (commandListeners.get(chartId)?.size ?? 0) > 0;
  statusListeners.get(chartId)?.forEach((listener) => listener(available));
}

/** Dispatch an Object Tree command to the Canvas mounted for this pane. */
export function dispatchDrawingObjectCommand(chartId: string, command: DrawingObjectCommand): void {
  if (command.type === 'select') {
    publishDrawingObjectSelection(chartId, command.drawingId);
  }
  commandListeners.get(chartId)?.forEach((listener) => listener(command));
}

export function publishDrawingObjectSelection(chartId: string, drawingId: string | null): void {
  publishDrawingObjectsSelection(chartId, drawingId ? [drawingId] : []);
}

export function publishDrawingObjectsSelection(chartId: string, drawingIds: string[]): void {
  const uniqueIds = [...new Set(drawingIds.filter(Boolean))];
  const selectedId = uniqueIds.length === 1 ? uniqueIds[0] : null;
  const oldIds = selectedIdsByChart.get(chartId) ?? [];
  if (oldIds.length === uniqueIds.length && oldIds.every((id, index) => id === uniqueIds[index])) return;
  selectedIdsByChart.set(chartId, uniqueIds);
  selectedByChart.set(chartId, selectedId);
  selectionIdsListeners.get(chartId)?.forEach(listener => listener([...uniqueIds]));
  selectionListeners.get(chartId)?.forEach(listener => listener(selectedId));
}

export function getSelectedDrawingObjects(chartId: string): string[] {
  return [...(selectedIdsByChart.get(chartId) ?? [])];
}

export function subscribeDrawingObjectsSelection(chartId: string, listener: (drawingIds: string[]) => void): () => void {
  let listeners = selectionIdsListeners.get(chartId);
  if (!listeners) selectionIdsListeners.set(chartId, listeners = new Set());
  listeners.add(listener);
  listener(getSelectedDrawingObjects(chartId));
  return () => {
    listeners?.delete(listener);
    if (listeners?.size === 0) selectionIdsListeners.delete(chartId);
  };
}

/**
 * Canvas integration point. Handle drawing changes through the existing
 * drawing history so undo/redo, persistence, and rendering stay in sync.
 */
export function subscribeDrawingObjectCommands(
  chartId: string,
  listener: DrawingObjectCommandListener,
): () => void {
  let listeners = commandListeners.get(chartId);
  if (!listeners) {
    listeners = new Set();
    commandListeners.set(chartId, listeners);
  }
  listeners.add(listener);
  notifyBridgeStatus(chartId);
  return () => {
    listeners?.delete(listener);
    if (listeners?.size === 0) commandListeners.delete(chartId);
    notifyBridgeStatus(chartId);
  };
}

export function getDrawingObjectBridgeStatus(chartId: string): boolean {
  return (commandListeners.get(chartId)?.size ?? 0) > 0;
}

export function subscribeDrawingObjectBridgeStatus(
  chartId: string,
  listener: DrawingObjectBridgeStatusListener,
): () => void {
  let listeners = statusListeners.get(chartId);
  if (!listeners) {
    listeners = new Set();
    statusListeners.set(chartId, listeners);
  }
  listeners.add(listener);
  listener(getDrawingObjectBridgeStatus(chartId));
  return () => {
    listeners?.delete(listener);
    if (listeners?.size === 0) statusListeners.delete(chartId);
  };
}

export function getSelectedDrawingObject(chartId: string): string | null {
  return selectedByChart.get(chartId) ?? null;
}

export function subscribeDrawingObjectSelection(
  chartId: string,
  listener: (drawingId: string | null) => void,
): () => void {
  let listeners = selectionListeners.get(chartId);
  if (!listeners) {
    listeners = new Set();
    selectionListeners.set(chartId, listeners);
  }
  listeners.add(listener);
  listener(getSelectedDrawingObject(chartId));
  return () => {
    listeners?.delete(listener);
    if (listeners?.size === 0) selectionListeners.delete(chartId);
  };
}
