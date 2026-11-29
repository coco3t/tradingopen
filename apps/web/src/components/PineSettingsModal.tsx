/**
 * PineSettingsModal
 * TradingView-style Pine Script Indicator Settings Dialog (Inputs / Style / Visibility)
 * Supports:
 * - Inputs tab: int, float, string (options), source, bool, color, inline groups.
 * - Style tab: inspects compiled plots/shapes/hlines with visibility toggles, color pickers, and line widths.
 * - Visibility tab: timeframe resolution filters.
 * - Header: pin button (📌) to prevent closing on backdrop clicks.
 * - Footer: '系统预设' dropdown (Reset to default, Save as default, Save as preset..., User presets list).
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Check,
  RotateCcw,
  Pin,
  Trash2,
  ChevronDown,
  ChevronUp,
  Bookmark,
  Plus,
} from 'lucide-react';
import type { PineInputDef, PinePlotDef } from '@tradingopen/shared';
import type { PineHlineDef } from '@tradingopen/pine-engine';
import { usePineStore } from '../stores/pineStore';
import { useChartStore } from '../stores/chartStore';

type SettingsTab = 'inputs' | 'style' | 'visibility';

const SOURCE_OPTIONS = ['open', 'high', 'low', 'close', 'hl2', 'hlc3', 'ohlc4'];

interface InputRowGroup {
  key: string;
  inline?: string;
  items: PineInputDef[];
}

interface PresetItem {
  id: string;
  name: string;
  inputs: Record<string, any>;
  styles: Record<string, any>;
  createdAt: number;
}

function getPlotTypeBadge(type: string, isZh: boolean): string {
  switch (type) {
    case 'line':
      return isZh ? '线' : 'Line';
    case 'histogram':
      return isZh ? '直方图' : 'Hist';
    case 'columns':
      return isZh ? '柱状图' : 'Columns';
    case 'area':
      return isZh ? '区域' : 'Area';
    case 'circles':
      return isZh ? '圆点' : 'Circles';
    case 'cross':
      return isZh ? '十字' : 'Cross';
    case 'shape':
      return isZh ? '形状' : 'Shape';
    case 'char':
      return isZh ? '字符' : 'Char';
    case 'arrow':
    case 'arrow_up':
    case 'arrow_down':
      return isZh ? '箭头' : 'Arrow';
    case 'barcolor':
      return isZh ? 'K线色' : 'BarColor';
    case 'bgcolor':
      return isZh ? '背景色' : 'BgColor';
    case 'candles':
      return isZh ? 'K线' : 'Candles';
    case 'bars':
      return isZh ? '美国线' : 'OHLC Bars';
    default:
      return type;
  }
}

export const PineSettingsModal: React.FC = () => {
  const settingsModalScriptId = usePineStore((s) => s.settingsModalScriptId);
  const activeIndicators = usePineStore((s) => s.activeIndicators);
  const closeIndicatorSettings = usePineStore((s) => s.closeIndicatorSettings);
  const updateIndicatorInputs = usePineStore((s) => s.updateIndicatorInputs);
  const theme = useChartStore((s) => s.theme);
  const locale = useChartStore((s) => s.locale);

  const indicator = useMemo(
    () => activeIndicators.find((ind) => ind.scriptId === settingsModalScriptId) || null,
    [activeIndicators, settingsModalScriptId]
  );

  const [activeTab, setActiveTab] = useState<SettingsTab>('inputs');
  const [isPinned, setIsPinned] = useState(false);
  const [draftValues, setDraftValues] = useState<Record<string, any>>({});
  const [draftStyles, setDraftStyles] = useState<
    Record<string, { visible?: boolean; color?: string; linewidth?: number }>
  >({});
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [presetsList, setPresetsList] = useState<PresetItem[]>([]);
  const [isSavingPreset, setIsSavingPreset] = useState(false);
  const [presetNameDraft, setPresetNameDraft] = useState('');
  const [presetFeedback, setPresetFeedback] = useState<string | null>(null);

  const presetsDropdownRef = useRef<HTMLDivElement | null>(null);

  const [visibility, setVisibility] = useState({
    seconds: true,
    minutes: true,
    hours: true,
    days: true,
    weeks: true,
    months: true,
  });

  // Load presets & sync draft states when indicator changes
  useEffect(() => {
    if (indicator) {
      setDraftValues({ ...indicator.inputValues });
      setDraftStyles({ ...(indicator.styleOverrides || {}) });
      setActiveTab('inputs');
      setPresetsOpen(false);
      setIsSavingPreset(false);
      setPresetNameDraft('');

      try {
        const raw = localStorage.getItem(`tradingopen_presets_${indicator.title}`);
        if (raw) {
          const list = JSON.parse(raw);
          setPresetsList(Array.isArray(list) ? list : []);
        } else {
          setPresetsList([]);
        }
      } catch {
        setPresetsList([]);
      }
    }
  }, [indicator]);

  // Close presets dropdown on outside click
  useEffect(() => {
    if (!presetsOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        presetsDropdownRef.current &&
        !presetsDropdownRef.current.contains(e.target as Node)
      ) {
        setPresetsOpen(false);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    return () => window.removeEventListener('mousedown', handleClickOutside);
  }, [presetsOpen]);

  const inputRows = useMemo<InputRowGroup[]>(() => {
    if (!indicator) return [];
    const groups: InputRowGroup[] = [];
    const inlineMap = new Map<string, InputRowGroup>();

    for (const inp of indicator.inputsMeta) {
      if (inp.inline) {
        const existing = inlineMap.get(inp.inline);
        if (existing) {
          existing.items.push(inp);
        } else {
          const g: InputRowGroup = { key: `inline_${inp.inline}`, inline: inp.inline, items: [inp] };
          inlineMap.set(inp.inline, g);
          groups.push(g);
        }
      } else {
        groups.push({ key: inp.id, items: [inp] });
      }
    }
    return groups;
  }, [indicator]);

  const colorInputs = useMemo(
    () => (indicator ? indicator.inputsMeta.filter((i) => i.type === 'color') : []),
    [indicator]
  );

  const plotsList = useMemo<PinePlotDef[]>(() => {
    return indicator?.plotsMeta || [];
  }, [indicator]);

  const hlinesList = useMemo<PineHlineDef[]>(() => {
    return indicator?.hlines || [];
  }, [indicator]);

  if (!indicator) return null;

  const isZh = locale === 'zh';
  const isLight = theme === 'light';

  const setFieldValue = (id: string, value: any) => {
    setDraftValues((prev) => ({ ...prev, [id]: value }));
  };

  const setPlotStyle = (
    plotId: string,
    updates: Partial<{ visible: boolean; color: string; linewidth: number }>
  ) => {
    setDraftStyles((prev) => ({
      ...prev,
      [plotId]: {
        ...(prev[plotId] || {}),
        ...updates,
      },
    }));
  };

  // Preset operations
  const handleResetDefaults = () => {
    const savedDefaultRaw = localStorage.getItem(`tradingopen_defaults_${indicator.title}`);
    if (savedDefaultRaw) {
      try {
        const parsed = JSON.parse(savedDefaultRaw);
        if (parsed.inputs) setDraftValues(parsed.inputs);
        if (parsed.styles) setDraftStyles(parsed.styles);
        setPresetFeedback(isZh ? '已恢复系统默认值' : 'Restored defaults');
        setTimeout(() => setPresetFeedback(null), 1800);
        setPresetsOpen(false);
        return;
      } catch {}
    }

    const defaults: Record<string, any> = {};
    for (const inp of indicator.inputsMeta) {
      defaults[inp.id] = inp.default;
    }
    setDraftValues(defaults);
    setDraftStyles({});
    setPresetFeedback(isZh ? '已重置为代码默认值' : 'Reset to code defaults');
    setTimeout(() => setPresetFeedback(null), 1800);
    setPresetsOpen(false);
  };

  const handleSaveAsDefault = () => {
    try {
      localStorage.setItem(
        `tradingopen_defaults_${indicator.title}`,
        JSON.stringify({ inputs: draftValues, styles: draftStyles })
      );
      setPresetFeedback(isZh ? '已保存为默认值' : 'Saved as default');
      setTimeout(() => setPresetFeedback(null), 1800);
      setPresetsOpen(false);
    } catch {}
  };

  const handleSavePreset = () => {
    const name = presetNameDraft.trim();
    if (!name) return;
    const newPreset: PresetItem = {
      id: String(Date.now()),
      name,
      inputs: { ...draftValues },
      styles: { ...draftStyles },
      createdAt: Date.now(),
    };
    const nextList = [newPreset, ...presetsList];
    setPresetsList(nextList);
    try {
      localStorage.setItem(`tradingopen_presets_${indicator.title}`, JSON.stringify(nextList));
    } catch {}
    setPresetNameDraft('');
    setIsSavingPreset(false);
    setPresetFeedback(isZh ? `预设 "${name}" 已保存` : `Preset "${name}" saved`);
    setTimeout(() => setPresetFeedback(null), 1800);
  };

  const handleDeletePreset = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const nextList = presetsList.filter((p) => p.id !== id);
    setPresetsList(nextList);
    try {
      localStorage.setItem(`tradingopen_presets_${indicator.title}`, JSON.stringify(nextList));
    } catch {}
  };

  const handleApplyPreset = (preset: PresetItem) => {
    setDraftValues({ ...preset.inputs });
    setDraftStyles({ ...preset.styles });
    setPresetFeedback(isZh ? `已应用预设 "${preset.name}"` : `Applied "${preset.name}"`);
    setTimeout(() => setPresetFeedback(null), 1800);
    setPresetsOpen(false);
  };

  const handleConfirm = async () => {
    const sanitizedValues: Record<string, any> = { ...draftValues };
    for (const inp of indicator.inputsMeta) {
      if (inp.type === 'integer' || inp.type === 'float') {
        const raw = sanitizedValues[inp.id];
        let num =
          raw === '' || raw === '-' || raw === undefined || raw === null
            ? Number(inp.default ?? 0)
            : inp.type === 'integer'
              ? parseInt(String(raw), 10)
              : parseFloat(String(raw));
        if (Number.isNaN(num)) num = Number(inp.default ?? 0);
        if (inp.minval !== undefined && num < inp.minval) num = inp.minval;
        if (inp.maxval !== undefined && num > inp.maxval) num = inp.maxval;
        sanitizedValues[inp.id] = num;
      }
    }
    await updateIndicatorInputs(indicator.scriptId, sanitizedValues, draftStyles);
    closeIndicatorSettings();
  };

  const inputControlCls = isLight
    ? 'h-[34px] rounded-[6px] border border-[#e0e3eb] bg-white px-2.5 text-[13px] text-[#131722] focus:border-[#2962ff] focus:outline-none'
    : 'h-[34px] rounded-[6px] border border-[#2a2e39] bg-[#131722] px-2.5 text-[13px] text-[#d1d4dc] focus:border-[#2962ff] focus:outline-none';

  const renderSingleInput = (inp: PineInputDef, compact = false) => {
    const val = draftValues[inp.id] ?? inp.default;

    if (inp.type === 'bool') {
      const checked = Boolean(val);
      return (
        <label
          key={inp.id}
          className="flex items-center gap-2.5 cursor-pointer select-none py-0.5"
        >
          <button
            type="button"
            role="checkbox"
            aria-checked={checked}
            data-keep-white={checked ? 'true' : undefined}
            onClick={() => setFieldValue(inp.id, !checked)}
            className={`w-[18px] h-[18px] rounded-[4px] flex items-center justify-center border transition-colors shrink-0 ${
              checked
                ? isLight
                  ? 'bg-[#131722] border-[#131722] text-white'
                  : 'bg-[#2962ff] border-[#2962ff] text-white'
                : isLight
                  ? 'bg-white border-[#b2b5be]'
                  : 'bg-[#131722] border-[#434651]'
            }`}
          >
            {checked && <Check className="w-3.5 h-3.5 stroke-[2.8]" />}
          </button>
          {inp.title && (
            <span className={`text-[13px] ${isLight ? 'text-[#131722]' : 'text-[#d1d4dc]'}`}>
              {inp.title}
            </span>
          )}
        </label>
      );
    }

    if (inp.type === 'color') {
      const hex = typeof val === 'string' && val.startsWith('#') ? val.slice(0, 7) : '#2962ff';
      if (compact) {
        return (
          <label
            key={inp.id}
            className="inline-flex items-center gap-1.5 cursor-pointer"
            title={inp.title || inp.id}
          >
            <span
              className="relative w-7 h-7 rounded-[4px] border overflow-hidden shrink-0 shadow-sm"
              style={{
                backgroundColor: hex,
                borderColor: isLight ? '#d1d4dc' : '#434651',
              }}
            >
              <input
                type="color"
                value={hex}
                onChange={(e) => setFieldValue(inp.id, e.target.value)}
                className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
              />
            </span>
          </label>
        );
      }
      return (
        <div key={inp.id} className="flex items-center justify-between gap-3 py-0.5">
          <span className={`text-[13px] ${isLight ? 'text-[#131722]' : 'text-[#d1d4dc]'}`}>
            {inp.title || inp.id}
          </span>
          <label className="relative flex items-center gap-2 cursor-pointer">
            <span
              className="w-8 h-7 rounded-[4px] border shadow-inner"
              style={{
                backgroundColor: hex,
                borderColor: isLight ? '#d1d4dc' : '#434651',
              }}
            />
            <input
              type="color"
              value={hex}
              onChange={(e) => setFieldValue(inp.id, e.target.value)}
              className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
            />
          </label>
        </div>
      );
    }

    if (inp.type === 'source') {
      return (
        <div key={inp.id} className="flex items-center justify-between gap-3 py-0.5">
          <span className={`text-[13px] ${isLight ? 'text-[#131722]' : 'text-[#d1d4dc]'}`}>
            {inp.title || inp.id}
          </span>
          <select
            value={String(val || 'close')}
            onChange={(e) => setFieldValue(inp.id, e.target.value)}
            className={`${inputControlCls} w-[132px]`}
          >
            {SOURCE_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>
      );
    }

    if (inp.type === 'string' && inp.options && inp.options.length > 0) {
      return (
        <div key={inp.id} className="flex items-center justify-between gap-3 py-0.5">
          <span className={`text-[13px] ${isLight ? 'text-[#131722]' : 'text-[#d1d4dc]'}`}>
            {inp.title || inp.id}
          </span>
          <select
            value={String(val ?? '')}
            onChange={(e) => setFieldValue(inp.id, e.target.value)}
            className={`${inputControlCls} w-[132px]`}
          >
            {inp.options.map((opt) => (
              <option key={String(opt)} value={String(opt)}>
                {String(opt)}
              </option>
            ))}
          </select>
        </div>
      );
    }

    if (inp.type === 'integer' || inp.type === 'float') {
      return (
        <div key={inp.id} className="flex items-center justify-between gap-3 py-0.5">
          <span className={`text-[13px] ${isLight ? 'text-[#131722]' : 'text-[#d1d4dc]'}`}>
            {inp.title || inp.id}
          </span>
          <input
            type="number"
            value={val === '' || val === '-' ? val : (val ?? 0)}
            min={inp.minval}
            max={inp.maxval}
            step={inp.step ?? (inp.type === 'integer' ? 1 : 0.1)}
            onChange={(e) => {
              const raw = e.target.value;
              if (raw === '' || raw === '-') {
                setFieldValue(inp.id, raw);
                return;
              }
              const num = inp.type === 'integer' ? parseInt(raw, 10) : parseFloat(raw);
              if (!Number.isNaN(num)) {
                setFieldValue(inp.id, num);
              }
            }}
            onBlur={() => {
              const current = draftValues[inp.id];
              if (current === '' || current === '-' || current === undefined || current === null) {
                setFieldValue(inp.id, inp.default ?? 0);
                return;
              }
              let num = inp.type === 'integer' ? parseInt(String(current), 10) : parseFloat(String(current));
              if (Number.isNaN(num)) num = Number(inp.default ?? 0);
              if (inp.minval !== undefined && num < inp.minval) num = inp.minval;
              if (inp.maxval !== undefined && num > inp.maxval) num = inp.maxval;
              setFieldValue(inp.id, num);
            }}
            className={`${inputControlCls} w-[132px]`}
          />
        </div>
      );
    }

    return (
      <div key={inp.id} className="flex items-center justify-between gap-3 py-0.5">
        <span className={`text-[13px] ${isLight ? 'text-[#131722]' : 'text-[#d1d4dc]'}`}>
          {inp.title || inp.id}
        </span>
        <input
          type="text"
          value={String(val ?? '')}
          onChange={(e) => setFieldValue(inp.id, e.target.value)}
          className={`${inputControlCls} w-[132px]`}
        />
      </div>
    );
  };

  const tabs: Array<{ id: SettingsTab; label: string }> = [
    { id: 'inputs', label: isZh ? '输入' : 'Inputs' },
    { id: 'style', label: isZh ? '样式' : 'Style' },
    { id: 'visibility', label: isZh ? '可见范围' : 'Visibility' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (!isPinned && e.target === e.currentTarget) {
          closeIndicatorSettings();
        }
      }}
    >
      <div
        className={`w-[440px] max-w-[94vw] rounded-[12px] border shadow-2xl flex flex-col overflow-hidden animate-fadeIn ${
          isLight
            ? 'bg-white border-[#e0e3eb] text-[#131722]'
            : 'bg-[#1e222d] border-[#2a2e39] text-[#d1d4dc]'
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-4 pb-2">
          <h2 className="text-[17px] font-semibold truncate pr-3" title={indicator.title}>
            {indicator.title}
          </h2>
          <div className="flex items-center gap-1 shrink-0">
            {/* Pin Button */}
            <button
              type="button"
              onClick={() => setIsPinned(!isPinned)}
              className={`p-1.5 rounded-md transition-colors ${
                isPinned
                  ? isLight
                    ? 'bg-[#131722] text-white shadow-sm'
                    : 'bg-[#2962ff] text-white shadow-sm'
                  : isLight
                    ? 'text-[#787b86] hover:bg-[#f0f3fa] hover:text-[#131722]'
                    : 'text-[#787b86] hover:bg-[#2a2e39] hover:text-white'
              }`}
              title={
                isPinned
                  ? isZh
                    ? '取消固定 (点击背景关闭)'
                    : 'Unpin (Click outside to close)'
                  : isZh
                    ? '固定窗口 (防止点击外部关闭)'
                    : 'Pin window (Keep open on outside click)'
              }
              aria-label="Pin"
            >
              <Pin className={`w-4 h-4 ${isPinned ? 'rotate-45' : ''}`} />
            </button>

            {/* Close Button */}
            <button
              type="button"
              onClick={closeIndicatorSettings}
              className={`p-1.5 rounded-md transition-colors ${
                isLight
                  ? 'text-[#787b86] hover:bg-[#f0f3fa] hover:text-[#131722]'
                  : 'text-[#787b86] hover:bg-[#2a2e39] hover:text-white'
              }`}
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Tab Bar */}
        <div
          className={`flex items-center gap-6 px-5 border-b ${
            isLight ? 'border-[#e0e3eb]' : 'border-[#2a2e39]'
          }`}
        >
          {tabs.map((t) => {
            const isActive = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`relative py-2.5 text-[14px] font-medium transition-colors ${
                  isActive
                    ? isLight
                      ? 'text-[#131722]'
                      : 'text-white'
                    : 'text-[#787b86] hover:text-[#2962ff]'
                }`}
              >
                {t.label}
                {isActive && (
                  <span
                    className={`absolute left-0 right-0 bottom-0 h-[2.5px] rounded-t ${
                      isLight ? 'bg-[#131722]' : 'bg-[#2962ff]'
                    }`}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="px-5 py-4 max-h-[60vh] overflow-y-auto space-y-3">
          {/* Inputs Tab */}
          {activeTab === 'inputs' && (
            <div className="space-y-2.5">
              {inputRows.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#787b86]">
                  {isZh ? '该指标暂无可配置输入参数' : 'No configurable inputs for this indicator'}
                </div>
              ) : (
                inputRows.map((row) => {
                  if (row.items.length === 1) {
                    return renderSingleInput(row.items[0]);
                  }
                  return (
                    <div key={row.key} className="flex items-center justify-between gap-2 py-0.5">
                      <div className="flex items-center gap-2">
                        {renderSingleInput(row.items[0], true)}
                      </div>
                      <div className="flex items-center gap-2">
                        {row.items.slice(1).map((item) => renderSingleInput(item, true))}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* Style Tab */}
          {activeTab === 'style' && (
            <div className="space-y-3">
              {plotsList.length === 0 && hlinesList.length === 0 && colorInputs.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#787b86]">
                  {isZh ? '暂无可配置的绘图样式' : 'No configurable plot styles found'}
                </div>
              ) : (
                <>
                  {/* Plots from plotsMeta */}
                  {plotsList.map((plot) => {
                    const override = draftStyles[plot.id] || {};
                    const isVisible = override.visible !== false && plot.display !== 0;
                    const currentColor =
                      override.color || plot.color || '#2962ff';
                    const currentWidth = override.linewidth ?? plot.linewidth ?? 1;
                    const supportsWidth =
                      plot.type === 'line' ||
                      plot.type === 'histogram' ||
                      plot.type === 'columns' ||
                      plot.type === 'area' ||
                      plot.type === 'circles' ||
                      plot.type === 'cross';

                    return (
                      <div
                        key={plot.id}
                        className={`flex items-center justify-between gap-3 py-1.5 border-b transition-colors ${
                          isLight ? 'border-[#f0f3fa]' : 'border-[#2a2e39]/50'
                        }`}
                      >
                        {/* Visibility Checkbox & Label */}
                        <label className="flex items-center gap-2.5 cursor-pointer select-none min-w-0">
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={isVisible}
                            data-keep-white={isVisible ? 'true' : undefined}
                            onClick={() => setPlotStyle(plot.id, { visible: !isVisible })}
                            className={`w-[18px] h-[18px] rounded-[4px] flex items-center justify-center border transition-colors shrink-0 ${
                              isVisible
                                ? isLight
                                  ? 'bg-[#131722] border-[#131722] text-white'
                                  : 'bg-[#2962ff] border-[#2962ff] text-white'
                                : isLight
                                  ? 'bg-white border-[#b2b5be]'
                                  : 'bg-[#131722] border-[#434651]'
                            }`}
                          >
                            {isVisible && <Check className="w-3.5 h-3.5 stroke-[2.8]" />}
                          </button>
                          <span
                            className={`text-[13px] truncate ${
                              isLight ? 'text-[#131722]' : 'text-[#d1d4dc]'
                            }`}
                            title={plot.title || plot.id}
                          >
                            {plot.title || plot.id}
                          </span>
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded font-mono shrink-0 ${
                              isLight
                                ? 'bg-[#f0f3fa] text-[#787b86]'
                                : 'bg-[#131722] text-[#787b86]'
                            }`}
                          >
                            {getPlotTypeBadge(plot.type, isZh)}
                          </span>
                        </label>

                        {/* Style Controls: Color Picker + Width Selector */}
                        <div className="flex items-center gap-2 shrink-0">
                          {/* Color Swatch */}
                          <label
                            className="relative flex items-center justify-center w-7 h-7 rounded-[4px] border cursor-pointer shrink-0 shadow-sm transition-transform hover:scale-105"
                            style={{
                              backgroundColor: currentColor,
                              borderColor: isLight ? '#d1d4dc' : '#434651',
                            }}
                            title={currentColor}
                          >
                            <input
                              type="color"
                              value={
                                currentColor.startsWith('#') && currentColor.length >= 7
                                  ? currentColor.slice(0, 7)
                                  : '#2962ff'
                              }
                              onChange={(e) => setPlotStyle(plot.id, { color: e.target.value })}
                              className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                            />
                          </label>

                          {/* Line Width Selector */}
                          {supportsWidth && (
                            <div
                              className={`flex items-center p-0.5 rounded-[4px] border ${
                                isLight
                                  ? 'bg-[#f0f3fa] border-[#e0e3eb]'
                                  : 'bg-[#131722] border-[#2a2e39]'
                              }`}
                            >
                              {[1, 2, 3, 4].map((w) => (
                                <button
                                  key={w}
                                  type="button"
                                  onClick={() => setPlotStyle(plot.id, { linewidth: w })}
                                  className={`px-1.5 py-0.5 text-[11px] rounded transition-colors ${
                                    currentWidth === w
                                      ? isLight
                                        ? 'bg-[#131722] text-white font-semibold'
                                        : 'bg-[#2962ff] text-white font-semibold'
                                      : 'text-[#787b86] hover:text-[#131722] dark:hover:text-white'
                                  }`}
                                  title={`${w}px`}
                                >
                                  {w}px
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {/* Horizontal Lines (hlines) */}
                  {hlinesList.map((hline) => {
                    const override = draftStyles[hline.id] || {};
                    const isVisible = override.visible !== false;
                    const currentColor = override.color || hline.color || '#787b86';
                    const currentWidth = override.linewidth ?? hline.linewidth ?? 1;

                    return (
                      <div
                        key={hline.id}
                        className={`flex items-center justify-between gap-3 py-1.5 border-b transition-colors ${
                          isLight ? 'border-[#f0f3fa]' : 'border-[#2a2e39]/50'
                        }`}
                      >
                        <label className="flex items-center gap-2.5 cursor-pointer select-none min-w-0">
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={isVisible}
                            data-keep-white={isVisible ? 'true' : undefined}
                            onClick={() => setPlotStyle(hline.id, { visible: !isVisible })}
                            className={`w-[18px] h-[18px] rounded-[4px] flex items-center justify-center border transition-colors shrink-0 ${
                              isVisible
                                ? isLight
                                  ? 'bg-[#131722] border-[#131722] text-white'
                                  : 'bg-[#2962ff] border-[#2962ff] text-white'
                                : isLight
                                  ? 'bg-white border-[#b2b5be]'
                                  : 'bg-[#131722] border-[#434651]'
                            }`}
                          >
                            {isVisible && <Check className="w-3.5 h-3.5 stroke-[2.8]" />}
                          </button>
                          <span
                            className={`text-[13px] truncate ${
                              isLight ? 'text-[#131722]' : 'text-[#d1d4dc]'
                            }`}
                            title={hline.title || `${hline.price}`}
                          >
                            {hline.title || (isZh ? `水平线 (${hline.price})` : `HLine (${hline.price})`)}
                          </span>
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded font-mono shrink-0 ${
                              isLight
                                ? 'bg-[#f0f3fa] text-[#787b86]'
                                : 'bg-[#131722] text-[#787b86]'
                            }`}
                          >
                            {isZh ? '水平线' : 'HLine'}
                          </span>
                        </label>

                        <div className="flex items-center gap-2 shrink-0">
                          <label
                            className="relative flex items-center justify-center w-7 h-7 rounded-[4px] border cursor-pointer shrink-0 shadow-sm transition-transform hover:scale-105"
                            style={{
                              backgroundColor: currentColor,
                              borderColor: isLight ? '#d1d4dc' : '#434651',
                            }}
                            title={currentColor}
                          >
                            <input
                              type="color"
                              value={
                                currentColor.startsWith('#') && currentColor.length >= 7
                                  ? currentColor.slice(0, 7)
                                  : '#787b86'
                              }
                              onChange={(e) => setPlotStyle(hline.id, { color: e.target.value })}
                              className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                            />
                          </label>

                          <div
                            className={`flex items-center p-0.5 rounded-[4px] border ${
                              isLight
                                ? 'bg-[#f0f3fa] border-[#e0e3eb]'
                                : 'bg-[#131722] border-[#2a2e39]'
                            }`}
                          >
                            {[1, 2, 3, 4].map((w) => (
                              <button
                                key={w}
                                type="button"
                                onClick={() => setPlotStyle(hline.id, { linewidth: w })}
                                className={`px-1.5 py-0.5 text-[11px] rounded transition-colors ${
                                  currentWidth === w
                                    ? isLight
                                      ? 'bg-[#131722] text-white font-semibold'
                                      : 'bg-[#2962ff] text-white font-semibold'
                                    : 'text-[#787b86] hover:text-[#131722] dark:hover:text-white'
                                }`}
                                title={`${w}px`}
                              >
                                {w}px
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {/* Color inputs if any */}
                  {colorInputs.length > 0 && (
                    <div className="pt-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[#787b86] mb-2">
                        {isZh ? '输入颜色' : 'Input Colors'}
                      </div>
                      <div className="space-y-1.5">
                        {colorInputs.map((inp) => renderSingleInput(inp))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Visibility Tab */}
          {activeTab === 'visibility' && (
            <div className="space-y-2.5">
              {(
                [
                  ['seconds', isZh ? '秒' : 'Seconds'],
                  ['minutes', isZh ? '分钟' : 'Minutes'],
                  ['hours', isZh ? '小时' : 'Hours'],
                  ['days', isZh ? '天' : 'Days'],
                  ['weeks', isZh ? '周' : 'Weeks'],
                  ['months', isZh ? '月' : 'Months'],
                ] as const
              ).map(([key, label]) => {
                const checked = visibility[key];
                return (
                  <label
                    key={key}
                    className="flex items-center gap-2.5 cursor-pointer select-none py-0.5"
                  >
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      data-keep-white={checked ? 'true' : undefined}
                      onClick={() =>
                        setVisibility((prev) => ({ ...prev, [key]: !prev[key] }))
                      }
                      className={`w-[18px] h-[18px] rounded-[4px] flex items-center justify-center border transition-colors ${
                        checked
                          ? isLight
                            ? 'bg-[#131722] border-[#131722] text-white'
                            : 'bg-[#2962ff] border-[#2962ff] text-white'
                          : isLight
                            ? 'bg-white border-[#b2b5be]'
                            : 'bg-[#131722] border-[#434651]'
                      }`}
                    >
                      {checked && <Check className="w-3.5 h-3.5 stroke-[2.8]" />}
                    </button>
                    <span className={`text-[13px] ${isLight ? 'text-[#131722]' : 'text-[#d1d4dc]'}`}>
                      {label}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer with Presets Dropdown */}
        <div
          className={`relative flex items-center justify-between px-5 py-3 border-t ${
            isLight ? 'border-[#e0e3eb]' : 'border-[#2a2e39]'
          }`}
        >
          {/* Defaults / Presets Button */}
          <div className="relative" ref={presetsDropdownRef}>
            <button
              type="button"
              onClick={() => setPresetsOpen(!presetsOpen)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] border text-[13px] font-medium transition-colors ${
                presetsOpen
                  ? isLight
                    ? 'border-[#131722] bg-[#f0f3fa] text-[#131722]'
                    : 'border-[#2962ff] bg-[#2962ff]/10 text-white'
                  : isLight
                    ? 'border-[#e0e3eb] text-[#131722] hover:bg-[#f0f3fa]'
                    : 'border-[#2a2e39] text-[#d1d4dc] hover:bg-[#2a2e39]'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{isZh ? '系统预设' : 'Defaults'}</span>
              {presetsOpen ? (
                <ChevronUp className="w-3.5 h-3.5 ml-0.5 opacity-70" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 ml-0.5 opacity-70" />
              )}
            </button>

            {/* Presets Popover (drops upward) */}
            {presetsOpen && (
              <div
                className={`absolute bottom-full left-0 mb-2 w-64 rounded-[8px] border shadow-2xl py-1 z-50 animate-fadeIn text-[13px] ${
                  isLight
                    ? 'bg-white border-[#e0e3eb] text-[#131722]'
                    : 'bg-[#1e222d] border-[#2a2e39] text-[#d1d4dc]'
                }`}
              >
                {/* Reset to defaults */}
                <button
                  type="button"
                  onClick={handleResetDefaults}
                  className={`w-full flex items-center gap-2 px-3 py-2 text-left transition-colors ${
                    isLight ? 'hover:bg-[#f0f3fa]' : 'hover:bg-[#2a2e39]'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5 text-[#787b86]" />
                  <span>{isZh ? '重置为默认值' : 'Reset to Default'}</span>
                </button>

                {/* Save as default */}
                <button
                  type="button"
                  onClick={handleSaveAsDefault}
                  className={`w-full flex items-center gap-2 px-3 py-2 text-left transition-colors ${
                    isLight ? 'hover:bg-[#f0f3fa]' : 'hover:bg-[#2a2e39]'
                  }`}
                >
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                  <span>{isZh ? '保存为默认值' : 'Save as Default'}</span>
                </button>

                <div className={`h-px my-1 ${isLight ? 'bg-[#e0e3eb]' : 'bg-[#2a2e39]'}`} />

                {/* Save as preset toggle */}
                {isSavingPreset ? (
                  <div className="px-3 py-2 space-y-1.5">
                    <input
                      type="text"
                      autoFocus
                      placeholder={isZh ? '输入预设名称...' : 'Preset name...'}
                      value={presetNameDraft}
                      onChange={(e) => setPresetNameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSavePreset();
                        if (e.key === 'Escape') setIsSavingPreset(false);
                      }}
                      className={`w-full h-7 px-2 text-xs rounded border focus:outline-none ${
                        isLight
                          ? 'border-[#e0e3eb] bg-white text-[#131722] focus:border-[#2962ff]'
                          : 'border-[#2a2e39] bg-[#131722] text-[#d1d4dc] focus:border-[#2962ff]'
                      }`}
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setIsSavingPreset(false)}
                        className="px-2 py-0.5 text-xs rounded hover:opacity-80 text-[#787b86]"
                      >
                        {isZh ? '取消' : 'Cancel'}
                      </button>
                      <button
                        type="button"
                        onClick={handleSavePreset}
                        className={`px-2 py-0.5 text-xs rounded text-white ${
                          isLight ? 'bg-[#131722]' : 'bg-[#2962ff]'
                        }`}
                      >
                        {isZh ? '保存' : 'Save'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsSavingPreset(true)}
                    className={`w-full flex items-center gap-2 px-3 py-2 text-left transition-colors ${
                      isLight ? 'hover:bg-[#f0f3fa]' : 'hover:bg-[#2a2e39]'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5 text-[#2962ff]" />
                    <span>{isZh ? '另存为预设...' : 'Save as Preset...'}</span>
                  </button>
                )}

                {/* User Presets List */}
                <div className={`h-px my-1 ${isLight ? 'bg-[#e0e3eb]' : 'bg-[#2a2e39]'}`} />

                <div className="px-3 py-1 text-[11px] font-semibold text-[#787b86] uppercase tracking-wider">
                  {isZh ? '我的预设' : 'My Presets'} ({presetsList.length})
                </div>

                {presetsList.length === 0 ? (
                  <div className="px-3 py-2 text-xs text-[#787b86] italic">
                    {isZh ? '暂无自定义预设' : 'No custom presets'}
                  </div>
                ) : (
                  <div className="max-h-36 overflow-y-auto py-0.5">
                    {presetsList.map((preset) => (
                      <div
                        key={preset.id}
                        onClick={() => handleApplyPreset(preset)}
                        className={`flex items-center justify-between px-3 py-1.5 cursor-pointer transition-colors ${
                          isLight ? 'hover:bg-[#f0f3fa]' : 'hover:bg-[#2a2e39]'
                        }`}
                      >
                        <div className="flex items-center gap-2 truncate">
                          <Bookmark className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                          <span className="truncate text-xs">{preset.name}</span>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => handleDeletePreset(preset.id, e)}
                          className="p-1 rounded text-[#787b86] hover:text-red-500 transition-colors"
                          title={isZh ? '删除预设' : 'Delete preset'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Feedback Toast */}
          {presetFeedback && (
            <div className="text-xs text-emerald-500 font-medium animate-fadeIn">
              {presetFeedback}
            </div>
          )}

          {/* Action Buttons: Cancel & OK */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={closeIndicatorSettings}
              className={`px-4 py-1.5 rounded-[6px] border text-[13px] font-medium transition-colors ${
                isLight
                  ? 'border-[#131722] text-[#131722] hover:bg-[#f0f3fa]'
                  : 'border-[#434651] text-[#d1d4dc] hover:bg-[#2a2e39]'
              }`}
            >
              {isZh ? '取消' : 'Cancel'}
            </button>
            <button
              type="button"
              data-keep-white="true"
              onClick={handleConfirm}
              className={`px-4 py-1.5 rounded-[6px] text-[13px] font-medium transition-colors ${
                isLight
                  ? 'bg-[#131722] text-white hover:bg-[#2a2e39]'
                  : 'bg-[#2962ff] text-white hover:bg-[#1e53e5]'
              }`}
            >
              {isZh ? '确认' : 'OK'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
