import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { useTranslation } from '../services/i18n';

/**
 * TradingView v29.4.0 PriceScaleMode values (`charting_library.d.ts` L483).
 */
export const PRICE_SCALE_MODE = {
  Regular: 0,
  Logarithmic: 1,
  Percentage: 2,
  IndexedTo100: 3,
} as const;

export type ChartPriceScaleMode = (typeof PRICE_SCALE_MODE)[keyof typeof PRICE_SCALE_MODE];

export type ChartContextMenuZone = 'pane' | 'price-axis' | 'time-axis' | 'drawing';

export type MagnetMode = 'off' | 'weak' | 'strong';

export type ChartContextMenuAction =
  // Pane actions (INTER06)
  | 'reset-chart-view'
  | 'add-alert-at-price'
  | 'copy-price'
  | 'toggle-magnet'
  | 'paste-drawings'
  | 'remove-all-drawings'
  | 'remove-all-indicators'
  | 'open-settings'
  // Price-axis actions (AXIS06)
  | 'price-scale-regular'
  | 'price-scale-log'
  | 'price-scale-percentage'
  | 'price-scale-indexed-100'
  | 'invert-scale'
  | 'auto-scale'
  | 'lock-price-to-bar-ratio'
  | 'reset-price-scale'
  // Time-axis actions (INTER06)
  | 'reset-time-scale'
  | 'go-to-date'
  | 'open-timezone-selector'
  // Drawing actions (INTER06)
  | 'drawing-settings'
  | 'drawing-clone'
  | 'drawing-bring-to-front'
  | 'drawing-send-to-back'
  | 'drawing-toggle-lock'
  | 'drawing-hide'
  | 'drawing-delete';

export interface ChartContextMenuItem {
  id: string;
  kind: 'action' | 'checkbox' | 'separator';
  label?: string;
  action?: ChartContextMenuAction;
  checked?: boolean;
  disabled?: boolean;
  shortcut?: string;
  danger?: boolean;
}

export interface ChartContextMenuState {
  /** Price at the right-click coordinate (used for Add Alert / Copy Price). */
  contextPrice?: number | null;
  /** Optional custom price formatter for context menu labels. */
  formatPrice?: (price: number) => string;
  magnetMode?: MagnetMode;
  canPasteDrawings?: boolean;
  hasDrawings?: boolean;
  hasIndicators?: boolean;
  priceScaleMode?: ChartPriceScaleMode;
  invertedScale?: boolean;
  autoScale?: boolean;
  lockPriceToBarRatio?: boolean;
  timezone?: string;
  drawingId?: string | null;
  drawingLocked?: boolean;
  drawingHidden?: boolean;
}

export interface MenuPoint {
  x: number;
  y: number;
}

export interface MenuSize {
  width: number;
  height: number;
}

export interface ClampedMenuPosition {
  left: number;
  top: number;
  maxHeight?: number;
}

export interface RustContextMenuBridge {
  build_context_menu_items?: (
    zone: string,
    locale: string,
    formatted_price: string | null | undefined,
    has_price: boolean,
    magnet_mode: number,
    can_paste_drawings: boolean,
    has_drawings: boolean,
    has_indicators: boolean,
    timezone: string | null | undefined,
    drawing_locked: boolean,
    drawing_hidden: boolean,
  ) => ChartContextMenuItem[];
  context_menu_aria_label?: (zone: string, locale: string) => string;
}

export interface ChartContextMenuProps {
  open: boolean;
  zone: ChartContextMenuZone;
  position: MenuPoint;
  state?: ChartContextMenuState;
  theme?: 'dark' | 'light';
  locale?: 'en' | 'zh';
  rustChart?: RustContextMenuBridge | null;
  /** Optional extra items or filter hook aligned with TV context_menu.items_processor. */
  itemsProcessor?: (items: ChartContextMenuItem[], zone: ChartContextMenuZone) => ChartContextMenuItem[];
  onAction: (action: ChartContextMenuAction, context: { zone: ChartContextMenuZone; state: ChartContextMenuState }) => void;
  onClose: () => void;
  /** Optional viewport dimensions override (useful for testing or embedded containers). */
  viewport?: MenuSize;
  /** Restore focus to the element that was active before the menu opened (TV ContextMenuRenderer._returnFocus). */
  returnFocus?: boolean;
}

