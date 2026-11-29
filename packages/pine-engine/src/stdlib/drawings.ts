/**
 * TradingOpen Pine Script Standard Library: Drawings (line, label, box, table)
 */

import {
  PineLineDrawing,
  PineLabelDrawing,
  PineBoxDrawing,
  PineTableModel,
  PineTableCell,
  PineDrawingCommand,
} from '../types';

export class DrawingManager {
  private nextLineId = 1;
  private nextLabelId = 1;
  private nextBoxId = 1;
  private nextTableId = 1;

  public lines = new Map<string, PineLineDrawing>();
  public labels = new Map<string, PineLabelDrawing>();
  public boxes = new Map<string, PineBoxDrawing>();
  public tables = new Map<string, PineTableModel>();
  public commands: PineDrawingCommand[] = [];

  // --- Line ---

  public line_new(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    xloc: 'bar_index' | 'bar_time' = 'bar_index',
    color: string = '#2196F3',
    style: string = 'solid',
    width: number = 1,
    extend: 'none' | 'left' | 'right' | 'both' = 'none'
  ): string {
    const id = `line_${this.nextLineId++}`;
    const line: PineLineDrawing = { id, x1, y1, x2, y2, xloc, extend, color, style, width };
    this.lines.set(id, line);
    this.commands.push({
      id,
      type: 'line',
      x1,
      y1,
      x2,
      y2,
      xloc,
      extend,
      color,
      style,
      width,
    });
    return id;
  }

  public line_delete(id: string): void {
    this.lines.delete(id);
    this.commands = this.commands.filter((c) => !(c.type === 'line' && c.id === id));
  }

  public line_get_x1(id: string): number {
    const l = this.lines.get(id);
    return l ? l.x1 : NaN;
  }

  public line_get_x2(id: string): number {
    const l = this.lines.get(id);
    return l ? l.x2 : NaN;
  }

  public line_get_y1(id: string): number {
    const l = this.lines.get(id);
    return l ? l.y1 : NaN;
  }

  public line_get_y2(id: string): number {
    const l = this.lines.get(id);
    return l ? l.y2 : NaN;
  }

  public line_set_x1(id: string, x: number): void {
    const l = this.lines.get(id);
    if (l) {
      l.x1 = x;
      const cmd = this.commands.find((c) => c.type === 'line' && c.id === id);
      if (cmd) cmd.x1 = x;
    }
  }

  public line_set_x2(id: string, x: number): void {
    const l = this.lines.get(id);
    if (l) {
      l.x2 = x;
      const cmd = this.commands.find((c) => c.type === 'line' && c.id === id);
      if (cmd) cmd.x2 = x;
    }
  }

  public line_set_y1(id: string, y: number): void {
    const l = this.lines.get(id);
    if (l) {
      l.y1 = y;
      const cmd = this.commands.find((c) => c.type === 'line' && c.id === id);
      if (cmd) cmd.y1 = y;
    }
  }

  public line_set_y2(id: string, y: number): void {
    const l = this.lines.get(id);
    if (l) {
      l.y2 = y;
      const cmd = this.commands.find((c) => c.type === 'line' && c.id === id);
      if (cmd) cmd.y2 = y;
    }
  }

  public line_set_extend(id: string, extend: 'none' | 'left' | 'right' | 'both'): void {
    const l = this.lines.get(id);
    if (l) {
      l.extend = extend;
      const cmd = this.commands.find((c) => c.type === 'line' && c.id === id);
      if (cmd) cmd.extend = extend;
    }
  }

  public line_set_xy1(id: string, x: number, y: number): void {
    const l = this.lines.get(id);
    if (l) {
      l.x1 = x;
      l.y1 = y;
      const cmd = this.commands.find((c) => c.type === 'line' && c.id === id);
      if (cmd) { cmd.x1 = x; cmd.y1 = y; }
    }
  }

  public line_set_xy2(id: string, x: number, y: number): void {
    const l = this.lines.get(id);
    if (l) {
      l.x2 = x;
      l.y2 = y;
      const cmd = this.commands.find((c) => c.type === 'line' && c.id === id);
      if (cmd) { cmd.x2 = x; cmd.y2 = y; }
    }
  }

