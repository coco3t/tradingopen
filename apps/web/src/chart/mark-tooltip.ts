import type { BarMark, MarkId, TimescaleMark } from './mark-session';

/** Tooltip coordinates and bounds use the same CSS pixel space as the host. */
export interface TooltipPoint { x: number; y: number }
export interface TooltipBounds { x: number; y: number; width: number; height: number }
export interface TooltipSize { width: number; height: number }
export interface TooltipPosition extends TooltipPoint {}

export type MarkTooltipTarget =
  | { channel: 'bar'; mark: Pick<BarMark, 'text'> }
  | { channel: 'timescale'; mark: Pick<TimescaleMark, 'tooltip'> };

const finite = (n: number) => Number.isFinite(n);

/** Return the provider tooltip as plain text; no HTML parsing or coercion is used. */
export function getMarkTooltipText(target: MarkTooltipTarget): string {
  if (target.channel === 'bar') return typeof target.mark.text === 'string' ? target.mark.text : '';
  return Array.isArray(target.mark.tooltip)
    ? target.mark.tooltip.filter((line): line is string => typeof line === 'string').join('\n')
    : '';
}

/** Keep provider text verbatim; provide a label only when keyboard help is empty. */
export function getKeyboardMarkTooltipTarget(
  target: MarkTooltipTarget,
  label: string,
  id: MarkId,
  locale: 'zh' | 'en',
): MarkTooltipTarget {
  if (getMarkTooltipText(target).trim()) return target;
  const readableLabel = label.trim();
  const fallback = readableLabel
    ? (locale === 'zh' ? `${readableLabel}（编号 ${id}）` : `${readableLabel} (ID ${id})`)
    : (locale === 'zh' ? `标记编号 ${id}` : `Marker ID ${id}`);
  return target.channel === 'bar'
    ? { channel: 'bar', mark: { text: fallback } }
    : { channel: 'timescale', mark: { tooltip: [fallback] } };
}

/**
 * Position below/right of the anchor where possible, flip above on vertical
 * overflow, then clamp both axes to the supplied host-local bounds.
 */
export function positionMarkTooltip(
  anchor: TooltipPoint,
  size: TooltipSize,
  bounds: TooltipBounds,
  gap = 10,
  padding = 6,
): TooltipPosition | null {
  if (![anchor.x, anchor.y, size.width, size.height, bounds.x, bounds.y, bounds.width, bounds.height, gap, padding].every(finite)) return null;
  if (size.width < 0 || size.height < 0 || bounds.width <= 0 || bounds.height <= 0 || gap < 0 || padding < 0) return null;

  const inset = Math.min(padding, bounds.width / 2, bounds.height / 2);
  const left = bounds.x + inset;
  const top = bounds.y + inset;
  const right = bounds.x + bounds.width - inset;
  const bottom = bounds.y + bounds.height - inset;
  const width = Math.min(size.width, Math.max(0, right - left));
  const height = Math.min(size.height, Math.max(0, bottom - top));

  let x = anchor.x + gap;
  let y = anchor.y + gap;
  if (y + height > bottom) y = anchor.y - height - gap;
  x = Math.max(left, Math.min(x, right - width));
  y = Math.max(top, Math.min(y, bottom - height));
  return { x, y };
}

/** Small DOM surface to keep interaction logic directly testable. */
export interface MarkTooltipSurface {
  textContent: string | null;
  hidden: boolean;
  style: CSSStyleDeclaration;
  getBoundingClientRect(): Pick<DOMRect, 'width' | 'height'>;
  remove?(): void;
}

/**
 * Controls one tooltip element. Call showFromPointer/showFromKeyboard after
 * resolving the mark hit, and hide on pointer leave, blur, or Escape.
 */
export class MarkTooltipController {
  constructor(private readonly element: MarkTooltipSurface) {
    this.element.hidden = true;
  }

  showFromPointer(target: MarkTooltipTarget, anchor: TooltipPoint, bounds: TooltipBounds): boolean {
    return this.show(target, anchor, bounds);
  }

  showFromKeyboard(target: MarkTooltipTarget, anchor: TooltipPoint, bounds: TooltipBounds): boolean {
    return this.show(target, anchor, bounds);
  }

  handlePointerLeave(): void { this.hide(); }
  handleBlur(): void { this.hide(); }

  /** Returns true when Escape was handled. */
  handleKeyDown(key: string): boolean {
    if (key !== 'Escape') return false;
    this.hide();
    return true;
  }

  hide(): void {
    this.element.hidden = true;
    this.element.textContent = '';
  }

  destroy(): void { this.hide(); this.element.remove?.(); }

  private show(target: MarkTooltipTarget, anchor: TooltipPoint, bounds: TooltipBounds): boolean {
    const text = getMarkTooltipText(target);
    if (!text.trim()) {
      this.hide();
      return false;
    }

    // textContent is intentional: provider values are displayed literally.
    this.element.textContent = text;
    this.element.hidden = false;
    this.element.style.visibility = 'hidden';
    this.element.style.maxWidth = `${Math.max(0, bounds.width - 12)}px`;
    this.element.style.maxHeight = `${Math.max(0, bounds.height - 12)}px`;
    const rect = this.element.getBoundingClientRect();
    const position = positionMarkTooltip(anchor, rect, bounds);
    if (!position) {
      this.hide();
      return false;
    }
    this.element.style.left = `${position.x}px`;
    this.element.style.top = `${position.y}px`;
    this.element.style.visibility = 'visible';
    return true;
  }
}

/** Create the accessible, non-intercepting text tooltip inside a positioned host. */
export function createMarkTooltip(host: HTMLElement): MarkTooltipController {
  const element = host.ownerDocument.createElement('div');
  element.setAttribute('role', 'tooltip');
  element.setAttribute('aria-live', 'polite');
  element.setAttribute('aria-atomic', 'true');
  element.style.position = 'absolute';
  element.style.zIndex = '40';
  element.style.pointerEvents = 'none';
  element.style.whiteSpace = 'pre-wrap';
  element.style.overflowWrap = 'anywhere';
  element.style.overflow = 'auto';
  element.style.padding = '6px 8px';
  element.style.borderRadius = '4px';
  element.style.background = 'rgba(20, 24, 32, 0.96)';
  element.style.color = '#f5f7fa';
  element.style.font = '12px/1.4 sans-serif';
  element.style.boxShadow = '0 2px 8px rgba(0, 0, 0, 0.28)';
  element.hidden = true;
  host.appendChild(element);
  return new MarkTooltipController(element);
}