export function nextMagnetMode(current: MagnetMode = 'off'): MagnetMode {
  if (current === 'off') return 'weak';
  if (current === 'weak') return 'strong';
  return 'off';
}

function formatMagnetLabel(mode: MagnetMode, locale: 'en' | 'zh' = 'en'): string {
  if (locale === 'zh') {
    switch (mode) {
      case 'weak':
        return '磁铁模式：弱磁';
      case 'strong':
        return '磁铁模式：强磁';
      default:
        return '磁铁模式：关闭';
    }
  }
  switch (mode) {
    case 'weak':
      return 'Magnet Mode: Weak';
    case 'strong':
      return 'Magnet Mode: Strong';
    default:
      return 'Magnet Mode: Off';
  }
}

function defaultFormatPrice(price: number): string {
  if (!Number.isFinite(price)) return '';
  if (Math.abs(price) >= 1000) return price.toFixed(2);
  if (Math.abs(price) >= 1) return price.toFixed(4).replace(/\.?0+$/, '');
  return price.toPrecision(4);
}

/**
 * Viewport-clamping geometry modeled after TradingView v29.4.0 `ContextMenuRenderer.show()`.
 * Prefers opening to the right/below the pointer, flips when overflowing, and clamps inside margin.
 */
export function clampMenuPosition(
  anchor: MenuPoint,
  menuSize: MenuSize,
  viewport: MenuSize,
  margin = 8,
): ClampedMenuPosition {
  const safeMargin = Math.max(0, margin);
  const availW = Math.max(0, viewport.width);
  const availH = Math.max(0, viewport.height);
  const w = Math.max(0, menuSize.width);
  const h = Math.max(0, menuSize.height);

  let left = anchor.x;
  if (left + w + safeMargin > availW) {
    const flippedLeft = anchor.x - w;
    left = flippedLeft >= safeMargin ? flippedLeft : Math.max(safeMargin, availW - w - safeMargin);
  }
  left = Math.max(safeMargin, left);

  let top = anchor.y;
  let maxHeight: number | undefined;
  if (top + h + safeMargin > availH) {
    const flippedTop = anchor.y - h;
    if (flippedTop >= safeMargin) {
      top = flippedTop;
    } else {
      top = Math.max(safeMargin, availH - h - safeMargin);
    }
  }
  top = Math.max(safeMargin, top);

  const availableVertical = Math.max(0, availH - top - safeMargin);
  if (h > availableVertical && availableVertical > 0) {
    maxHeight = availableVertical;
  }

  return maxHeight !== undefined ? { left, top, maxHeight } : { left, top };
}

/**
 * Builds the canonical TradingView v29.4.0 context menu items for each of the 4 hit zones.
 */