  public line_set_color(id: string, color: string): void {
    const l = this.lines.get(id);
    if (l) {
      l.color = color;
      const cmd = this.commands.find((c) => c.type === 'line' && c.id === id);
      if (cmd) cmd.color = color;
    }
  }

  public line_set_width(id: string, width: number): void {
    const l = this.lines.get(id);
    if (l) {
      l.width = width;
      const cmd = this.commands.find((c) => c.type === 'line' && c.id === id);
      if (cmd) cmd.width = width;
    }
  }

  public line_set_style(id: string, style: string): void {
    const l = this.lines.get(id);
    if (l) {
      l.style = style;
      const cmd = this.commands.find((c) => c.type === 'line' && c.id === id);
      if (cmd) cmd.style = style;
    }
  }

  // --- Label ---

  public label_new(
    x: number,
    y: number,
    text: string = '',
    xloc: 'bar_index' | 'bar_time' = 'bar_index',
    color: string = '#2196F3',
    textcolor: string = '#FFFFFF',
    style: string = 'label_down',
    size: string = 'normal',
    textalign: string = 'center',
    tooltip: string = ''
  ): string {
    const id = `label_${this.nextLabelId++}`;
    const label: PineLabelDrawing = {
      id,
      x,
      y,
      text,
      xloc,
      color,
      textcolor,
      style,
      size,
      textalign,
      tooltip,
    };
    this.labels.set(id, label);
    this.commands.push({
      id,
      type: 'label',
      x1: x,
      y1: y,
      text,
      color,
      textColor: textcolor,
      style,
      size,
    });
    return id;
  }

  public label_delete(id: string): void {
    this.labels.delete(id);
    this.commands = this.commands.filter((c) => !(c.type === 'label' && c.id === id));
  }

  public label_get_x(id: string): number {
    const l = this.labels.get(id);
    return l ? l.x : NaN;
  }

  public label_get_y(id: string): number {
    const l = this.labels.get(id);
    return l ? l.y : NaN;
  }

  public label_get_text(id: string): string {
    const l = this.labels.get(id);
    return l ? l.text : '';
  }

  public label_set_text(id: string, text: string): void {
    const l = this.labels.get(id);
    if (l) {
      l.text = text;
      const cmd = this.commands.find((c) => c.type === 'label' && c.id === id);
      if (cmd) cmd.text = text;
    }
  }

  public label_set_x(id: string, x: number): void {
    const l = this.labels.get(id);
    if (l) {
      l.x = x;
      const cmd = this.commands.find((c) => c.type === 'label' && c.id === id);
      if (cmd) cmd.x1 = x;
    }
  }

  public label_set_y(id: string, y: number): void {
    const l = this.labels.get(id);
    if (l) {
      l.y = y;
      const cmd = this.commands.find((c) => c.type === 'label' && c.id === id);
      if (cmd) cmd.y1 = y;
    }
  }

  public label_set_xy(id: string, x: number, y: number): void {
    const l = this.labels.get(id);
    if (l) {
      l.x = x;
      l.y = y;
      const cmd = this.commands.find((c) => c.type === 'label' && c.id === id);
      if (cmd) { cmd.x1 = x; cmd.y1 = y; }
    }
  }

  public label_set_color(id: string, color: string): void {
    const l = this.labels.get(id);
    if (l) {
      l.color = color;
      const cmd = this.commands.find((c) => c.type === 'label' && c.id === id);
      if (cmd) cmd.color = color;
    }
  }

  public label_set_textcolor(id: string, color: string): void {
    const l = this.labels.get(id);
    if (l) {
      l.textcolor = color;
      const cmd = this.commands.find((c) => c.type === 'label' && c.id === id);
      if (cmd) cmd.textColor = color;
    }
  }

  public label_set_style(id: string, style: string): void {
    const l = this.labels.get(id);
    if (l) {
      l.style = style;
      const cmd = this.commands.find((c) => c.type === 'label' && c.id === id);
      if (cmd) cmd.style = style;
    }
  }

  public label_set_size(id: string, size: string): void {
    const l = this.labels.get(id);
    if (l) {
      l.size = size;
      const cmd = this.commands.find((c) => c.type === 'label' && c.id === id);
      if (cmd) cmd.size = size;
    }
  }

