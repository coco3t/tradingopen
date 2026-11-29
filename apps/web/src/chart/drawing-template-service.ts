import type { SaveLoadAdapter } from './save-load-adapter';
import type { ChartDrawing } from './DrawingToolbar';
import { supportsDrawingFillProperties, supportsDrawingLineProperties } from './DrawingToolbar';
import { commitDrawings, type DrawingHistory } from './drawing-interaction';

type Tool = ChartDrawing['type'];
type Adapter = Pick<SaveLoadAdapter, 'getDrawingTemplates' | 'loadDrawingTemplate' | 'saveDrawingTemplate' | 'removeDrawingTemplate'>;
export interface DrawingStyle {
  color: string;
  lineWidth?: number;
  lineStyle?: 'solid' | 'dashed' | 'dotted';
  backgroundColor?: string;
  backgroundOpacity?: number;
  text?: string;
  /** TradingView Fib Speed Resistance Fan orientation. */
  reverse?: boolean;
}
export interface DrawingTemplateTarget {
  chartId: string;
  drawing: ChartDrawing | null;
  /** Must synchronously commit against the current history, returning false if the target is no longer editable. */
  commit: (drawingId: string, tool: Tool, style: DrawingStyle) => boolean;
}

function styleFrom(value: unknown, tool: Tool, allowText = false): DrawingStyle {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('This drawing template is invalid or unsupported.');
  const obj = value as Record<string, unknown>;
  const hasFill = supportsDrawingFillProperties(tool);
  if (Object.keys(obj).some(key => !['color', 'lineWidth', 'lineStyle', ...(hasFill ? ['backgroundColor', 'backgroundOpacity'] : []), ...(allowText && tool === 'text_note' ? ['text'] : []), ...(tool === 'fib_speed_resist_fan' ? ['reverse'] : [])].includes(key)) ||
      typeof obj.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(obj.color) ||
      (obj.lineWidth !== undefined && ![1, 1.6, 2, 3, 4].includes(obj.lineWidth as number)) ||
      (obj.lineStyle !== undefined && !['solid', 'dashed', 'dotted'].includes(obj.lineStyle as string)) ||
      (obj.backgroundColor !== undefined && (!hasFill || typeof obj.backgroundColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(obj.backgroundColor))) ||
      (obj.backgroundOpacity !== undefined && (!hasFill || typeof obj.backgroundOpacity !== 'number' || !Number.isFinite(obj.backgroundOpacity) || obj.backgroundOpacity < 0 || obj.backgroundOpacity > 1)) ||
      (obj.text !== undefined && (typeof obj.text !== 'string' || !obj.text.trim() || obj.text.length > 160 || obj.text.split('\n').length > 4)) ||
      (obj.reverse !== undefined && (tool !== 'fib_speed_resist_fan' || typeof obj.reverse !== 'boolean'))) {
    throw new Error('This drawing template is invalid or unsupported.');
  }
  return { color: obj.color, ...(supportsDrawingLineProperties(tool) && obj.lineWidth !== undefined ? { lineWidth: obj.lineWidth as number } : {}),
    ...(supportsDrawingLineProperties(tool) && obj.lineStyle !== undefined ? { lineStyle: obj.lineStyle as DrawingStyle['lineStyle'] } : {}),
    ...(hasFill && obj.backgroundColor !== undefined ? { backgroundColor: obj.backgroundColor as string } : {}),
    ...(hasFill && obj.backgroundOpacity !== undefined ? { backgroundOpacity: obj.backgroundOpacity as number } : {}),
    ...(obj.text !== undefined ? { text: obj.text as string } : {}),
    ...(tool === 'fib_speed_resist_fan' && obj.reverse !== undefined ? { reverse: obj.reverse as boolean } : {}) };
}
function parse(raw: string, tool: Tool): DrawingStyle {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error('This drawing template is invalid or unsupported.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('This drawing template is invalid or unsupported.');
  const obj = value as Record<string, unknown>;
  if ('kind' in obj || 'version' in obj || 'tool' in obj || 'style' in obj) {
    if (obj.kind !== 'rust-drawing-style' || (obj.version !== 1 && obj.version !== 2) || obj.tool !== tool ||
        Object.keys(obj).some(key => !['kind', 'version', 'tool', 'style'].includes(key))) {
      throw new Error('This drawing template is invalid or unsupported for this tool.');
    }
    return styleFrom(obj.style, tool, obj.version === 2);
  }
  // Legacy flat Rust style records are scoped by the adapter's tool key.
  return styleFrom(obj, tool);
}
function targetDrawing(target: DrawingTemplateTarget): ChartDrawing {
  if (!target.drawing) throw new Error('Select a drawing first.');
  return target.drawing;
}
/** Commit to the latest history without copying geometry, lock, visibility or identity. */
export function commitDrawingTemplate(history: DrawingHistory<ChartDrawing>, drawingId: string, tool: Tool, style: DrawingStyle): DrawingHistory<ChartDrawing> {
  const current = history.present.find(d => d.id === drawingId);
  if (!current || current.locked || current.type !== tool) return history;
  const valid = styleFrom(style, tool, true);
  return commitDrawings(history, history.present.map(d => d.id === drawingId ? { ...d, color: valid.color,
    ...(supportsDrawingLineProperties(tool) ? { lineWidth: valid.lineWidth, lineStyle: valid.lineStyle } : {}),
    ...(supportsDrawingFillProperties(tool) ? {
      ...(valid.backgroundColor !== undefined ? { backgroundColor: valid.backgroundColor } : {}),
      ...(valid.backgroundOpacity !== undefined ? { backgroundOpacity: valid.backgroundOpacity } : {}),
    } : {}),
    ...(valid.text !== undefined ? { text: valid.text } : {}),
    ...(tool === 'fib_speed_resist_fan' && valid.reverse !== undefined ? { reverse: valid.reverse } : {}) } : d));
}
export class DrawingTemplateService {
  constructor(private adapter: Adapter, private currentTarget: () => DrawingTemplateTarget) {}
  async list(tool: Tool): Promise<string[]> { return this.adapter.getDrawingTemplates(tool); }
  async save(name: string): Promise<void> {
    name = name.trim();
    if (!name) throw new Error('Enter a template name.');
    const target = this.currentTarget();
    const drawing = targetDrawing(target);
    const style = styleFrom({ color: drawing.color, ...(drawing.lineWidth !== undefined ? { lineWidth: drawing.lineWidth } : {}), ...(drawing.lineStyle !== undefined ? { lineStyle: drawing.lineStyle } : {}), ...(supportsDrawingFillProperties(drawing.type) && drawing.backgroundColor !== undefined ? { backgroundColor: drawing.backgroundColor } : {}), ...(supportsDrawingFillProperties(drawing.type) && drawing.backgroundOpacity !== undefined ? { backgroundOpacity: drawing.backgroundOpacity } : {}), ...(drawing.type === 'text_note' && drawing.text !== undefined ? { text: drawing.text } : {}), ...(drawing.type === 'fib_speed_resist_fan' ? { reverse: drawing.reverse ?? false } : {}) }, drawing.type, true);
    if ((await this.list(drawing.type)).includes(name)) throw new Error('A template with this name already exists.');
    const current = this.currentTarget();
    if (current.chartId !== target.chartId || current.drawing?.id !== drawing.id || current.drawing?.type !== drawing.type) throw new Error('The active drawing changed. Try again.');
    await this.adapter.saveDrawingTemplate(drawing.type, name, JSON.stringify({ kind: 'rust-drawing-style', version: 2, tool: drawing.type, style }));
  }
  async apply(name: string): Promise<void> {
    const target = this.currentTarget();
    const drawing = targetDrawing(target);
    if (drawing.locked) throw new Error('The drawing is locked.');
    const style = parse(await this.adapter.loadDrawingTemplate(drawing.type, name), drawing.type);
    const current = this.currentTarget();
    if (current.chartId !== target.chartId || current.drawing?.id !== drawing.id || current.drawing?.type !== drawing.type) throw new Error('The active drawing changed. Try again.');
    if (current.drawing.locked) throw new Error('The drawing is locked.');
    if (!current.commit(drawing.id, drawing.type, style)) throw new Error('The drawing is no longer editable.');
  }
  async remove(tool: Tool, name: string): Promise<void> {
    const target = this.currentTarget();
    const drawing = targetDrawing(target);
    if (drawing.type !== tool) throw new Error('The active drawing changed. Try again.');
    if (!(await this.list(tool)).includes(name)) throw new Error('Template not found.');
    const current = this.currentTarget();
    if (current.chartId !== target.chartId || current.drawing?.id !== drawing.id || current.drawing?.type !== tool) throw new Error('The active drawing changed. Try again.');
    await this.adapter.removeDrawingTemplate(tool, name);
  }
}