export function buildContextMenuItems(
  zone: ChartContextMenuZone,
  state: ChartContextMenuState = {},
  locale: 'en' | 'zh' = 'en',
): ChartContextMenuItem[] {
  const isZh = locale === 'zh';
  switch (zone) {
    case 'pane': {
      const hasPrice = typeof state.contextPrice === 'number' && Number.isFinite(state.contextPrice);
      const formattedPrice = hasPrice
        ? (state.formatPrice ?? defaultFormatPrice)(state.contextPrice as number)
        : '';
      const magnetMode: MagnetMode = state.magnetMode ?? 'off';

      return [
        { id: 'reset-chart-view', kind: 'action', label: isZh ? '重置图表视图' : 'Reset Chart View', action: 'reset-chart-view', shortcut: 'Alt+R' },
        {
          id: 'add-alert-at-price',
          kind: 'action',
          label: formattedPrice
            ? (isZh ? `在 ${formattedPrice} 添加警报` : `Add Alert at ${formattedPrice}`)
            : (isZh ? '在此价格添加警报' : 'Add Alert at Price'),
          action: 'add-alert-at-price',
          shortcut: 'Alt+A',
        },
        { id: 'sep-pane-1', kind: 'separator' },
        {
          id: 'copy-price',
          kind: 'action',
          label: formattedPrice
            ? (isZh ? `复制价格 (${formattedPrice})` : `Copy Price (${formattedPrice})`)
            : (isZh ? '复制价格' : 'Copy Price'),
          action: 'copy-price',
          disabled: !hasPrice,
        },
        {
          id: 'toggle-magnet',
          kind: 'checkbox',
          label: formatMagnetLabel(magnetMode, locale),
          action: 'toggle-magnet',
          checked: magnetMode !== 'off',
        },
        { id: 'sep-pane-2', kind: 'separator' },
        {
          id: 'paste-drawings',
          kind: 'action',
          label: isZh ? '粘贴' : 'Paste',
          action: 'paste-drawings',
          shortcut: 'Ctrl+V',
          disabled: !state.canPasteDrawings,
        },
        {
          id: 'remove-all-drawings',
          kind: 'action',
          label: isZh ? '删除所有绘图' : 'Remove All Drawings',
          action: 'remove-all-drawings',
          disabled: !state.hasDrawings,
          danger: true,
        },
        {
          id: 'remove-all-indicators',
          kind: 'action',
          label: isZh ? '删除所有指标' : 'Remove All Indicators',
          action: 'remove-all-indicators',
          disabled: !state.hasIndicators,
          danger: true,
        },
        { id: 'sep-pane-3', kind: 'separator' },
        { id: 'open-settings', kind: 'action', label: isZh ? '设置…' : 'Settings...', action: 'open-settings' },
      ];
    }

    case 'price-axis': {
      const mode = state.priceScaleMode ?? PRICE_SCALE_MODE.Regular;
      return [
        {
          id: 'price-scale-regular',
          kind: 'checkbox',
          label: isZh ? '常规坐标' : 'Regular',
          action: 'price-scale-regular',
          checked: mode === PRICE_SCALE_MODE.Regular,
        },
        {
          id: 'price-scale-log',
          kind: 'checkbox',
          label: isZh ? '对数坐标' : 'Logarithmic',
          action: 'price-scale-log',
          checked: mode === PRICE_SCALE_MODE.Logarithmic,
          shortcut: 'Alt+L',
        },
        {
          id: 'price-scale-percentage',
          kind: 'checkbox',
          label: isZh ? '百分比坐标' : 'Percentage',
          action: 'price-scale-percentage',
          checked: mode === PRICE_SCALE_MODE.Percentage,
          shortcut: 'Alt+P',
        },
        {
          id: 'price-scale-indexed-100',
          kind: 'checkbox',
          label: isZh ? '基准 100' : 'Indexed to 100',
          action: 'price-scale-indexed-100',
          checked: mode === PRICE_SCALE_MODE.IndexedTo100,
        },
        { id: 'sep-price-1', kind: 'separator' },
        {
          id: 'invert-scale',
          kind: 'checkbox',
          label: isZh ? '翻转坐标' : 'Invert Scale',
          action: 'invert-scale',
          checked: Boolean(state.invertedScale),
          shortcut: 'Alt+I',
        },
        {
          id: 'auto-scale',
          kind: 'checkbox',
          label: isZh ? '自动（适应屏幕数据）' : 'Auto (Fits Data to Screen)',
          action: 'auto-scale',
          checked: state.autoScale !== false,
        },
        {
          id: 'lock-price-to-bar-ratio',
          kind: 'checkbox',
          label: isZh ? '锁定价格与 K 线比例' : 'Lock Price to Bar Ratio',
          action: 'lock-price-to-bar-ratio',
          checked: Boolean(state.lockPriceToBarRatio),
        },
        { id: 'sep-price-2', kind: 'separator' },
        {
          id: 'reset-price-scale',
          kind: 'action',
          label: isZh ? '重置价格坐标' : 'Reset Price Scale',
          action: 'reset-price-scale',
          shortcut: 'Alt+R',
        },
      ];
    }

    case 'time-axis': {
      return [
        { id: 'reset-time-scale', kind: 'action', label: isZh ? '重置时间坐标' : 'Reset Time Scale', action: 'reset-time-scale' },
        { id: 'go-to-date', kind: 'action', label: isZh ? '跳转到日期…' : 'Go to Date...', action: 'go-to-date', shortcut: 'Alt+G' },
        { id: 'sep-time-1', kind: 'separator' },
        {
          id: 'open-timezone-selector',
          kind: 'action',
          label: state.timezone
            ? (isZh ? `时区 (${state.timezone})` : `Timezone (${state.timezone})`)
            : (isZh ? '时区…' : 'Timezone...'),
          action: 'open-timezone-selector',
        },
      ];
    }

    case 'drawing': {
      const locked = Boolean(state.drawingLocked);
      const hidden = Boolean(state.drawingHidden);
      return [
        { id: 'drawing-settings', kind: 'action', label: isZh ? '设置…' : 'Settings...', action: 'drawing-settings' },
        { id: 'drawing-clone', kind: 'action', label: isZh ? '克隆' : 'Clone', action: 'drawing-clone', shortcut: 'Ctrl+D' },
        { id: 'sep-drawing-1', kind: 'separator' },
        { id: 'drawing-bring-to-front', kind: 'action', label: isZh ? '置于顶层' : 'Bring to Front', action: 'drawing-bring-to-front' },
        { id: 'drawing-send-to-back', kind: 'action', label: isZh ? '置于底层' : 'Send to Back', action: 'drawing-send-to-back' },
        { id: 'sep-drawing-2', kind: 'separator' },
        {
          id: 'drawing-toggle-lock',
          kind: 'checkbox',
          label: locked ? (isZh ? '解锁' : 'Unlock') : (isZh ? '锁定' : 'Lock'),
          action: 'drawing-toggle-lock',
          checked: locked,
        },
        {
          id: 'drawing-hide',
          kind: 'checkbox',
          label: hidden ? (isZh ? '显示' : 'Show') : (isZh ? '隐藏' : 'Hide'),
          action: 'drawing-hide',
          checked: hidden,
        },
        { id: 'sep-drawing-3', kind: 'separator' },
        {
          id: 'drawing-delete',
          kind: 'action',
          label: isZh ? '删除' : 'Delete',
          action: 'drawing-delete',
          shortcut: 'Del',
          disabled: locked,
          danger: true,
        },
      ];
    }
  }
}

