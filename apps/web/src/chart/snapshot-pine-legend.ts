/** Approximate the laid-out Pine legend DOM on the chart screenshot. Transient hover
 * controls, menus, shadows and backdrop blur are deliberately not reproduced. */
export function drawPineLegendSnapshot(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, chartId: string): void {
  const pane = canvas.closest<HTMLElement>('[data-rust-chart-pane]');
  if (!pane || pane.dataset.rustChartPane !== chartId) return;
  const legend = pane.querySelector<HTMLElement>('[data-snapshot-pine-legend]');
  if (!legend) return;
  const canvasRect = canvas.getBoundingClientRect();
  if (canvasRect.width <= 0 || canvasRect.height <= 0) return;

  const visible = (el: HTMLElement): boolean => {
    for (let node: HTMLElement | null = el; node; node = node.parentElement) {
      const s = getComputedStyle(node);
      if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false;
      if (node === pane) break;
    }
    return true;
  };
  const relative = (el: Element) => {
    const r = el.getBoundingClientRect();
    return { x: r.left - canvasRect.left, y: r.top - canvasRect.top, width: r.width, height: r.height };
  };
  const opacity = (el: HTMLElement) => {
    let value = 1;
    for (let node: HTMLElement | null = el; node; node = node.parentElement) {
      const n = Number(getComputedStyle(node).opacity);
      if (Number.isFinite(n)) value *= n;
      if (node === pane) break;
    }
    return value;
  };
  const clip = (el: Element) => {
    const r = relative(el);
    ctx.beginPath(); ctx.rect(r.x, r.y, r.width, r.height); ctx.clip();
  };
  const box = (el: HTMLElement) => {
    const r = relative(el), s = getComputedStyle(el);
    if (r.width <= 0 || r.height <= 0) return;
    ctx.globalAlpha = opacity(el);
    ctx.beginPath();
    ctx.roundRect(r.x, r.y, r.width, r.height, Math.max(0, parseFloat(s.borderTopLeftRadius) || 0));
    ctx.fillStyle = s.backgroundColor; ctx.fill();
    const border = parseFloat(s.borderTopWidth) || 0;
    if (border > 0) { ctx.strokeStyle = s.borderTopColor; ctx.lineWidth = border; ctx.stroke(); }
  };
  const text = (el: HTMLElement, row: HTMLElement) => {
    if (!visible(el)) return;
    const r = relative(el), s = getComputedStyle(el);
    if (r.width <= 0 || r.height <= 0) return;
    ctx.save();
    try {
      // Respect the text and row bounds as well as any clipping flex container.
      for (let node: HTMLElement | null = el; node && node !== legend; node = node.parentElement) {
        const ns = getComputedStyle(node);
        if (node === el || node === row || /(hidden|clip)/.test(`${ns.overflow} ${ns.overflowX} ${ns.overflowY}`)) clip(node);
      }
      ctx.globalAlpha = opacity(el);
      ctx.fillStyle = s.color;
      ctx.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
      ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      let value = el.textContent ?? '';
      if (s.textOverflow === 'ellipsis' && ctx.measureText(value).width > r.width) {
        const chars = Array.from(value);
        while (chars.length && ctx.measureText(chars.join('') + '…').width > r.width) chars.pop();
        value = chars.length ? chars.join('') + '…' : (ctx.measureText('…').width <= r.width ? '…' : '');
      }
      ctx.fillText(value, r.x, r.y + r.height / 2);
    } finally { ctx.restore(); }
  };
  if (!visible(legend)) return;
  ctx.save();
  try {
    ctx.scale(ctx.canvas.width / canvasRect.width, ctx.canvas.height / canvasRect.height);
    clip(pane); clip(legend);
    for (const row of legend.querySelectorAll<HTMLElement>('[data-snapshot-legend-row]')) {
      if (!visible(row)) continue;
      box(row);
      row.querySelectorAll<HTMLElement>('[data-snapshot-legend-text]').forEach(el => text(el, row));
    }
    const toggle = legend.querySelector<HTMLElement>('[data-snapshot-legend-collapse]');
    if (toggle && visible(toggle)) {
      box(toggle);
      const r = relative(toggle), s = getComputedStyle(toggle);
      ctx.globalAlpha = opacity(toggle); ctx.strokeStyle = s.color; ctx.lineWidth = 1.5;
      const x = r.x + 12, y = r.y + r.height / 2;
      const direction = toggle.dataset.snapshotLegendCollapse === 'collapsed' ? 1 : -1;
      ctx.beginPath(); ctx.moveTo(x - 3, y - direction); ctx.lineTo(x, y + 2 * direction); ctx.lineTo(x + 3, y - direction); ctx.stroke();
      toggle.querySelectorAll<HTMLElement>('span').forEach(el => text(el, toggle));
    }
  } finally { ctx.restore(); }
}
