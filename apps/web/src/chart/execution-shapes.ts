/**
 * Execution Shapes API & Canvas2D Renderer (PLAT03)
 *
 * Implements TradingView v29.4.0 `IExecutionLineAdapter` (all 21 members from
 * `charting_library.d.ts` L12488) and `createExecutionShape()` (L11084),
 * per-chart registry, and Canvas2D renderer that stacks multiple execution
 * shapes on the same bar cleanly without overlap (v29.4 changelog L40 & L44).
 */

export type ExecutionDirection = 'buy' | 'sell';

/**
 * TradingView v29.4.0 `IExecutionLineAdapter` — all 21 members.
 */
export interface IExecutionLineAdapter {
  /** Remove the execution line. This API object cannot be used after this call. */
  remove(): void;
  /** Get the price of the execution line. */
  getPrice(): number;
  /** Set the price of the execution line. */
  setPrice(value: number): this;
  /** Get the time of the execution line (unix seconds). */
  getTime(): number;
  /** Set the time of the execution line (unix seconds). */
  setTime(value: number): this;
  /** Get the direction of the execution line. */
  getDirection(): ExecutionDirection;
  /** Set the direction of the execution line. */
  setDirection(value: ExecutionDirection): this;
  /** Get the text of the execution line. */
  getText(): string;
  /** Set the text of the execution line. */
  setText(value: string): this;
  /** Get the tooltip of the execution line. */
  getTooltip(): string;
  /** Set the tooltip of the execution line. */
  setTooltip(value: string): this;
  /** Get the arrow height of the execution line. */
  getArrowHeight(): number;
  /** Set the arrow height of the execution line. */
  setArrowHeight(value: number): this;
  /** Get the arrow spacing of the execution line. */
  getArrowSpacing(): number;
  /** Set the arrow spacing of the execution line. */
  setArrowSpacing(value: number): this;
  /** Get the font of the execution line. */
  getFont(): string;
  /** Set the font of the execution line. */
  setFont(value: string): this;
  /** Get the text color of the execution line. */
  getTextColor(): string;
  /** Set the text color of the execution line. */
  setTextColor(value: string): this;
  /** Get the arrow color of the execution line. */
  getArrowColor(): string;
  /** Set the arrow color of the execution line. */
  setArrowColor(value: string): this;
}

export interface ExecutionShapeRecord {
  readonly id: string;
  readonly chartId: string;
  price: number;
  time: number;
  direction: ExecutionDirection;
  text: string;
  tooltip: string;
  arrowHeight: number;
  arrowSpacing: number;
  font: string;
  textColor: string;
  arrowColor: string;
  removed: boolean;
}

export interface ExecutionViewport {
  /** Convert unix timestamp (seconds) to canvas X pixel, or null if outside range. */
  timeToX: (timeSec: number) => number | null;
  /** Convert price to canvas Y pixel, or null if invalid. */
  priceToY: (price: number) => number | null;
  /**
   * Optional bar bucket resolver so multiple timestamps falling on the same bar
   * stack together cleanly (v29.4 changelog L44). Defaults to `String(timeSec)`.
   */
  barKeyForTime?: (timeSec: number) => string;
  /** Canvas width in CSS pixels (optional clipping). */
  width?: number;
  /** Canvas height in CSS pixels (optional clipping). */
  height?: number;
}

export interface ExecutionBoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ExecutionShapeLayoutItem {
  shape: ExecutionShapeRecord;
  barKey: string;
  stackIndex: number;
  x: number;
  /** Y coordinate of the arrow tip pointing toward the execution price */
  arrowTipY: number;
  /** Y coordinate of the arrow base */
  arrowBaseY: number;
  /** Half-width of the arrow base */
  arrowHalfWidth: number;
  /** Y coordinate for the text label baseline/center */
  labelY: number;
  /** Non-overlapping bounding box covering both arrow and text label */
  boundingBox: ExecutionBoundingBox;
}

