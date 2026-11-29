import { useEffect, useRef, useState } from 'react';
import { Anchor, ChevronDown, ChevronUp, ChevronsDown, ChevronsUp, Copy, Eye, EyeOff, GripVertical, Lock, MoreHorizontal, MoveDiagonal, Pencil, Settings2, Trash2, Unlock } from 'lucide-react';
import { useTranslation } from '../services/i18n';
import { supportsDrawingFillProperties, supportsDrawingLineProperties, supportsDrawingProperties, type ChartDrawing } from './DrawingToolbar';

export interface FloatingToolbarPosition { left: number; top: number }
export interface FloatingToolbarViewport { width: number; height: number }
export interface FloatingToolbarSize { width: number; height: number }

export const positionStorage = {
  get(key: string): FloatingToolbarPosition | null {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<FloatingToolbarPosition>;
      return Number.isFinite(parsed.left) && Number.isFinite(parsed.top)
        ? { left: Number(parsed.left), top: Number(parsed.top) }
        : null;
    } catch { return null; }
  },
  set(key: string, position: FloatingToolbarPosition): void {
    if (typeof window === 'undefined') return;
    try { window.localStorage.setItem(key, JSON.stringify(position)); } catch { /* storage unavailable */ }
  },
};

export function getSelectedDrawingToolbarStorageKey(chartId: string, drawingId: string): string {
  return `tradingopen:selected-drawing-toolbar:${encodeURIComponent(chartId)}:${encodeURIComponent(drawingId)}`;
}

export function defaultPosition(position: Partial<FloatingToolbarPosition>): FloatingToolbarPosition {
  return {
    left: Number.isFinite(position.left) ? Number(position.left) : 8,
    top: Number.isFinite(position.top) ? Number(position.top) : 8,
  };
}

export function checkPosition(position: FloatingToolbarPosition, viewport: FloatingToolbarViewport, size: FloatingToolbarSize = { width: 0, height: 0 }, margin = 8): FloatingToolbarPosition {
  const safe = defaultPosition(position);
  if (!Number.isFinite(viewport.width) || !Number.isFinite(viewport.height) || viewport.width <= 0 || viewport.height <= 0) return safe;
  const min = Math.max(0, margin);
  const maxLeft = Math.max(min, viewport.width - Math.max(0, size.width) - min);
  const maxTop = Math.max(min, viewport.height - Math.max(0, size.height) - min);
  return { left: Math.min(maxLeft, Math.max(min, safe.left)), top: Math.min(maxTop, Math.max(min, safe.top)) };
}

interface SelectedDrawingToolbarProps {
  drawing: ChartDrawing;
  position: FloatingToolbarPosition;
  chartId?: string;
  onApplyStyle: (drawing: ChartDrawing) => void;
  onEditProperties: () => void;
  onToggleLock: () => void;
  onToggleVisibility: () => void;
  onClone: () => void;
  onDelete: () => void;
  onSaveTemplate: () => void;
  onBringToFront?: () => void;
  onSendToBack?: () => void;
  onBringForward?: () => void;
  onSendBackward?: () => void;
  onAlign45?: () => void;
  canAlign45?: boolean;
  onToggleAnchor?: () => void;
}

