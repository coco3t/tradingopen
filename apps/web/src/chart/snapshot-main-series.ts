/** Approximate the laid-out main-series status DOM on a Rust chart screenshot. */
export function drawMainSeriesStatusSnapshot(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  chartId: string,
): void {
  const pane = canvas.closest<HTMLElement>('[data-rust-chart-pane]');
  if (!pane || pane.dataset.rustChartPane !== chartId) return;
  const status = pane.querySelector<HTMLElement>('[data-snapshot-main-series]');
  if (!status) return;
  const canvasRect = canvas.getBoundingClientRect();
  if (canvasRect.width <= 0 || canvasRect.height <= 0) return;

  const visible = (el: HTMLElement): boolean => {
    for (let node: HTMLElement | null = el; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
      if (node === pane) break;
    }
    return true;
  };
  const relative = (el: Element) => {
    const rect = el.getBoundingClientRect();
    return { x: rect.left - canvasRect.left, y: rect.top - canvasRect.top, width: rect.width, height: rect.height };
  };
  const opacity = (el: HTMLElement) => {
    let value = 1;
    for (let node: HTMLElement | null = el; node; node = node.parentElement) {
      const alpha = Number(getComputedStyle(node).opacity);
      if (Number.isFinite(alpha)) value *= alpha;
      if (node === pane) break;
    }
    return value;
  };
  const clip = (el: Element) => {
    const rect = relative(el);
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();
  };
  const drawText = (el: HTMLElement) => {
    if (!visible(el)) return;
    const rect = relative(el);
    const style = getComputedStyle(el);
    if (rect.width <= 0 || rect.height <= 0) return;
    const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!text) return;

    ctx.save();
    try {
      // Match clipping from the text's own box, the status container and any
      // overflow-clipping ancestors between it and the pane.
      for (let node: HTMLElement | null = el; node && node !== pane; node = node.parentElement) {
        const nodeStyle = getComputedStyle(node);
        if (node === el || node === status || /(hidden|clip)/.test(`${nodeStyle.overflow} ${nodeStyle.overflowX} ${nodeStyle.overflowY}`)) {
          clip(node);
        }
      }
      ctx.globalAlpha = opacity(el);
      ctx.fillStyle = style.color;
      ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      let value = text;
      if (style.textOverflow === 'ellipsis' && ctx.measureText(value).width > rect.width) {
        const chars = Array.from(value);
        while (chars.length && ctx.measureText(`${chars.join('')}…`).width > rect.width) chars.pop();
        value = chars.length ? `${chars.join('')}…` : (ctx.measureText('…').width <= rect.width ? '…' : '');
      }
      if (value) ctx.fillText(value, rect.x, rect.y + rect.height / 2);
    } finally {
      ctx.restore();
    }
  };

  if (!visible(status)) return;
  // The status line is built from adjacent spans so each segment can keep its
  // own computed color (for example, green/red OHLC and muted metadata).
  const segments = Array.from(status.querySelectorAll<HTMLElement>('span'))
    .filter(el => !el.querySelector('span'));
  if (!segments.length) return;

  ctx.save();
  try {
    ctx.scale(ctx.canvas.width / canvasRect.width, ctx.canvas.height / canvasRect.height);
    clip(pane);
    clip(status);
    const rect = relative(status);
    const background = getComputedStyle(status).backgroundColor;
    if (background && background !== 'transparent' && background !== 'rgba(0, 0, 0, 0)') {
      ctx.globalAlpha = opacity(status);
      ctx.fillStyle = background;
      ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
    }
    segments.forEach(drawText);
  } finally {
    ctx.restore();
  }
}