const DEFAULT_ARROW_HEIGHT = 8;
const DEFAULT_ARROW_SPACING = 4;
const DEFAULT_FONT = '12px sans-serif';
const DEFAULT_BUY_COLOR = '#26a69a';
const DEFAULT_SELL_COLOR = '#ef5350';
const DEFAULT_LABEL_HEIGHT = 14;
const DEFAULT_LABEL_GAP = 3;

let nextExecutionId = 1;

function createDefaultRecord(chartId: string): ExecutionShapeRecord {
  const id = `exec_${nextExecutionId++}`;
  return {
    id,
    chartId,
    price: 0,
    time: 0,
    direction: 'buy',
    text: '',
    tooltip: '',
    arrowHeight: DEFAULT_ARROW_HEIGHT,
    arrowSpacing: DEFAULT_ARROW_SPACING,
    font: DEFAULT_FONT,
    textColor: DEFAULT_BUY_COLOR,
    arrowColor: DEFAULT_BUY_COLOR,
    removed: false,
  };
}

class ExecutionLineAdapter implements IExecutionLineAdapter {
  private readonly record: ExecutionShapeRecord;
  private readonly onChange: () => void;
  private readonly onRemove: (id: string) => void;
  private arrowColorExplicit = false;
  private textColorExplicit = false;

  constructor(
    record: ExecutionShapeRecord,
    onChange: () => void,
    onRemove: (id: string) => void,
  ) {
    this.record = record;
    this.onChange = onChange;
    this.onRemove = onRemove;
  }

  public remove(): void {
    if (this.record.removed) return;
    this.record.removed = true;
    this.onRemove(this.record.id);
    this.onChange();
  }

  public getPrice(): number {
    return this.record.price;
  }

  public setPrice(value: number): this {
    if (this.record.removed || !Number.isFinite(value)) return this;
    this.record.price = value;
    this.onChange();
    return this;
  }

  public getTime(): number {
    return this.record.time;
  }

  public setTime(value: number): this {
    if (this.record.removed || !Number.isFinite(value)) return this;
    this.record.time = value;
    this.onChange();
    return this;
  }

  public getDirection(): ExecutionDirection {
    return this.record.direction;
  }

  public setDirection(value: ExecutionDirection): this {
    if (this.record.removed) return this;
    if (value !== 'buy' && value !== 'sell') return this;
    this.record.direction = value;
    const defaultColor =
      value === 'buy' ? DEFAULT_BUY_COLOR : DEFAULT_SELL_COLOR;
    if (!this.arrowColorExplicit) {
      this.record.arrowColor = defaultColor;
    }
    if (!this.textColorExplicit) {
      this.record.textColor = defaultColor;
    }
    this.onChange();
    return this;
  }

  public getText(): string {
    return this.record.text;
  }

  public setText(value: string): this {
    if (this.record.removed) return this;
    this.record.text = String(value);
    this.onChange();
    return this;
  }

  public getTooltip(): string {
    return this.record.tooltip;
  }

  public setTooltip(value: string): this {
    if (this.record.removed) return this;
    this.record.tooltip = String(value);
    this.onChange();
    return this;
  }

  public getArrowHeight(): number {
    return this.record.arrowHeight;
  }

  public setArrowHeight(value: number): this {
    if (this.record.removed || !Number.isFinite(value) || value < 1) {
      return this;
    }
    this.record.arrowHeight = value;
    this.onChange();
    return this;
  }

  public getArrowSpacing(): number {
    return this.record.arrowSpacing;
  }

  public setArrowSpacing(value: number): this {
    if (this.record.removed || !Number.isFinite(value) || value < 0) {
      return this;
    }
    this.record.arrowSpacing = value;
    this.onChange();
    return this;
  }

  public getFont(): string {
    return this.record.font;
  }

  public setFont(value: string): this {
    if (this.record.removed) return this;
    this.record.font = String(value);
    this.onChange();
    return this;
  }

  public getTextColor(): string {
    return this.record.textColor;
  }

  public setTextColor(value: string): this {
    if (this.record.removed) return this;
    this.textColorExplicit = true;
    this.record.textColor = String(value);
    this.onChange();
    return this;
  }

  public getArrowColor(): string {
    return this.record.arrowColor;
  }

