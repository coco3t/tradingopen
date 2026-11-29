import type { MarkChannel, MarkId } from './mark-session';

/** A mark entry plus the value the caller needs to display its tooltip. */
export interface NavigableMark<T> {
  channel: MarkChannel;
  id: MarkId;
  time: number;
  value: T;
}

export type MarkNavigationResult<T> =
  | { handled: false }
  | { handled: true; item: NavigableMark<T> | null };

function markKey(mark: Pick<NavigableMark<unknown>, 'channel' | 'id'>): string {
  return `${mark.channel}:${typeof mark.id}:${String(mark.id)}`;
}

/** True when the full circular mark geometry is visible within its clip. */
export function markFitsClip(
  x: number,
  y: number,
  radius: number,
  clip: { x: number; y: number; width: number; height: number },
): boolean {
  return [x, y, radius, clip.x, clip.y, clip.width, clip.height].every(Number.isFinite) && radius >= 0 &&
    x - radius >= clip.x && x + radius <= clip.x + clip.width &&
    y - radius >= clip.y && y + radius <= clip.y + clip.height;
}

/** Activate the current mark with Enter or Space, preserving its provider ID. */
export function activateNavigableMarkByKey<T>(
  key: string,
  item: NavigableMark<T> | null,
  dispatch: (channel: MarkChannel, id: MarkId) => boolean,
): { handled: boolean; dispatched: boolean } {
  if (!item || (key !== 'Enter' && key !== ' ' && key !== 'Space' && key !== 'Spacebar')) {
    return { handled: false, dispatched: false };
  }
  return { handled: true, dispatched: dispatch(item.channel, item.id) };
}

/**
 * Maintains a chronological keyboard cursor across bar and time-scale marks.
 * Callers own focus and rendering; this class only resolves navigation state.
 */
export class MarkKeyboardNavigator<T> {
  private items: NavigableMark<T>[] = [];
  private activeKey: string | null = null;

  setItems(items: readonly NavigableMark<T>[]): void {
    const activeKey = this.activeKey;
    const unique = new Map<string, { item: NavigableMark<T>; order: number }>();
    items.forEach((item, order) => {
      if (!Number.isFinite(item.time)) return;
      const key = markKey(item);
      if (!unique.has(key)) unique.set(key, { item, order });
    });

    this.items = [...unique.values()]
      .sort((a, b) => a.item.time - b.item.time ||
        (a.item.channel === b.item.channel ? a.order - b.order : a.item.channel === 'bar' ? -1 : 1))
      .map(entry => entry.item);
    this.activeKey = activeKey && this.items.some(item => markKey(item) === activeKey)
      ? activeKey
      : null;
  }

  getActive(): NavigableMark<T> | null {
    return this.items.find(item => markKey(item) === this.activeKey) ?? null;
  }

  clear(): void {
    this.activeKey = null;
  }

  handleKey(key: string): MarkNavigationResult<T> {
    if (key === 'Escape') {
      if (!this.activeKey) return { handled: false };
      this.clear();
      return { handled: true, item: null };
    }
    if (!this.items.length) return { handled: false };

    const currentIndex = this.items.findIndex(item => markKey(item) === this.activeKey);
    let nextIndex: number;
    if (key === 'Home') nextIndex = 0;
    else if (key === 'End') nextIndex = this.items.length - 1;
    else if (key === 'ArrowRight' || key === 'ArrowDown') {
      nextIndex = currentIndex < 0 ? 0 : Math.min(currentIndex + 1, this.items.length - 1);
    } else if (key === 'ArrowLeft' || key === 'ArrowUp') {
      nextIndex = currentIndex < 0 ? this.items.length - 1 : Math.max(currentIndex - 1, 0);
    } else {
      return { handled: false };
    }

    const item = this.items[nextIndex];
    this.activeKey = markKey(item);
    return { handled: true, item };
  }
}