export function isMenuItemFocusable(item: ChartContextMenuItem): boolean {
  return item.kind !== 'separator' && !item.disabled;
}

/**
 * Pure keyboard focus traversal helper (ArrowDown, ArrowUp, Home, End) skipping separators and disabled items.
 */
export function getNextFocusableMenuIndex(
  items: readonly ChartContextMenuItem[],
  currentIndex: number,
  direction: 'next' | 'prev' | 'first' | 'last',
): number {
  const count = items.length;
  if (count === 0) return -1;

  if (direction === 'first') {
    for (let i = 0; i < count; i++) {
      if (isMenuItemFocusable(items[i])) return i;
    }
    return -1;
  }

  if (direction === 'last') {
    for (let i = count - 1; i >= 0; i--) {
      if (isMenuItemFocusable(items[i])) return i;
    }
    return -1;
  }

  const step = direction === 'next' ? 1 : -1;
  let start = currentIndex;
  if (start < 0 || start >= count) {
    start = direction === 'next' ? -1 : count;
  }

  for (let offset = 1; offset <= count; offset++) {
    const idx = (start + step * offset + count * 2) % count;
    if (isMenuItemFocusable(items[idx])) return idx;
  }
  return -1;
}

const ZONE_ARIA_LABEL: Record<'en' | 'zh', Record<ChartContextMenuZone, string>> = {
  en: {
    pane: 'Chart pane menu',
    'price-axis': 'Price scale menu',
    'time-axis': 'Time scale menu',
    drawing: 'Drawing object menu',
  },
  zh: {
    pane: '图表窗格菜单',
    'price-axis': '价格坐标菜单',
    'time-axis': '时间坐标菜单',
    drawing: '绘图对象菜单',
  },
};

const DEFAULT_ESTIMATED_MENU_SIZE: MenuSize = { width: 240, height: 320 };

