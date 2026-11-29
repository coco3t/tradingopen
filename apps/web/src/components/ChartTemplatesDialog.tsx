import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { ChartTemplateService } from '../chart/chart-template-service';
import { useChartStore } from '../stores/chartStore';

export function ChartTemplatesDialog({ open, onClose, service }: { open: boolean; onClose: () => void; service: ChartTemplateService }) {
  const zh = useChartStore(state => state.locale === 'zh');
  const ref = useRef<HTMLDivElement>(null);
  const [names, setNames] = useState<string[]>([]), [name, setName] = useState(''), [error, setError] = useState(''), [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false), [deleting, setDeleting] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    const previous = document.activeElement as HTMLElement | null;
    setError(''); setMessage(''); setDeleting(null); setNames([]); setBusy(true);
    service.list().then(items => { if (live) setNames(items); }).catch(e => { if (live) setError(String(e)); }).finally(() => { if (live) setBusy(false); });
    ref.current?.querySelector('input')?.focus();
    return () => { live = false; previous?.focus(); };
  }, [open, service]);
  if (!open) return null;
  const run = async (action: () => Promise<void>, success: string, refresh = false) => {
    setBusy(true); setError(''); setMessage('');
    try { await action(); if (refresh) setNames(await service.list()); setDeleting(null); setMessage(success); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60" onMouseDown={onClose}>
    <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="chart-template-title" onMouseDown={e => e.stopPropagation()} onKeyDown={e => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab') { const controls = Array.from(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)') ?? []); if (controls.length && e.shiftKey && document.activeElement === controls[0]) { e.preventDefault(); controls[controls.length - 1].focus(); } else if (controls.length && !e.shiftKey && document.activeElement === controls[controls.length - 1]) { e.preventDefault(); controls[0].focus(); } }
    }} className="w-[440px] max-w-[95vw] rounded-lg border border-trading-border bg-trading-surface p-5 text-sm text-trading-text shadow-xl">
      <div className="flex justify-between"><h2 id="chart-template-title" className="font-semibold">{zh ? '图表样式模板' : 'Chart style templates'}</h2><button aria-label={zh ? '关闭' : 'Close'} onClick={onClose}><X size={18} /></button></div>
      <p className="my-3 text-trading-textMuted">{zh ? '保存图表类型；Rust 图表还会保存普通蜡烛颜色及显隐。不保存砖大小、反转值或价格轴设置。不同品种的数据可能影响图表类型的应用。' : 'Saves the chart type; Rust charts also save ordinary candle colors and visibility. Brick sizes, reversal values, and price scale settings are not saved. Different symbol data may affect whether a chart type can be applied.'}</p>
      <div className="flex gap-2"><input aria-label={zh ? '模板名称' : 'Template name'} value={name} onChange={e => setName(e.target.value)} className="min-w-0 flex-1 rounded border border-trading-border bg-trading-bg px-2 py-1" /><button disabled={busy} onClick={() => void run(() => service.save(name), zh ? '已保存' : 'Saved', true)} className="rounded bg-blue-600 px-3 py-1 text-white disabled:opacity-50">{zh ? '保存' : 'Save'}</button></div>
      <div className="mt-3 max-h-60 overflow-auto">{!busy && !error && !names.length && <p>{zh ? '暂无模板' : 'No templates yet'}</p>}{names.map(item => <div key={item} className="flex items-center gap-2 border-b border-trading-border py-2"><span className="min-w-0 flex-1 truncate">{item}</span><button disabled={busy} onClick={() => void run(() => service.apply(item), zh ? '已应用' : 'Applied')}>{zh ? '应用' : 'Apply'}</button><button disabled={busy} onClick={() => setDeleting(item)} aria-label={`${zh ? '删除' : 'Delete'} ${item}`}>{zh ? '删除' : 'Delete'}</button></div>)}</div>
      {deleting !== null && <div className="mt-3"><p>{zh ? '删除模板' : 'Delete template'} “{deleting}”?</p><button disabled={busy} onClick={() => void run(() => service.remove(deleting), zh ? '已删除' : 'Deleted', true)} className="mr-3 text-red-400">{zh ? '确认' : 'Confirm'}</button><button disabled={busy} onClick={() => setDeleting(null)}>{zh ? '取消' : 'Cancel'}</button></div>}
      {error && <p role="alert" className="mt-3 text-red-400">{error}</p>}{message && <p role="status" className="mt-3 text-green-400">{message}</p>}
    </div>
  </div>;
}