export function SelectedDrawingToolbar({ drawing, position, chartId = 'default', onApplyStyle, onEditProperties, onToggleLock, onToggleVisibility, onClone, onDelete, onSaveTemplate, onBringToFront, onSendToBack, onBringForward, onSendBackward, onAlign45, canAlign45 = false, onToggleAnchor }: SelectedDrawingToolbarProps) {
  const { locale } = useTranslation();
  const [styleOpen, setStyleOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [draft, setDraft] = useState(drawing);
  const storageKey = getSelectedDrawingToolbarStorageKey(chartId, drawing.id);
  const [toolbarPosition, setToolbarPosition] = useState<FloatingToolbarPosition>(() => positionStorage.get(storageKey) ?? defaultPosition(position));
  const toolbarPositionRef = useRef(toolbarPosition);
  toolbarPositionRef.current = toolbarPosition;
  const positionRef = useRef(position);
  positionRef.current = position;
  const hasSavedPositionRef = useRef(positionStorage.get(storageKey) !== null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; left: number; top: number } | null>(null);
  const isZh = locale === 'zh';
  const hasTextStyle = ['text_note', 'text', 'anchored_text', 'note', 'anchored_note', 'callout', 'comment', 'balloon', 'price_note', 'signpost'].includes(drawing.type);
  const hasFillStyle = supportsDrawingFillProperties(drawing.type);
  const isScreenAnchored = Number.isFinite(drawing.anchorXPercent) && Number.isFinite(drawing.anchorYPercent);

  useEffect(() => {
    setDraft(drawing);
    setStyleOpen(false);
    setMoreOpen(false);
    const saved = positionStorage.get(storageKey);
    hasSavedPositionRef.current = saved !== null;
    const next = saved ?? defaultPosition(positionRef.current);
    toolbarPositionRef.current = next;
    setToolbarPosition(next);
  }, [drawing.id, storageKey]);

  useEffect(() => {
    if (hasSavedPositionRef.current || dragRef.current) return;
    const next = defaultPosition(position);
    toolbarPositionRef.current = next;
    setToolbarPosition(next);
  }, [position.left, position.top, storageKey]);

  const getViewportMetrics = () => {
    const toolbar = toolbarRef.current;
    const container = (toolbar?.offsetParent as HTMLElement | null) ?? toolbar?.parentElement ?? null;
    const viewport = { width: container?.clientWidth || window.innerWidth, height: container?.clientHeight || window.innerHeight };
    const rect = toolbar?.getBoundingClientRect();
    return { viewport, size: { width: rect?.width || toolbar?.offsetWidth || 0, height: rect?.height || toolbar?.offsetHeight || 0 } };
  };

  const syncPosition = (persist: boolean) => {
    const metrics = getViewportMetrics();
    const next = checkPosition(toolbarPositionRef.current, metrics.viewport, metrics.size);
    toolbarPositionRef.current = next;
    setToolbarPosition(previous => previous.left === next.left && previous.top === next.top ? previous : next);
    if (persist) { hasSavedPositionRef.current = true; positionStorage.set(storageKey, next); }
  };

  useEffect(() => {
    const toolbar = toolbarRef.current;
    if (!toolbar) return;
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => syncPosition(hasSavedPositionRef.current));
    const container = (toolbar.offsetParent as HTMLElement | null) ?? toolbar.parentElement;
    observer?.observe(toolbar);
    if (container) observer?.observe(container);
    const handleResize = () => syncPosition(hasSavedPositionRef.current);
    window.addEventListener('resize', handleResize);
    syncPosition(false);
    return () => { observer?.disconnect(); window.removeEventListener('resize', handleResize); };
  }, [storageKey]);

  const handleGripPointerDown = (event: React.PointerEvent<HTMLSpanElement>) => {
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, left: toolbarPositionRef.current.left, top: toolbarPositionRef.current.top };
  };
  const handleGripPointerMove = (event: React.PointerEvent<HTMLSpanElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const metrics = getViewportMetrics();
    const next = checkPosition({ left: drag.left + event.clientX - drag.startX, top: drag.top + event.clientY - drag.startY }, metrics.viewport, metrics.size);
    toolbarPositionRef.current = next;
    setToolbarPosition(next);
  };
  const handleGripPointerUp = (event: React.PointerEvent<HTMLSpanElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    syncPosition(true);
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch {}
  };
  const handleGripLostCapture = (event: React.PointerEvent<HTMLSpanElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
  };

  const button = 'grid h-9 min-w-9 place-items-center rounded text-slate-700 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500 dark:text-slate-100 dark:hover:bg-slate-700';
  const canEditStyle = !drawing.locked && supportsDrawingProperties(drawing);

  return <div
    ref={toolbarRef}
    role="toolbar"
    aria-label={isZh ? '所选绘图工具栏' : 'Selected drawing toolbar'}
    className="absolute z-30 flex max-w-[calc(100%-16px)] items-center gap-1 rounded-xl border border-slate-200 bg-white/95 p-1.5 text-sm shadow-lg backdrop-blur dark:border-slate-600 dark:bg-slate-800/95"
    style={{ left: toolbarPosition.left, top: toolbarPosition.top }}
    onPointerDown={event => event.stopPropagation()}
  >
    <span className="grid h-9 w-5 shrink-0 cursor-grab place-items-center text-slate-400" aria-label={isZh ? '拖动工具栏' : 'Drag toolbar'} title={isZh ? '拖动工具栏' : 'Drag toolbar'} onPointerDown={handleGripPointerDown} onPointerMove={handleGripPointerMove} onPointerUp={handleGripPointerUp} onPointerCancel={handleGripPointerUp} onLostPointerCapture={handleGripLostCapture}>
      <GripVertical size={16} />
    </span>
    {canEditStyle && <>
      <button type="button" className={`${button} w-10`} aria-label={isZh ? '绘图颜色' : 'Drawing color'} title={isZh ? '颜色' : 'Color'} onClick={() => { setStyleOpen(value => !value); setMoreOpen(false); }}>
        <span className="h-1.5 w-6 rounded-full" style={{ background: draft.color }} />
      </button>
      {supportsDrawingLineProperties(drawing.type) && <>
        <label className="flex h-9 items-center gap-1 rounded px-1 text-xs text-slate-700 dark:text-slate-100" title={isZh ? '线宽' : 'Line width'}>
          <select aria-label={isZh ? '线宽' : 'Line width'} className="h-8 w-14 bg-transparent" value={draft.lineWidth ?? 1.6} onChange={event => {
            const next = { ...draft, lineWidth: Number(event.target.value) };
            setDraft(next);
            onApplyStyle(next);
          }}>
            {[1, 1.6, 2, 3, 4].map(width => <option key={width} value={width}>{width}px</option>)}
          </select>
        </label>
        <select aria-label={isZh ? '线型' : 'Line style'} title={isZh ? '线型' : 'Line style'} className="h-8 w-20 rounded bg-transparent px-1 text-xs" value={draft.lineStyle ?? 'solid'} onChange={event => {
          const next = { ...draft, lineStyle: event.target.value as ChartDrawing['lineStyle'] };
          setDraft(next);
          onApplyStyle(next);
        }}>
          <option value="solid">{isZh ? '实线' : 'Solid'}</option><option value="dashed">{isZh ? '虚线' : 'Dashed'}</option><option value="dotted">{isZh ? '点线' : 'Dotted'}</option>
        </select>
      </>}
      {hasTextStyle && <label className="flex h-9 items-center gap-1 rounded px-1 text-xs text-slate-700 dark:text-slate-100" title={isZh ? '字体大小' : 'Font size'}>
        <select aria-label={isZh ? '字体大小' : 'Font size'} className="h-8 w-16 bg-transparent" value={draft.fontSize ?? 14} onChange={event => {
          const next = { ...draft, fontSize: Number(event.target.value) };
          setDraft(next);
          onApplyStyle(next);
        }}>
          {[8, 10, 11, 12, 14, 16, 18, 20, 22, 24, 28, 32, 40].map(size => <option key={size} value={size}>{size}px</option>)}
        </select>
      </label>}
    </>}
    <button type="button" className={button} aria-label={isZh ? '复制绘图' : 'Clone drawing'} title={isZh ? '复制' : 'Clone'} onClick={onClone}><Copy size={17} /></button>
    <button type="button" className={button} aria-label={isZh ? (drawing.hidden ? '显示绘图' : '隐藏绘图') : (drawing.hidden ? 'Show drawing' : 'Hide drawing')} title={isZh ? (drawing.hidden ? '显示' : '隐藏') : (drawing.hidden ? 'Show' : 'Hide')} onClick={onToggleVisibility}>
      {drawing.hidden ? <Eye size={17} /> : <EyeOff size={17} />}
    </button>
    <button type="button" className={button} aria-label={isZh ? (drawing.locked ? '解锁绘图' : '锁定绘图') : (drawing.locked ? 'Unlock drawing' : 'Lock drawing')} title={isZh ? (drawing.locked ? '解锁' : '锁定') : (drawing.locked ? 'Unlock' : 'Lock')} onClick={onToggleLock}>
      {drawing.locked ? <Unlock size={17} /> : <Lock size={17} />}
    </button>
    {!drawing.locked && supportsDrawingProperties(drawing) && <button type="button" className={button} aria-label={isZh ? '绘图属性' : 'Drawing settings'} title={isZh ? '绘图属性' : 'Drawing settings'} onClick={onEditProperties}><Settings2 size={17} /></button>}
    {!drawing.locked && <button type="button" className={button} aria-label={isZh ? '删除绘图' : 'Delete drawing'} title={isZh ? '删除' : 'Delete'} onClick={onDelete}><Trash2 size={17} /></button>}
    <div className="relative">
      <button type="button" className={button} aria-label={isZh ? '更多绘图操作' : 'More drawing actions'} title={isZh ? '更多' : 'More'} aria-expanded={moreOpen} onClick={() => { setMoreOpen(value => !value); setStyleOpen(false); }}><MoreHorizontal size={18} /></button>
      {moreOpen && <div className="absolute right-0 top-10 z-40 min-w-40 rounded-md border border-slate-200 bg-white p-1 text-slate-800 shadow-xl dark:border-slate-600 dark:bg-slate-800 dark:text-white">
        {!drawing.locked && supportsDrawingProperties(drawing) && <button className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-700" onClick={onEditProperties}><Pencil size={14} />{isZh ? '编辑属性…' : 'Edit properties…'}</button>}
        {onBringToFront && <button className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-700" onClick={onBringToFront}><ChevronsUp size={14} />{isZh ? '置于顶层' : 'Bring to front'}</button>}
        {onBringForward && <button className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-700" onClick={onBringForward}><ChevronUp size={14} />{isZh ? '上移一层' : 'Bring forward'}</button>}
        {onSendBackward && <button className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-700" onClick={onSendBackward}><ChevronDown size={14} />{isZh ? '下移一层' : 'Send backward'}</button>}
        {onSendToBack && <button className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-700" onClick={onSendToBack}><ChevronsDown size={14} />{isZh ? '置于底层' : 'Send to back'}</button>}
        {onAlign45 && canAlign45 && <button className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-700" onClick={onAlign45}><MoveDiagonal size={14} />{isZh ? '对齐 45°' : 'Align to 45°'}</button>}
        {onToggleAnchor && <button className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-700" onClick={onToggleAnchor}><Anchor size={14} />{isZh ? (isScreenAnchored ? '改为数据锚定' : '改为屏幕锚定') : (isScreenAnchored ? 'Use data anchor' : 'Use screen anchor')}</button>}
        {!drawing.locked && <button className="w-full rounded px-2 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-slate-700" onClick={onSaveTemplate}>{isZh ? '保存样式模板…' : 'Save style template…'}</button>}
      </div>}
    </div>
    {styleOpen && canEditStyle && <div className="absolute left-1 top-11 z-40 flex items-center gap-2 rounded-md border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-600 dark:bg-slate-800">
      <label className="text-xs">{isZh ? '颜色' : 'Color'}<input aria-label={isZh ? '绘图颜色' : 'Drawing color'} className="ml-2 h-7 w-9 align-middle" type="color" value={draft.color} onChange={event => {
        const next = { ...draft, color: event.target.value };
        setDraft(next);
        onApplyStyle(next);
      }} /></label>
      {hasTextStyle && <>
        <label className="text-xs">{isZh ? '文字颜色' : 'Text color'}<input aria-label={isZh ? '文字颜色' : 'Text color'} className="ml-2 h-7 w-9 align-middle" type="color" value={draft.textColor ?? draft.color} onChange={event => {
          const next = { ...draft, textColor: event.target.value };
          setDraft(next);
          onApplyStyle(next);
        }} /></label>
        <label className="text-xs">{isZh ? '背景色' : 'Background color'}<input aria-label={isZh ? '背景色' : 'Background color'} className="ml-2 h-7 w-9 align-middle" type="color" value={draft.backgroundColor ?? '#ffffff'} onChange={event => {
          const next = { ...draft, backgroundColor: event.target.value };
          setDraft(next);
          onApplyStyle(next);
        }} /></label>
      </>}
      {hasFillStyle && <>
        <label className="text-xs whitespace-nowrap">{isZh ? '填充色' : 'Fill color'}<input aria-label={isZh ? '填充色' : 'Fill color'} className="ml-2 h-7 w-9 align-middle" type="color" value={/^#[0-9a-f]{6}$/i.test(draft.backgroundColor ?? '') ? draft.backgroundColor! : draft.color} onChange={event => {
          const next = { ...draft, backgroundColor: event.target.value };
          setDraft(next);
          onApplyStyle(next);
        }} /></label>
        <label className="flex items-center gap-1 text-xs whitespace-nowrap">{isZh ? '透明度' : 'Opacity'}<input aria-label={isZh ? '填充透明度' : 'Fill opacity'} className="w-20 align-middle" type="range" min={0} max={100} step={1} value={Math.round((draft.backgroundOpacity ?? 0.14) * 100)} onChange={event => {
          const next = { ...draft, backgroundOpacity: Number(event.target.value) / 100 };
          setDraft(next);
          onApplyStyle(next);
        }} /><span>{Math.round((draft.backgroundOpacity ?? 0.14) * 100)}%</span></label>
      </>}
    </div>}
  </div>;
}
