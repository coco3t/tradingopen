import { applyRenkoSettings } from '../chart/renko-settings';
import { getComparisonCsvSnapshot } from '../chart/comparison-csv';
/**
 * TopBar Component
 * Unified TradingView Desktop-style top toolbar:
 * Avatar | Symbol Search + Compare | Quick Timeframe Strip | Chart Style | Indicators |
 * Alerts | Bar Replay | Undo/Redo | Layout | Save | Search | Settings | Fullscreen |
 * Snapshot | Theme/Lang | Trade Toggle.
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ChevronDown,
  Play,
  Pause,
  SkipForward,
  Rewind,
  X,
  LayoutGrid,
  Sun,
  Moon,
  User,
  Search,
  PlusCircle,
  CandlestickChart,
  TrendingUp,
  AreaChart,
  BarChart3,
  AlarmClock,
  Undo2,
  Redo2,
  Settings,
  Maximize2,
  Minimize2,
  Camera,
  Cloud,
  Check,
  SlidersHorizontal,
  Pencil,
  RefreshCw,
  Layers,
  Download,
  Sparkles,
  Contrast,
} from 'lucide-react';
import { useChartStore } from '../stores/chartStore';
import { exportPineWorkspace, importPineWorkspace, importPineChartStudies, getPineCsvSnapshot } from '../stores/pineStore';
import { StudyTemplateService } from '../chart/study-template-service';
import { StudyTemplatesDialog } from './StudyTemplatesDialog';
import { ChartTemplateService } from '../chart/chart-template-service';
import { ChartTemplatesDialog } from './ChartTemplatesDialog';
import { useAlertStore } from '../stores/alertStore';
import { ReplayDatafeed } from '../chart/replay-datafeed';
import { pineStudyBridge } from '../chart/pine-study-bridge';
import { SaveLoadAdapter, type SavedWorkspaceInfo } from '../chart/save-load-adapter';
import { parseWorkspaceLayout, parseRustPaneState } from '../chart/workspace-layout';
import { COMPARISON_PRICE_SOURCES, comparisonMarketKey, isComparisonSpreadExpression, type ComparisonPriceSource } from '../chart/comparison-series';
import { parseSpreadExpression } from '../chart/spread-expression';
import { customThemesManager, PRESET_THEMES, type ThemePresetId } from '../chart/custom-themes';
import { drawingSyncHub, type DrawingSyncMode } from '../chart/drawing-sync';
import { scanHarmonicPatterns, toXabcdDrawingSpec, type HarmonicScanResult, type XabcdDrawingSpec } from '../chart/harmonic-scanner';
import { barTimeToSeconds } from '../chart/bar-time';
import { api } from '../services/api';
import type { ExchangeId, SymbolMeta } from '@tradingopen/shared';
import { useTranslation } from '../services/i18n';
import { ChartSettingsDialog, type ChartSettings } from '../chart/ChartSettingsDialog';
import { sameChartSettingsTarget, type ChartSettingsTarget } from '../chart/chart-settings-target';
import { rawChartDataToCsv, validateCsvSourceBars } from '../chart/raw-chart-csv';
import { getChartBarsSnapshot } from '../chart/chart-bars-bridge';
import type { RustExportedData, RustExportDataOptions } from '../chart/rust-chart-adapter';

interface TopBarProps {
  onOpenIndicators: () => void;
  onOpenSymbolSearch: () => void;
  replayFeed?: ReplayDatafeed;
  onHarmonicScanResult?: (result: HarmonicScanResult, specs: XabcdDrawingSpec[]) => void;
}

const PINNED_INTERVALS = [
  { labelZh: '1分', labelEn: '1m', value: '1' },
  { labelZh: '3分', labelEn: '3m', value: '3' },
  { labelZh: '5分', labelEn: '5m', value: '5' },
  { labelZh: '15分', labelEn: '15m', value: '15' },
  { labelZh: '1小时', labelEn: '1h', value: '60' },
  { labelZh: '4小时', labelEn: '4h', value: '240' },
  { labelZh: '天', labelEn: '1D', value: '1D' },
  { labelZh: '周', labelEn: '1W', value: '1W' },
  { labelZh: '月', labelEn: '1M', value: '1M' },
];

const EXTRA_INTERVALS = [
  { labelZh: '30分', labelEn: '30m', value: '30' },
  { labelZh: '2小时', labelEn: '2h', value: '120' },
];

const CHART_STYLES = [
  { id: 1, labelZh: 'K线图 (蜡烛)', labelEn: 'Candles', icon: CandlestickChart },
  { id: 9, labelZh: '空心K线图', labelEn: 'Hollow Candles', icon: CandlestickChart },
  { id: 0, labelZh: '美国线', labelEn: 'Bars', icon: BarChart3 },
  { id: 2, labelZh: '折线图', labelEn: 'Line', icon: TrendingUp },
  { id: 3, labelZh: '面积图', labelEn: 'Area', icon: AreaChart },
  { id: 10, labelZh: '基准线', labelEn: 'Baseline', icon: AreaChart },
  { id: 4, labelZh: 'Renko 砖形图', labelEn: 'Renko', icon: CandlestickChart },
  { id: 5, labelZh: 'Kagi 图', labelEn: 'Kagi', icon: TrendingUp },
  { id: 6, labelZh: '点数图', labelEn: 'Point and Figure', icon: CandlestickChart },
  { id: 7, labelZh: '换行图', labelEn: 'Line break', icon: BarChart3 },
  { id: 8, labelZh: '平均K线', labelEn: 'Heikin Ashi', icon: CandlestickChart },
  { id: 14, labelZh: '带标记折线', labelEn: 'Line with markers', icon: TrendingUp },
  { id: 15, labelZh: '阶梯线', labelEn: 'Step line', icon: TrendingUp },
  { id: 21, labelZh: 'HLC 线', labelEn: 'HLC bars', icon: BarChart3 },
  { id: 12, labelZh: '高低线', labelEn: 'High-low', icon: BarChart3 },
  { id: 13, labelZh: '柱状图', labelEn: 'Columns', icon: BarChart3 },
  { id: 16, labelZh: 'HLC 面积图', labelEn: 'HLC area', icon: AreaChart },
  { id: 19, labelZh: '成交量蜡烛', labelEn: 'Volume candles', icon: CandlestickChart },
];

const POPULAR_SYMBOLS = [
  { symbol: 'BTCUSDT', name: 'Bitcoin / TetherUS' },
  { symbol: 'ETHUSDT', name: 'Ethereum / TetherUS' },
  { symbol: 'SOLUSDT', name: 'Solana / TetherUS' },
  { symbol: 'BNBUSDT', name: 'BNB / TetherUS' },
  { symbol: 'XRPUSDT', name: 'Ripple / TetherUS' },
  { symbol: 'DOGEUSDT', name: 'Dogecoin / TetherUS' },
];

export const TopBar: React.FC<TopBarProps> = ({
  onOpenIndicators,
  onOpenSymbolSearch,
  replayFeed,
  onHarmonicScanResult,
}) => {
  const {
    symbol,
    interval,
    chartType,
    exportLayout,
    restoreLayout,
    savedLayoutId,
    savedLayoutName,
    savedLayoutSource,
    setSavedLayout,
    setSymbol,
    setInterval,
    setChartType,
    layout,
    setLayout,
    syncSymbol,
    syncInterval,
    syncCrosshair,
    setSyncCrosshair,
    setSyncSymbol,
    setSyncInterval,
    theme,
    toggleTheme,
    locale,
    setLocale,
    openRightSidebarTab,
    openBottomDock,
    canUndo,
    canRedo,
    isReplayActive,
    isReplayPlaying,
    replaySpeed,
    setReplayActive,
    setReplaySpeed,
  } = useChartStore();

  const activeAlertsCount = useAlertStore((s) => s.alerts.filter((a) => a.isActive).length);
  const openCreateAlertModal = useAlertStore((s) => s.openCreateModal);
  const { t } = useTranslation();
  const isZh = locale === 'zh';
  const layoutText = isZh ? {
    title: '已保存布局', empty: '暂无已保存布局。', name: '布局名称', nameRequired: '请输入布局名称。',
    saving: '正在保存布局…', account: '已保存到账号', device: '已保存到本机', saveFailed: '保存失败',
    loadFailed: '加载失败', deleteFailed: '删除失败', renameFailed: '重命名失败', rename: '重命名',
    refresh: '刷新', cancel: '取消', current: '保存当前布局', saveAs: '另存为新布局',
    overwrite: '已存在同名布局。要覆盖它吗？', confirmDelete: '确定删除此布局吗？',
  } : {
    title: 'Saved layouts', empty: 'No saved layouts yet.', name: 'Layout name', nameRequired: 'Enter a layout name before saving.',
    saving: 'Saving layout…', account: 'Saved to your account', device: 'Saved on this device', saveFailed: 'Save failed',
    loadFailed: 'Load failed', deleteFailed: 'Delete failed', renameFailed: 'Rename failed', rename: 'Rename',
    refresh: 'Refresh', cancel: 'Cancel', current: 'Save current layout', saveAs: 'Save as new',
    overwrite: 'A layout with this name already exists. Overwrite it?', confirmDelete: 'Delete this saved layout?',
  };

  const [compareOpen, setCompareOpen] = useState(false);
  const [compareExchange, setCompareExchange] = useState<ExchangeId>('BINANCE');
  const [compareQuery, setCompareQuery] = useState('');
  const [compareSymbols, setCompareSymbols] = useState<Array<{ name: string; description?: string }>>([]);
  const [compareError, setCompareError] = useState('');
  const [compareLoading, setCompareLoading] = useState(false);
  const activePaneId = useChartStore((state) => state.charts[state.activeChartIndex].id);
  const activePaneState = useChartStore((state) => state.chartStates[state.charts[state.activeChartIndex].id]);
  const activeComparisons = parseRustPaneState(activePaneState).comparisons ?? [];
  const udfComparisonFeed = replayFeed?.udfComparisonFeed;
  const comparisonsSupported = !!udfComparisonFeed || (replayFeed?.supportsExchangeComparisons ?? true);
  useEffect(() => {
    if (!compareOpen || !comparisonsSupported) return;
    let cancelled = false;
    setCompareLoading(true); setCompareError('');
    setCompareSymbols([]);
    const timer = setTimeout(() => {
      const request = udfComparisonFeed ? udfComparisonFeed.searchPrivateSymbols(compareQuery).then(items => items.map(item => ({ name: (item as typeof item & { full_name?: string }).full_name || item.ticker || item.symbol, description: item.description }))) : api.getSymbols(compareExchange);
      void request.then(items => { if (!cancelled) setCompareSymbols(items); }).catch(error => { if (!cancelled) { setCompareSymbols([]); setCompareError(error instanceof Error ? error.message : String(error)); } }).finally(() => { if (!cancelled) setCompareLoading(false); });
    }, udfComparisonFeed ? 250 : 0);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [compareOpen, compareExchange, comparisonsSupported, udfComparisonFeed, udfComparisonFeed ? compareQuery : '']);
  const addComparison = (marketSymbol: string) => {
    if (!comparisonsSupported) return;
    const value = udfComparisonFeed ? marketSymbol.trim() : marketSymbol.trim().toUpperCase();
    if (!value) return;
    if (!udfComparisonFeed && isComparisonSpreadExpression(value)) {
      try {
        const parsed = parseSpreadExpression(value);
        if (parsed.symbols.length === 0) {
          setCompareError(isZh ? '价差表达式必须包含至少一个品种。' : 'Spread expression must reference at least one symbol.');
          return;
        }
      } catch (error) {
        setCompareError(error instanceof Error ? error.message : String(error));
        return;
      }
    }
    setCompareError('');
    const state = useChartStore.getState();
    const pane = parseRustPaneState(state.chartStates[activePaneId]);
    const existing = pane.comparisons ?? [];
    const chart = pineStudyBridge.getWidget()?.activeChart() as any;
    const mode = chart?.getPanes?.()[0]?.getMainSourcePriceScale?.()?.getMode?.();
    if (mode === 2 || mode === 3) {
      setCompareError(isZh ? '请先切换到线性或对数价格轴，再添加比较品种。' : 'Switch to a linear or logarithmic price scale before adding a comparison.');
      return;
    }
    const market = udfComparisonFeed ? { exchange: 'MOCK' as const, symbol: value, source: 'udf' as const, sourceId: udfComparisonFeed.comparisonSourceId } : { exchange: compareExchange, symbol: value };
    if (existing.some(item => comparisonMarketKey(item) === comparisonMarketKey(market))) return;
    const palette = ['#ff9800', '#2962ff', '#e91e63', '#00bcd4', '#9c27b0', '#089981'];
    state.setChartState(activePaneId, { ...pane, comparisons: [...existing, { ...market, color: palette[existing.length % palette.length] }] });
  };
  const [symbolMenuOpen, setSymbolMenuOpen] = useState(false);
  const [intervalMenuOpen, setIntervalMenuOpen] = useState(false);
  const [styleMenuOpen, setStyleMenuOpen] = useState(false);
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [themePreset, setThemePreset] = useState<ThemePresetId>(() => customThemesManager.getActivePreset());
  const [drawingSyncMode, setDrawingSyncMode] = useState<DrawingSyncMode>(() => drawingSyncHub.getMode());
  const [harmonicScanNotice, setHarmonicScanNotice] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsTarget = useRef<ChartSettingsTarget | null>(null);
  const [studyTemplatesOpen, setStudyTemplatesOpen] = useState(false);
  const [chartTemplatesOpen, setChartTemplatesOpen] = useState(false);
  const chartTemplates = useMemo(() => new ChartTemplateService(new SaveLoadAdapter(), () => {
    const state = useChartStore.getState();
    const chart = pineStudyBridge.getWidget()?.activeChart();
    if (!chart) throw new Error('Chart is not ready.');
    return { chartId: state.charts[state.activeChartIndex].id, chart };
  }), []);
  const studyTemplates = useMemo(() => new StudyTemplateService(new SaveLoadAdapter(), {
    capture: () => {
      const state = useChartStore.getState();
      const chartId = state.charts[state.activeChartIndex].id;
      return { chartId, indicators: exportPineWorkspace().indicatorsByChart[chartId] ?? [] };
    },
    replace: importPineChartStudies,
  }), []);
  const [chartSettings, setChartSettings] = useState<ChartSettings>({ showCountdown: false, renkoBrickSize: 1, renkoAtrLength: 0, kagiReversal: 1, pointFigureBoxSize: 1, pointFigureReversalBoxes: 3, priceScaleMode: 0, autoScale: true, inverted: false, priceRange: { from: 0, to: 1 }, theme });
  const [snapshotError, setSnapshotError] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportStudies, setExportStudies] = useState(false);
  const [exportComparisons, setExportComparisons] = useState(false);
  const [saveMenuOpen, setSaveMenuOpen] = useState(false);
  const [savedLayouts, setSavedLayouts] = useState<SavedWorkspaceInfo[]>([]);
  const [layoutNameDraft, setLayoutNameDraft] = useState('');
  const [layoutStatus, setLayoutStatus] = useState<{ kind: 'saving' | 'saved-server' | 'saved-local' | 'error'; message: string } | null>(null);
  const [isLoadingLayouts, setIsLoadingLayouts] = useState(false);
  const [editingLayoutId, setEditingLayoutId] = useState<string | null>(null);
  const [editingLayoutName, setEditingLayoutName] = useState('');
  const [isSavingLayout, setIsSavingLayout] = useState(false);
  const saveLoadAdapter = React.useMemo(() => new SaveLoadAdapter(), []);

  const closeAllMenus = () => {
    setSymbolMenuOpen(false);
    setIntervalMenuOpen(false);
    setStyleMenuOpen(false);
    setLayoutMenuOpen(false);
    setThemeMenuOpen(false);
    setUserMenuOpen(false);
  };

  useEffect(() => {
    const unsubTheme = customThemesManager.subscribe((snapshot) => {
      setThemePreset(snapshot.preset);
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.themePreset = snapshot.preset;
      }
    });
    const unsubDrawingSync = drawingSyncHub.subscribeMode((mode) => {
      setDrawingSyncMode(mode);
    });
    return () => {
      unsubTheme();
      unsubDrawingSync();
    };
  }, []);

  const handleSelectThemePreset = async (preset: ThemePresetId) => {
    setThemeMenuOpen(false);
    await customThemesManager.applyPreset(preset);
    if (PRESET_THEMES[preset].mode !== theme) {
      toggleTheme();
    }
  };

  const handleSetDrawingSyncMode = (mode: DrawingSyncMode) => {
    drawingSyncHub.setMode(mode);
  };

  const handleScanHarmonicPatterns = () => {
    try {
      const state = useChartStore.getState();
      const pane = state.charts[state.activeChartIndex];
      const snapshot = getChartBarsSnapshot(pane.id, pane.symbol, pane.interval);
      if (!snapshot || snapshot.bars.length === 0) {
        setHarmonicScanNotice(isZh ? '谐波扫描：暂无可用K线数据' : 'Harmonic scan: No bar data available');
        return;
      }
      const harmonicBars = snapshot.bars.map((bar) => ({
        time: barTimeToSeconds(bar.time),
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume,
      }));
      const result = scanHarmonicPatterns(harmonicBars);
      const specs = result.patterns.map(toXabcdDrawingSpec);
      onHarmonicScanResult?.(result, specs);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('tradingopen:harmonic-scan', {
            detail: { chartId: pane.id, symbol: pane.symbol, interval: pane.interval, result, specs },
          }),
        );
      }
      try {
        pineStudyBridge.getWidget()?.activeChart().executeActionById('harmonicPatternScan' as any);
      } catch {
        // Ignore if active chart adapter does not handle this optional action id
      }
      if (result.patterns.length > 0) {
        const names = [...new Set(result.patterns.slice(0, 3).map((p) => p.name))].join(', ');
        setHarmonicScanNotice(
          isZh
            ? `谐波扫描：发现 ${result.patterns.length} 个形态 (${names})`
            : `Harmonic scan: ${result.patterns.length} pattern${result.patterns.length === 1 ? '' : 's'} (${names})`,
        );
      } else {
        setHarmonicScanNotice(isZh ? '谐波扫描：未检测到形态' : 'Harmonic scan: No patterns detected');
      }
    } catch (error) {
      setSnapshotError(error instanceof Error ? error.message : String(error));
    }
  };

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  // Global key listener for '/' (Indicators) and Ctrl/Cmd+K (Symbol Search)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenSymbolSearch();
        return;
      }

      const activeEl = document.activeElement;
      const isInput =
        activeEl?.tagName === 'INPUT' ||
        activeEl?.tagName === 'TEXTAREA' ||
        activeEl?.classList.contains('input') ||
        (activeEl as any)?.isContentEditable;

      if (e.key === '/' && !isInput && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        onOpenIndicators();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onOpenIndicators, onOpenSymbolSearch]);

  const executeChartAction = (actionId: any) => {
    try {
      const widget = pineStudyBridge.getWidget();
      widget?.activeChart().executeActionById(actionId);
    } catch (err) {
      console.warn('Chart action failed:', actionId, err);
    }
  };

  const exportRawChart = async (range: 'loaded' | 'visible') => {
    setExporting(true);
    setExportError(null);
    try {
      const widget = pineStudyBridge.getWidget();
      const chart = widget?.activeChart();
      const before = useChartStore.getState();
      const pane = before.charts[before.activeChartIndex];
      const target = { id: pane.id, symbol: pane.symbol, interval: pane.interval, replay: before.isReplayActive, cutoff: before.replayCutoffTime };
      if (!chart || typeof chart.exportData !== 'function') throw new Error('Chart is not ready');
      const barsSnapshot = getChartBarsSnapshot(target.id, target.symbol, target.interval);
      const visibleRange = range === 'visible' ? JSON.stringify(chart.getVisibleRange()) : null;
      const chartType = pane.chartType;
      if (!barsSnapshot) throw new Error('Chart data snapshot is unavailable');
      const studyColumns = exportStudies && barsSnapshot ? getPineCsvSnapshot(target.id, widget!, barsSnapshot.bars) : [];
      const comparisonConfig = JSON.stringify(parseRustPaneState(before.chartStates[target.id]).comparisons ?? []);
      const comparisonSnapshot = exportComparisons ? getComparisonCsvSnapshot(target.id, widget!, target.symbol, target.interval, comparisonConfig) : null;
      const options: RustExportDataOptions = { range, includedStudies: [], includeTime: true, includeSeries: true };
      const result = await chart.exportData(options) as RustExportedData;
      const after = useChartStore.getState();
      const current = after.charts[after.activeChartIndex];
      if (pineStudyBridge.getWidget() !== widget || widget?.activeChart() !== chart || current?.id !== target.id ||
          current.symbol !== target.symbol || current.interval !== target.interval || after.isReplayActive !== target.replay ||
          after.replayCutoffTime !== target.cutoff || current.chartType !== chartType ||
          (visibleRange !== null && JSON.stringify(chart.getVisibleRange()) !== visibleRange)) throw new Error('Active chart changed during export');
      if (barsSnapshot) {
        if (getChartBarsSnapshot(target.id, target.symbol, target.interval) !== barsSnapshot ||
            (exportStudies && JSON.stringify(getPineCsvSnapshot(target.id, widget!, barsSnapshot.bars)) !== JSON.stringify(studyColumns)))
          throw new Error('Chart data changed during export');
        validateCsvSourceBars(result, barsSnapshot.bars);
      }
      if (comparisonSnapshot) {
        const config = JSON.stringify(parseRustPaneState(after.chartStates[target.id]).comparisons ?? []);
        const currentSnapshot = getComparisonCsvSnapshot(target.id, widget!, target.symbol, target.interval, config);
        if (config !== comparisonConfig || currentSnapshot.owner !== comparisonSnapshot.owner || currentSnapshot.revision !== comparisonSnapshot.revision || JSON.stringify(currentSnapshot.columns) !== JSON.stringify(comparisonSnapshot.columns)) throw new Error('Comparison data changed during export');
      }
      const csv = rawChartDataToCsv(result, [...studyColumns, ...(comparisonSnapshot?.columns ?? [])]);
      const filename = `${target.symbol}-${target.interval}-raw-${range}.csv`.replace(/[\\/:*?"<>|]/g, '_');
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      try {
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.click();
      } finally {
        URL.revokeObjectURL(url);
      }
      setExportOpen(false);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : String(error));
    } finally {
      setExporting(false);
    }
  };

  const openChartSettings = () => {
    try {
      const widget = pineStudyBridge.getWidget();
      const chart = widget?.activeChart() as any;
      if (!chart) throw new Error('Chart is not ready');
      if (typeof chart.getRenkoBrickSize !== 'function') {
        chart.executeActionById('chartProperties');
        return;
      }
      const scale = chart.getPanes()[0]?.getMainSourcePriceScale();
      if (!scale) throw new Error('Chart is not ready');
      const mode = scale.getMode();
      if (mode !== 0 && mode !== 1 && mode !== 2 && mode !== 3) throw new Error('This price scale mode is not supported by this dialog');
      const pointFigure = chart.getPointFigureParameters();
      const state = useChartStore.getState();
      const pane = state.charts[state.activeChartIndex];
      settingsTarget.current = { chartId: pane.id, widget, chart, symbol: pane.symbol, interval: pane.interval, layoutRevision: state.layoutRevision };
      const paneProperties = parseRustPaneState(state.chartStates[pane.id]);
      setChartSettings({ showCountdown: pane ? paneProperties.showCountdown === true : Boolean(chart.getCheckableActionState?.('showCountdown')), timezone: chart.getTimezoneApi().getTimezone().id, candleStyle: chart.getCandleStyle(), priceSource: chart.getLinePriceSource(), baselineBaseLevelPercentage: chart.getBaselineBaseLevelPercentage?.() ?? paneProperties.baselineBaseLevelPercentage ?? 50, pointFigureBoxSize: pointFigure.boxSize, pointFigureReversalBoxes: pointFigure.reversalBoxes, renkoBrickSize: chart.getRenkoBrickSize(), renkoAtrLength: chart.getRenkoAtrLength(), renkoSource: chart.getRenkoSource?.() ?? 'close', kagiReversal: chart.getKagiReversal(), priceScaleMode: mode, autoScale: scale.isAutoScale(), inverted: scale.isInverted(), priceRange: scale.getVisiblePriceRange() ?? { from: 0, to: 1 }, canvas: paneProperties.canvas, legend: paneProperties.legend, theme });
      setSettingsOpen(true);
    } catch (error) {
      setSnapshotError(error instanceof Error ? error.message : String(error));
    }
  };

  const openChartSettingsRef = React.useRef(openChartSettings);
  openChartSettingsRef.current = openChartSettings;

  useEffect(() => {
    const onOpenSettings = () => openChartSettingsRef.current();
    window.addEventListener('tradingopen:open-chart-settings', onOpenSettings);
    return () => window.removeEventListener('tradingopen:open-chart-settings', onOpenSettings);
  }, []);

  const applyChartSettings = (settings: ChartSettings) => {
    const widget = pineStudyBridge.getWidget();
    const chart = widget?.activeChart() as any;
    const state = useChartStore.getState();
    const pane = state.charts[state.activeChartIndex];
    const target = pane && chart ? { chartId: pane.id, widget, chart, symbol: pane.symbol, interval: pane.interval, layoutRevision: state.layoutRevision } : null;
    if (!sameChartSettingsTarget(settingsTarget.current, target)) throw new Error('Chart or symbol changed. Close settings and open them again.');
    const scale = chart.getPanes()[0]?.getMainSourcePriceScale();
    if (!scale) throw new Error('Chart is not ready');
    const previousTimezone = chart.getTimezoneApi().getTimezone().id;
    const previousCandleStyle = chart.getCandleStyle();
    const previousLinePriceSource = chart.getLinePriceSource();
    const previousBaselineLevel = chart.getBaselineBaseLevelPercentage?.() ?? parseRustPaneState(state.chartStates[pane.id]).baselineBaseLevelPercentage ?? 50;
    const previousRenko = chart.getRenkoBrickSize();
    const previousRenkoAtr = chart.getRenkoAtrLength();
    const previousRenkoSource = chart.getRenkoSource?.() ?? 'close';
    const previousKagi = chart.getKagiReversal();
    const previousPointFigure = chart.getPointFigureParameters();
    const previousCountdown = parseRustPaneState(state.chartStates[pane.id]).showCountdown === true;
    const previousPane = parseRustPaneState(state.chartStates[pane.id]);
    const pointChanged = settings.pointFigureBoxSize !== previousPointFigure.boxSize || settings.pointFigureReversalBoxes !== previousPointFigure.reversalBoxes;
    const previous = { mode: scale.getMode(), auto: scale.isAutoScale(), inverted: scale.isInverted(), range: scale.getVisiblePriceRange() };
    let undoRenko: (() => void) | undefined;
    try {
      scale.setMode(settings.priceScaleMode);
      scale.setInverted(settings.inverted);
      scale.setAutoScale(settings.autoScale);
      if (!settings.autoScale) scale.setVisiblePriceRange(settings.priceRange);
      undoRenko = applyRenkoSettings(chart, { size: previousRenko, atrLength: previousRenkoAtr, source: previousRenkoSource }, { size: settings.renkoBrickSize, atrLength: settings.renkoAtrLength, source: settings.renkoSource ?? previousRenkoSource });
      if (settings.kagiReversal !== previousKagi) chart.setKagiReversal(settings.kagiReversal);
      if (pointChanged) chart.setPointFigureParameters(settings.pointFigureBoxSize, settings.pointFigureReversalBoxes);
      if (settings.candleStyle) chart.setCandleStyle(settings.candleStyle);
      if (settings.priceSource) chart.setLinePriceSource(settings.priceSource);
      if (typeof chart.setBaselineBaseLevelPercentage === 'function' && settings.baselineBaseLevelPercentage !== undefined && !chart.setBaselineBaseLevelPercentage(settings.baselineBaseLevelPercentage)) throw new Error('Invalid Baseline level');
      if (settings.timezone) chart.getTimezoneApi().setTimezone(settings.timezone);
      if (settings.theme !== theme) toggleTheme();
      if (settings.showCountdown !== previousCountdown) chart.executeActionById('showCountdown');
      const currentRange = scale.getVisiblePriceRange();
      const visibleRange = currentRange ?? { from: previousPane.viewport?.from ?? settings.priceRange.from, to: previousPane.viewport?.to ?? settings.priceRange.to };
      state.setChartState(pane.id, {
        ...parseRustPaneState(state.chartStates[pane.id]),
        showCountdown: settings.showCountdown,
        ...(settings.baselineBaseLevelPercentage !== undefined ? { baselineBaseLevelPercentage: settings.baselineBaseLevelPercentage } : {}),
        ...(settings.canvas ? { canvas: settings.canvas } : {}),
        ...(settings.legend ? { legend: settings.legend } : {}),
        viewport: { ...previousPane.viewport, ...visibleRange, autoScale: settings.autoScale, inverted: settings.inverted, priceScaleMode: settings.priceScaleMode },
      });
    } catch (error) {
      chart.getTimezoneApi().setTimezone(previousTimezone);
      chart.setCandleStyle(previousCandleStyle);
      chart.setLinePriceSource(previousLinePriceSource);
      if (typeof chart.setBaselineBaseLevelPercentage === 'function') chart.setBaselineBaseLevelPercentage(previousBaselineLevel);
      undoRenko?.();
      if (settings.kagiReversal !== previousKagi) chart.setKagiReversal(previousKagi);
      if (pointChanged) chart.setPointFigureParameters(previousPointFigure.boxSize, previousPointFigure.reversalBoxes);
      scale.setAutoScale(previous.auto);
      scale.setMode(previous.mode);
      scale.setInverted(previous.inverted);
      if (!previous.auto && previous.range) scale.setVisiblePriceRange(previous.range);
      if (settings.showCountdown !== previousCountdown) {
        try { chart.executeActionById('showCountdown'); } catch { /* restore best effort */ }
      }
      state.setChartState(pane.id, previousPane);
      throw error;
    }
  };

  const handleSelectChartStyle = (typeId: number) => {
    setStyleMenuOpen(false);
    try {
      const widget = pineStudyBridge.getWidget();
      if (!widget) throw new Error('Chart style changes are unavailable until the active chart is ready.');
      widget.activeChart().setChartType(typeId as any);
      setChartType(typeId);
    } catch (error) {
      setSnapshotError(error instanceof Error ? error.message : String(error));
    }
  };

  const refreshSavedLayouts = async () => {
    setIsLoadingLayouts(true);
    try {
      const layouts = await saveLoadAdapter.listWorkspaces();
      setSavedLayouts(layouts);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setSavedLayouts([]);
      setLayoutStatus({ kind: 'error', message });
    } finally {
      setIsLoadingLayouts(false);
    }
  };

  const openSaveMenu = () => {
    const next = !saveMenuOpen;
    setSaveMenuOpen(next);
    if (next) {
      setLayoutNameDraft(savedLayoutName || `${symbol} ${interval}`);
      setLayoutStatus(null);
      void refreshSavedLayouts();
    }
  };

  const persistWorkspace = async (saveAsNew: boolean) => {
    const name = layoutNameDraft.trim();
    if (!name) {
      setLayoutStatus({ kind: 'error', message: layoutText.nameRequired });
      return;
    }
    setIsSavingLayout(true);
    setLayoutStatus({ kind: 'saving', message: layoutText.saving });
    try {
      const source = saveLoadAdapter.getWorkspaceStorageSource();
      const canUpdateCurrent = !saveAsNew && savedLayoutId && savedLayoutSource === source;
      const duplicate = savedLayouts.find((layout) => layout.name.trim().toLocaleLowerCase() === name.toLocaleLowerCase());
      let targetId = canUpdateCurrent ? savedLayoutId : undefined;
      if (duplicate && duplicate.id !== targetId) {
        if (!window.confirm(layoutText.overwrite)) {
          setLayoutStatus(null);
          return;
        }
        targetId = duplicate.id;
      }
      const saved = await saveLoadAdapter.saveWorkspace(name, { ...exportLayout(), pine: exportPineWorkspace() }, targetId);
      setSavedLayout({ id: saved.id, name: saved.name, source: saved.source });
      setLayoutNameDraft(saved.name);
      setLayoutStatus({
        kind: saved.source === 'server' ? 'saved-server' : 'saved-local',
        message: saved.source === 'server' ? layoutText.account : layoutText.device,
      });
      await refreshSavedLayouts();
      setLayoutStatus({
        kind: saved.source === 'server' ? 'saved-server' : 'saved-local',
        message: saved.source === 'server' ? layoutText.account : layoutText.device,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setLayoutStatus({ kind: 'error', message: `${layoutText.saveFailed}: ${message}` });
    } finally {
      setIsSavingLayout(false);
    }
  };

  const handleOpenWorkspace = async (saved: SavedWorkspaceInfo) => {
    try {
      const content = await saveLoadAdapter.loadWorkspace(saved.id);
      const workspace = parseWorkspaceLayout(content);
      restoreLayout(workspace, { id: saved.id, name: saved.name, source: saved.source });
      importPineWorkspace(workspace.pine);
      setLayoutNameDraft(saved.name);
      setLayoutStatus(null);
      setSaveMenuOpen(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setLayoutStatus({ kind: 'error', message: `${layoutText.loadFailed}: ${message}` });
    }
  };

  const handleDeleteWorkspace = async (saved: SavedWorkspaceInfo) => {
    if (!window.confirm(layoutText.confirmDelete)) return;
    try {
      await saveLoadAdapter.deleteWorkspace(saved.id);
      if (savedLayoutId === saved.id && savedLayoutSource === saved.source) setSavedLayout(null);
      await refreshSavedLayouts();
      setLayoutStatus(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setLayoutStatus({ kind: 'error', message: `${layoutText.deleteFailed}: ${message}` });
    }
  };

  const handleRenameWorkspace = async (saved: SavedWorkspaceInfo) => {
    try {
      const renamed = await saveLoadAdapter.renameWorkspace(saved.id, editingLayoutName);
      if (savedLayoutId === saved.id && savedLayoutSource === saved.source) {
        setSavedLayout({ id: renamed.id, name: renamed.name, source: renamed.source });
      }
      setEditingLayoutId(null);
      await refreshSavedLayouts();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setLayoutStatus({ kind: 'error', message: `${layoutText.renameFailed}: ${message}` });
    }
  };

  const handleTakeSnapshot = async () => {
    setSnapshotError(null);
    try {
      const widget = pineStudyBridge.getWidget();
      if (!widget || typeof widget.takeClientScreenshot !== 'function') throw new Error('Chart is not ready');
      const canvas = await widget.takeClientScreenshot();
      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `${symbol}_${interval}_${Date.now()}.png`;
      a.click();
    } catch (err) {
      console.warn('Screenshot failed:', err);
      setSnapshotError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleToggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch (err) {
      console.warn('Fullscreen toggle failed:', err);
    }
  };

  // Replay handlers
  const handleToggleReplay = () => {
    if (isReplayActive) {
      setReplayActive(false);
      replayFeed?.stopReplay();
    } else {
      const cutoff = Date.now() - 30 * 60 * 1000;
      setReplayActive(true, cutoff);
      replayFeed?.startReplay(cutoff);
    }
  };

  const handlePlayPause = () => {
    if (!replayFeed) return;
    if (isReplayPlaying) replayFeed.pause();
    else replayFeed.play();
  };

  const handleStepForward = () => {
    if (replayFeed) replayFeed.stepForward();
  };

  const handleChangeSpeed = (speed: number) => {
    if (replayFeed) replayFeed.setSpeed(speed);
    setReplaySpeed(speed);
  };

  const CurrentStyleIcon =
    CHART_STYLES.find((s) => s.id === chartType)?.icon || CandlestickChart;

  return (
    <header className="min-h-[38px] sm:h-[38px] bg-trading-surface border-b border-trading-border flex flex-wrap sm:flex-nowrap items-center justify-between px-2 text-trading-text select-none z-30 shrink-0">
      {snapshotError && <div role="alert" className="absolute right-2 top-10 z-50 rounded border border-trading-red bg-trading-surface px-2 py-1 text-xs text-trading-red" onClick={() => setSnapshotError(null)}>{snapshotError}</div>}
      {harmonicScanNotice && !snapshotError && <div role="status" aria-live="polite" className="absolute right-2 top-10 z-50 rounded border border-trading-blue/40 bg-trading-surface px-2.5 py-1 text-xs text-trading-text shadow-lg cursor-pointer" onClick={() => setHarmonicScanNotice(null)}>{harmonicScanNotice}</div>}
      {/* LEFT SECTION */}
      <div className="flex flex-wrap sm:flex-nowrap items-center min-w-0 w-full sm:w-auto space-x-0.5">
        {/* Symbol Search Pill */}
        <button
          onClick={() => {
            closeAllMenus();
            onOpenSymbolSearch();
          }}
          className="flex items-center space-x-1.5 px-2 py-1 rounded hover:bg-trading-surfaceHover text-[13px] font-bold text-trading-text transition"
          title={isZh ? '商品代码搜索 (Ctrl+K)' : 'Symbol Search (Ctrl+K)'}
        >
          <Search className="w-3.5 h-3.5 text-trading-textMuted" />
          <span>{symbol}</span>
        </button>

        {/* Compare / Add Symbol */}
        <button
          onClick={() => setCompareOpen(true)}
          className="p-1.5 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-trading-text transition"
          title={t('compareSymbol')}
        >
          <PlusCircle className="w-4 h-4" />
        </button>

        <div className="h-4 w-px bg-trading-border mx-1" />

        {/* Inline Pinned Timeframes */}
        <div className="flex items-center space-x-0.5">
          {PINNED_INTERVALS.map((item) => {
            const active = interval === item.value;
            return (
              <button
                key={item.value}
                onClick={() => setInterval(item.value)}
                className={`${active ? 'block' : 'hidden sm:block'} shrink-0 whitespace-nowrap px-1.5 py-1 rounded text-xs font-medium transition ${
                  active
                    ? 'bg-trading-blue/15 text-trading-blue font-semibold'
                    : 'text-trading-text hover:bg-trading-surfaceHover'
                }`}
              >
                {isZh ? item.labelZh : item.labelEn}
              </button>
            );
          })}

          {/* Extra Intervals Dropdown */}
          <div className="relative">
            <button
              onClick={() => {
                const next = !intervalMenuOpen;
                closeAllMenus();
                setIntervalMenuOpen(next);
              }}
              className="p-1 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-trading-text transition"
              title="More intervals"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            {intervalMenuOpen && (
              <div className="absolute left-0 mt-1 w-28 bg-trading-surface border border-trading-border rounded shadow-xl py-1 z-50">
                {[...EXTRA_INTERVALS, ...PINNED_INTERVALS].map((int) => (
                  <button
                    key={int.value}
                    onClick={() => {
                      setInterval(int.value);
                      setIntervalMenuOpen(false);
                    }}
                    className={`w-full text-left px-3 py-1.5 text-xs hover:bg-trading-surfaceHover transition ${
                      interval === int.value ? 'text-trading-blue font-bold bg-trading-blue/10' : 'text-trading-text'
                    }`}
                  >
                    {isZh ? int.labelZh : int.labelEn}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="h-4 w-px bg-trading-border mx-1" />

        {/* Chart Style Selector */}
        <div className="relative">
          <button
            onClick={() => {
              const next = !styleMenuOpen;
              closeAllMenus();
              setStyleMenuOpen(next);
            }}
            className="flex items-center space-x-0.5 p-1.5 rounded hover:bg-trading-surfaceHover text-trading-text transition"
            title={isZh ? '图表样式' : 'Chart Style'}
          >
            <CurrentStyleIcon className="w-4 h-4" />
            <ChevronDown className="w-3 h-3 text-trading-textMuted" />
          </button>

          {styleMenuOpen && (
            <div className="absolute left-0 mt-1 w-40 bg-trading-surface border border-trading-border rounded shadow-xl py-1 z-50">
              {CHART_STYLES.map((st) => {
                const Icon = st.icon;
                return (
                  <button
                    key={st.id}
                    onClick={() => handleSelectChartStyle(st.id)}
                    className={`w-full flex items-center space-x-2 px-3 py-1.5 text-xs hover:bg-trading-surfaceHover transition ${
                      chartType === st.id ? 'text-trading-blue font-semibold bg-trading-blue/10' : 'text-trading-text'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{isZh ? st.labelZh : st.labelEn}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="h-4 w-px bg-trading-border mx-1" />

        {/* Indicators */}
        <button
          onClick={onOpenIndicators}
          className="flex items-center space-x-1.5 px-2 py-1 rounded hover:bg-trading-surfaceHover text-xs font-medium text-trading-text transition"
          title={`${t('indicators')} (/)`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-trading-textMuted" />
          <span className="hidden sm:inline">{t('indicators')}</span>
        </button>
        <button
          type="button"
          onClick={() => setStudyTemplatesOpen(true)}
          title={isZh ? '指标模板' : 'Indicator templates'}
          aria-label={isZh ? '指标模板' : 'Indicator templates'}
          className="p-1.5 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-trading-text transition"
        >
          <Layers className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={handleScanHarmonicPatterns}
          title={isZh ? '谐波形态扫描' : 'Scan Harmonic Patterns'}
          aria-label={isZh ? '谐波形态扫描' : 'Scan Harmonic Patterns'}
          className="hidden md:inline-flex p-1.5 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-trading-text transition"
        >
          <Sparkles className="w-4 h-4" />
        </button>

        <div className="h-4 w-px bg-trading-border mx-1 hidden lg:block" />

        {/* Alerts */}
        <button
          onClick={openCreateAlertModal}
          className="hidden lg:flex items-center space-x-1 px-2 py-1 rounded hover:bg-trading-surfaceHover text-xs font-medium text-trading-text transition"
          title={t('alertsAndWebhooks')}
        >
          <AlarmClock className="w-3.5 h-3.5 text-trading-textMuted" />
          <span>{t('alerts')}</span>
        </button>

        {/* Bar Replay */}
        {!isReplayActive ? (
          <button
            onClick={handleToggleReplay}
            className="flex items-center space-x-1 px-2 py-1 rounded hover:bg-trading-surfaceHover text-xs font-medium text-trading-text transition"
            title={t('barReplay')}
          >
            <Rewind className="w-3.5 h-3.5 text-trading-textMuted" />
            <span className="hidden sm:inline">{t('replay')}</span>
          </button>
        ) : (
          <div className="flex items-center space-x-1 px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-xs">
            <span className="text-amber-500 font-bold text-[10px] mr-0.5">REPLAY</span>
            <button
              onClick={handlePlayPause}
              className="p-0.5 rounded hover:bg-amber-500/20 text-trading-text transition"
              title={isReplayPlaying ? 'Pause' : 'Play'}
            >
              {isReplayPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>
            <button
              onClick={handleStepForward}
              className="p-0.5 rounded hover:bg-amber-500/20 text-trading-text transition"
              title="Step forward 1 bar"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
            <div className="flex items-center space-x-0.5 text-[10px] font-mono">
              {[1, 2, 5, 10].map((spd) => (
                <button
                  key={spd}
                  onClick={() => handleChangeSpeed(spd)}
                  className={`px-1 rounded ${
                    replaySpeed === spd ? 'bg-amber-500 text-white font-bold' : 'text-trading-textMuted hover:text-trading-text'
                  }`}
                  data-keep-white={replaySpeed === spd ? 'true' : undefined}
                >
                  {spd}x
                </button>
              ))}
            </div>
            <button
              onClick={handleToggleReplay}
              className="p-0.5 rounded hover:bg-red-500/20 text-trading-red transition"
              title="Exit Replay"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="h-4 w-px bg-trading-border mx-1 hidden xl:block" />

        {/* Undo / Redo */}
        <div className="hidden xl:flex items-center space-x-0.5">
          <button
            onClick={() => executeChartAction('undo')}
            disabled={!canUndo}
            className={`p-1.5 rounded transition ${
              canUndo ? 'text-trading-text hover:bg-trading-surfaceHover' : 'text-trading-textMuted/40 cursor-not-allowed'
            }`}
            title={t('undo')}
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => executeChartAction('redo')}
            disabled={!canRedo}
            className={`p-1.5 rounded transition ${
              canRedo ? 'text-trading-text hover:bg-trading-surfaceHover' : 'text-trading-textMuted/40 cursor-not-allowed'
            }`}
            title={t('redo')}
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* RIGHT SECTION */}
      <div className="flex items-center justify-end w-full sm:w-auto space-x-0.5 shrink-0">
        {/* Multi-Chart Layout Selector */}
        <div className="relative">
          <button
            onClick={() => {
              const next = !layoutMenuOpen;
              closeAllMenus();
              setLayoutMenuOpen(next);
            }}
            className="p-1.5 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-trading-text transition"
            title={t('gridLayout')}
          >
            <LayoutGrid className="w-4 h-4" />
          </button>

          {layoutMenuOpen && (
            <div className="absolute right-0 mt-1 w-52 bg-trading-surface border border-trading-border rounded shadow-xl p-2 z-50">
              <div className="text-[10px] font-bold text-trading-textMuted uppercase mb-2">
                {t('gridLayout')}
              </div>
              <div className="grid grid-cols-2 gap-1.5 mb-3">
                {(['1x1', '1x2', '2x1', '2x2'] as const).map((l) => (
                  <button
                    key={l}
                    onClick={() => {
                      setLayout(l);
                      setLayoutMenuOpen(false);
                    }}
                    className={`flex items-center justify-center py-1.5 rounded border text-xs font-semibold transition ${
                      layout === l
                        ? 'border-trading-blue bg-trading-blue/15 text-trading-blue'
                        : 'border-trading-border text-trading-text hover:bg-trading-surfaceHover'
                    }`}
                  >
                    {l.replace('x', ' × ')}
                  </button>
                ))}
              </div>

              <div className="pt-2 border-t border-trading-border space-y-1.5 text-xs text-trading-text">
                <label className="flex items-center space-x-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncSymbol}
                    onChange={(e) => setSyncSymbol(e.target.checked)}
                    className="rounded border-trading-border text-trading-blue"
                  />
                  <span>{t('syncSymbol')}</span>
                </label>
                <label className="flex items-center space-x-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncInterval}
                    onChange={(e) => setSyncInterval(e.target.checked)}
                    className="rounded border-trading-border text-trading-blue"
                  />
                  <span>{t('syncInterval')}</span>
                </label>
                <label className="flex items-center space-x-2 cursor-pointer">
                  <input type="checkbox" checked={syncCrosshair} onChange={(e) => setSyncCrosshair(e.target.checked)} className="rounded border-trading-border text-trading-blue" />
                  <span>{t('syncCrosshair')}</span>
                </label>
                <div className="pt-1.5 border-t border-trading-border/60">
                  <div className="text-[10px] font-semibold text-trading-textMuted uppercase mb-1">
                    {isZh ? '画线同步' : 'Drawing Sync'}
                  </div>
                  <div className="grid grid-cols-3 gap-1" role="group" aria-label={isZh ? '画线同步模式' : 'Drawing sync mode'}>
                    {([
                      { id: 'off', labelEn: 'Off', labelZh: '关' },
                      { id: 'same-symbol', labelEn: 'Symbol', labelZh: '同品种' },
                      { id: 'all-charts', labelEn: 'All', labelZh: '全部' },
                    ] as const).map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={drawingSyncMode === option.id}
                        onClick={() => handleSetDrawingSyncMode(option.id)}
                        className={`px-1.5 py-1 rounded border text-[11px] font-medium transition ${
                          drawingSyncMode === option.id
                            ? 'border-trading-blue bg-trading-blue/15 text-trading-blue'
                            : 'border-trading-border text-trading-textMuted hover:bg-trading-surfaceHover hover:text-trading-text'
                        }`}
                      >
                        {isZh ? option.labelZh : option.labelEn}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Save and restore named workspaces */}
        <div className="relative hidden md:block">
          <button
            onClick={openSaveMenu}
            className="flex items-center space-x-1 px-2 py-1 rounded hover:bg-trading-surfaceHover text-xs text-trading-text transition"
            title={layoutStatus?.message || layoutText.title}
            aria-expanded={saveMenuOpen}
          >
            {layoutStatus?.kind === 'saved-server' || layoutStatus?.kind === 'saved-local' ? (
              <Check className="w-3.5 h-3.5 text-trading-green" />
            ) : layoutStatus?.kind === 'error' ? (
              <Cloud className="w-3.5 h-3.5 text-trading-red" />
            ) : (
              <Cloud className="w-3.5 h-3.5 text-trading-textMuted" />
            )}
            <div className="flex flex-col items-start leading-none max-w-24">
              <span className="text-[11px] font-medium truncate">{savedLayoutName || t('unnamed')}</span>
              <span className={`text-[9px] ${layoutStatus?.kind === 'error' ? 'text-trading-red' : 'text-trading-blue'}`}>
                {layoutStatus?.kind === 'error' ? (isZh ? '失败' : 'Failed')
                  : layoutStatus?.kind === 'saving' ? '…'
                    : layoutStatus?.kind === 'saved-server' || layoutStatus?.kind === 'saved-local' ? t('saved') : t('save')}
              </span>
            </div>
            <ChevronDown className="w-3 h-3 text-trading-textMuted" />
          </button>

          {saveMenuOpen && (
            <div className="absolute right-0 top-full mt-1 w-80 max-h-[70vh] overflow-y-auto bg-trading-surface border border-trading-border rounded shadow-xl p-3 z-50 text-trading-text">
              <div className="flex items-center justify-between mb-2">
                <div className="text-xs font-semibold">{layoutText.title}</div>
                <button type="button" onClick={() => void refreshSavedLayouts()} className="p-1 rounded hover:bg-trading-surfaceHover" title={layoutText.refresh}>
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingLayouts ? 'animate-spin' : ''}`} />
                </button>
              </div>
              <input
                value={layoutNameDraft}
                onChange={(event) => setLayoutNameDraft(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') void persistWorkspace(false); }}
                placeholder={layoutText.name}
                aria-label={layoutText.name}
                className="w-full mb-2 px-2 py-1.5 rounded border border-trading-border bg-trading-bg text-xs outline-none focus:border-trading-blue"
              />
              <div className="flex gap-1.5 mb-2">
                <button
                  type="button"
                  disabled={isSavingLayout}
                  onClick={() => void persistWorkspace(false)}
                  className="flex-1 px-2 py-1.5 rounded bg-trading-blue text-white text-xs disabled:opacity-50"
                  data-keep-white="true"
                >
                  {isSavingLayout ? layoutText.saving : layoutText.current}
                </button>
                <button
                  type="button"
                  disabled={isSavingLayout}
                  onClick={() => void persistWorkspace(true)}
                  className="px-2 py-1.5 rounded border border-trading-border text-xs hover:bg-trading-surfaceHover disabled:opacity-50"
                >
                  {layoutText.saveAs}
                </button>
              </div>
              {layoutStatus && (
                <div role={layoutStatus.kind === 'error' ? 'alert' : 'status'} aria-live="polite" className={`mb-2 text-[11px] ${layoutStatus.kind === 'error' ? 'text-trading-red' : 'text-trading-textMuted'}`}>
                  {layoutStatus.message}
                </div>
              )}
              <div className="border-t border-trading-border pt-2">
                {isLoadingLayouts && savedLayouts.length === 0 ? (
                  <div className="py-3 text-center text-xs text-trading-textMuted">{t('loadingEditor')}</div>
                ) : savedLayouts.length === 0 ? (
                  <div className="py-3 text-center text-xs text-trading-textMuted">{layoutText.empty}</div>
                ) : (
                  <div className="space-y-1">
                    {savedLayouts.map((saved) => (
                      <div key={`${saved.source}:${saved.id}`} className="flex items-center gap-1 rounded px-1.5 py-1 hover:bg-trading-surfaceHover">
                        {editingLayoutId === `${saved.source}:${saved.id}` ? (
                          <>
                            <input
                              autoFocus
                              value={editingLayoutName}
                              onChange={(event) => setEditingLayoutName(event.target.value)}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') void handleRenameWorkspace(saved);
                                if (event.key === 'Escape') setEditingLayoutId(null);
                              }}
                              className="flex-1 min-w-0 px-1.5 py-1 rounded border border-trading-border bg-trading-bg text-xs"
                              aria-label={layoutText.rename}
                            />
                            <button type="button" onClick={() => void handleRenameWorkspace(saved)} className="p-1 rounded hover:bg-trading-bg" title={t('save')}><Check className="w-3.5 h-3.5" /></button>
                            <button type="button" onClick={() => setEditingLayoutId(null)} className="p-1 rounded hover:bg-trading-bg" title={layoutText.cancel}><X className="w-3.5 h-3.5" /></button>
                          </>
                        ) : (
                          <>
                            <button type="button" onClick={() => void handleOpenWorkspace(saved)} className="flex-1 min-w-0 text-left">
                              <span className="block truncate text-xs">{saved.name}</span>
                              <span className="block truncate text-[10px] text-trading-textMuted">{saved.symbol} · {saved.resolution} · {saved.source === 'server' ? layoutText.account : layoutText.device}</span>
                            </button>
                            <button type="button" onClick={() => { setEditingLayoutId(`${saved.source}:${saved.id}`); setEditingLayoutName(saved.name); }} className="p-1 rounded hover:bg-trading-bg" title={layoutText.rename}><Pencil className="w-3.5 h-3.5" /></button>
                            <button type="button" onClick={() => void handleDeleteWorkspace(saved)} className="p-1 rounded hover:bg-trading-bg text-trading-red" title={t('delete')}><X className="w-3.5 h-3.5" /></button>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="h-4 w-px bg-trading-border mx-0.5 hidden md:block" />

        <button type="button" onClick={() => setChartTemplatesOpen(true)} title={isZh ? '图表样式模板' : 'Chart style templates'} aria-label={isZh ? '图表样式模板' : 'Chart style templates'} className="p-1.5 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-trading-text transition"><Layers className="w-4 h-4" /></button>

        {/* Chart Settings */}
        <button
          onClick={openChartSettings}
          className="p-1.5 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-trading-text transition"
          title={t('chartSettings')}
        >
          <Settings className="w-4 h-4" />
        </button>

        {/* Fullscreen */}
        <button
          onClick={handleToggleFullscreen}
          className="p-1.5 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-trading-text transition"
          title={isFullscreen ? t('exitFullscreen') : t('fullscreen')}
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>

        {/* Raw main-series CSV export */}
        <div className="relative">
          <button type="button" onClick={() => { setExportOpen(!exportOpen); setExportError(null); }}
            className="p-1.5 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-trading-text transition"
            title={isZh ? '导出原始主图数据' : 'Export raw chart data'}
            aria-label={isZh ? '导出原始主图数据' : 'Export raw chart data'} aria-expanded={exportOpen}>
            <Download className="w-4 h-4" />
          </button>
          {exportOpen && <div className="absolute right-0 top-full mt-1 w-72 rounded border border-trading-border bg-trading-surface p-3 text-xs text-trading-text shadow-xl z-50">
            <strong>{isZh ? '导出原始主图 CSV' : 'Export raw main-series CSV'}</strong>
            <p className="my-2 text-trading-textMuted">{isZh ? '时间为 UTC Unix 秒；缺失值留空。可选导出可见 Pine 数值曲线和水平线；可选包含对比品种原始收盘价；不包含合成主图及其他指标输出类型。' : 'Time is UTC Unix seconds; missing values are empty. Optionally include visible Pine numeric plots and horizontal lines. Optionally include raw comparison closes. Synthetic main-series values and other study output types are excluded.'}</p>
            <label className="mb-2 flex items-center gap-2 text-trading-textMuted"><input type="checkbox" checked={exportStudies} onChange={event => setExportStudies(event.target.checked)} />{isZh ? '包含 Pine 指标输出' : 'Include Pine study outputs'}</label>
            <label className="mb-2 flex items-center gap-2 text-trading-textMuted"><input type="checkbox" checked={exportComparisons} onChange={event => setExportComparisons(event.target.checked)} />{isZh ? '包含对比品种收盘价' : 'Include comparison closes'}</label>
            <div className="flex gap-2">
              <button type="button" disabled={exporting} onClick={() => void exportRawChart('loaded')} className="rounded border border-trading-border px-2 py-1.5 hover:bg-trading-surfaceHover disabled:opacity-50">{isZh ? '已加载数据' : 'Loaded data'}</button>
              <button type="button" disabled={exporting} onClick={() => void exportRawChart('visible')} className="rounded border border-trading-border px-2 py-1.5 hover:bg-trading-surfaceHover disabled:opacity-50">{isZh ? '可见范围' : 'Visible range'}</button>
            </div>
            {exportError && <p role="alert" className="mt-2 text-trading-red">{isZh ? '导出失败' : 'Export failed'}: {exportError}</p>}
          </div>}
        </div>

        {/* Snapshot Camera */}
        <button
          onClick={handleTakeSnapshot}
          className="p-1.5 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-trading-text transition"
          title={t('takeSnapshot')}
        >
          <Camera className="w-4 h-4" />
        </button>

        {/* Theme Preset Switcher (dark / light / high-contrast) */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              const next = !themeMenuOpen;
              closeAllMenus();
              setThemeMenuOpen(next);
            }}
            aria-expanded={themeMenuOpen}
            aria-label={isZh ? '主题预设' : 'Theme preset'}
            className="p-1.5 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-trading-text transition"
            title={themePreset === 'high-contrast' ? (isZh ? '高对比度主题' : 'High Contrast theme') : theme === 'dark' ? t('switchToLight') : t('switchToDark')}
          >
            {themePreset === 'high-contrast' ? (
              <Contrast className="w-4 h-4" />
            ) : theme === 'dark' ? (
              <Sun className="w-4 h-4" />
            ) : (
              <Moon className="w-4 h-4" />
            )}
          </button>
          {themeMenuOpen && (
            <div role="menu" aria-label={isZh ? '主题预设' : 'Theme presets'} className="absolute right-0 mt-1 w-40 bg-trading-surface border border-trading-border rounded shadow-xl py-1 z-50 text-xs">
              {(['dark', 'light', 'high-contrast'] as const).map((presetId) => {
                const active = themePreset === presetId;
                const label =
                  presetId === 'dark'
                    ? (isZh ? '深色' : PRESET_THEMES.dark.label)
                    : presetId === 'light'
                      ? (isZh ? '浅色' : PRESET_THEMES.light.label)
                      : (isZh ? '高对比度' : PRESET_THEMES['high-contrast'].label);
                return (
                  <button
                    key={presetId}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    onClick={() => void handleSelectThemePreset(presetId)}
                    className={`w-full flex items-center justify-between px-3 py-1.5 text-left hover:bg-trading-surfaceHover transition ${
                      active ? 'text-trading-blue font-semibold bg-trading-blue/10' : 'text-trading-text'
                    }`}
                  >
                    <span>{label}</span>
                    {active && <Check className="w-3.5 h-3.5" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Locale Toggle */}
        <button
          onClick={() => setLocale(locale === 'en' ? 'zh' : 'en')}
          className="px-1.5 py-1 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-trading-text text-[11px] font-semibold transition"
          title={t('switchLanguage')}
        >
          {locale === 'en' ? 'EN' : '中'}
        </button>
      </div>
      {compareOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50" onClick={() => setCompareOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label={isZh ? '比较品种' : 'Compare symbols'} className="w-[min(90vw,420px)] max-h-[80vh] overflow-auto rounded border border-trading-border bg-trading-surface p-4 text-trading-text shadow-xl" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => { if (event.key === 'Escape') setCompareOpen(false); }}>
            <div className="flex justify-between items-center mb-3"><strong>{isZh ? '比较品种' : 'Compare symbols'}</strong><button type="button" aria-label={isZh ? '关闭' : 'Close'} onClick={() => setCompareOpen(false)}><X className="w-4 h-4" /></button></div>
            {!comparisonsSupported && <p role="alert" className="text-xs text-trading-textMuted">{isZh ? '当前数据源暂不支持比较品种；已保存的比较不会加载。' : 'Comparisons are unavailable for this data source; saved comparisons will not load.'}</p>}
            {comparisonsSupported && <><div className="flex gap-2 mb-2">{!udfComparisonFeed && <select aria-label={isZh ? '交易所' : 'Exchange'} value={compareExchange} onChange={(event) => setCompareExchange(event.target.value as ExchangeId)} className="rounded border border-trading-border bg-trading-bg p-2 text-xs"><option>BINANCE</option><option>OKX</option><option>MOCK</option></select>}<input autoFocus aria-label={isZh ? '搜索品种' : 'Search symbols'} value={compareQuery} onChange={(event) => setCompareQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !udfComparisonFeed && isComparisonSpreadExpression(compareQuery)) { event.preventDefault(); addComparison(compareQuery); } }} placeholder={isZh ? '搜索品种或价差 (如 BTCUSDT/ETHUSDT)' : 'Search symbol or spread (e.g. BTCUSDT/ETHUSDT)'} className="min-w-0 flex-1 rounded border border-trading-border bg-trading-bg p-2 text-xs" />{!udfComparisonFeed && isComparisonSpreadExpression(compareQuery) && <button type="button" onClick={() => addComparison(compareQuery)} className="shrink-0 rounded bg-trading-blue px-2.5 py-1 text-xs font-medium text-white hover:opacity-90" data-keep-white="true">{isZh ? '添加价差' : 'Add'}</button>}</div>
            {compareLoading && <p role="status" className="text-xs">{isZh ? '加载中…' : 'Loading…'}</p>}
            {compareError && <p role="alert" className="text-xs text-trading-red">{compareError}</p>}
            <div className="max-h-56 overflow-auto">{compareSymbols.filter(item => udfComparisonFeed || item.name.toUpperCase().includes(compareQuery.trim().toUpperCase())).slice(0, 100).map(item => { const market = udfComparisonFeed ? { exchange: 'MOCK' as const, source: 'udf' as const, sourceId: udfComparisonFeed.comparisonSourceId, symbol: item.name } : { exchange: compareExchange, symbol: item.name.toUpperCase() }; const added = activeComparisons.some(value => comparisonMarketKey(value) === comparisonMarketKey(market)); return <button key={item.name} type="button" disabled={added} onClick={() => addComparison(item.name)} className="flex w-full justify-between rounded px-2 py-2 text-left text-xs hover:bg-trading-surfaceHover disabled:opacity-50"><span>{item.name} <span className="text-trading-textMuted">{item.description}</span></span><span>{added ? '✓' : '+'}</span></button>; })}</div>
            {!compareLoading && !compareError && compareSymbols.length === 0 && <p className="text-xs text-trading-textMuted">{isZh ? '没有可用品种' : 'No symbols available'}</p>}</>}
            {activeComparisons.length > 0 && <div className="mt-3 border-t border-trading-border pt-2 text-xs">{activeComparisons.map(item => <div key={comparisonMarketKey(item)} className="flex items-center gap-2 py-1"><span style={{ color: item.color }}>●</span><span className="min-w-0 flex-1 truncate">{item.source === 'udf' ? 'UDF' : item.exchange}:{item.symbol}</span><select aria-label={`${isZh ? '价格来源' : 'Price source'} ${item.symbol}`} value={item.priceSource ?? 'close'} onChange={event => { const state = useChartStore.getState(); const pane = parseRustPaneState(state.chartStates[activePaneId]); const priceSource = event.target.value as ComparisonPriceSource; state.setChartState(activePaneId, { ...pane, comparisons: (pane.comparisons ?? []).map(value => comparisonMarketKey(value) === comparisonMarketKey(item) ? { ...value, priceSource } : value) }); }} className="border border-trading-border bg-trading-bg p-1">{COMPARISON_PRICE_SOURCES.map(source => <option key={source} value={source}>{source.toUpperCase()}</option>)}</select><select aria-label={`${isZh ? '价格轴' : 'Price scale'} ${item.symbol}`} value={item.priceScale ?? 'main'} onChange={event => { const state = useChartStore.getState(); const pane = parseRustPaneState(state.chartStates[activePaneId]); const priceScale = event.target.value as 'main' | 'new-right'; state.setChartState(activePaneId, { ...pane, comparisons: (pane.comparisons ?? []).map(value => comparisonMarketKey(value) === comparisonMarketKey(item) ? { ...value, priceScale: priceScale === 'new-right' ? 'new-right' : undefined } : value) }); }} className="border border-trading-border bg-trading-bg p-1"><option value="main">{isZh ? '主轴' : 'Main axis'}</option><option value="new-right">{isZh ? '独立右轴' : 'New right axis'}</option></select><button type="button" onClick={() => { const state = useChartStore.getState(); const pane = parseRustPaneState(state.chartStates[activePaneId]); state.setChartState(activePaneId, { ...pane, comparisons: (pane.comparisons ?? []).filter(value => comparisonMarketKey(value) !== comparisonMarketKey(item)) }); }} aria-label={`${isZh ? '移除' : 'Remove'} ${item.symbol}`}>×</button></div>)}</div>}
          </div>
        </div>
      )}
      <ChartSettingsDialog open={settingsOpen} value={chartSettings} locale={locale} onClose={() => setSettingsOpen(false)} onApply={applyChartSettings} />
      <ChartTemplatesDialog open={chartTemplatesOpen} onClose={() => setChartTemplatesOpen(false)} service={chartTemplates} />
      <StudyTemplatesDialog isOpen={studyTemplatesOpen} onClose={() => setStudyTemplatesOpen(false)} service={studyTemplates} />
    </header>
  );
};


