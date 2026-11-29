/**
 * StrategyTesterTab Component
 * 8 KPI cards, interactive Canvas/SVG equity & drawdown curve,
 * performance summary, and trade list with click-to-jump-to-bar.
 */

import React, { useRef, useState } from 'react';
import {
  TrendingUp,
  Percent,
  Activity,
  ArrowDownRight,
  BarChart2,
  Award,
  Layers,
  Crosshair,
  ExternalLink,
} from 'lucide-react';
import { usePineStore } from '../stores/pineStore';
import { pineStudyBridge } from '../chart/pine-study-bridge';

type SubTab = 'overview' | 'summary' | 'trades';

export const StrategyTesterTab: React.FC = () => {
  const { strategyReport } = usePineStore();
  const [subTab, setSubTab] = useState<SubTab>('overview');
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [jumpError, setJumpError] = useState<string | null>(null);
  const jumpSequence = useRef(0);

  if (!strategyReport) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-trading-textMuted p-6">
        <Activity className="w-10 h-10 text-trading-border mb-3" />
        <p className="text-sm font-medium">No strategy backtest executed yet.</p>
        <p className="text-xs text-trading-textMuted/70 mt-1 max-w-sm text-center">
          Open a strategy script (e.g. from the Templates menu in Pine Editor) and click "Add to Chart" to generate algorithmic performance analytics.
        </p>
      </div>
    );
  }

  const { metrics, trades } = strategyReport;
  const eqCurve = metrics.equityCurve || [];
  const winRate = metrics.winRate.toLocaleString(undefined, { style: 'percent', maximumFractionDigits: 2 });

  // Jump to bar on chart
  const handleJumpToBar = async (time: number) => {
    const sequence = ++jumpSequence.current;
    const widget = pineStudyBridge.getWidget();
    if (!widget) { setJumpError('The chart is not ready.'); return; }
    setJumpError(null);
    try {
      const chart = widget.activeChart();
      const timeSec = Math.floor(time / 1000);
      await chart.setVisibleRange({
        from: (timeSec - 3600 * 24) as any,
        to: (timeSec + 3600 * 24) as any,
      });
    } catch (error) {
      if (sequence === jumpSequence.current) setJumpError(error instanceof Error ? error.message : String(error));
    }
  };

  // Render SVG Equity Curve dimensions
  const svgWidth = 800;
  const svgHeight = 160;
  const padding = 20;

  const minEq = Math.min(...eqCurve.map((d) => d.equity));
  const maxEq = Math.max(...eqCurve.map((d) => d.equity));
  const eqRange = Math.max(maxEq - minEq, 1);

  const points = eqCurve.map((pt, i) => {
    const x = padding + (i / Math.max(eqCurve.length - 1, 1)) * (svgWidth - padding * 2);
    const y = svgHeight - padding - ((pt.equity - minEq) / eqRange) * (svgHeight - padding * 2);
    return { x, y, pt };
  });

  const pathD = points.reduce(
    (acc, p, idx) => `${acc} ${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`,
    ''
  );

  const fillD = `${pathD} L ${svgWidth - padding} ${svgHeight - padding} L ${padding} ${svgHeight - padding} Z`;

  return (
    <div className="flex flex-col h-full bg-trading-bg text-trading-text text-xs">
      {jumpError && <div role="alert" className="px-3 py-1 text-trading-red">{jumpError}</div>}
      {/* Subtab Bar */}
      <div className="h-8 bg-trading-surface border-b border-trading-border flex items-center px-3 space-x-6">
        <button
          onClick={() => setSubTab('overview')}
          className={`font-semibold pb-1.5 pt-1 border-b-2 transition ${
            subTab === 'overview'
              ? 'border-trading-blue text-trading-blue'
              : 'border-transparent text-trading-textMuted hover:text-white'
          }`}
        >
          Overview & Equity Curve
        </button>
        <button
          onClick={() => setSubTab('summary')}
          className={`font-semibold pb-1.5 pt-1 border-b-2 transition ${
            subTab === 'summary'
              ? 'border-trading-blue text-trading-blue'
              : 'border-transparent text-trading-textMuted hover:text-white'
          }`}
        >
          Performance Summary
        </button>
        <button
          onClick={() => setSubTab('trades')}
          className={`font-semibold pb-1.5 pt-1 border-b-2 transition ${
            subTab === 'trades'
              ? 'border-trading-blue text-trading-blue'
              : 'border-transparent text-trading-textMuted hover:text-white'
          }`}
        >
          List of Trades ({trades.length})
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {subTab === 'overview' && (
          <div className="space-y-4">
            {/* 8 KPI Cards Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
              <div className="bg-trading-surface p-2.5 rounded border border-trading-border flex flex-col justify-between">
                <span className="text-trading-textMuted text-[11px]">Net Profit</span>
                <span
                  className={`text-sm font-bold mt-1 ${
                    metrics.netProfit >= 0 ? 'text-trading-green' : 'text-trading-red'
                  }`}
                >
                  ${metrics.netProfit.toLocaleString()}
                </span>
                <span className="text-[10px] text-trading-textMuted">
                  {metrics.netProfitPercent >= 0 ? '+' : ''}
                  {metrics.netProfitPercent}%
                </span>
              </div>

              <div className="bg-trading-surface p-2.5 rounded border border-trading-border flex flex-col justify-between">
                <span className="text-trading-textMuted text-[11px]">Win Rate</span>
                <span className="text-sm font-bold text-white mt-1">{winRate}</span>
                <span className="text-[10px] text-trading-textMuted">
                  {metrics.winningTrades} / {metrics.totalTrades} wins
                </span>
              </div>

              <div className="bg-trading-surface p-2.5 rounded border border-trading-border flex flex-col justify-between">
                <span className="text-trading-textMuted text-[11px]">Profit Factor</span>
                <span className="text-sm font-bold text-white mt-1">{metrics.profitFactor}</span>
                <span className="text-[10px] text-trading-textMuted">Gross P/L Ratio</span>
              </div>

              <div className="bg-trading-surface p-2.5 rounded border border-trading-border flex flex-col justify-between">
                <span className="text-trading-textMuted text-[11px]">Max Drawdown</span>
                <span className="text-sm font-bold text-trading-red mt-1">
                  -${metrics.maxDrawdown.toLocaleString()}
                </span>
                <span className="text-[10px] text-trading-red/80">-{metrics.maxDrawdownPercent}%</span>
              </div>

              <div className="bg-trading-surface p-2.5 rounded border border-trading-border flex flex-col justify-between">
                <span className="text-trading-textMuted text-[11px]">Total Closed Trades</span>
                <span className="text-sm font-bold text-white mt-1">{metrics.totalTrades}</span>
                <span className="text-[10px] text-trading-textMuted">Executed orders</span>
              </div>

              <div className="bg-trading-surface p-2.5 rounded border border-trading-border flex flex-col justify-between">
                <span className="text-trading-textMuted text-[11px]">Sharpe Ratio</span>
                <span className="text-sm font-bold text-white mt-1">{metrics.sharpeRatio}</span>
                <span className="text-[10px] text-trading-textMuted">Risk-Adjusted</span>
              </div>

              <div className="bg-trading-surface p-2.5 rounded border border-trading-border flex flex-col justify-between">
                <span className="text-trading-textMuted text-[11px]">Avg Trade</span>
                <span
                  className={`text-sm font-bold mt-1 ${
                    metrics.avgTrade >= 0 ? 'text-trading-green' : 'text-trading-red'
                  }`}
                >
                  ${metrics.avgTrade}
                </span>
                <span className="text-[10px] text-trading-textMuted">Per trade avg</span>
              </div>

              <div className="bg-trading-surface p-2.5 rounded border border-trading-border flex flex-col justify-between">
                <span className="text-trading-textMuted text-[11px]">Win / Loss Ratio</span>
                <span className="text-sm font-bold text-white mt-1">{metrics.winLossRatio}</span>
                <span className="text-[10px] text-trading-textMuted">Payoff ratio</span>
              </div>
            </div>

            {/* Interactive SVG Equity Curve */}
            <div className="bg-trading-surface rounded border border-trading-border p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="font-semibold text-white">Equity & Capital Growth Curve</span>
                {hoverIndex !== null && points[hoverIndex] && (
                  <span className="font-mono text-xs text-trading-blue">
                    Equity: ${points[hoverIndex].pt.equity.toLocaleString()} | DD: -
                    {points[hoverIndex].pt.drawdownPercent}%
                  </span>
                )}
              </div>

              <div className="w-full overflow-hidden flex justify-center">
                <svg
                  viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                  className="w-full h-44 cursor-crosshair"
                  onMouseLeave={() => setHoverIndex(null)}
                >
                  <defs>
                    <linearGradient id="eqGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#2962ff" stopOpacity="0.3" />
                      <stop offset="100%" stopColor="#2962ff" stopOpacity="0.0" />
                    </linearGradient>
                  </defs>

                  {/* Horizontal Grid lines */}
                  <line
                    x1={padding}
                    y1={padding}
                    x2={svgWidth - padding}
                    y2={padding}
                    stroke="#2a2e39"
                    strokeDasharray="3 3"
                  />
                  <line
                    x1={padding}
                    y1={svgHeight / 2}
                    x2={svgWidth - padding}
                    y2={svgHeight / 2}
                    stroke="#2a2e39"
                    strokeDasharray="3 3"
                  />
                  <line
                    x1={padding}
                    y1={svgHeight - padding}
                    x2={svgWidth - padding}
                    y2={svgHeight - padding}
                    stroke="#2a2e39"
                  />

                  {/* Area fill */}
                  <path d={fillD} fill="url(#eqGradient)" />

                  {/* Equity stroke line */}
                  <path d={pathD} fill="none" stroke="#2962ff" strokeWidth="2" />

                  {/* Hover interactive points */}
                  {points.map((p, idx) => (
                    <circle
                      key={idx}
                      cx={p.x}
                      cy={p.y}
                      r={hoverIndex === idx ? 5 : 2}
                      fill={hoverIndex === idx ? '#ffffff' : '#2962ff'}
                      onMouseEnter={() => setHoverIndex(idx)}
                      className="transition-all"
                    />
                  ))}
                </svg>
              </div>
            </div>
          </div>
        )}

        {subTab === 'summary' && (
          <div className="bg-trading-surface rounded border border-trading-border p-4 max-w-2xl">
            <h3 className="font-bold text-sm text-white mb-3">Comprehensive Backtest Report</h3>
            <table className="w-full text-left">
              <tbody className="divide-y divide-trading-border/50">
                <tr>
                  <td className="py-2 text-trading-textMuted">Initial Capital</td>
                  <td className="py-2 font-mono text-right text-white">
                    ${strategyReport.initialCapital.toLocaleString()} {strategyReport.currency}
                  </td>
                </tr>
                <tr>
                  <td className="py-2 text-trading-textMuted">Gross Profit</td>
                  <td className="py-2 font-mono text-right text-trading-green">
                    +${metrics.grossProfit.toLocaleString()}
                  </td>
                </tr>
                <tr>
                  <td className="py-2 text-trading-textMuted">Gross Loss</td>
                  <td className="py-2 font-mono text-right text-trading-red">
                    -${metrics.grossLoss.toLocaleString()}
                  </td>
                </tr>
                <tr>
                  <td className="py-2 text-trading-textMuted">Profit Factor</td>
                  <td className="py-2 font-mono text-right text-white">{metrics.profitFactor}</td>
                </tr>
                <tr>
                  <td className="py-2 text-trading-textMuted">Sortino Ratio</td>
                  <td className="py-2 font-mono text-right text-white">{metrics.sortinoRatio}</td>
                </tr>
                <tr>
                  <td className="py-2 text-trading-textMuted">Calmar Ratio</td>
                  <td className="py-2 font-mono text-right text-white">{metrics.calmarRatio}</td>
                </tr>
                <tr>
                  <td className="py-2 text-trading-textMuted">Max Consecutive Wins</td>
                  <td className="py-2 font-mono text-right text-white">
                    {metrics.maxConsecutiveWins} trades
                  </td>
                </tr>
                <tr>
                  <td className="py-2 text-trading-textMuted">Max Consecutive Losses</td>
                  <td className="py-2 font-mono text-right text-white">
                    {metrics.maxConsecutiveLosses} trades
                  </td>
                </tr>
                <tr>
                  <td className="py-2 text-trading-textMuted">Commission & Slippage</td>
                  <td className="py-2 font-mono text-right text-white">
                    {(strategyReport.commission * 100).toFixed(3)}% / {strategyReport.slippage} ticks
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}

        {subTab === 'trades' && (
          <div className="bg-trading-surface rounded border border-trading-border overflow-hidden">
            <table className="w-full text-left font-mono">
              <thead className="bg-trading-bg border-b border-trading-border text-trading-textMuted text-[11px]">
                <tr>
                  <th className="py-2 px-3">Trade #</th>
                  <th className="py-2 px-3">Type</th>
                  <th className="py-2 px-3">Entry Time</th>
                  <th className="py-2 px-3">Entry Price</th>
                  <th className="py-2 px-3">Exit Time</th>
                  <th className="py-2 px-3">Exit Price</th>
                  <th className="py-2 px-3">Size</th>
                  <th className="py-2 px-3 text-right">PnL ($)</th>
                  <th className="py-2 px-3 text-right">PnL (%)</th>
                  <th className="py-2 px-3 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-trading-border/40">
                {trades.map((t, i) => (
                  <tr key={t.tradeId} className="hover:bg-trading-surfaceHover transition">
                    <td className="py-2 px-3 text-white">#{i + 1}</td>
                    <td className="py-2 px-3">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                          t.direction === 'long'
                            ? 'bg-trading-green/20 text-trading-green'
                            : 'bg-trading-red/20 text-trading-red'
                        }`}
                      >
                        {t.direction}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-trading-textMuted">
                      {new Date(t.entryBarTime).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-2 px-3 text-white">${t.entryPrice.toLocaleString()}</td>
                    <td className="py-2 px-3 text-trading-textMuted">
                      {t.exitBarTime
                        ? new Date(t.exitBarTime).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : 'Open'}
                    </td>
                    <td className="py-2 px-3 text-white">
                      {t.exitPrice ? `$${t.exitPrice.toLocaleString()}` : '-'}
                    </td>
                    <td className="py-2 px-3 text-white">{t.size}</td>
                    <td
                      className={`py-2 px-3 text-right font-bold ${
                        t.pnl >= 0 ? 'text-trading-green' : 'text-trading-red'
                      }`}
                    >
                      {t.pnl >= 0 ? '+' : ''}${t.pnl.toLocaleString()}
                    </td>
                    <td
                      className={`py-2 px-3 text-right ${
                        t.pnlPercent >= 0 ? 'text-trading-green' : 'text-trading-red'
                      }`}
                    >
                      {t.pnlPercent >= 0 ? '+' : ''}
                      {t.pnlPercent}%
                    </td>
                    <td className="py-2 px-3 text-center">
                      <button
                        onClick={() => handleJumpToBar(t.entryBarTime)}
                        className="px-2 py-0.5 bg-trading-bg hover:bg-trading-borderLight border border-trading-border rounded text-[10px] text-trading-textMuted hover:text-white transition inline-flex items-center space-x-1"
                        title="Jump to bar on chart"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Chart</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