  public setArrowColor(value: string): this {
    if (this.record.removed) return this;
    this.arrowColorExplicit = true;
    this.record.arrowColor = String(value);
    this.onChange();
    return this;
  }
}

/**
 * Per-chart registry for execution shapes.
 */
export class ExecutionShapeRegistry {
  private readonly charts = new Map<string, Map<string, ExecutionShapeRecord>>();
  private readonly listeners = new Map<string, Set<() => void>>();

  /**
   * Async factory matching `IChartWidgetApi.createExecutionShape()`.
   */
  public createExecutionShape(
    chartId: string,
  ): Promise<IExecutionLineAdapter> {
    return Promise.resolve(this.createExecutionShapeSync(chartId));
  }

  /**
   * Synchronous factory for direct unit testing or imperative chart integration.
   */
  public createExecutionShapeSync(chartId: string): IExecutionLineAdapter {
    let chartMap = this.charts.get(chartId);
    if (!chartMap) {
      chartMap = new Map();
      this.charts.set(chartId, chartMap);
    }

    const record = createDefaultRecord(chartId);
    chartMap.set(record.id, record);

    const notify = () => this.notify(chartId);
    const remove = (id: string) => {
      const map = this.charts.get(chartId);
      map?.delete(id);
    };

    notify();
    return new ExecutionLineAdapter(record, notify, remove);
  }

  /**
   * Return all active (non-removed) execution shapes for a chart in insertion order.
   */
  public getShapes(chartId: string): ExecutionShapeRecord[] {
    const chartMap = this.charts.get(chartId);
    if (!chartMap) return [];
    const result: ExecutionShapeRecord[] = [];
    for (const rec of chartMap.values()) {
      if (!rec.removed) {
        result.push(rec);
      }
    }
    return result;
  }

  /**
   * Remove all execution shapes for a chart.
   */
  public clearChart(chartId: string): void {
    const chartMap = this.charts.get(chartId);
    if (!chartMap) return;
    for (const rec of chartMap.values()) {
      rec.removed = true;
    }
    chartMap.clear();
    this.notify(chartId);
  }

  /**
   * Subscribe to changes on a chart's execution shapes.
   */
  public subscribe(chartId: string, listener: () => void): () => void {
    let set = this.listeners.get(chartId);
    if (!set) {
      set = new Set();
      this.listeners.set(chartId, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
    };
  }

  private notify(chartId: string): void {
    const set = this.listeners.get(chartId);
    if (!set) return;
    for (const listener of set) {
      listener();
    }
  }
}

/** Shared default registry instance */
export const executionShapeRegistry = new ExecutionShapeRegistry();

function estimateTextWidth(text: string): number {
  if (!text) return 0;
  return Math.max(12, text.length * 7);
}

/**
 * Compute non-overlapping stacked layout for execution shapes.
 *
 * Multiple execution shapes on the same bar & direction stack cleanly away from
 * the bar/price (`+y` for buy arrows below price, `-y` for sell arrows above price),
 * fixing TradingView v29.4 changelog L44.
 */
export function computeExecutionShapeLayout(
  shapes: readonly ExecutionShapeRecord[],
  viewport: ExecutionViewport,
): ExecutionShapeLayoutItem[] {
  const groups = new Map<string, ExecutionShapeRecord[]>();

  for (const shape of shapes) {
    if (
      shape.removed ||
      !Number.isFinite(shape.time) ||
      !Number.isFinite(shape.price)
    ) {
      continue;
    }
    const x = viewport.timeToX(shape.time);
    const y = viewport.priceToY(shape.price);
    if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) {
      continue;
    }

    const barKey = viewport.barKeyForTime
      ? viewport.barKeyForTime(shape.time)
      : String(shape.time);
    const groupKey = `${barKey}::${shape.direction}`;
    let list = groups.get(groupKey);
    if (!list) {
      list = [];
      groups.set(groupKey, list);
    }
    list.push(shape);
  }

  const layout: ExecutionShapeLayoutItem[] = [];

