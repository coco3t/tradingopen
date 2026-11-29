/**
 * IndicatorPickerModal Component
 * 4-Tab indicator browser: Built-in Technicals, My Scripts, Official Templates, Community Scripts
 * With search, favorites, add-to-chart, and open-in-editor
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  AlertCircle,
  Check,
  X,
  Search,
  Star,
  Plus,
  Loader2,
  Code2,
  TrendingUp,
  FileCode,
  Globe2,
  Layers,
  Trash2,
} from 'lucide-react';
import { OFFICIAL_TEMPLATES, PineTemplate } from '../services/templates';
import { usePineStore } from '../stores/pineStore';
import { pineStudyBridge } from '../chart/pine-study-bridge';
import {
  RUST_EXTENDED_BUILTIN_STUDIES,
  type RustBuiltinStudyCategory,
} from '../chart/rust-builtin-studies-catalog';
import { api } from '../services/api';
import type { PineScript } from '@tradingopen/shared';

type TechnicalCategoryFilter = 'all' | RustBuiltinStudyCategory;

const TECHNICAL_CATEGORY_LABELS: ReadonlyArray<{ id: TechnicalCategoryFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'moving_average', label: 'Moving Averages' },
  { id: 'bands_channels', label: 'Bands & Channels' },
  { id: 'volume', label: 'Volume' },
  { id: 'momentum_oscillator', label: 'Momentum & Oscillators' },
];

const CORE_STUDY_META: Record<
  string,
  { category: RustBuiltinStudyCategory; shortDescription: string; aliases: readonly string[] }
> = {
  'Accumulation/Distribution': { category: 'volume', shortDescription: 'A/D', aliases: ['AD', 'Accum/Dist'] },
  'Average Directional Index (ADX)': { category: 'momentum_oscillator', shortDescription: 'ADX', aliases: ['Average Directional Index'] },
  'Average True Range (ATR)': { category: 'momentum_oscillator', shortDescription: 'ATR', aliases: ['Average True Range'] },
  'Awesome Oscillator': { category: 'momentum_oscillator', shortDescription: 'AO', aliases: ['AO'] },
  'Bollinger Bands': { category: 'bands_channels', shortDescription: 'BB', aliases: ['BB'] },
  'Chaikin Money Flow': { category: 'volume', shortDescription: 'CMF', aliases: ['CMF'] },
  'Commodity Channel Index (CCI)': { category: 'momentum_oscillator', shortDescription: 'CCI', aliases: ['Commodity Channel Index'] },
  'Donchian Channels': { category: 'bands_channels', shortDescription: 'DC', aliases: ['DC'] },
  'Exponential Moving Average (EMA)': { category: 'moving_average', shortDescription: 'EMA', aliases: ['Moving Average Exponential'] },
  'Ichimoku Cloud': { category: 'bands_channels', shortDescription: 'Ichimoku', aliases: ['Ichimoku'] },
  MACD: { category: 'momentum_oscillator', shortDescription: 'MACD', aliases: ['Moving Average Convergence/Divergence'] },
  'Money Flow Index': { category: 'volume', shortDescription: 'MFI', aliases: ['MFI'] },
  'Moving Average (SMA)': { category: 'moving_average', shortDescription: 'SMA', aliases: ['Moving Average'] },
  'Parabolic SAR': { category: 'bands_channels', shortDescription: 'PSAR', aliases: ['SAR'] },
  'Relative Strength Index (RSI)': { category: 'momentum_oscillator', shortDescription: 'RSI', aliases: ['Relative Strength Index'] },
  Stochastic: { category: 'momentum_oscillator', shortDescription: 'Stoch', aliases: ['Stoch'] },
  SuperTrend: { category: 'bands_channels', shortDescription: 'SuperTrend', aliases: ['ST'] },
  'Volume Weighted Average Price (VWAP)': { category: 'volume', shortDescription: 'VWAP', aliases: ['VWAP'] },
  'Williams %R': { category: 'momentum_oscillator', shortDescription: '%R', aliases: ['Willams %R'] },
  'Zig Zag': { category: 'bands_channels', shortDescription: 'ZigZag', aliases: ['ZigZag'] },
};

const EXTENDED_ALIASES_BY_CANONICAL: Map<string, string[]> = (() => {
  const map = new Map<string, string[]>();
  for (const [key, entry] of Object.entries(RUST_EXTENDED_BUILTIN_STUDIES)) {
    if (!entry.isAlias) continue;
    const list = map.get(entry.canonicalName) ?? [];
    list.push(key);
    map.set(entry.canonicalName, list);
  }
  return map;
})();

function getTechnicalStudyMeta(name: string): {
  category: RustBuiltinStudyCategory;
  shortDescription?: string;
  aliases: readonly string[];
} {
  const extended = RUST_EXTENDED_BUILTIN_STUDIES[name];
  if (extended) {
    return {
      category: extended.category,
      shortDescription: extended.shortDescription,
      aliases: EXTENDED_ALIASES_BY_CANONICAL.get(extended.canonicalName) ?? [],
    };
  }
  const core = CORE_STUDY_META[name];
  if (core) return core;
  return { category: 'momentum_oscillator', aliases: [] };
}

interface IndicatorPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type TabType = 'technicals' | 'my_scripts' | 'templates' | 'community';

type AddStatus =
  | { name: string; state: 'adding' }
  | { name: string; state: 'added' }
  | { name: string; state: 'failed'; message: string };

export const IndicatorPickerModal: React.FC<IndicatorPickerModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<TabType>('technicals');
  const [searchQuery, setSearchQuery] = useState('');
  const [technicalCategory, setTechnicalCategory] = useState<TechnicalCategoryFilter>('all');
  const [favorites, setFavorites] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem('tradingopen_fav_indicators');
      return new Set(saved ? JSON.parse(saved) : ['Relative Strength Index (RSI)', 'MACD']);
    } catch {
      return new Set(['Relative Strength Index (RSI)', 'MACD']);
    }
  });

  const [builtins, setBuiltins] = useState<string[]>([]);
  const [builtinListAvailable, setBuiltinListAvailable] = useState(false);
  const [addStatus, setAddStatus] = useState<AddStatus | null>(null);
  const addInProgressRef = useRef(false);
  const [communityScripts, setCommunityScripts] = useState<PineScript[]>([]);

  const {
    savedScripts,
    loadSavedScripts,
    deleteSavedScript,
    createTab,
    setActiveTabId,
    compileAndAddToChart,
  } = usePineStore();

  // Load built-ins from widget.getStudiesList() if available
  useEffect(() => {
    if (!isOpen) return;
    setAddStatus(null);
    const widget = pineStudyBridge.getWidget();
    setBuiltins([]);
    setBuiltinListAvailable(false);
    if (widget && typeof widget.getStudiesList === 'function') {
      try {
        const list = widget.getStudiesList();
        if (Array.isArray(list)) {
          setBuiltins(list.filter((name: string) =>
            !name.startsWith('TradingOpen Pine Overlay') && !name.startsWith('TradingOpen Pine Pane')
          ));
          setBuiltinListAvailable(true);
        }
      } catch {}
    }

    // Load local + cloud saved scripts
    void loadSavedScripts();
    api.getCommunityScripts().then((res) => {
      if (res && res.length > 0) {
        setCommunityScripts(res);
      } else {
        // Fallback demo community scripts
        setCommunityScripts([
          {
            id: 'comm_1',
            title: 'SMC Order Block Finder',
            description: 'Smart Money Concept order block zones and fair value gaps (FVG) detector.',
            code: '//@version=5\nindicator("SMC Order Block", overlay=true)\nplot(close, "Price")',
            isPublic: true,
            authorId: 'trader_pro',
            authorUsername: 'SMC_Master',
            version: 5,
            type: 'indicator',
            tags: ['smc', 'orderblock', 'fvg'],
            starsCount: 412,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          {
            id: 'comm_2',
            title: 'Hull Moving Average Suite',
            description: 'HMA trend continuation ribbons with color gradients and volatility channel.',
            code: '//@version=5\nindicator("Hull MA Suite", overlay=true)\nplot(ta.hma(close, 20), "HMA 20")',
            isPublic: true,
            authorId: 'algo_dev',
            authorUsername: 'QuantumQuant',
            version: 5,
            type: 'indicator',
            tags: ['hma', 'trend', 'momentum'],
            starsCount: 289,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ]);
      }
    });
  }, [isOpen]);

  // Keyboard shortcut: Escape to close
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const toggleFavorite = (name: string) => {
    const next = new Set(favorites);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    setFavorites(next);
    localStorage.setItem('tradingopen_fav_indicators', JSON.stringify(Array.from(next)));
  };

  const handleAddToChart = async (name: string, code?: string, scriptId?: string) => {
    if (addInProgressRef.current) return;
    addInProgressRef.current = true;

    // Pine script (My Scripts, Official Templates, Community Scripts): open/reuse tab and compile+apply immediately
    if (code) {
      try {
        const tabId = createTab(`${name}.pine`, code, scriptId);
        setActiveTabId(tabId);
        onClose();
        await compileAndAddToChart(tabId);
      } finally {
        addInProgressRef.current = false;
      }
      return;
    }

    const widget = pineStudyBridge.getWidget();
    if (!widget) {
      setAddStatus({
        name,
        state: 'failed',
        message: 'The chart is still loading. Close this window and try again once the chart is ready.',
      });
      addInProgressRef.current = false;
      return;
    }

    setAddStatus({ name, state: 'adding' });
    try {
      const chart = widget.activeChart();
      await chart.createStudy(name, false, false);
      setAddStatus({ name, state: 'added' });
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      const message = errorMessage.startsWith('Unsupported study:')
        ? 'This indicator is not supported by the active chart. Choose an indicator from the available list.'
        : `Could not add ${name}. Check that the chart is ready, then try again.`;
      setAddStatus({ name, state: 'failed', message });
    } finally {
      addInProgressRef.current = false;
    }
  };

  const handleOpenInEditor = (title: string, code: string, scriptId?: string) => {
    const tabId = createTab(`${title}.pine`, code, scriptId);
    setActiveTabId(tabId);
    onClose();
  };

  // Filter items based on active tab, category, and search query (matches canonical name, shortDescription, and TV aliases)
  const query = searchQuery.toLowerCase().trim();
  const filteredBuiltins = builtins
    .filter((name) => {
      const meta = getTechnicalStudyMeta(name);
      if (technicalCategory !== 'all' && meta.category !== technicalCategory) return false;
      if (!query) return true;
      if (name.toLowerCase().includes(query)) return true;
      if (meta.shortDescription && meta.shortDescription.toLowerCase().includes(query)) return true;
      return meta.aliases.some((alias) => alias.toLowerCase().includes(query));
    })
    .sort((a, b) => {
      const favA = favorites.has(a) ? 1 : 0;
      const favB = favorites.has(b) ? 1 : 0;
      return favB - favA || a.localeCompare(b);
    });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fadeIn">
      <div className="w-full max-w-3xl h-[600px] bg-trading-surface border border-trading-border rounded-lg shadow-2xl flex flex-col overflow-hidden text-trading-text">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-trading-border bg-trading-bg/40">
          <div className="flex items-center space-x-2">
            <Layers className="w-5 h-5 text-trading-blue" />
            <h2 className="text-base font-bold">Indicators, Metrics & Strategies</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded hover:bg-trading-surfaceHover text-trading-textMuted hover:text-white transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search & Navigation Bar */}
        <div className="px-5 pt-3 pb-2 border-b border-trading-border bg-trading-surface">
          <div className="relative mb-3">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-trading-textMuted" />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search indicators, metrics, strategies..."
              className="w-full pl-9 pr-4 py-2 bg-trading-bg border border-trading-border rounded text-sm focus:outline-none focus:border-trading-blue"
            />
          </div>

          {addStatus && (
            <div
              role={addStatus.state === 'failed' ? 'alert' : 'status'}
              aria-live="polite"
              className={`mb-3 flex items-center space-x-2 rounded px-3 py-2 text-xs ${
                addStatus.state === 'failed'
                  ? 'bg-red-500/10 text-red-300'
                  : addStatus.state === 'added'
                    ? 'bg-emerald-500/10 text-emerald-300'
                    : 'bg-trading-blue/10 text-trading-blue'
              }`}
            >
              {addStatus.state === 'failed' ? (
                <AlertCircle className="w-4 h-4 shrink-0" />
              ) : addStatus.state === 'added' ? (
                <Check className="w-4 h-4 shrink-0" />
              ) : (
                <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
              )}
              <span>
                {addStatus.state === 'adding'
                  ? `Adding ${addStatus.name}…`
                  : addStatus.state === 'added'
                    ? `${addStatus.name} was added to the chart.`
                    : addStatus.message}
              </span>
            </div>
          )}

          <div className="flex space-x-6 text-sm font-medium">
            <button
              onClick={() => setActiveTab('technicals')}
              className={`flex items-center space-x-1.5 pb-2 border-b-2 transition ${
                activeTab === 'technicals'
                  ? 'border-trading-blue text-trading-blue'
                  : 'border-transparent text-trading-textMuted hover:text-white'
              }`}
            >
              <TrendingUp className="w-4 h-4" />
              <span>Technicals ({builtins.length})</span>
            </button>
            <button
              onClick={() => setActiveTab('my_scripts')}
              className={`flex items-center space-x-1.5 pb-2 border-b-2 transition ${
                activeTab === 'my_scripts'
                  ? 'border-trading-blue text-trading-blue'
                  : 'border-transparent text-trading-textMuted hover:text-white'
              }`}
            >
              <FileCode className="w-4 h-4" />
              <span>My Pine Scripts ({savedScripts.length})</span>
            </button>
            <button
              onClick={() => setActiveTab('templates')}
              className={`flex items-center space-x-1.5 pb-2 border-b-2 transition ${
                activeTab === 'templates'
                  ? 'border-trading-blue text-trading-blue'
                  : 'border-transparent text-trading-textMuted hover:text-white'
              }`}
            >
              <Code2 className="w-4 h-4" />
              <span>Official Templates ({OFFICIAL_TEMPLATES.length})</span>
            </button>
          </div>
        </div>

        {/* Content List */}
        <div className="flex-1 overflow-y-auto divide-y divide-trading-border/40 p-2">
          {activeTab === 'technicals' && (
            <div>
              {builtins.length > 0 && (
                <div className="flex flex-wrap gap-1.5 px-3 py-2 border-b border-trading-border/40">
                  {TECHNICAL_CATEGORY_LABELS.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setTechnicalCategory(cat.id)}
                      className={`px-2.5 py-1 rounded text-xs font-medium transition ${
                        technicalCategory === cat.id
                          ? 'bg-trading-blue text-white'
                          : 'bg-trading-bg text-trading-textMuted hover:text-white hover:bg-trading-surfaceHover'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              )}
              {filteredBuiltins.length === 0 ? (
                <div className="p-8 text-center text-trading-textMuted text-sm">
                  {!builtinListAvailable
                    ? 'The chart is still loading, so its available indicators cannot be listed yet.'
                    : builtins.length === 0
                      ? 'No built-in indicators are available for this chart.'
                      : 'No indicators match your search.'}
                </div>
              ) : filteredBuiltins.map((name) => {
                  const meta = getTechnicalStudyMeta(name);
                  return (
                  <div
                    key={name}
                    className="flex items-center justify-between px-3 py-2.5 hover:bg-trading-surfaceHover rounded group transition"
                  >
                    <div className="flex items-center space-x-3">
                      <button
                        onClick={() => toggleFavorite(name)}
                        className="text-trading-textMuted hover:text-yellow-400 transition"
                      >
                        <Star
                          className={`w-4 h-4 ${
                            favorites.has(name) ? 'fill-yellow-400 text-yellow-400' : ''
                          }`}
                        />
                      </button>
                      <span className="text-sm font-medium">{name}</span>
                      {meta.shortDescription && meta.shortDescription.toLowerCase() !== name.toLowerCase() && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-trading-bg text-trading-textMuted uppercase">
                          {meta.shortDescription}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAddToChart(name)}
                      disabled={addStatus?.state === 'adding'}
                      aria-busy={addStatus?.state === 'adding' && addStatus.name === name}
                      className={`opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 flex items-center space-x-1 px-3 py-1 text-white text-xs font-semibold rounded transition disabled:cursor-wait disabled:opacity-100 ${
                        addStatus?.name === name && addStatus.state === 'added'
                          ? 'bg-emerald-700'
                          : 'bg-trading-blue hover:bg-trading-blueHover'
                      }`}
                    >
                      {addStatus?.state === 'adding' && addStatus.name === name ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : addStatus?.state === 'added' && addStatus.name === name ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {addStatus?.state === 'adding' && addStatus.name === name
                          ? 'Adding…'
                          : addStatus?.state === 'added' && addStatus.name === name
                            ? 'Added'
                            : 'Add'}
                      </span>
                    </button>
                  </div>
                  );
                })}
            </div>
          )}

          {activeTab === 'my_scripts' && (
            <div>
              {savedScripts.length === 0 ? (
                <div className="p-8 text-center text-trading-textMuted text-sm">
                  No personal Pine scripts saved yet. Create and save one in the Pine Editor tab below!
                </div>
              ) : (
                savedScripts
                  .filter(
                    (s) =>
                      !query ||
                      s.title.toLowerCase().includes(query)
                  )
                  .map((script) => (
                    <div
                      key={script.id}
                      className="flex items-center justify-between px-3 py-3 hover:bg-trading-surfaceHover rounded group transition"
                    >
                      <div className="flex-1 pr-4">
                        <div className="flex items-center space-x-2">
                          <span className="text-sm font-semibold">{script.title}</span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-trading-blue/20 text-trading-blue uppercase">
                            {script.type}
                          </span>
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded uppercase ${
                              script.overlay
                                ? 'bg-emerald-500/20 text-emerald-400'
                                : 'bg-purple-500/20 text-purple-400'
                            }`}
                          >
                            {script.overlay ? 'Overlay' : 'Sub-pane'}
                          </span>
                          <span className="text-[10px] text-trading-textMuted">
                            Pine v{script.version}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center space-x-2 opacity-0 group-hover:opacity-100 transition">
                        <button
                          type="button"
                          onClick={() => handleOpenInEditor(script.title, script.code, script.id)}
                          className="flex items-center space-x-1 px-2.5 py-1 bg-trading-surface border border-trading-border hover:bg-trading-borderLight text-xs rounded transition"
                        >
                          <Code2 className="w-3.5 h-3.5 text-trading-blue" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAddToChart(script.title, script.code, script.id)}
                          data-keep-white="true"
                          className="flex items-center space-x-1 px-3 py-1 bg-trading-blue hover:bg-trading-blueHover text-white text-xs font-semibold rounded transition"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Apply</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteSavedScript(script.id)}
                          className="p-1.5 rounded hover:bg-red-500/20 text-trading-textMuted hover:text-red-400 transition"
                          title="Delete script"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
              )}
            </div>
          )}

          {activeTab === 'templates' && (
            <div>
              {OFFICIAL_TEMPLATES.filter(
                (t) =>
                  !query ||
                  t.title.toLowerCase().includes(query) ||
                  t.description.toLowerCase().includes(query)
              ).map((tpl) => (
                <div
                  key={tpl.id}
                  className="flex items-center justify-between px-3 py-3 hover:bg-trading-surfaceHover rounded group transition"
                >
                  <div className="flex-1 pr-4">
                    <div className="flex items-center space-x-2">
                      <span className="text-sm font-semibold">{tpl.title}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-400 uppercase">
                        {tpl.type}
                      </span>
                    </div>
                    <p className="text-xs text-trading-textMuted mt-0.5">{tpl.description}</p>
                  </div>
                  <div className="flex items-center space-x-2 opacity-0 group-hover:opacity-100 transition">
                    <button
                      onClick={() => handleOpenInEditor(tpl.title, tpl.code)}
                      className="flex items-center space-x-1 px-2.5 py-1 bg-trading-surface border border-trading-border hover:bg-trading-borderLight text-xs rounded transition"
                    >
                      <Code2 className="w-3.5 h-3.5 text-trading-blue" />
                      <span>Edit Source</span>
                    </button>
                    <button
                      onClick={() => handleAddToChart(tpl.title, tpl.code)}
                      className="flex items-center space-x-1 px-3 py-1 bg-trading-blue hover:bg-trading-blueHover text-white text-xs font-semibold rounded transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Apply</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
