import type { PineTableCell, PineTableModel } from '@tradingopen/shared';

interface SnapshotOptions {
  chartId: string;
  getTableModel: (chartId: string) => PineTableModel | null;
  /** Dimensions of the chart pane containing PineTableOverlay, in CSS pixels. */
  cssWidth: number;
  cssHeight: number;
  canvasCssWidth?: number;
  canvasCssHeight?: number;
  offsetX?: number;
  offsetY?: number;
}

const STYLES = {
  tiny: { size: 9, line: 11.25, x: 4, y: 2, weight: 400 },
  small: { size: 11, line: 16.5, x: 8, y: 4, weight: 400 },
  normal: { size: 12, line: 18, x: 10, y: 4, weight: 400 },
  large: { size: 14, line: 21, x: 12, y: 6, weight: 600 },
  huge: { size: 16, line: 24, x: 16, y: 8, weight: 700 },
} as const;

function style(cell?: PineTableCell) { return STYLES[cell?.textSize ?? 'normal'] ?? STYLES.normal; }
function font(cell?: PineTableCell) {
  const s = style(cell);
  return `${s.weight} ${s.size}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace`;
}

/** Composite the chart's current Pine table onto a physical-pixel screenshot synchronously. */
export function drawPineTableSnapshot(ctx: CanvasRenderingContext2D, options: SnapshotOptions): void {
  const { chartId, getTableModel, cssWidth, cssHeight, canvasCssWidth = cssWidth, canvasCssHeight = cssHeight, offsetX = 0, offsetY = 0 } = options;
  if (!chartId || cssWidth <= 0 || cssHeight <= 0 || canvasCssWidth <= 0 || canvasCssHeight <= 0) return;
  const table = getTableModel(chartId);
  if (!table || table.rows <= 0 || table.columns <= 0) return;
  const cells: (PineTableCell | undefined)[][] = Array.from({ length: table.rows }, () => Array(table.columns));
  for (const cell of table.cells) {
    if (cell.row >= 0 && cell.row < table.rows && cell.column >= 0 && cell.column < table.columns) cells[cell.row][cell.column] = cell;
  }
  ctx.save();
  try {
    ctx.scale(ctx.canvas.width / canvasCssWidth, ctx.canvas.height / canvasCssHeight);
    ctx.beginPath();
    ctx.rect(0, 0, canvasCssWidth, canvasCssHeight);
    ctx.clip();
    ctx.translate(offsetX, offsetY);
    const widths = Array(table.columns).fill(0) as number[];
    const heights = Array(table.rows).fill(0) as number[];
    for (let r = 0; r < table.rows; r++) for (let c = 0; c < table.columns; c++) {
      const cell = cells[r][c];
      const s = style(cell);
      ctx.font = font(cell);
      const lines = (cell?.text || '').split(/\r\n|\r|\n/);
      const width = Math.max(...lines.map(line => ctx.measureText(line).width));
      widths[c] = Math.max(widths[c], width + 2 * s.x + (c < table.columns - 1 ? 1 : 0));
      heights[r] = Math.max(heights[r], lines.length * s.line + 2 * s.y + (r < table.rows - 1 ? 1 : 0));
    }
    const border = table.borderWidth || table.frameWidth || 1;
    const width = widths.reduce((a, b) => a + b, 0) + 2 * border;
    const height = heights.reduce((a, b) => a + b, 0) + 2 * border;
    const [vertical, horizontal] = (table.position || 'top_right').split('_');
    const x = horizontal === 'left' ? 12 : horizontal === 'center' ? (cssWidth - width) / 2 : cssWidth - 56 - width;
    const y = vertical === 'top' ? 12 : vertical === 'middle' ? (cssHeight - height) / 2 : cssHeight - 32 - height;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 4);
    ctx.fillStyle = table.bgcolor || 'rgba(30, 34, 45, 0.85)';
    ctx.fill();
    ctx.save();
    ctx.clip();
    let cy = y + border;
    for (let r = 0; r < table.rows; r++) {
      let cx = x + border;
      for (let c = 0; c < table.columns; c++) {
        const cell = cells[r][c];
        const s = style(cell);
        if (cell?.bgcolor) { ctx.fillStyle = cell.bgcolor; ctx.fillRect(cx, cy, widths[c], heights[r]); }
        if (c < table.columns - 1) { ctx.fillStyle = 'rgba(42, 46, 57, 0.5)'; ctx.fillRect(cx + widths[c] - 1, cy, 1, heights[r]); }
        ctx.fillStyle = cell?.textColor || '#d1d4dc';
        ctx.font = font(cell);
        ctx.textBaseline = 'middle';
        ctx.textAlign = cell?.textAlign || 'left';
        const tx = ctx.textAlign === 'right' ? cx + widths[c] - s.x : ctx.textAlign === 'center' ? cx + widths[c] / 2 : cx + s.x;
        const lines = (cell?.text || '').split(/\r\n|\r|\n/);
        const first = cy + (heights[r] - lines.length * s.line) / 2 + s.line / 2;
        lines.forEach((line, i) => ctx.fillText(line, tx, first + i * s.line));
        cx += widths[c];
      }
      if (r < table.rows - 1) { ctx.fillStyle = 'rgba(42, 46, 57, 0.5)'; ctx.fillRect(x + border, cy + heights[r] - 1, width - 2 * border, 1); }
      cy += heights[r];
    }
    ctx.restore();
    ctx.beginPath();
    ctx.roundRect(x + border / 2, y + border / 2, width - border, height - border, Math.max(0, 4 - border / 2));
    ctx.strokeStyle = table.borderColor || table.frameColor || '#2a2e39';
    ctx.lineWidth = border;
    ctx.stroke();
  } finally {
    ctx.restore();
  }
}