  for (const [groupKey, groupShapes] of groups.entries()) {
    const barKey = groupKey.slice(0, groupKey.lastIndexOf('::'));
    let cumulativeOffset = 0;

    for (let stackIndex = 0; stackIndex < groupShapes.length; stackIndex++) {
      const shape = groupShapes[stackIndex];
      const x = viewport.timeToX(shape.time)!;
      const anchorY = viewport.priceToY(shape.price)!;

      const arrowH = Math.max(1, shape.arrowHeight);
      const arrowSpacing = Math.max(0, shape.arrowSpacing);
      const arrowHalfWidth = Math.max(3, arrowH * 0.6);
      const hasText = shape.text.length > 0;
      const textHeight = hasText ? DEFAULT_LABEL_HEIGHT + DEFAULT_LABEL_GAP : 0;
      const itemTotalHeight = arrowH + textHeight;

      const baseOffset = arrowSpacing + cumulativeOffset;

      let arrowTipY: number;
      let arrowBaseY: number;
      let labelY: number;
      let boxTop: number;

      if (shape.direction === 'buy') {
        // Upward-pointing arrow stacked downward below anchorY
        arrowTipY = anchorY + baseOffset;
        arrowBaseY = arrowTipY + arrowH;
        labelY = arrowBaseY + DEFAULT_LABEL_GAP + DEFAULT_LABEL_HEIGHT * 0.5;
        boxTop = arrowTipY;
      } else {
        // Downward-pointing arrow stacked upward above anchorY
        arrowTipY = anchorY - baseOffset;
        arrowBaseY = arrowTipY - arrowH;
        labelY = arrowBaseY - DEFAULT_LABEL_GAP - DEFAULT_LABEL_HEIGHT * 0.5;
        boxTop = hasText
          ? arrowBaseY - DEFAULT_LABEL_GAP - DEFAULT_LABEL_HEIGHT
          : arrowBaseY;
      }

      const contentWidth = Math.max(
        arrowHalfWidth * 2,
        estimateTextWidth(shape.text),
      );

      layout.push({
        shape,
        barKey,
        stackIndex,
        x,
        arrowTipY,
        arrowBaseY,
        arrowHalfWidth,
        labelY,
        boundingBox: {
          x: x - contentWidth / 2,
          y: boxTop,
          width: contentWidth,
          height: itemTotalHeight,
        },
      });

      cumulativeOffset += itemTotalHeight + arrowSpacing;
    }
  }

  return layout;
}

/**
 * Render all execution shapes onto a Canvas2D context without overlap.
 * Returns the computed layout items for hit-testing / tooltips.
 */
export function renderExecutionShapes(
  ctx: CanvasRenderingContext2D,
  shapes: readonly ExecutionShapeRecord[],
  viewport: ExecutionViewport,
): ExecutionShapeLayoutItem[] {
  const layout = computeExecutionShapeLayout(shapes, viewport);
  if (layout.length === 0) return layout;

  ctx.save();
  try {
    for (const item of layout) {
      const { shape, x, arrowTipY, arrowBaseY, arrowHalfWidth, labelY } = item;

      // Draw directional arrow triangle
      ctx.beginPath();
      ctx.moveTo(x, arrowTipY);
      ctx.lineTo(x - arrowHalfWidth, arrowBaseY);
      ctx.lineTo(x + arrowHalfWidth, arrowBaseY);
      ctx.closePath();
      ctx.fillStyle = shape.arrowColor;
      ctx.fill();

      // Draw optional label text
      if (shape.text.length > 0) {
        ctx.font = shape.font;
        ctx.fillStyle = shape.textColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(shape.text, x, labelY);
      }
    }
  } finally {
    ctx.restore();
  }

  return layout;
}

/**
 * Hit-test a pointer coordinate against laid-out execution shapes (for tooltips).
 */
export function hitTestExecutionShape(
  layout: readonly ExecutionShapeLayoutItem[],
  x: number,
  y: number,
): ExecutionShapeLayoutItem | null {
  for (let i = layout.length - 1; i >= 0; i--) {
    const item = layout[i];
    const b = item.boundingBox;
    if (x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height) {
      return item;
    }
  }
  return null;
}
