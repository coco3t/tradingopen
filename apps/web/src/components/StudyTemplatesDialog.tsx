import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { StudyTemplateError, type StudyTemplateService } from '../chart/study-template-service';
import { useChartStore } from '../stores/chartStore';

export interface StudyTemplatesDialogProps {
  isOpen: boolean;
  onClose: () => void;
  service: StudyTemplateService;
}

export function StudyTemplatesDialog({ isOpen, onClose, service }: StudyTemplatesDialogProps) {
  const locale = useChartStore(state => state.locale);
  const theme = useChartStore(state => state.theme);
  const dialogRef = useRef<HTMLDivElement>(null);
  const t = locale === 'zh' ? { title: '指标组合模板', close: '关闭', name: '模板名称', save: '保存当前指标', empty: '暂无模板', list: '模板列表', load: '加载', delete: '删除', confirm: '确认', cancel: '取消', saved: '模板已保存', loaded: '模板已加载', deleted: '模板已删除', readFailed: '读取模板失败', failed: '操作失败', nameRequired: '请输入模板名称', duplicate: '模板名称已存在，请确认覆盖', invalid: '模板内容无效，无法加载', unsupported: '此模板格式不受支持，可能是旧版模板', replaceFailed: '无法加载模板：指标数据无效或当前图表已切换', deleteQuestion: '删除模板', overwriteQuestion: '覆盖模板' } : { title: 'Indicator templates', close: 'Close', name: 'Template name', save: 'Save current indicators', empty: 'No templates yet', list: 'Templates', load: 'Load', delete: 'Delete', confirm: 'Confirm', cancel: 'Cancel', saved: 'Template saved', loaded: 'Template loaded', deleted: 'Template deleted', readFailed: 'Could not read templates', failed: 'Operation failed', nameRequired: 'Enter a template name', duplicate: 'This name already exists; confirm overwrite', invalid: 'Template content is invalid', unsupported: 'This template format is unsupported or from an older version', replaceFailed: 'Cannot load template: invalid indicators or the active chart changed', deleteQuestion: 'Delete template', overwriteQuestion: 'Overwrite template' };
  const errorText = (err: unknown) => err instanceof StudyTemplateError ? t[err.code] : err instanceof Error ? err.message : t.failed;
  const [names, setNames] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [confirm, setConfirm] = useState<{ action: 'overwrite' | 'delete'; name: string } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setError(''); setMessage(''); setConfirm(null); setNames([]); setBusy(true);
    service.list().then(value => { if (active) setNames(value); })
      .catch(err => { if (active) setError(errorText(err)); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [isOpen, service]);

  useEffect(() => {
    if (!isOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    dialogRef.current?.querySelector<HTMLInputElement>('input')?.focus();
    return () => previous?.focus();
  }, [isOpen]);

  if (!isOpen) return null;
  const run = async (action: () => Promise<void>, success: string, refresh = false) => {
    setBusy(true); setError(''); setMessage('');
    try {
      await action();
      if (refresh) setNames(await service.list());
      setMessage(success); setConfirm(null);
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  };
  const save = () => {
    if (names.includes(name)) { setConfirm({ action: 'overwrite', name }); return; }
    void run(() => service.save(name), t.saved, true);
  };

  return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60" role="presentation" onMouseDown={onClose}>
    <div ref={dialogRef} onKeyDown={event => {
      if (event.key === 'Escape') { event.stopPropagation(); onClose(); }
      if (event.key === 'Tab') {
        const controls = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)') ?? []);
        if (!controls.length) return;
        if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls[controls.length - 1].focus(); }
        else if (!event.shiftKey && document.activeElement === controls[controls.length - 1]) { event.preventDefault(); controls[0].focus(); }
      }
    }} role="dialog" aria-modal="true" aria-labelledby="study-template-title" onMouseDown={event => event.stopPropagation()} className={`w-[440px] max-w-[95vw] rounded-lg border p-5 text-sm shadow-xl ${theme === 'dark' ? 'border-[#363a45] bg-[#1e222d] text-[#d1d4dc]' : 'border-gray-300 bg-white text-gray-900'}`}>
      <div className="mb-4 flex items-center justify-between"><h2 id="study-template-title" className="text-base font-semibold">{t.title}</h2><button type="button" aria-label={t.close} onClick={onClose}><X size={18} /></button></div>
      <div className="flex gap-2"><input aria-label={t.name} value={name} onChange={event => setName(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !busy) save(); }} placeholder={t.name} className={`min-w-0 flex-1 rounded border px-3 py-2 outline-none focus:border-blue-500 ${theme === 'dark' ? 'border-[#363a45] bg-[#131722]' : 'border-gray-300 bg-white'}`} /><button type="button" disabled={busy} onClick={save} className="rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50">{t.save}</button></div>
      <div className="mt-4 max-h-64 overflow-auto" aria-label={t.list}>
        {!busy && !error && names.length === 0 && <p className="py-3 text-[#9598a1]">{t.empty}</p>}
        {names.map(item => <div key={item} className="flex items-center gap-2 border-b border-[#363a45] py-2"><span className="min-w-0 flex-1 truncate" title={item}>{item}</span><button type="button" disabled={busy} onClick={() => void run(() => service.load(item), t.loaded)} className={`rounded px-2 py-1 disabled:opacity-50 ${theme === 'dark' ? 'hover:bg-[#363a45]' : 'hover:bg-gray-100'}`}>{t.load}</button><button type="button" disabled={busy} aria-label={`${t.delete} ${item}`} onClick={() => setConfirm({ action: 'delete', name: item })} className={`rounded px-2 py-1 disabled:opacity-50 ${theme === 'dark' ? 'hover:bg-[#363a45]' : 'hover:bg-gray-100'}`}>{t.delete}</button></div>)}
      </div>
      {confirm && <div className={`mt-3 rounded p-3 ${theme === 'dark' ? 'bg-[#2a2e39]' : 'bg-gray-100'}`}><p>{`${confirm.action === 'delete' ? t.deleteQuestion : t.overwriteQuestion} “${confirm.name}”?`}</p><div className="mt-2 flex gap-2"><button type="button" disabled={busy} onClick={() => void run(() => confirm.action === 'delete' ? service.remove(confirm.name) : service.save(confirm.name, true), confirm.action === 'delete' ? t.deleted : t.saved, true)} className="rounded bg-blue-600 px-3 py-1 text-white disabled:opacity-50">{t.confirm}</button><button type="button" disabled={busy} onClick={() => setConfirm(null)}>{t.cancel}</button></div></div>}
      {error && <p role="alert" className="mt-3 text-red-400">{error}</p>}{message && <p role="status" className="mt-3 text-green-400">{message}</p>}
    </div>
  </div>;
}
