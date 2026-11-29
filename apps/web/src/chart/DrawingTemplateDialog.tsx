import React, { useEffect, useState } from 'react';
import type { ChartDrawing } from './DrawingToolbar';
import { supportsDrawingLineProperties } from './DrawingToolbar';
import type { DrawingTemplateService } from './drawing-template-service';

interface Props { service: DrawingTemplateService; tool: ChartDrawing['type']; locale: string; isCurrent: () => boolean; onClose: () => void }
export function DrawingTemplateDialog({ service, tool, locale, isCurrent, onClose }: Props) {
  const zh = locale === 'zh';
  const describeError = (err: unknown) => {
    const text = err instanceof Error ? err.message : String(err);
    if (!zh) return text;
    const translations: Record<string, string> = {
      'The active drawing changed. Try again.': '当前图表或画线已更改，请重新打开模板。',
      'Select a drawing first.': '请先选择画线。',
      'The drawing is locked.': '画线已锁定，请先解锁。',
      'The drawing is no longer editable.': '画线已删除或无法编辑。',
      'Enter a template name.': '请输入模板名称。',
      'A template with this name already exists.': '该工具已有同名模板。',
      'Template not found.': '找不到该模板。',
      'This drawing template is invalid or unsupported.': '模板格式无效或包含不支持的复杂样式。',
      'This drawing template is invalid or unsupported for this tool.': '模板格式无效，或不适用于当前工具。',
    };
    return translations[text] ?? text;
  };
  const [names, setNames] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setBusy(true);
    service.list(tool).then(result => {
      if (!live) return;
      if (!isCurrent()) throw new Error('The active drawing changed. Try again.');
      setNames(result);
    }).catch(err => { if (live) setError(describeError(err)); }).finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [service, tool, isCurrent]);
  const run = async (action: () => Promise<void>, success: string) => {
    setBusy(true); setError(''); setMessage('');
    try {
      if (!isCurrent()) throw new Error('The active drawing changed. Try again.');
      await action();
      if (!isCurrent()) throw new Error('The active drawing changed. Try again.');
      const updated = await service.list(tool);
      if (!isCurrent()) throw new Error('The active drawing changed. Try again.');
      setNames(updated); setMessage(success);
    } catch (err) { setError(describeError(err)); }
    finally { setBusy(false); }
  };
  return <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/40" onPointerDown={e => e.stopPropagation()}>
    <div role="dialog" aria-modal="true" aria-label={zh ? '画线样式模板' : 'Drawing style templates'} className="w-96 max-w-full rounded bg-white p-4 text-slate-900 shadow-xl" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <h2 className="text-base font-semibold">{zh ? '画线样式模板' : 'Drawing style templates'}</h2>
      <p className="mt-1 text-sm">{tool === 'text_note'
        ? (zh ? '保存当前便笺的颜色、线宽、线型和文字；不包含点位或复杂样式。' : 'The selected note’s color, line width, line style and text are saved; points and complex styles are excluded.')
        : supportsDrawingLineProperties(tool)
          ? (zh ? '保存当前画线的颜色、线宽和线型；不包含点位或复杂样式。' : 'The selected drawing’s color, line width and line style are saved; points and complex styles are excluded.')
          : (zh ? '仅保存当前绘图的颜色；不包含点位或复杂样式。' : 'Only the selected drawing’s color is saved; points and complex styles are excluded.')}</p>
      <form className="mt-3 flex gap-2" onSubmit={e => { e.preventDefault(); void run(() => service.save(name), zh ? '模板已保存。' : 'Template saved.'); }}>
        <label className="sr-only" htmlFor="drawing-template-name">{zh ? '模板名称' : 'Template name'}</label>
        <input id="drawing-template-name" autoFocus value={name} onChange={e => setName(e.target.value)} className="min-w-0 flex-1 rounded border p-1" placeholder={zh ? '模板名称' : 'Template name'} />
        <button disabled={busy} className="rounded bg-blue-600 px-3 py-1 text-white disabled:opacity-50">{zh ? '保存' : 'Save'}</button>
      </form>
      <div className="mt-3 max-h-48 overflow-auto" aria-label={zh ? '已保存模板' : 'Saved templates'}>
        {!names.length && !busy && <p className="text-sm text-slate-500">{zh ? '暂无模板' : 'No templates yet'}</p>}
        {names.map(item => <div key={item} className="flex items-center gap-2 border-b py-2 text-sm"><span className="min-w-0 flex-1 break-all whitespace-pre-wrap">{item}</span>
          <button type="button" disabled={busy} className="text-blue-700 disabled:opacity-50" onClick={() => void run(() => service.apply(item), zh ? '模板已应用。' : 'Template applied.')}>{zh ? '应用' : 'Apply'}</button>
          <button type="button" disabled={busy} className="text-red-700 disabled:opacity-50" onClick={() => void run(() => service.remove(tool, item), zh ? '模板已删除。' : 'Template deleted.')}>{zh ? '删除' : 'Delete'}</button></div>)}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="mt-2 text-sm text-green-700">{message}</p>}
      <div className="mt-4 text-right"><button type="button" onClick={onClose}>{zh ? '关闭' : 'Close'}</button></div>
    </div>
  </div>;
}
