/**
 * PineIndicatorLegend
 * TradingView-style active Pine Script legend rows inside the chart pane,
 * displaying Overlay/Pane badges, script title, parameter summary, and per-indicator controls.
 */

import React, { useEffect, useState } from 'react';
import {
  Eye,
  EyeOff,
  Settings,
  Code,
  Trash2,
  ChevronDown,
  ChevronUp,
  MoreHorizontal,
  ArrowDown,
  ArrowUp,
  Layers,
} from 'lucide-react';
import { usePineStore, type ActivePineIndicator } from '../stores/pineStore';
import { useChartStore } from '../stores/chartStore';

interface PineIndicatorLegendProps {
  containerRef: React.RefObject<HTMLDivElement | null>;
  isReady: boolean;
  embedded?: boolean;
  filterOverlay?: boolean;
  scriptId?: string;
}

function formatLegendParams(ind: ActivePineIndicator): string {
  const parts: string[] = [];
  for (const meta of ind.inputsMeta) {
    if (meta.type === 'bool' || meta.type === 'color') continue;
    const val = ind.inputValues[meta.id] ?? meta.default;
    if (val !== undefined && val !== null && val !== '') {
      parts.push(String(val));
    }
  }
  return parts.join(' ');
}

export const PineIndicatorLegend: React.FC<PineIndicatorLegendProps> = ({
  containerRef,
  isReady,
  embedded = false,
  filterOverlay,
  scriptId,
}) => {
  const activeIndicators = usePineStore((s) => s.activeIndicators);
  const openIndicatorSettings = usePineStore((s) => s.openIndicatorSettings);
  const toggleIndicatorVisibility = usePineStore((s) => s.toggleIndicatorVisibility);
  const removeActiveIndicator = usePineStore((s) => s.removeActiveIndicator);
  const openIndicatorSource = usePineStore((s) => s.openIndicatorSource);
  const moveIndicatorToPane = usePineStore((s) => s.moveIndicatorToPane);
  const openBottomDock = useChartStore((s) => s.openBottomDock);
  const theme = useChartStore((s) => s.theme);
  const locale = useChartStore((s) => s.locale);

  const [offset, setOffset] = useState<{ left: number; top: number }>({ left: 62, top: 68 });
  const [collapsed, setCollapsed] = useState(false);
  const [menuOpenScriptId, setMenuOpenScriptId] = useState<string | null>(null);

  // Measure the main chart pane origin inside the Charting Library iframe so the legend aligns cleanly
  useEffect(() => {
    if (!isReady || activeIndicators.length === 0) return;

    const updateOffset = () => {
      const host = containerRef.current;
      if (!host) return;
      const iframe = host.querySelector('iframe');
      if (!iframe) return;
      try {
        const iframeDoc = iframe.contentDocument;
        if (!iframeDoc) return;
        const wrapper = iframeDoc.querySelector('.chart-gui-wrapper');
        if (!wrapper) return;
        const hostRect = host.getBoundingClientRect();
        const iframeRect = iframe.getBoundingClientRect();
        const paneRect = wrapper.getBoundingClientRect();
        const topPad = 30;
        setOffset({
          left: Math.max(8, Math.round(iframeRect.left - hostRect.left + paneRect.left + 8)),
          top: Math.max(30, Math.round(iframeRect.top - hostRect.top + paneRect.top + topPad)),
        });
      } catch {}
    };

    updateOffset();
    const timer = window.setTimeout(updateOffset, 400);
    window.addEventListener('resize', updateOffset);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', updateOffset);
    };
  }, [isReady, activeIndicators.length, containerRef]);

  const filteredIndicators = activeIndicators.filter((ind) => {
    if (scriptId !== undefined && ind.scriptId !== scriptId) return false;
    if (filterOverlay !== undefined && ind.overlay !== filterOverlay) return false;
    return true;
  });

  if (filteredIndicators.length === 0) return null;

  const isZh = locale === 'zh';
  const isLight = theme === 'light';
  const visibleList = collapsed ? [] : filteredIndicators;

  return (
    <div
      data-snapshot-pine-legend
      className={`${embedded ? "relative max-w-full" : "absolute max-w-[calc(100%-130px)]"} z-30 flex flex-col items-start gap-0.5 pointer-events-none`}
      style={embedded ? undefined : { left: `${offset.left}px`, top: `${offset.top}px` }}
    >
      {visibleList.map((ind) => {
        const paramSummary = formatLegendParams(ind);
        return (
          <div
            key={ind.scriptId}
            data-snapshot-legend-row
            className={`pointer-events-auto group inline-flex items-center gap-1.5 rounded-[4px] border px-1.5 py-0.5 text-[12px] leading-tight transition-colors max-w-full backdrop-blur-[2px] ${
              isLight
                ? 'bg-white/90 border-[#e0e3eb]/85 text-[#131722] shadow-xs hover:bg-white hover:border-[#b2b5be]'
                : 'bg-[#1e222d]/88 border-[#2a2e39]/85 text-[#d1d4dc] shadow-xs hover:bg-[#1e222d] hover:border-[#434651]'
            } ${!ind.visible ? 'opacity-50' : ''}`}
          >
            {/* Indicator Name & Parameter Summary */}
            <button
              type="button"
              onClick={() => openIndicatorSettings(ind.scriptId)}
              className="flex items-center gap-1.5 truncate text-left focus:outline-none"
              title={isZh ? '点击打开指标设置' : 'Click to open indicator settings'}
            >
              <span data-snapshot-legend-text className="font-medium shrink-0">{ind.title}</span>
              {paramSummary && (
                <span data-snapshot-legend-text className="truncate text-[#787b86] font-normal max-w-[180px] text-[11px]">
                  {paramSummary}
                </span>
              )}
            </button>

            {/* Action Buttons: show cleanly on hover */}
            <div className="hidden group-hover:flex group-focus-within:flex items-center gap-0.5 ml-1 shrink-0">
              <button
                type="button"
                onClick={() => toggleIndicatorVisibility(ind.scriptId)}
                className={`p-1 rounded transition-colors ${
                  isLight
                    ? 'text-[#131722] hover:bg-[#f0f3fa]'
                    : 'text-[#d1d4dc] hover:bg-[#2a2e39]'
                }`}
                title={ind.visible ? (isZh ? '隐藏' : 'Hide') : isZh ? '显示' : 'Show'}
              >
                {ind.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              </button>

              <button
                type="button"
                onClick={() => openIndicatorSettings(ind.scriptId)}
                className={`p-1 rounded transition-colors ${
                  isLight
                    ? 'text-[#131722] hover:bg-[#f0f3fa]'
                    : 'text-[#d1d4dc] hover:bg-[#2a2e39]'
                }`}
                title={isZh ? '设置' : 'Settings'}
              >
                <Settings className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  openIndicatorSource(ind.scriptId);
                  openBottomDock('editor');
                }}
                className={`p-1 rounded transition-colors ${
                  isLight
                    ? 'text-[#131722] hover:bg-[#f0f3fa]'
                    : 'text-[#d1d4dc] hover:bg-[#2a2e39]'
                }`}
                title={isZh ? '源代码 (并在底部编辑器中打开)' : 'Source code (Open in Pine Editor)'}
              >
                <Code className="w-3.5 h-3.5" />
              </button>

              {/* More actions menu */}
              <div className="relative">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuOpenScriptId((cur) => (cur === ind.scriptId ? null : ind.scriptId));
                  }}
                  className={`p-1 rounded transition-colors ${
                    menuOpenScriptId === ind.scriptId
                      ? 'bg-[#2962ff] text-white'
                      : isLight
                        ? 'text-[#131722] hover:bg-[#f0f3fa]'
                        : 'text-[#d1d4dc] hover:bg-[#2a2e39]'
                  }`}
                  title={isZh ? '更多操作' : 'More actions'}
                >
                  <MoreHorizontal className="w-3.5 h-3.5" />
                </button>

                {menuOpenScriptId === ind.scriptId && (
                  <div
                    className={`absolute left-0 mt-1 w-36 rounded-[6px] border py-1 shadow-xl z-50 text-[12px] font-normal animate-fadeIn ${
                      isLight
                        ? 'bg-white border-[#e0e3eb] text-[#131722]'
                        : 'bg-[#1e222d] border-[#2a2e39] text-[#d1d4dc]'
                    }`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={async () => {
                        setMenuOpenScriptId(null);
                        await moveIndicatorToPane(ind.scriptId, 'below');
                      }}
                      className={`w-full flex items-center gap-2 px-3 py-1.5 text-left transition-colors ${
                        isLight ? 'hover:bg-[#f0f3fa]' : 'hover:bg-[#2a2e39]'
                      }`}
                    >
                      <ArrowDown className="w-3.5 h-3.5 text-[#787b86]" />
                      <span>{isZh ? '移至下方新窗格' : 'Move to Pane Below'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        setMenuOpenScriptId(null);
                        await moveIndicatorToPane(ind.scriptId, 'above');
                      }}
                      className={`w-full flex items-center gap-2 px-3 py-1.5 text-left transition-colors ${
                        isLight ? 'hover:bg-[#f0f3fa]' : 'hover:bg-[#2a2e39]'
                      }`}
                    >
                      <ArrowUp className="w-3.5 h-3.5 text-[#787b86]" />
                      <span>{isZh ? '移至上方新窗格' : 'Move to Pane Above'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        setMenuOpenScriptId(null);
                        await moveIndicatorToPane(ind.scriptId, 'top');
                      }}
                      className={`w-full flex items-center gap-2 px-3 py-1.5 text-left transition-colors ${
                        isLight ? 'hover:bg-[#f0f3fa]' : 'hover:bg-[#2a2e39]'
                      }`}
                    >
                      <Layers className="w-3.5 h-3.5 text-[#2962ff]" />
                      <span>{isZh ? '置于顶层' : 'Bring to Front'}</span>
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => removeActiveIndicator(ind.scriptId)}
                className={`p-1 rounded transition-colors ${
                  isLight
                    ? 'text-[#131722] hover:bg-[#fdecec] hover:text-[#f23645]'
                    : 'text-[#d1d4dc] hover:bg-[#2a2e39] hover:text-[#f23645]'
                }`}
                title={isZh ? '移除' : 'Remove'}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        );
      })}

      {/* Compact TradingView-style Collapse/Expand pill */}
      {activeIndicators.length >= 2 && (
        <button
          type="button"
          data-snapshot-legend-collapse={collapsed ? 'collapsed' : 'expanded'}
          onClick={() => setCollapsed((c) => !c)}
          className={`pointer-events-auto self-start inline-flex items-center gap-1 rounded-[5px] border px-1.5 py-0.5 text-[11px] shadow-sm transition-colors ${
            isLight
              ? 'bg-white/95 border-[#e0e3eb] text-[#6a6d78] hover:text-[#131722]'
              : 'bg-[#1e222d]/95 border-[#2a2e39] text-[#787b86] hover:text-[#d1d4dc]'
          }`}
        >
          {collapsed ? (
            <>
              <ChevronDown className="w-3 h-3" />
              <span className="font-semibold">{activeIndicators.length}</span>
            </>
          ) : (
            <ChevronUp className="w-3 h-3" />
          )}
        </button>
      )}
    </div>
  );
};