  public label_set_textalign(id: string, textalign: string): void {
    const l = this.labels.get(id);
    if (l) {
      l.textalign = textalign;
    }
  }

  public label_set_tooltip(id: string, tooltip: string): void {
    const l = this.labels.get(id);
    if (l) l.tooltip = tooltip;
  }

  // --- Box ---

  public box_new(
    top_left_x: number,
    top_left_y: number,
    bottom_right_x: number,
    bottom_right_y: number,
    border_color: string = '#2196F3',
    border_width: number = 1,
    border_style: string = 'solid',
    bgcolor: string = 'rgba(33, 150, 243, 0.2)',
    xloc: 'bar_index' | 'bar_time' = 'bar_index',
    text: string = '',
    text_color: string = '#FFFFFF',
    text_size: string = 'normal',
    text_halign: string = 'center',
    text_valign: string = 'center'
  ): string {
    const id = `box_${this.nextBoxId++}`;
    const box: PineBoxDrawing = {
      id,
      top_left_x,
      top_left_y,
      bottom_right_x,
      bottom_right_y,
      border_color,
      border_width,
      border_style,
      bgcolor,
      xloc,
      text,
      text_color,
      text_size,
      text_halign,
      text_valign,
    };
    this.boxes.set(id, box);
    this.commands.push({
      id,
      type: 'box',
      x1: top_left_x,
      y1: top_left_y,
      x2: bottom_right_x,
      y2: bottom_right_y,
      color: border_color,
      bgcolor,
      width: border_width,
      text,
      textColor: text_color,
      size: text_size,
    });
    return id;
  }

  public box_delete(id: string): void {
    this.boxes.delete(id);
    this.commands = this.commands.filter((c) => !(c.type === 'box' && c.id === id));
  }

  public box_get_left(id: string): number {
    const b = this.boxes.get(id);
    return b ? b.top_left_x : NaN;
  }

  public box_get_right(id: string): number {
    const b = this.boxes.get(id);
    return b ? b.bottom_right_x : NaN;
  }

  public box_get_top(id: string): number {
    const b = this.boxes.get(id);
    return b ? b.top_left_y : NaN;
  }

  public box_get_bottom(id: string): number {
    const b = this.boxes.get(id);
    return b ? b.bottom_right_y : NaN;
  }

  public box_set_left(id: string, left: number): void {
    const b = this.boxes.get(id);
    if (b) {
      b.top_left_x = left;
      const cmd = this.commands.find((c) => c.type === 'box' && c.id === id);
      if (cmd) cmd.x1 = left;
    }
  }

  public box_set_right(id: string, right: number): void {
    const b = this.boxes.get(id);
    if (b) {
      b.bottom_right_x = right;
      const cmd = this.commands.find((c) => c.type === 'box' && c.id === id);
      if (cmd) cmd.x2 = right;
    }
  }

  public box_set_top(id: string, top: number): void {
    const b = this.boxes.get(id);
    if (b) {
      b.top_left_y = top;
      const cmd = this.commands.find((c) => c.type === 'box' && c.id === id);
      if (cmd) cmd.y1 = top;
    }
  }

  public box_set_bottom(id: string, bottom: number): void {
    const b = this.boxes.get(id);
    if (b) {
      b.bottom_right_y = bottom;
      const cmd = this.commands.find((c) => c.type === 'box' && c.id === id);
      if (cmd) cmd.y2 = bottom;
    }
  }

  public box_set_lefttop(id: string, left: number, top: number): void {
    const b = this.boxes.get(id);
    if (b) {
      b.top_left_x = left;
      b.top_left_y = top;
      const cmd = this.commands.find((c) => c.type === 'box' && c.id === id);
      if (cmd) { cmd.x1 = left; cmd.y1 = top; }
    }
  }

  public box_set_rightbottom(id: string, right: number, bottom: number): void {
    const b = this.boxes.get(id);
    if (b) {
      b.bottom_right_x = right;
      b.bottom_right_y = bottom;
      const cmd = this.commands.find((c) => c.type === 'box' && c.id === id);
      if (cmd) { cmd.x2 = right; cmd.y2 = bottom; }
    }
  }