export const ChartContextMenu: React.FC<ChartContextMenuProps> = ({
  open,
  zone,
  position,
  state = {},
  theme = 'dark',
  locale,
  rustChart,
  itemsProcessor,
  onAction,
  onClose,
  viewport,
  returnFocus = true,
}) => {
  const { locale: storeLocale } = useTranslation();
  const activeLocale = locale ?? storeLocale;
  const menuRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  const items = useMemo(() => {
    let base: ChartContextMenuItem[];
    if (rustChart && typeof rustChart.build_context_menu_items === 'function') {
      const hasPrice = typeof state.contextPrice === 'number' && Number.isFinite(state.contextPrice);
      const formattedPrice = hasPrice
        ? (state.formatPrice ?? defaultFormatPrice)(state.contextPrice as number)
        : null;
      const magnetCode = state.magnetMode === 'weak' ? 1 : state.magnetMode === 'strong' ? 2 : 0;
      base = rustChart.build_context_menu_items(
        zone,
        activeLocale,
        formattedPrice,
        hasPrice,
        magnetCode,
        Boolean(state.canPasteDrawings),
        Boolean(state.hasDrawings),
        Boolean(state.hasIndicators),
        state.timezone ?? null,
        Boolean(state.drawingLocked),
        Boolean(state.drawingHidden),
      );
    } else {
      base = buildContextMenuItems(zone, state, activeLocale);
    }
    return itemsProcessor ? itemsProcessor(base, zone) : base;
  }, [zone, state, activeLocale, rustChart, itemsProcessor]);

  const [focusedIndex, setFocusedIndex] = useState<number>(() =>
    getNextFocusableMenuIndex(items, -1, 'first'),
  );
  const [measuredSize, setMeasuredSize] = useState<MenuSize>(DEFAULT_ESTIMATED_MENU_SIZE);

  // Capture previously focused element when opening, restore when closing (TV ContextMenuRenderer).
  useEffect(() => {
    if (!open) return;
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      previouslyFocusedRef.current = document.activeElement;
    }
    setFocusedIndex(getNextFocusableMenuIndex(items, -1, 'first'));

    return () => {
      if (returnFocus && previouslyFocusedRef.current && previouslyFocusedRef.current.isConnected) {
        previouslyFocusedRef.current.focus({ preventScroll: true });
      }
      previouslyFocusedRef.current = null;
    };
  }, [open, zone, returnFocus, items]);

  // Measure rendered menu dimensions so clamping is exact.
  useLayoutEffect(() => {
    if (!open || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setMeasuredSize((prev) =>
        Math.abs(prev.width - rect.width) > 1 || Math.abs(prev.height - rect.height) > 1
          ? { width: rect.width, height: rect.height }
          : prev,
      );
    }
  }, [open, items]);

  // Move DOM focus to the active menu item.
  useEffect(() => {
    if (!open || focusedIndex < 0) return;
    itemRefs.current[focusedIndex]?.focus({ preventScroll: true });
  }, [open, focusedIndex]);

  // Outside click / touch / resize / blur dismissal (aligned with TV addOutsideEventListener).
  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const openedAt = typeof performance !== 'undefined' ? performance.now() : 0;

    const handleOutside = (event: MouseEvent | TouchEvent) => {
      if (event.timeStamp && event.timeStamp < openedAt) return;
      const target = event.target as Node | null;
      if (menuRef.current && target && menuRef.current.contains(target)) return;
      onClose();
    };

    const handleWindowDismiss = () => onClose();

    document.addEventListener('mousedown', handleOutside, false);
    document.addEventListener('touchstart', handleOutside, false);
    window.addEventListener('resize', handleWindowDismiss);
    window.addEventListener('blur', handleWindowDismiss);

    return () => {
      document.removeEventListener('mousedown', handleOutside, false);
      document.removeEventListener('touchstart', handleOutside, false);
      window.removeEventListener('resize', handleWindowDismiss);
      window.removeEventListener('blur', handleWindowDismiss);
    };
  }, [open, onClose]);

  const invokeItem = useCallback(
    (item: ChartContextMenuItem) => {
      if (!isMenuItemFocusable(item) || !item.action) return;
      onAction(item.action, { zone, state });
      onClose();
    },
    [onAction, onClose, zone, state],
  );

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      switch (event.key) {
        case 'Escape':
          event.preventDefault();
          event.stopPropagation();
          onClose();
          break;
        case 'ArrowDown':
          event.preventDefault();
          setFocusedIndex((prev) => getNextFocusableMenuIndex(items, prev, 'next'));
          break;
        case 'ArrowUp':
          event.preventDefault();
          setFocusedIndex((prev) => getNextFocusableMenuIndex(items, prev, 'prev'));
          break;
        case 'Home':
          event.preventDefault();
          setFocusedIndex(getNextFocusableMenuIndex(items, -1, 'first'));
          break;
        case 'End':
          event.preventDefault();
          setFocusedIndex(getNextFocusableMenuIndex(items, -1, 'last'));
          break;
        case 'Enter':
        case ' ': {
          event.preventDefault();
          const current = focusedIndex >= 0 ? items[focusedIndex] : undefined;
          if (current) invokeItem(current);
          break;
        }
        case 'Tab':
          event.preventDefault();
          onClose();
          break;
      }
    },
    [focusedIndex, invokeItem, items, onClose],
  );

  if (!open) return null;

  const resolvedViewport: MenuSize = viewport ?? (
    typeof window !== 'undefined'
      ? { width: window.innerWidth, height: window.innerHeight }
      : { width: 1280, height: 720 }
  );
  const clamped = clampMenuPosition(position, measuredSize, resolvedViewport, 8);

  const isDark = theme === 'dark';
  const surfaceClass = isDark
    ? 'bg-[#1e222d] border-[#2a2e39] text-[#d1d4dc] shadow-xl shadow-black/50'
    : 'bg-white border-[#e0e3eb] text-[#131722] shadow-lg shadow-black/15';
  const separatorClass = isDark ? 'bg-[#2a2e39]' : 'bg-[#e0e3eb]';
  const shortcutClass = isDark ? 'text-[#787b86]' : 'text-[#6a6d78]';

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={rustChart && typeof rustChart.context_menu_aria_label === 'function'
        ? rustChart.context_menu_aria_label(zone, activeLocale)
        : ZONE_ARIA_LABEL[activeLocale][zone]}
      data-name="chart-context-menu"
      data-zone={zone}
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        position: 'fixed',
        left: `${clamped.left}px`,
        top: `${clamped.top}px`,
        maxHeight: clamped.maxHeight !== undefined ? `${clamped.maxHeight}px` : undefined,
        zIndex: 150,
      }}
      className={`min-w-[220px] max-w-[300px] overflow-y-auto rounded-md border py-1 text-[13px] select-none outline-none ${surfaceClass}`}
    >
      {items.map((item, index) => {
        if (item.kind === 'separator') {
          return (
            <div
              key={item.id}
              role="separator"
              className={`my-1 h-px w-full ${separatorClass}`}
            />
          );
        }

        const isCheckbox = item.kind === 'checkbox';
        const isFocused = index === focusedIndex;
        const itemTextClass = item.disabled
          ? isDark
            ? 'text-[#50535e] cursor-not-allowed'
            : 'text-[#b2b5be] cursor-not-allowed'
          : item.danger
            ? isDark
              ? 'text-[#f23645] hover:bg-[#2a2e39] focus:bg-[#2a2e39]'
              : 'text-[#cc2f3c] hover:bg-[#f0f3fa] focus:bg-[#f0f3fa]'
            : isDark
              ? 'text-[#d1d4dc] hover:bg-[#2a2e39] focus:bg-[#2a2e39]'
              : 'text-[#131722] hover:bg-[#f0f3fa] focus:bg-[#f0f3fa]';

        return (
          <button
            key={item.id}
            ref={(el) => {
              itemRefs.current[index] = el;
            }}
            type="button"
            role={isCheckbox ? 'menuitemcheckbox' : 'menuitem'}
            aria-checked={isCheckbox ? Boolean(item.checked) : undefined}
            aria-disabled={item.disabled || undefined}
            disabled={item.disabled}
            tabIndex={isFocused ? 0 : -1}
            data-action={item.action}
            onMouseEnter={() => {
              if (isMenuItemFocusable(item)) setFocusedIndex(index);
            }}
            onClick={() => invokeItem(item)}
            className={`flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left transition-colors outline-none ${itemTextClass}`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center">
                {isCheckbox && item.checked ? (
                  <Check className="h-3.5 w-3.5 text-[#2962ff]" aria-hidden="true" />
                ) : null}
              </span>
              <span className="truncate">{item.label}</span>
            </span>
            {item.shortcut ? (
              <span className={`shrink-0 text-[11px] font-mono ${shortcutClass}`}>
                {item.shortcut}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
};
