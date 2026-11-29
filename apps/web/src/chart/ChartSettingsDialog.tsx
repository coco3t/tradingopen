import React, { useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { DEFAULT_CANDLE_STYLE, type CandleStyle } from './candle-style';
import { DISPLAY_TIMEZONES, type TimezoneSelection } from './display-timezone';
import type { ChartCanvasSettings, ChartLegendSettings } from './workspace-layout';
import type { Locale } from '../services/i18n';

export interface ChartSettings {
  showCountdown: boolean;
  timezone?: TimezoneSelection;
  candleStyle?: CandleStyle;
  priceSource?: 'open' | 'high' | 'low' | 'close';
  baselineBaseLevelPercentage?: number;
  renkoBrickSize: number;
  renkoAtrLength: number;
  renkoSource?: 'close' | 'high_low';
  kagiReversal: number;
  pointFigureBoxSize: number;
  pointFigureReversalBoxes: number;
  priceScaleMode: 0 | 1 | 2 | 3;
  autoScale: boolean;
  inverted: boolean;
  priceRange: { from: number; to: number };
  theme: 'dark' | 'light';
  canvas?: ChartCanvasSettings;
  legend?: ChartLegendSettings;
}

export const DEFAULT_CANVAS_SETTINGS: ChartCanvasSettings = { showGrid: true, showCrosshair: true };
export const DEFAULT_LEGEND_SETTINGS: ChartLegendSettings = { showMainSeries: true, showStudies: true, showComparisons: true };

export interface ChartSettingsDialogProps {
  open: boolean;
  value: ChartSettings;
  locale?: Locale;
  onClose: () => void;
  /** Apply all settings to the active pane; reject or throw on failure. */
  onApply: (settings: ChartSettings) => void | Promise<void>;
}

/** Settings available on the Rust chart's main price scale. */
export const ChartSettingsDialog: React.FC<ChartSettingsDialogProps> = ({ open, value, locale = 'en', onClose, onApply }) => {
  const isZh = locale === 'zh';
  const titleId = useId();
  const firstRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const generationRef = useRef(0);
  const [atrLength, setAtrLength] = useState(String(value.renkoAtrLength || 14));
  const [atrMode, setAtrMode] = useState(value.renkoAtrLength > 0);
  const [renkoSource, setRenkoSource] = useState<'close' | 'high_low'>(value.renkoSource ?? 'close');
  const [brickSize, setBrickSize] = useState(String(value.renkoBrickSize));
  const [kagiReversal, setKagiReversal] = useState(String(value.kagiReversal));
  const [pointBox, setPointBox] = useState(String(value.pointFigureBoxSize));
  const [pointReversal, setPointReversal] = useState(String(value.pointFigureReversalBoxes));
  const [timezone, setTimezone] = useState<TimezoneSelection>(value.timezone ?? 'Etc/UTC');
  const [mode, setMode] = useState<0 | 1 | 2 | 3>(value.priceScaleMode);
  const [autoScale, setAutoScale] = useState(value.autoScale);
  const [inverted, setInverted] = useState(value.inverted);
  const [theme, setTheme] = useState(value.theme);
  const [showCountdown, setShowCountdown] = useState(value.showCountdown);
  const [canvas, setCanvas] = useState<ChartCanvasSettings>(value.canvas ?? DEFAULT_CANVAS_SETTINGS);
  const [legend, setLegend] = useState<ChartLegendSettings>(value.legend ?? DEFAULT_LEGEND_SETTINGS);
  const [candleStyle, setCandleStyle] = useState<CandleStyle>(value.candleStyle ?? DEFAULT_CANDLE_STYLE);
  const [priceSource, setPriceSource] = useState(value.priceSource ?? 'close');
  const [baselineLevel, setBaselineLevel] = useState(String(value.baselineBaseLevelPercentage ?? 50));
  const [from, setFrom] = useState(String(value.priceRange.from));
  const [to, setTo] = useState(String(value.priceRange.to));
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!open) return;
    setBrickSize(String(value.renkoBrickSize));
    setAtrMode(value.renkoAtrLength > 0);
    setAtrLength(String(value.renkoAtrLength || 14));
    setRenkoSource(value.renkoSource ?? 'close');
    setKagiReversal(String(value.kagiReversal));
    setPointBox(String(value.pointFigureBoxSize));
    setPointReversal(String(value.pointFigureReversalBoxes));
    setTimezone(value.timezone ?? 'Etc/UTC');
    setMode(value.priceScaleMode);
    setAutoScale(value.autoScale);
    setInverted(value.inverted);
    setTheme(value.theme);
    setShowCountdown(value.showCountdown);
    setCanvas(value.canvas ?? DEFAULT_CANVAS_SETTINGS);
    setLegend(value.legend ?? DEFAULT_LEGEND_SETTINGS);
    setCandleStyle(value.candleStyle ?? DEFAULT_CANDLE_STYLE);
    setPriceSource(value.priceSource ?? 'close');
    setBaselineLevel(String(value.baselineBaseLevelPercentage ?? 50));
    setFrom(String(value.priceRange.from));
    setTo(String(value.priceRange.to));
    setError('');
    setPending(false);
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    firstRef.current?.focus();
    return () => {
      generationRef.current += 1;
      previouslyFocused?.focus();
    };
    // Refresh when opening, not while the user is editing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'Tab' && dialogRef.current) {
        const controls = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled)'));
        if (!controls.length) return;
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && (document.activeElement === first || !dialogRef.current.contains(document.activeElement))) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current.contains(document.activeElement))) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const isDark = value.theme === 'dark';
  const surface = isDark ? 'border-[#2a2e39] bg-[#1e222d] text-[#d1d4dc]' : 'border-[#e0e3eb] bg-white text-[#131722]';
  const muted = isDark ? 'text-[#9598a1]' : 'text-[#6a6d78]';
  const input = `w-full rounded border px-2 py-1.5 text-sm outline-none focus:border-[#2962ff] ${isDark ? 'border-[#363a45] bg-[#131722]' : 'border-[#cfd4dc] bg-white'}`;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const parsedBrick = Number(brickSize);
    const validBrick = !!brickSize.trim() && Number.isFinite(parsedBrick) && parsedBrick > 0;
    if (!atrMode && !validBrick) {
      setError(isZh ? '砖大小必须是有限的正数。' : 'Brick size must be a finite positive number.');
      return;
    }
    const brick = validBrick ? parsedBrick : value.renkoBrickSize;
    const atr = Number(atrLength);
    if (atrMode && (!atrLength.trim() || !Number.isInteger(atr) || atr < 1 || atr > 0xffffffff)) {
      setError(isZh ? 'ATR 周期须为正整数。' : 'ATR length must be a positive integer.');
      return;
    }
    const reversal = Number(kagiReversal);
    if (!kagiReversal.trim() || !Number.isFinite(reversal) || reversal <= 0) {
      setError(isZh ? 'Kagi 反转值必须是有限的正数。' : 'Kagi reversal must be a finite positive number.');
      return;
    }
    const baselineBaseLevelPercentage = Number(baselineLevel);
    if (!baselineLevel.trim() || !Number.isFinite(baselineBaseLevelPercentage) || baselineBaseLevelPercentage < 0 || baselineBaseLevelPercentage > 100) {
      setError(isZh ? 'Baseline 基准线位置须在 0 到 100 之间。' : 'Baseline level must be between 0 and 100.');
      return;
    }
    const boxSize = Number(pointBox);
    const reversalBoxes = Number(pointReversal);
    if (!pointBox.trim() || !Number.isFinite(boxSize) || boxSize <= 0 || !pointReversal.trim() || !Number.isInteger(reversalBoxes) || reversalBoxes < 1 || reversalBoxes > 0xffffffff) {
      setError(isZh ? '点数图格子大小必须为有限正数，反转格数须为正整数。' : 'Point and Figure box size must be a finite positive number and reversal must be a positive integer.');
      return;
    }
    const min = Number(from);
    const max = Number(to);
    if (!autoScale && (!from.trim() || !to.trim() || !Number.isFinite(min) || !Number.isFinite(max) || min >= max || (mode === 1 && min <= 0))) {
      setError(isZh ? '请输入有效的价格区间：最小值须小于最大值，对数模式下最小值须大于零。' : 'Enter a valid price range: the minimum must be less than the maximum and positive for logarithmic mode.');
      return;
    }
    const request = ++generationRef.current;
    setError('');
    setPending(true);
    try {
      await onApply({ timezone, candleStyle, priceSource, baselineBaseLevelPercentage, showCountdown, canvas, legend, renkoBrickSize: brick, renkoAtrLength: atrMode ? atr : 0, renkoSource, kagiReversal: reversal, pointFigureBoxSize: boxSize, pointFigureReversalBoxes: reversalBoxes, priceScaleMode: mode, autoScale, inverted, theme, priceRange: autoScale ? value.priceRange : { from: min, to: max } });
      if (request === generationRef.current) onClose();
    } catch (cause) {
      if (request === generationRef.current) {
        const detail = cause instanceof Error ? cause.message : String(cause || '');
        setError(`${isZh ? '无法应用设置' : 'Could not apply settings'}${detail ? `: ${detail}` : '.'}`);
      }
    } finally {
      if (request === generationRef.current) setPending(false);
    }
  };

  const restoreDefaults = () => {
    setAtrMode(false);
    setAtrLength('14');
    setRenkoSource('close');
    setBrickSize('1');
    setKagiReversal('1');
    setPointBox('1');
    setPointReversal('3');
    setTimezone('Etc/UTC');
    setMode(0);
    setAutoScale(true);
    setInverted(false);
    setShowCountdown(false);
    setCandleStyle(DEFAULT_CANDLE_STYLE);
    setPriceSource('close');
    setBaselineLevel('50');
    setCanvas(DEFAULT_CANVAS_SETTINGS);
    setLegend(DEFAULT_LEGEND_SETTINGS);
    setFrom(String(value.priceRange.from));
    setTo(String(value.priceRange.to));
    setError('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className={`w-full max-h-[calc(100dvh-2rem)] max-w-sm overflow-y-auto overscroll-contain rounded-md border p-4 shadow-xl ${surface}`}>
        <div className="mb-4 flex items-center justify-between">
          <h2 id={titleId} className="text-sm font-medium">{isZh ? '图表设置' : 'Chart settings'}</h2>
          <button ref={firstRef} type="button" onClick={onClose} aria-label={isZh ? '关闭' : 'Close'} className={`rounded p-1 ${muted}`}><X size={16} aria-hidden="true" /></button>
        </div>
        <form onSubmit={submit} className="space-y-4">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showCountdown} onChange={event => setShowCountdown(event.target.checked)} />{isZh ? '显示 K 线收盘倒计时' : 'Show countdown to bar close'}</label>
          <fieldset className="space-y-2"><legend className={`text-xs ${muted}`}>{isZh ? '画布' : 'Canvas'}</legend>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={canvas.showGrid} onChange={event => setCanvas({ ...canvas, showGrid: event.target.checked })} />{isZh ? '显示网格线' : 'Show grid lines'}</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={canvas.showCrosshair} onChange={event => setCanvas({ ...canvas, showCrosshair: event.target.checked })} />{isZh ? '显示十字光标' : 'Show crosshair'}</label>
          </fieldset>
          <label className="block text-xs"><span className={`mb-1 block ${muted}`}>{isZh ? 'Renko 箱体模式' : 'Renko box method'}</span>
            <select value={atrMode ? 'atr' : 'fixed'} onChange={event => setAtrMode(event.target.value === 'atr')} className={input}><option value="fixed">{isZh ? '固定' : 'Fixed'}</option><option value="atr">ATR</option></select>
          </label>
          <label className="block text-xs"><span className={`mb-1 block ${muted}`}>{isZh ? 'Renko 价格来源' : 'Renko price source'}</span>
            <select value={renkoSource} onChange={event => setRenkoSource(event.target.value === 'high_low' ? 'high_low' : 'close')} className={input}><option value="close">{isZh ? '收盘价 (Close)' : 'Close'}</option><option value="high_low">{isZh ? '最高/最低价 (High/Low)' : 'High/Low'}</option></select>
          </label>
          {atrMode && <label className="block text-xs"><span className={`mb-1 block ${muted}`}>{isZh ? 'ATR 周期' : 'ATR length'}</span><input type="number" min="1" max="4294967295" step="1" value={atrLength} onChange={event => setAtrLength(event.target.value)} className={input} /><span className={`mt-1 block ${muted}`}>{isZh ? '本地近似：使用最新 ATR 重算全部砖块，历史可能变化。' : 'Local approximation: all bricks are rebuilt using the latest ATR, so history can change.'}</span></label>}
          <label className="block text-xs"><span className={`mb-1 block ${muted}`}>{isZh ? 'Renko 砖大小（价格单位）' : 'Renko brick size (price units)'}</span>
            <input type="number" step="any" value={brickSize} disabled={atrMode} onChange={event => setBrickSize(event.target.value)} className={`${input} disabled:opacity-50`} />
            <span className={`mt-1 block ${muted}`}>{isZh ? '仅固定模式使用。按收盘价生成，反转需要两砖。默认约为当前价格的 1%，可按品种修改。' : 'Used only in fixed mode. Built from closes with a two-brick reversal. Defaults to about 1% of the current price and can be changed per symbol.'}</span>
          </label>
          <label className="block text-xs"><span className={`mb-1 block ${muted}`}>{isZh ? 'Kagi 反转值（价格单位）' : 'Kagi reversal (price units)'}</span>
            <input type="number" step="any" value={kagiReversal} onChange={event => setKagiReversal(event.target.value)} className={input} />
            <span className={`mt-1 block ${muted}`}>{isZh ? '按收盘价生成，采用固定绝对反转值；默认 1，可按品种修改。' : 'Built from closes using a fixed absolute reversal; defaults to 1 and can be changed per symbol.'}</span>
          </label>
          <label className="block text-xs"><span className={`mb-1 block ${muted}`}>{isZh ? '点数图格子大小（价格单位）' : 'Point and Figure box size (price units)'}</span>
            <input type="number" step="any" value={pointBox} onChange={event => setPointBox(event.target.value)} className={input} />
          </label>
          <label className="block text-xs"><span className={`mb-1 block ${muted}`}>{isZh ? '点数图反转格数' : 'Point and Figure reversal boxes'}</span>
            <input type="number" min="1" max="4294967295" step="1" value={pointReversal} onChange={event => setPointReversal(event.target.value)} className={input} />
            <span className={`mt-1 block ${muted}`}>{isZh ? '按收盘价生成，默认格子大小为 1，反转格数为 3；可按品种修改。' : 'Built from closes; defaults to box size 1 and three-box reversal, configurable per symbol.'}</span>
          </label>
          <label className="block text-xs"><span className={`mb-1 block ${muted}`}>{isZh ? '价格轴模式'   : 'Price scale'}</span>
            <select value={mode} onChange={event => setMode(Number(event.target.value) as 0 | 1 | 2 | 3)} className={input}>
              <option value={0}>{isZh ? '线性' : 'Linear'}</option><option value={1}>{isZh ? '对数' : 'Logarithmic'}</option><option value={2}>{isZh ? '百分比' : 'Percentage'}</option><option value={3}>{isZh ? '基准 100' : 'Indexed to 100'}</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={autoScale} onChange={event => setAutoScale(event.target.checked)} />{isZh ? '自动缩放价格轴' : 'Auto scale'}</label>
          {!autoScale && <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs"><span className={`mb-1 block ${muted}`}>{isZh ? '最低价格' : 'Minimum price'}</span><input type="number" step="any" value={from} onChange={event => setFrom(event.target.value)} className={input} /></label>
            <label className="block text-xs"><span className={`mb-1 block ${muted}`}>{isZh ? '最高价格' : 'Maximum price'}</span><input type="number" step="any" value={to} onChange={event => setTo(event.target.value)} className={input} /></label>
          </div>}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={inverted} onChange={event => setInverted(event.target.checked)} />{isZh ? '反转价格轴' : 'Invert price scale'}</label>
          <fieldset className="space-y-2"><legend className={`text-xs ${muted}`}>{isZh ? '蜡烛样式' : 'Candlestick style'}</legend>
            {([['drawBody', 'upBody', 'downBody', isZh ? '实体' : 'Body'], ['drawBorder', 'upBorder', 'downBorder', isZh ? '边框' : 'Border'], ['drawWick', 'upWick', 'downWick', isZh ? '影线' : 'Wick']] as const).map(([visible, up, down, label]) => <div key={visible} className="flex items-center gap-3 text-sm">
              <label className="flex flex-1 items-center gap-2"><input type="checkbox" checked={candleStyle[visible]} onChange={event => setCandleStyle({ ...candleStyle, [visible]: event.target.checked })} />{label}</label>
              <label className="text-xs">{isZh ? '涨' : 'Up'} <input aria-label={`${label} ${isZh ? '涨' : 'up'}`} type="color" value={candleStyle[up]} onChange={event => setCandleStyle({ ...candleStyle, [up]: event.target.value })} /></label>
              <label className="text-xs">{isZh ? '跌' : 'Down'} <input aria-label={`${label} ${isZh ? '跌' : 'down'}`} type="color" value={candleStyle[down]} onChange={event => setCandleStyle({ ...candleStyle, [down]: event.target.value })} /></label>
            </div>)}
          </fieldset>
          <label className="block text-xs"><span className={`mb-1 block ${muted}`}>{isZh ? '主序列价格来源' : 'Main series price source'}</span>
            <select value={priceSource} onChange={event => setPriceSource(event.target.value as typeof priceSource)} className={input}>{(['close', 'open', 'high', 'low'] as const).map(source => <option key={source} value={source}>{source}</option>)}</select>
          </label>
          <label className="block text-xs"><span className={`mb-1 block ${muted}`}>{isZh ? 'Baseline 基准线位置 (%)' : 'Baseline level (%)'}</span>
            <input type="number" min="0" max="100" step="0.1" value={baselineLevel} onChange={event => setBaselineLevel(event.target.value)} className={input} />
          </label>
          <label className="block text-xs"><span className={`mb-1 block ${muted}`}>{isZh ? '显示时区' : 'Display timezone'}</span>
            <select value={timezone} onChange={event => setTimezone(event.target.value as TimezoneSelection)} className={input}><option value="exchange">{isZh ? '交易所时区' : 'Exchange timezone'}</option>{DISPLAY_TIMEZONES.map(zone => <option key={zone} value={zone}>{zone}</option>)}</select>
          </label>
          <label className="block text-xs"><span className={`mb-1 block ${muted}`}>{isZh ? '主题' : 'Theme'}</span>
            <select value={theme} onChange={event => setTheme(event.target.value as 'dark' | 'light')} className={input}><option value="dark">{isZh ? '深色' : 'Dark'}</option><option value="light">{isZh ? '浅色' : 'Light'}</option></select>
          </label>
          <fieldset className="space-y-2"><legend className={`text-xs ${muted}`}>{isZh ? '图例' : 'Legend'}</legend>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={legend.showMainSeries} onChange={event => setLegend({ ...legend, showMainSeries: event.target.checked })} />{isZh ? '主序列图例' : 'Main series legend'}</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={legend.showStudies} onChange={event => setLegend({ ...legend, showStudies: event.target.checked })} />{isZh ? '指标图例' : 'Study legend'}</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={legend.showComparisons} onChange={event => setLegend({ ...legend, showComparisons: event.target.checked })} />{isZh ? '比较品种图例' : 'Comparison legend'}</label>
          </fieldset>
          {error && <p role="alert" className="break-words text-xs text-[#f23645]">{error}</p>}
          <div className="flex items-center justify-between gap-2"><button type="button" onClick={restoreDefaults} disabled={pending} className={`rounded px-2 py-1.5 text-xs ${muted}`}>{isZh ? '恢复默认' : 'Restore defaults'}</button><div className="flex gap-2"><button type="button" onClick={onClose} className={`rounded px-3 py-1.5 text-xs ${muted}`}>{isZh ? '取消' : 'Cancel'}</button><button type="submit" disabled={pending} className="rounded bg-[#2962ff] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1e53e5] disabled:opacity-50">{pending ? (isZh ? '应用中…' : 'Applying…') : (isZh ? '应用' : 'Apply')}</button></div></div>
        </form>
      </div>
    </div>
  );
};