  public box_set_bgcolor(id: string, color: string): void {
    const b = this.boxes.get(id);
    if (b) {
      b.bgcolor = color;
      const cmd = this.commands.find((c) => c.type === 'box' && c.id === id);
      if (cmd) cmd.bgcolor = color;
    }
  }

  public box_set_border_color(id: string, color: string): void {
    const b = this.boxes.get(id);
    if (b) {
      b.border_color = color;
      const cmd = this.commands.find((c) => c.type === 'box' && c.id === id);
      if (cmd) cmd.color = color;
    }
  }

  public box_set_border_width(id: string, width: number): void {
    const b = this.boxes.get(id);
    if (b) {
      b.border_width = width;
      const cmd = this.commands.find((c) => c.type === 'box' && c.id === id);
      if (cmd) cmd.width = width;
    }
  }

  public box_set_border_style(id: string, style: string): void {
    const b = this.boxes.get(id);
    if (b) {
      b.border_style = style;
      const cmd = this.commands.find((c) => c.type === 'box' && c.id === id);
      if (cmd) cmd.style = style;
    }
  }

  public box_set_text(id: string, text: string): void {
    const b = this.boxes.get(id);
    if (b) {
      b.text = text;
      const cmd = this.commands.find((c) => c.type === 'box' && c.id === id);
      if (cmd) cmd.text = text;
    }
  }

  public box_set_text_color(id: string, color: string): void {
    const b = this.boxes.get(id);
    if (b) {
      b.text_color = color;
      const cmd = this.commands.find((c) => c.type === 'box' && c.id === id);
      if (cmd) cmd.textColor = color;
    }
  }

  public box_set_text_size(id: string, size: string): void {
    const b = this.boxes.get(id);
    if (b) {
      b.text_size = size;
      const cmd = this.commands.find((c) => c.type === 'box' && c.id === id);
      if (cmd) cmd.size = size;
    }
  }

  public box_set_text_halign(id: string, halign: string): void {
    const b = this.boxes.get(id);
    if (b) {
      b.text_halign = halign;
    }
  }

  public box_set_text_valign(id: string, valign: string): void {
    const b = this.boxes.get(id);
    if (b) {
      b.text_valign = valign;
    }
  }

  // --- Table ---

  public table_new(
    position: PineTableModel['position'],
    columns: number,
    rows: number,
    bgcolor: string = 'transparent',
    frame_color: string = '#787B86',
    frame_width: number = 1,
    border_color: string = '#787B86',
    border_width: number = 1
  ): string {
    const id = `table_${this.nextTableId++}`;
    const table: PineTableModel = {
      id,
      position,
      columns,
      rows,
      bgcolor,
      frameColor: frame_color,
      frameWidth: frame_width,
      borderColor: border_color,
      borderWidth: border_width,
      cells: [],
    };
    this.tables.set(id, table);
    this.commands.push({
      id,
      type: 'table',
      tableData: table,
    });
    return id;
  }

  public table_cell(
    table_id: string,
    column: number,
    row: number,
    text: string = '',
    width: number = 0,
    height: number = 0,
    text_color: string = '#FFFFFF',
    text_halign: 'left' | 'center' | 'right' = 'center',
    text_valign: string = 'center',
    text_size: 'tiny' | 'small' | 'normal' | 'large' | 'huge' = 'normal',
    bgcolor: string = 'transparent',
    tooltip: string = ''
  ): void {
    const t = this.tables.get(table_id);
    if (!t) return;

    // Check if cell exists
    const existing = t.cells.find((c) => c.column === column && c.row === row);
    if (existing) {
      existing.text = text;
      existing.width = width;
      existing.height = height;
      existing.textColor = text_color;
      existing.textAlign = text_halign;
      existing.textSize = text_size;
      existing.bgcolor = bgcolor;
      existing.tooltip = tooltip;
    } else {
      t.cells.push({
        column,
        row,
        text,
        width,
        height,
        textColor: text_color,
        textAlign: text_halign,
        textSize: text_size,
        bgcolor,
        tooltip,
      });
    }
  }

  public table_set_bgcolor(table_id: string, color: string): void {
    const t = this.tables.get(table_id);
    if (t) t.bgcolor = color;
  }
}
