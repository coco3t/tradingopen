import type { ScreenPoint } from './drawing-interaction';

export const FLAG_MARK_DEFAULT_COLOR = '#318757';
export const FLAG_MARK_WIDTH = 20;
export const FLAG_MARK_HEIGHT = 22;

export function hitTestFlagMark(
  point: ScreenPoint,
  anchor: ScreenPoint,
  tolerance = 0,
  scale = 1,
): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y) &&
    point.x >= anchor.x - tolerance &&
    point.x <= anchor.x + FLAG_MARK_WIDTH * scale + tolerance &&
    point.y >= anchor.y - FLAG_MARK_HEIGHT * scale - tolerance &&
    point.y <= anchor.y + tolerance;
}

/** TradingView Flag Mark: fixed-size pole and filled curved flag anchored at the pole base. */
export function renderFlagMark(
  ctx: CanvasRenderingContext2D,
  anchor: ScreenPoint,
  color = FLAG_MARK_DEFAULT_COLOR,
  scale = 1,
): void {
  const left = Math.round(anchor.x) - 0.5 * scale;
  const top = Math.round(anchor.y - FLAG_MARK_HEIGHT * scale) - 0.5 * scale;
  ctx.save();
  ctx.translate(left, top);
  ctx.fillStyle = '#4A4A4A';
  ctx.beginPath();
  ctx.moveTo(0, scale);
  ctx.lineTo(0, (FLAG_MARK_HEIGHT - 1) * scale);
  ctx.arcTo(0, FLAG_MARK_HEIGHT * scale, scale, FLAG_MARK_HEIGHT * scale, scale);
  ctx.arcTo(2 * scale, FLAG_MARK_HEIGHT * scale, 2 * scale, (FLAG_MARK_HEIGHT - 1) * scale, scale);
  ctx.lineTo(2 * scale, scale);
  ctx.arcTo(2 * scale, 0, scale, 0, scale);
  ctx.arcTo(0, 0, 0, scale, scale);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(6.87 * scale, 0);
  ctx.bezierCurveTo(5.62 * scale, 0, 4.46 * scale, 0.23 * scale, 3.32 * scale, 0.69 * scale);
  ctx.bezierCurveTo(3.26 * scale, 0.71 * scale, 3.2 * scale, 0.75 * scale, 3.15 * scale, 0.8 * scale);
  ctx.bezierCurveTo(3.06 * scale, 0.89 * scale, 3 * scale, 1.02 * scale, 3 * scale, 1.16 * scale);
  ctx.lineTo(3 * scale, 1.19 * scale);
  ctx.lineTo(3 * scale, 12.5 * scale);
  ctx.bezierCurveTo(3 * scale, 12.8 * scale, 3.3 * scale, 13.02 * scale, 3.59 * scale, 12.93 * scale);
  ctx.bezierCurveTo(4.61 * scale, 12.64 * scale, 5.94 * scale, 12.44 * scale, 6.87 * scale, 12.44 * scale);
  ctx.bezierCurveTo(8.5 * scale, 12.44 * scale, 10.09 * scale, 12.83 * scale, 11.63 * scale, 13.21 * scale);
  ctx.bezierCurveTo(13.19 * scale, 13.6 * scale, 14.79 * scale, 14 * scale, 16.45 * scale, 14 * scale);
  ctx.bezierCurveTo(17.59 * scale, 14 * scale, 18.65 * scale, 13.81 * scale, 19.69 * scale, 13.43 * scale);
  ctx.bezierCurveTo(19.88 * scale, 13.36 * scale, 20 * scale, 13.18 * scale, 20 * scale, 12.98 * scale);
  ctx.lineTo(20 * scale, 1.19 * scale);
  ctx.bezierCurveTo(20 * scale, 1.06 * scale, 19.83 * scale, 0.93 * scale, 19.66 * scale, 0.99 * scale);
  ctx.bezierCurveTo(18.63 * scale, 1.38 * scale, 17.58 * scale, 1.56 * scale, 16.45 * scale, 1.56 * scale);
  ctx.bezierCurveTo(14.82 * scale, 1.56 * scale, 13.23 * scale, 1.17 * scale, 11.69 * scale, 0.79 * scale);
  ctx.bezierCurveTo(10.14 * scale, 0.4 * scale, 8.53 * scale, 0, 6.87 * scale, 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
