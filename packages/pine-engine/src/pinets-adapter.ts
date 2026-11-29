import {
  PineTS,
  Indicator,
  type IPineInput,
  type Context,
} from 'pinets';
import { createPineMarketData, toKlines } from './market-data';
import { supportsIncrementalPlots } from './incremental-eligibility';
import { Lexer, TokenType } from './lexer';
import { Parser } from './parser';
import { Analyzer, type AnalysisResult, type AnalyzedHeader } from './analyzer';
import { compileStudyMetaInfo, compilePlotStyles } from './cl-compiler';
import { BUILTIN_PINE_LIBRARIES, getDefaultPineImportResolver } from './builtin-libraries';
import type { PineOhlcPoint } from '@tradingopen/shared';
import type {
  Bar,
  CompiledPineProgram,
  PineAlertEvent,
  PineBoxDrawing,
  PineCompilationResult,
  PineDiagnostic,
  PineDrawingCommand,
  PineExecutionResult,
  PineFillDef,
  PineHlineDef,
  PineInputDef,
  PineInputType,
  PineLabelDrawing,
  PineLineDrawing,
  PineLogEntry,
  PinePlotDef,
  PinePlotStyleMeta,
  PinePlotType,
  PineRuntimeOptions,
  PineStyleOverrides,
  PineTableCell,
  PineTableModel,
  StrategyEquityPoint,
  StrategyMetrics,
  StrategyReport,
  StrategyTrade,
} from './types';

const VERSION_DIRECTIVE = /^([ \t]*\/\/[ \t]*@version[ \t]*=[ \t]*)(\d+)[ \t]*$/im;

const LEGACY_CALLS = new Map<string, string>([
  ['study', 'indicator'],
  ['security', 'request.security'],
  ...[
    'sma', 'ema', 'rma', 'wma', 'vwma', 'hma', 'alma', 'swma',
    'rsi', 'macd', 'stoch', 'cci', 'cmo', 'mom', 'roc', 'mfi',
    'atr', 'tr', 'stdev', 'variance', 'dev', 'bb', 'bbw', 'kc', 'kcw',
    'supertrend', 'dmi', 'sar', 'crossover', 'crossunder', 'cross',
    'highest', 'lowest', 'highestbars', 'lowestbars', 'pivothigh', 'pivotlow',
    'valuewhen', 'barssince', 'change', 'cum', 'linreg', 'correlation',
    'percentile_linear_interpolation', 'percentrank', 'rising', 'falling',
  ].map((name): [string, string] => [name, `ta.${name}`]),
  ...[
    'abs', 'acos', 'asin', 'atan', 'avg', 'ceil', 'cos', 'exp',
    'floor', 'log', 'log10', 'max', 'min', 'pow', 'random', 'round',
    'sign', 'sin', 'sqrt', 'sum', 'tan', 'todegrees', 'toradians',
  ].map((name): [string, string] => [name, `math.${name}`]),
  ...['tostring', 'tonumber', 'format', 'length', 'contains', 'pos', 'replace', 'replace_all', 'split', 'substring']
    .map((name): [string, string] => [name, `str.${name}`]),
]);

interface SourcePosition {
  line: number;
  column: number;
}

interface LegacyEdit {
  column: number;
  length: number;
  replacement: string;
}

interface NormalizedSource {
  normalized: string;
  version: 4 | 5 | 6;
  originalPosition: (position: SourcePosition) => SourcePosition;
}

function upgradeV4ToV5(source: string): NormalizedSource {
  const lines = source.split(/\r\n|\r|\n/);
  const { tokens } = new Lexer(source).tokenize();
  const names = new Set(tokens.filter((token) => token.type === TokenType.IDENTIFIER).map((token) => token.raw));
  let iffName = 'tradingOpenV4Iff';
  for (let suffix = 2; names.has(iffName); suffix++) iffName = `tradingOpenV4Iff${suffix}`;

  const editsByLine = new Map<number, LegacyEdit[]>();
  const enclosingCalls: string[] = [];
  let usesIff = false;

  for (const [index, token] of tokens.entries()) {
    const previous = tokens[index - 1];
    if (token.type === TokenType.LPAREN) {
      enclosingCalls.push(previous?.type === TokenType.IDENTIFIER && tokens[index - 2]?.type !== TokenType.DOT ? previous.raw : '');
      continue;
    }
    if (token.type === TokenType.RPAREN) {
      enclosingCalls.pop();
      continue;
    }

    const callsFunction = token.type === TokenType.IDENTIFIER && previous?.type !== TokenType.DOT && tokens[index + 1]?.type === TokenType.LPAREN;
    let replacement: string | undefined;
    if (callsFunction) {
      if (token.raw === 'iff') {
        usesIff = true;
        replacement = iffName;
      } else {
        replacement = LEGACY_CALLS.get(token.raw);
      }
    } else if (tokens[index + 1]?.type === TokenType.ASSIGN) {
      const enclosing = enclosingCalls[enclosingCalls.length - 1];
      if (enclosing === 'security' && token.raw === 'resolution') replacement = 'timeframe';
      if (enclosing === 'iff' && token.raw === 'then') replacement = 'whenTrue';
      if (enclosing === 'iff' && token.raw === 'else') replacement = 'whenFalse';
    }

    if (replacement) {
      const edits = editsByLine.get(token.line) ?? [];
      edits.push({ column: token.column, length: token.raw.length, replacement });
      editsByLine.set(token.line, edits);
    }
  }

  const migrated = lines.map((line, index) => (editsByLine.get(index + 1) ?? []).reduceRight(
    (result, edit) => result.slice(0, edit.column - 1) + edit.replacement + result.slice(edit.column - 1 + edit.length),
    line,
  )).join('\n').replace(VERSION_DIRECTIVE, (_match, prefix) => `${prefix}5`);

  return {
    version: 4,
    // Normal user-function arguments evaluate eagerly, just as in v4 iff().
    normalized: usesIff ? `${migrated}\n${iffName}(condition, whenTrue, whenFalse) => condition ? whenTrue : whenFalse\n` : migrated,
    originalPosition: ({ line, column }) => {
      let shift = 0;
      for (const edit of editsByLine.get(line) ?? []) {
        const start = edit.column + shift;
        if (column < start) break;
        if (column < start + edit.replacement.length) return { line, column: edit.column };
        shift += edit.replacement.length - edit.length;
      }
      return { line: Math.min(line, lines.length), column: Math.max(1, column - shift) };
    },
  };
}

export function normalizePineSource(source: string): NormalizedSource {
  const version = source.match(VERSION_DIRECTIVE)?.[2];
  if (!version) {
    return {
      normalized: `//@version=5\n${source}`,
      version: 5,
      originalPosition: ({ line, column }) => ({ line: Math.max(1, line - 1), column }),
    };
  }
  if (version === '4') return upgradeV4ToV5(source);
  return { normalized: source, version: version === '6' ? 6 : 5, originalPosition: (position) => position };
}

function mapPineTSInputType(t: IPineInput['type']): PineInputType {
  switch (t) {
    case 'int':
      return 'integer';
    case 'timeframe':
      return 'resolution';
    case 'price':
      return 'float';
    case 'enum':
    case 'symbol':
      return 'string';
    case 'time':
      return 'integer';
    case 'bool':
    case 'float':
    case 'string':
    case 'color':
    case 'source':
    case 'session':
    case 'text_area':
      return t;
    default:
      return 'string';
  }
}

function normalizeInputDefault(val: unknown, type: PineInputType): unknown {
  if (type === 'color' && typeof val === 'string') {
    const s = val.trim().toUpperCase();
    if (/^#[0-9A-F]{8}$/.test(s) && s.endsWith('FF')) {
      return s.slice(0, 7);
    }
    return s;
  }
  return val;
}

function mapPineTSInputs(rawInputs: IPineInput[]): PineInputDef[] {
  const usedIds = new Set<string>();
  return rawInputs.map((inp) => {
    const mappedType = mapPineTSInputType(inp.type);
    const candidate = inp.varId && !usedIds.has(inp.varId) ? inp.varId : inp.id;
    usedIds.add(candidate);
    const def = normalizeInputDefault(inp.defval, mappedType);
    return {
      id: candidate,
      name: inp.varId || inp.name,
      title: inp.title ?? inp.name,
      type: mappedType,
      default: def,
      value: def,
      minval: inp.minval,
      maxval: inp.maxval,
      step: inp.step,
      options: inp.options as (string | number)[] | undefined,
      group: inp.group,
      inline: inp.inline,
      tooltip: inp.tooltip,
      confirm: inp.confirm,
    };
  });
}

function normalizeLineStyle(style: unknown): 'solid' | 'dashed' | 'dotted' {
  const s = String(style || '').toLowerCase();
  if (s.includes('dash')) return 'dashed';
  if (s.includes('dot')) return 'dotted';
  return 'solid';
}

function normalizeLabelStyle(style: unknown): string {
  const s = String(style || 'label_down');
  return s.replace(/^style_/, '').replace(/^label\.style_/, '');
}

function normalizeExtend(extend: unknown): 'none' | 'left' | 'right' | 'both' {
  const s = String(extend || 'none').replace(/^extend\./, '').toLowerCase();
  if (s === 'left' || s === 'l') return 'left';
  if (s === 'right' || s === 'r') return 'right';
  if (s === 'both' || s === 'b') return 'both';
  return 'none';
}

function toFiniteCoord(val: unknown): number {
  if (val === null || val === undefined || typeof val === 'boolean' || val === '') return NaN;
  const n = Number(val);
  return Number.isFinite(n) ? n : NaN;
}

function normalizeXloc(xloc: unknown): 'bar_index' | 'bar_time' {
  const s = String(xloc || 'bi').toLowerCase();
  if (s === 'bt' || s.includes('bar_time')) return 'bar_time';
  return 'bar_index';
}

function normalizeTablePosition(pos: unknown): PineTableModel['position'] {
  const s = String(pos || 'top_right').replace(/^position\./, '');
  const valid = new Set([
    'top_left', 'top_center', 'top_right',
    'middle_left', 'middle_center', 'middle_right',
    'bottom_left', 'bottom_center', 'bottom_right',
  ]);
  return (valid.has(s) ? s : 'top_right') as PineTableModel['position'];
}

function normalizeColor(c: unknown): string | undefined {
  if (c === null || c === undefined) return undefined;
  if (typeof c === 'number') return undefined;
  const s = String(c).trim();
  if (!s || s === 'na' || s === 'NaN') return undefined;
  if (s.toLowerCase() === 'transparent') return 'rgba(0, 0, 0, 0)';
  if (/^#[0-9a-fA-F]{8}$/.test(s)) {
    const aa = s.slice(7, 9).toUpperCase();
    if (aa === 'FF') return s.slice(0, 7).toUpperCase();
    const r = parseInt(s.slice(1, 3), 16);
    const g = parseInt(s.slice(3, 5), 16);
    const b = parseInt(s.slice(5, 7), 16);
    const a = Number((parseInt(aa, 16) / 255).toFixed(3));
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  if (/^#[0-9a-fA-F]{4}$/.test(s)) {
    const aa = s[4] + s[4];
    if (aa.toUpperCase() === 'FF') {
      return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toUpperCase();
    }
    const r = parseInt(s[1] + s[1], 16);
    const g = parseInt(s[2] + s[2], 16);
    const b = parseInt(s[3] + s[3], 16);
    const a = Number((parseInt(aa, 16) / 255).toFixed(3));
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  return s;
}

function parseErrorDiagnostic(err: unknown, source: NormalizedSource): PineDiagnostic {
  const rawMsg = err instanceof Error ? err.message : String(err || 'Compilation failed');
  const location = rawMsg.match(/\bat\s+(\d+):(\d+)\b/i);
  const lineMatch = rawMsg.match(/\bline\s*[:#]?\s*(\d+)/i);
  const colMatch = rawMsg.match(/col(?:umn)?\s*[:#]?\s*(\d+)/i);
  if (rawMsg.includes('Failed to parse library "')) {
    return { severity: 'error', message: rawMsg, line: 1, column: 1 };
  }

  let normalizedPosition: SourcePosition | undefined;
  if (location) {
    normalizedPosition = { line: Number(location[1]), column: Number(location[2]) };
  } else if (lineMatch) {
    normalizedPosition = { line: Number(lineMatch[1]), column: Number(colMatch?.[1] ?? 1) };
  } else {
    const identifier = rawMsg.match(/Undeclared identifier "([\w]+)"/)?.[1];
    if (identifier) {
      const { tokens } = new Lexer(source.normalized).tokenize();
      normalizedPosition = tokens.find((token, index) =>
        token.type === TokenType.IDENTIFIER && token.raw === identifier && tokens[index - 1]?.type !== TokenType.DOT
      );
    }
  }

  const position = normalizedPosition ? source.originalPosition(normalizedPosition) : { line: 1, column: 1 };
  return {
    severity: 'error',
    message: location ? rawMsg.replace(location[0], `at ${position.line}:${position.column}`) : rawMsg,
    line: Math.max(1, position.line),
    column: Math.max(1, position.column),
  };
}

function extractDeclarationFallback(source: string): {
  type: 'indicator' | 'strategy' | 'library';
  title: string;
  shortTitle: string;
  overlay: boolean;
} {
  const isStrat = /^\s*strategy\s*\(/m.test(source);
  const isLib = /^\s*library\s*\(/m.test(source);
  const titleMatch = source.match(/(?:indicator|strategy|library)\s*\(\s*(?:title\s*=\s*)?['"]([^'"]+)['"]/);
  const shortMatch = source.match(/shorttitle\s*=\s*['"]([^'"]+)['"]/);
  const overlayMatch = source.match(/overlay\s*=\s*(true|false)/);
  const title = titleMatch?.[1] || (isStrat ? 'Custom Strategy' : isLib ? 'Custom Library' : 'Custom Indicator');
  return {
    type: isStrat ? 'strategy' : isLib ? 'library' : 'indicator',
    title,
    shortTitle: shortMatch?.[1] || title,
    overlay: overlayMatch ? overlayMatch[1] === 'true' : false,
  };
}

function extractStaticAnalysisBestEffort(
  source: string,
  header: AnalyzedHeader,
  inputs: PineInputDef[]
): AnalysisResult {
  try {
    const lexer = new Lexer(source);
    const { tokens } = lexer.tokenize();
    const parser = new Parser(tokens, header.type === 'strategy' ? 5 : 5);
    const program = parser.parse();
    const analyzer = new Analyzer(program);
    const res = analyzer.analyze();
    return {
      ...res,
      header: {
        ...res.header,
        type: header.type,
        title: header.title,
        shortTitle: header.shortTitle,
        overlay: header.overlay,
      },
      inputs: inputs.length > 0 ? inputs : res.inputs,
    };
  } catch {
    return {
      header,
      inputs,
      plots: [],
      hlines: [],
      fills: [],
      diagnostics: [],
      userFunctions: new Set<string>(),
      declaredVariables: new Set<string>(),
    };
  }
}

export interface CompiledPineTSMeta {
  normalizedSource: string;
  originalSource: string;
  builtinLibraries: Record<string, string>;
  hasExternalImports: boolean;
}

export function compileWithPineTS(
  source: string,
  overrides?: PineStyleOverrides
): CompiledPineProgram {
  const normalizedSource = normalizePineSource(source);
  const { normalized, version } = normalizedSource;
  const ind = Indicator.from(normalized);

  // Detect imports and inject built-in libraries synchronously when known
  const importRegex = /^\s*import\s+([^\s]+)(?:\s+as\s+\w+)?/gm;
  const matchedBuiltinLibs: Record<string, string> = {};
  let hasExternalImports = false;
  let match: RegExpExecArray | null;
  while ((match = importRegex.exec(normalized)) !== null) {
    const importPath = match[1].trim();
    if (BUILTIN_PINE_LIBRARIES[importPath]) {
      matchedBuiltinLibs[importPath] = BUILTIN_PINE_LIBRARIES[importPath];
    } else {
      hasExternalImports = true;
    }
  }
  if (Object.keys(matchedBuiltinLibs).length > 0) {
    ind.setLibraries(matchedBuiltinLibs);
  }

  const declType = ind.getDeclarationType();
  const declArgs = ind.getDeclarationArgs();
  const fallback = extractDeclarationFallback(source);

  const type: 'indicator' | 'strategy' | 'library' =
    declType ?? fallback.type;
  const title =
    typeof declArgs.title === 'string' && declArgs.title
      ? declArgs.title
      : fallback.title;
  const shortName =
    typeof declArgs.shorttitle === 'string' && declArgs.shorttitle
      ? declArgs.shorttitle
      : title || fallback.shortTitle;
  const overlay =
    typeof declArgs.overlay === 'boolean'
      ? declArgs.overlay
      : fallback.overlay;

  const diagnostics: PineDiagnostic[] = [];
  let inputs: PineInputDef[] = [];
  try {
    inputs = mapPineTSInputs(ind.getInputsMeta());
  } catch (err) {
    diagnostics.push(parseErrorDiagnostic(err, normalizedSource));
  }

  try {
    ind.prepare({ sourceMode: 'nativePine', debug: false });
  } catch (err) {
    // Resolve libraries asynchronously at execution, after checking the main script.
    if (!hasExternalImports || !(err instanceof Error && err.message.startsWith('Unresolved Pine Script import'))) {
      diagnostics.push(parseErrorDiagnostic(err, normalizedSource));
    }
  }

  const header: AnalyzedHeader = {
    type,
    title,
    shortTitle: shortName,
    overlay,
  };
  const analysis = extractStaticAnalysisBestEffort(source, header, inputs);
  const { metaInfo, metainfoHash } = compileStudyMetaInfo(analysis, overrides);
  const plotStyles = compilePlotStyles(analysis, overrides);

  const meta: CompiledPineTSMeta = {
    normalizedSource: normalized,
    originalSource: source,
    builtinLibraries: matchedBuiltinLibs,
    hasExternalImports,
  };

  return {
    version,
    type,
    name: title,
    shortName,
    overlay,
    metaInfo,
    metainfoHash,
    inputs,
    plots: analysis.plots,
    plotStyles,
    hlines: analysis.hlines,
    fills: analysis.fills,
    diagnostics,
    program: meta,
    analysis,
  };
}

function mapPineTSPlotType(style: unknown): { type: PinePlotType; clStyle: number; join: boolean } {
  const s = String(style || '').toLowerCase();
  if (s === 'candle') return { type: 'candles', clStyle: 0, join: false };
  if (s === 'bar') return { type: 'bars', clStyle: 0, join: false };
  if (s === 'shape') return { type: 'shape', clStyle: 0, join: true };
  if (s === 'char') return { type: 'char', clStyle: 0, join: true };
  if (s.includes('histogram')) return { type: 'histogram', clStyle: 1, join: true };
  if (s.includes('columns')) return { type: 'columns', clStyle: 5, join: true };
  if (s.includes('area') && s.includes('br')) return { type: 'areabr', clStyle: 4, join: false };
  if (s.includes('area')) return { type: 'area', clStyle: 4, join: true };
  if (s.includes('circles')) return { type: 'circles', clStyle: 6, join: true };
  if (s.includes('cross')) return { type: 'cross', clStyle: 3, join: true };
  if (s.includes('stepline')) return { type: 'line', clStyle: 9, join: !s.includes('br') };
  if (s.includes('linebr')) return { type: 'linebr', clStyle: 0, join: false };
  return { type: 'line', clStyle: 0, join: true };
}

function mapStrategyReport(ctx: any, bars: Bar[], compiled: CompiledPineProgram): StrategyReport | undefined {
  const strat = ctx.strategy;
  if (!strat) return undefined;

  const config = strat.config || {};
  const initialCapital = Number(config.initial_capital) || 100_000;
  const closed: any[] = Array.isArray(strat.closedtrades) ? strat.closedtrades : [];

  let cumProfit = 0;
  let consecutiveWins = 0;
  let consecutiveLosses = 0;
  let maxConsecutiveWins = 0;
  let maxConsecutiveLosses = 0;

  const trades: StrategyTrade[] = closed.map((t, idx) => {
    const pnl = Number(t.profit) || 0;
    cumProfit += pnl;
    const isWin = pnl > 0;
    const isLoss = pnl < 0;
    if (isWin) {
      consecutiveWins++;
      consecutiveLosses = 0;
      if (consecutiveWins > maxConsecutiveWins) maxConsecutiveWins = consecutiveWins;
    } else if (isLoss) {
      consecutiveLosses++;
      consecutiveWins = 0;
      if (consecutiveLosses > maxConsecutiveLosses) maxConsecutiveLosses = consecutiveLosses;
    }

    const entryIdx = Number(t.entry_bar_index) || 0;
    const exitIdx = Number(t.exit_bar_index) ?? entryIdx;
    const size = Math.abs(Number(t.size) || 0);
    const entryPrice = Number(t.entry_price) || 0;
    const notional = size * entryPrice;
    const pnlPercent = notional > 0 ? (pnl / notional) * 100 : 0;

    return {
      tradeId: String(t.id || `trade_${idx + 1}`),
      entryId: String(t.entry_id || 'Entry'),
      entryIndex: entryIdx,
      entryBarTime: Number(t.entry_time) || bars[entryIdx]?.time || 0,
      entryPrice,
      direction: (Number(t.size) || 0) >= 0 ? 'long' : 'short',
      size,
      exitId: t.exit_id ? String(t.exit_id) : undefined,
      exitIndex: exitIdx,
      exitBarTime: Number(t.exit_time) || bars[exitIdx]?.time || 0,
      exitPrice: t.exit_price !== undefined ? Number(t.exit_price) : undefined,
      pnl,
      pnlPercent,
      commission: Number(t.commission) || 0,
      slippage: Number(config.slippage) || 0,
      cumulativeProfit: cumProfit,
      barsInTrade: Math.max(0, exitIdx - entryIdx),
      isOpen: false,
    };
  });

  const equityCurve: StrategyEquityPoint[] = [];
  let peakEquity = initialCapital;
  for (const [barIndex, equity] of (ctx.strategyEquity as number[]).entries()) {
    if (!Number.isFinite(equity)) continue;
    peakEquity = Math.max(peakEquity, equity);
    const drawdown = peakEquity - equity;
    equityCurve.push({
      time: bars[barIndex].time,
      barIndex,
      equity,
      drawdown,
      drawdownPercent: peakEquity > 0 ? (drawdown / peakEquity) * 100 : 0,
    });
  }

  const totalTrades = trades.length;
  const winningTrades = Number(strat.wintrades) || trades.filter((t) => t.pnl > 0).length;
  const losingTrades = Number(strat.losstrades) || trades.filter((t) => t.pnl < 0).length;
  const evenTrades = Number(strat.eventrades) || trades.filter((t) => t.pnl === 0).length;
  const grossProfit = Number(strat.grossprofit) || trades.filter((t) => t.pnl > 0).reduce((s, t) => s + t.pnl, 0);
  const grossLoss = Math.abs(Number(strat.grossloss) || 0) || trades.filter((t) => t.pnl < 0).reduce((s, t) => s + Math.abs(t.pnl), 0);
  const netProfit = Number.isFinite(strat.netprofit) ? Number(strat.netprofit) : grossProfit - grossLoss;
  const netProfitPercent = initialCapital > 0 ? (netProfit / initialCapital) * 100 : 0;
  const winRate = totalTrades > 0 ? winningTrades / totalTrades : 0;
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0;
  const avgTrade = totalTrades > 0 ? netProfit / totalTrades : 0;
  const avgTradePercent = totalTrades > 0 ? netProfitPercent / totalTrades : 0;
  const avgWinTrade = winningTrades > 0 ? grossProfit / winningTrades : 0;
  const avgLossTrade = losingTrades > 0 ? grossLoss / losingTrades : 0;
  const winLossRatio = avgLossTrade > 0 ? avgWinTrade / avgLossTrade : 0;
  const maxDrawdown = Number(strat.max_drawdown) || 0;
  const maxDrawdownPercent = Number(strat.max_drawdown_percent_value) || 0;
  const sharpeRatio = Number.isFinite(strat.sharpe_ratio) ? Number(strat.sharpe_ratio) : 0;
  const sortinoRatio = Number.isFinite(strat.sortino_ratio) ? Number(strat.sortino_ratio) : 0;
  const calmarRatio = maxDrawdownPercent > 0 ? netProfitPercent / maxDrawdownPercent : 0;

  const metrics: StrategyMetrics = {
    netProfit,
    netProfitPercent,
    grossProfit,
    grossLoss,
    profitFactor,
    maxDrawdown,
    maxDrawdownPercent,
    totalTrades,
    winningTrades,
    losingTrades,
    evenTrades,
    winRate,
    avgTrade,
    avgTradePercent,
    avgWinTrade,
    avgLossTrade,
    winLossRatio,
    sharpeRatio,
    sortinoRatio,
    calmarRatio,
    maxConsecutiveWins,
    maxConsecutiveLosses,
    equityCurve,
  };

  const rawCommType = String(config.commission_type || 'percent');
  const commissionType: StrategyReport['commissionType'] = rawCommType.includes('order')
    ? 'cash_per_order'
    : rawCommType.includes('contract')
      ? 'cash_per_contract'
      : 'percent';
  const rawQtyType = String(config.default_qty_type || 'fixed');
  const defaultQtyType: StrategyReport['defaultQtyType'] = rawQtyType.includes('percent')
    ? 'percent_of_equity'
    : rawQtyType.includes('cash')
      ? 'cash'
      : 'fixed';

  return {
    trades,
    metrics,
    initialCapital,
    currency: String(config.currency || 'USD'),
    commission: Number(config.commission_value) || 0,
    commissionType,
    slippage: Number(config.slippage) || 0,
    pyramiding: Number(config.pyramiding) || 1,
    defaultQty: Number(config.default_qty_value) || 1,
    defaultQtyType,
  };
}

export async function executeWithPineTS(
  compiled: PineCompilationResult,
  inputBars: Bar[],
  options: PineRuntimeOptions = {}
): Promise<PineExecutionResult> {
  return (await new PineExecutionSession(compiled, options).run(inputBars)).result;
}

function createRuntimeIndicator(compiled: PineCompilationResult, options: PineRuntimeOptions) {
  const meta = compiled.program as CompiledPineTSMeta | undefined;
  const normalized = meta?.normalizedSource || normalizePineSource(compiled.name).normalized;
  const inputs: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(options.inputs || {})) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') inputs[key] = value;
  }
  const indicator = new Indicator(normalized, inputs);
  if (meta && !meta.hasExternalImports && Object.keys(meta.builtinLibraries).length > 0) {
    indicator.setLibraries(meta.builtinLibraries);
  }
  return indicator;
}

const EXECUTION_TIMEOUT = 15_000;

export class PineExecutionSession {
  private readonly indicator: Indicator;
  private readonly incremental: boolean;
  private state?: { runtime: PineTS; context: Context; length: number; timeframe: string };

  constructor(
    private readonly compiled: PineCompilationResult,
    private readonly options: PineRuntimeOptions,
    enableIncremental = false,
  ) {
    this.indicator = createRuntimeIndicator(compiled, options);
    this.incremental = enableIncremental && compiled.type === 'indicator' && options.endTime === undefined &&
      supportsIncrementalPlots(compiled.program?.normalizedSource ?? '');
  }

  async run(inputBars: Bar[], changedFrom?: number): Promise<{ result: PineExecutionResult; tailFrom?: number }> {
    const state = this.state;
    if (state && changedFrom === state.length - 1 && inputBars.length >= state.length && inputBars.length <= state.length + 1) {
      const tail = inputBars.slice(changedFrom);
      const klines = toKlines(tail, state.timeframe);
      const budget = state.context.executionBudget;
      if (klines.length === tail.length && budget.bars < 90_000 &&
          budget.workUnits < budget.maxWorkUnits * 0.9 && budget.chargedMemoryBytes < budget.maxMemoryBytes * 0.9) {
        try {
          state.runtime.setExecutionTimeout(EXECUTION_TIMEOUT);
          state.context.logs.length = 0;
          state.context.warnings.length = 0;
          await state.runtime.updatePlotTail(state.context, klines);
          state.length = inputBars.length;
          const timeToIndex = new Map(klines.map((bar, index) => [bar.openTime, index]));
          return {
            result: extractRuntimeResult(this.compiled, state.context, tail, timeToIndex, this.options, klines[0].openTime),
            tailFrom: changedFrom,
          };
        } catch {
          // A failed rollback may have mutated the context. Rebuild from the complete snapshot.
        }
      }
    }

    this.state = undefined;
    const { source, ticker, timeframe, klines, bars } = createPineMarketData(inputBars, this.options);
    if (!klines.length) {
      return {
        result: {
          metaInfo: this.compiled.metaInfo,
          metainfoHash: this.compiled.metainfoHash,
          plotsData: {},
          plotStyles: this.compiled.plotStyles,
          plotColorsData: {},
          barColors: [],
          bgColors: [],
          drawings: { lines: [], labels: [], boxes: [], tables: [], commands: [] },
          logs: [],
          alerts: [],
        },
      };
    }

    const runtime = new PineTS(source, ticker, timeframe, undefined, undefined, this.options.endTime);
    runtime.setImportResolver(getDefaultPineImportResolver());
    runtime.setMaxLoops(2_000_000);
    runtime.setExecutionTimeout(EXECUTION_TIMEOUT);
    runtime.setAlertMode('all');

    const context = await runtime.run(this.indicator);
    const timeToIndex = new Map(klines.map((bar, index) => [bar.openTime, index]));
    const result = extractRuntimeResult(this.compiled, context, bars, timeToIndex, this.options);
    if (this.incremental && bars.length > 1 && bars.length === inputBars.length &&
        bars.every((bar, index) => bar === inputBars[index]) &&
        !result.drawings.commands.length && !result.alerts.length) {
      this.state = { runtime, context, length: bars.length, timeframe };
    }
    return { result };
  }
}

function firstPlotPointAt(data: { time: number }[], time: number): number {
  let start = 0;
  let end = data.length;
  while (start < end) {
    const middle = Math.floor((start + end) / 2);
    if (data[middle].time < time) start = middle + 1;
    else end = middle;
  }
  return start;
}

function extractRuntimeResult(
  compiled: PineCompilationResult,
  ctx: Context,
  bars: Bar[],
  timeToIndex: Map<number, number>,
  options: PineRuntimeOptions,
  firstTailTime?: number,
): PineExecutionResult {
  // Extract runtime plots, hlines, fills, bgcolors, barcolors, and shapes
  const plotsData: Record<string, (number | null)[]> = {};
  const plotColorsData: Record<string, (string | null)[]> = {};
  const ohlcPlotsData: Record<string, (PineOhlcPoint | null)[]> = {};
  const barColors: (string | null)[] = new Array(bars.length).fill(null);
  const bgColors: (string | null)[] = new Array(bars.length).fill(null);

  const staticPlots = compiled.plots || [];
  const staticValuePlots = staticPlots.filter((p) => p.type !== 'barcolor' && p.type !== 'bgcolor');
  const staticBarColors = staticPlots.filter((p) => p.type === 'barcolor');
  const usedStaticPlotIds = new Set<string>();
  const staticHlines = compiled.hlines || [];
  const staticFills = compiled.fills || [];

  const runtimePlotsMeta: PinePlotDef[] = [];
  const runtimeHlines: PineHlineDef[] = [];
  const runtimeFills: PineFillDef[] = [];
  const pineKeyToPlotId = new Map<string, string>();
  const drawingCommands: PineDrawingCommand[] = [];

  let valuePlotIdx = 0;
  let ohlcPlotIdx = 0;
  let barColorIdx = 0;
  let hlineIdx = 0;
  let fillIdx = 0;

  const rawPlots: Record<string, any> = ctx.plots || {};

  // First pass: register value plots and hlines so fills can look up plot1/plot2 keys
  for (const [plotKey, plotObj] of Object.entries(rawPlots)) {
    if (plotKey.startsWith('__') || !plotObj || !Array.isArray(plotObj.data)) continue;
    const opts = plotObj.options || {};
    const style = opts.style;

    if (style === 'barcolor') {
      const def = staticBarColors[barColorIdx++];
      const id = def?.id || `barcolor_${barColorIdx}`;
      const display = opts.display === 0 || opts.display === 'none' ? 0 : def?.display;
      runtimePlotsMeta.push({
        id,
        type: 'barcolor',
        title: String(plotObj.title || def?.title || `Bar color ${barColorIdx}`),
        color: normalizeColor(opts.color) || def?.color,
        display,
      });
      const override = options.styleOverrides?.[id];
      if (display === 0 || override?.visible === false) continue;
      const firstVisible = Math.max(0, typeof opts.show_last === 'number' ? bars.length - opts.show_last : 0);
      for (let i = 0; i < plotObj.data.length; i++) {
        const pt = plotObj.data[i];
        if (!pt) continue;
        const barIdx = timeToIndex.get(pt.time) ?? i;
        const offset = pt.options?.offset ?? opts.offset;
        const off = Number.isFinite(offset) ? Math.trunc(offset) : 0;
        const target = barIdx + off;
        if (target >= firstVisible && target < bars.length && pt.value) {
          barColors[target] = override?.color ?? normalizeColor(pt.options?.color) ?? barColors[target];
        }
      }
      continue;
    }

    if (style === 'background') {
      for (let i = 0; i < plotObj.data.length; i++) {
        const pt = plotObj.data[i];
        if (!pt) continue;
        const barIdx = timeToIndex.get(pt.time) ?? i;
        const off = Number.isFinite(pt.options?.offset) ? Math.trunc(pt.options.offset) : 0;
        const target = barIdx + off;
        if (target >= 0 && target < bars.length) {
          bgColors[target] = pt.value ? (normalizeColor(pt.options?.color) ?? null) : null;
        }
      }
      continue;
    }

    if (style === 'fill') continue;

    if (style === 'hline') {
      const staticH = staticHlines[hlineIdx];
      const hid = staticH?.id || `hline_${hlineIdx + 1}`;
      hlineIdx++;
      const firstPt = plotObj.data.find((d: any) => d && typeof d.value === 'number' && !Number.isNaN(d.value));
      const hPrice = firstPt ? Number(firstPt.value) : (staticH?.price ?? 0);
      pineKeyToPlotId.set(plotKey, hid);
      runtimeHlines.push({
        id: hid,
        price: hPrice,
        title: String(plotObj.title || staticH?.title || hid),
        color: normalizeColor(opts.color) || staticH?.color || '#787B86',
        linestyle: opts.linestyle ? normalizeLineStyle(opts.linestyle) : staticH?.linestyle,
        linewidth: typeof opts.linewidth === 'number' ? opts.linewidth : staticH?.linewidth,
        display: opts.display === 0 || opts.display === 'none' ? 0 : staticH?.display,
      });
      continue;
    }

    // Standard value plot / plotshape / plotchar / plotarrow
    const isOhlc = style === 'candle' || style === 'bar';
    const rawTitle = String(plotObj.title || '');
    const matchedByTitle =
      !isOhlc && rawTitle && !rawTitle.startsWith('#')
        ? staticValuePlots.find((p) => p.title === rawTitle && !usedStaticPlotIds.has(p.id))
        : undefined;
    const fallbackByIdx = staticValuePlots[valuePlotIdx];
    const staticDef =
      matchedByTitle ||
      (!isOhlc && fallbackByIdx && !usedStaticPlotIds.has(fallbackByIdx.id) ? fallbackByIdx : undefined);
    if (staticDef) usedStaticPlotIds.add(staticDef.id);
    const plotId = isOhlc ? `ohlc_${++ohlcPlotIdx}` : staticDef?.id || `plot_${valuePlotIdx + 1}`;
    if (!isOhlc) valuePlotIdx++;
    pineKeyToPlotId.set(plotKey, plotId);

    const seriesArr = new Array<number | null>(bars.length).fill(null);
    const colorsArr = new Array<string | null>(bars.length).fill(null);

    const mappedType = mapPineTSPlotType(style);
    const ohlcSeries = mappedType.type === 'candles' || mappedType.type === 'bars'
      ? new Array<PineOhlcPoint | null>(bars.length).fill(null)
      : undefined;
    const isShapeLike = style === 'shape' || style === 'char';
    let detectedShape: string | undefined = opts.shape || staticDef?.shape;
    let detectedLocation: PinePlotDef['location'] = staticDef?.location;
    let detectedText: string | undefined = opts.text ?? staticDef?.text;
    let detectedColor: string | undefined = normalizeColor(opts.color) || staticDef?.color;

    const firstPoint = firstTailTime === undefined ? 0 : firstPlotPointAt(plotObj.data, firstTailTime);
    for (let i = firstPoint; i < plotObj.data.length; i++) {
      const pt = plotObj.data[i];
      if (!pt) continue;
      const barIdx = timeToIndex.get(pt.time) ?? i;
      const ptOpts = pt.options || {};
      const offRaw = ptOpts.offset ?? opts.offset ?? staticDef?.offset ?? 0;
      const off = Number.isFinite(offRaw) ? Math.trunc(offRaw) : 0;
      const targetIdx = barIdx + off;
      if (targetIdx < 0 || targetIdx >= bars.length) continue;

      const ptColor = normalizeColor(ptOpts.color) ?? normalizeColor(opts.color) ?? null;
      if (ptColor && !detectedColor) detectedColor = ptColor;

      if (ohlcSeries) {
        if (typeof opts.show_last === 'number' && targetIdx < bars.length - opts.show_last) continue;
        if (!Array.isArray(pt.value) || pt.value.length !== 4 || !pt.value.every(Number.isFinite)) continue;
        const [open, , , close] = pt.value;
        ohlcSeries[targetIdx] = {
          open,
          high: Math.max(...pt.value),
          low: Math.min(...pt.value),
          close,
          color: ptColor ?? undefined,
          wickColor: normalizeColor(ptOpts.wickcolor ?? opts.wickcolor),
          borderColor: normalizeColor(ptOpts.bordercolor ?? opts.bordercolor),
        };
      } else if (isShapeLike) {
        const rawVal = pt.value;
        const isNum = typeof rawVal === 'number' && !Number.isNaN(rawVal);
        const isActive = rawVal === true || (isNum && rawVal !== 0);
        if (!isActive) continue;

        const val = isNum ? rawVal : 1;
        seriesArr[targetIdx] = val;
        colorsArr[targetIdx] = ptColor;

        const ptShape = String(ptOpts.shape || opts.shape || staticDef?.shape || 'triangle_up').toLowerCase();
        const ptLocRaw = String(ptOpts.location || opts.location || staticDef?.location || 'abovebar').toLowerCase();
        const loc: PinePlotDef['location'] = ptLocRaw.includes('below')
          ? 'belowbar'
          : ptLocRaw.includes('bottom')
            ? 'bottom'
            : ptLocRaw.includes('top')
              ? 'top'
              : ptLocRaw.includes('abs')
                ? 'absolute'
                : 'abovebar';
        detectedLocation = loc;
        detectedShape = ptShape;

        const price =
          loc === 'absolute' && isNum
            ? rawVal
            : loc === 'belowbar' || loc === 'bottom'
              ? bars[targetIdx].low * 0.999
              : bars[targetIdx].high * 1.001;

        drawingCommands.push({
          id: `${plotId}_shape_${targetIdx}`,
          type: style === 'char' ? 'char' : ptShape.includes('arrow') ? 'arrow' : 'shape',
          barIndex: targetIdx,
          time: bars[targetIdx].time,
          price,
          color: ptColor || undefined,
          textColor: normalizeColor(ptOpts.textcolor ?? opts.textcolor),
          text: ptOpts.text !== undefined ? String(ptOpts.text) : (opts.text !== undefined ? String(opts.text) : (ptOpts.char ? String(ptOpts.char) : '')),
          size: ptOpts.size || opts.size || 'small',
          style: ptShape,
          raw: {
            plotId,
            location: loc,
            shape: ptShape,
            offset: off,
            value: rawVal,
            char: ptOpts.char || opts.char,
          },
        });
      } else {
        const rawVal = pt.value;
        const numVal =
          typeof rawVal === 'number'
            ? (Number.isFinite(rawVal) ? rawVal : null)
            : typeof rawVal === 'boolean'
              ? (rawVal ? 1 : 0)
              : null;
        seriesArr[targetIdx] = numVal;
        colorsArr[targetIdx] = ptColor;
      }
    }

    if (ohlcSeries) {
      ohlcPlotsData[plotId] = ohlcSeries;
    } else {
      plotsData[plotId] = seriesArr;
      plotColorsData[plotId] = colorsArr;
    }

    const resolvedType: PinePlotType = style
      ? mappedType.type
      : staticDef?.type && staticDef.type !== 'barcolor' && staticDef.type !== 'bgcolor'
        ? staticDef.type
        : mappedType.type;

    runtimePlotsMeta.push({
      id: plotId,
      title: String(plotObj.title || staticDef?.title || (isOhlc ? `OHLC ${ohlcPlotIdx}` : `Plot ${valuePlotIdx}`)),
      type: resolvedType,
      color: detectedColor,
      linewidth: typeof opts.linewidth === 'number' ? opts.linewidth : (staticDef?.linewidth ?? 1),
      style: staticDef?.style ?? mappedType.clStyle,
      join: opts.join !== undefined ? Boolean(opts.join) : (staticDef?.join ?? mappedType.join),
      display: opts.display === 0 || String(opts.display || '').includes('none') ? 0 : staticDef?.display,
      offset: typeof opts.offset === 'number' ? opts.offset : staticDef?.offset,
      shape: detectedShape,
      location: detectedLocation,
      text: detectedText,
    });
  }

  // Second pass: fills
  for (const [plotKey, plotObj] of Object.entries(rawPlots)) {
    if (plotKey.startsWith('__') || !plotObj || !Array.isArray(plotObj.data)) continue;
    const opts = plotObj.options || {};
    if (opts.style !== 'fill') continue;

    const staticF = staticFills[fillIdx];
    const fid = staticF?.id || `fill_${fillIdx + 1}`;
    fillIdx++;

    const p1Key = opts.plot1 || plotObj.plot1;
    const p2Key = opts.plot2 || plotObj.plot2;
    const plot1Id = (p1Key && pineKeyToPlotId.get(p1Key)) || staticF?.plot1 || '';
    const plot2Id = (p2Key && pineKeyToPlotId.get(p2Key)) || staticF?.plot2 || '';

    const fillColors = new Array<string | null>(bars.length).fill(null);
    let defaultFillColor = normalizeColor(opts.color) || staticF?.color || '#2196F3';
    for (let i = 0; i < plotObj.data.length; i++) {
      const pt = plotObj.data[i];
      if (!pt) continue;
      const barIdx = timeToIndex.get(pt.time) ?? i;
      if (barIdx >= 0 && barIdx < bars.length) {
        const c = normalizeColor(pt.options?.color) || normalizeColor(pt.options?.top_color) || null;
        fillColors[barIdx] = c;
        if (c && defaultFillColor === '#2196F3') defaultFillColor = c;
      }
    }

    runtimeFills.push({
      id: fid,
      plot1: plot1Id,
      plot2: plot2Id,
      color: defaultFillColor,
      title: String(plotObj.title || staticF?.title || 'Fill'),
    });

    if (plot1Id && plot2Id) {
      drawingCommands.push({
        id: fid,
        type: 'fill',
        color: defaultFillColor,
        raw: {
          plot1: plot1Id,
          plot2: plot2Id,
          plot1Id,
          plot2Id,
          color: defaultFillColor,
          colors: fillColors,
          fillgaps: opts.fillgaps === true,
          title: plotObj.title || staticF?.title || 'Fill',
        },
      });
    }
  }

  // Extract lines (__lines__ & __lines_overlay__)
  const rawLines: any[] = [
    ...(rawPlots.__lines__?.data?.[0]?.value || []),
    ...(rawPlots.__lines_overlay__?.data?.[0]?.value || []),
  ];
  const lines: PineLineDrawing[] = [];
  for (const l of rawLines) {
    if (!l || l._deleted) continue;
    const xloc = normalizeXloc(l.xloc);
    const x1 = toFiniteCoord(l.x1);
    const y1 = toFiniteCoord(l.y1);
    const x2 = toFiniteCoord(l.x2);
    const y2 = toFiniteCoord(l.y2);
    if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) continue;
    const color = normalizeColor(l.color) || '#2962ff';
    const style = normalizeLineStyle(l.style);
    const width = Number(l.width) || 1;
    const extend = normalizeExtend(l.extend);
    const id = `line_${l.id}`;
    lines.push({ id, x1, y1, x2, y2, xloc, extend, color, style, width });
    drawingCommands.push({ id, type: 'line', x1, y1, x2, y2, xloc, extend, color, style, width });
  }

  // Extract labels (__labels__ & __labels_overlay__)
  const rawLabels: any[] = [
    ...(rawPlots.__labels__?.data?.[0]?.value || []),
    ...(rawPlots.__labels_overlay__?.data?.[0]?.value || []),
  ];
  const labels: PineLabelDrawing[] = [];
  for (const lb of rawLabels) {
    if (!lb || lb._deleted) continue;
    const x = toFiniteCoord(lb.x);
    const y = toFiniteCoord(lb.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const xloc = normalizeXloc(lb.xloc);
    const color = normalizeColor(lb.color) || '#2962ff';
    const textcolor = normalizeColor(lb.textcolor) || '#ffffff';
    const style = normalizeLabelStyle(lb.style);
    const size = String(lb.size || 'normal');
    const textalign = String(lb.textalign || 'center').replace(/^align_/, '').replace(/^text\.align_/, '');
    const text = String(lb.text ?? '');
    const tooltip = String(lb.tooltip ?? '');
    const id = `label_${lb.id}`;
    labels.push({ id, x, y, xloc, text, color, textcolor, style, size, textalign, tooltip });
    drawingCommands.push({
      id,
      type: 'label',
      x1: x,
      y1: y,
      xloc,
      text,
      color,
      textColor: textcolor,
      style,
      size,
      raw: { textalign, tooltip },
    });
  }

  // Extract boxes (__boxes__ & __boxes_overlay__)
  const rawBoxes: any[] = [
    ...(rawPlots.__boxes__?.data?.[0]?.value || []),
    ...(rawPlots.__boxes_overlay__?.data?.[0]?.value || []),
  ];
  const boxes: PineBoxDrawing[] = [];
  for (const bx of rawBoxes) {
    if (!bx || bx._deleted) continue;
    const left = toFiniteCoord(bx.left);
    const top = toFiniteCoord(bx.top);
    const right = toFiniteCoord(bx.right);
    const bottom = toFiniteCoord(bx.bottom);
    if (!Number.isFinite(left) || !Number.isFinite(top) || !Number.isFinite(right) || !Number.isFinite(bottom)) continue;
    const xloc = normalizeXloc(bx.xloc);
    const border_color = normalizeColor(bx.border_color) || '#2962ff';
    const bgcolor = normalizeColor(bx.bgcolor) || 'rgba(41, 98, 255, 0.2)';
    const border_style = normalizeLineStyle(bx.border_style);
    const border_width = Number(bx.border_width) || 1;
    const text = bx.text ? String(bx.text) : undefined;
    const text_color = normalizeColor(bx.text_color);
    const id = `box_${bx.id}`;
    boxes.push({
      id,
      top_left_x: left,
      top_left_y: top,
      bottom_right_x: right,
      bottom_right_y: bottom,
      xloc,
      border_color,
      border_width,
      border_style,
      bgcolor,
      text,
      text_color,
      text_size: bx.text_size ? String(bx.text_size) : undefined,
      text_halign: bx.text_halign ? String(bx.text_halign) : undefined,
      text_valign: bx.text_valign ? String(bx.text_valign) : undefined,
    });
    drawingCommands.push({
      id,
      type: 'box',
      x1: left,
      y1: top,
      x2: right,
      y2: bottom,
      xloc,
      color: border_color,
      bgcolor,
      width: border_width,
      style: border_style,
      text,
      textColor: text_color,
      extend: normalizeExtend(bx.extend),
    });
  }

  // Extract polylines as multi-segment line commands
  const rawPolylines: any[] = rawPlots.__polylines__?.data?.[0]?.value || [];
  for (const pl of rawPolylines) {
    if (!pl || pl._deleted || !Array.isArray(pl.points) || pl.points.length < 2) continue;
    const xloc = normalizeXloc(pl.xloc);
    const color = normalizeColor(pl.line_color) || '#2962ff';
    const style = normalizeLineStyle(pl.line_style);
    const width = Number(pl.line_width) || 1;
    const count = pl.closed ? pl.points.length : pl.points.length - 1;
    for (let i = 0; i < count; i++) {
      const p1 = pl.points[i];
      const p2 = pl.points[(i + 1) % pl.points.length];
      const x1 = xloc === 'bar_time' ? Number(p1.time) : Number(p1.index);
      const x2 = xloc === 'bar_time' ? Number(p2.time) : Number(p2.index);
      const y1 = Number(p1.price);
      const y2 = Number(p2.price);
      if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) continue;
      drawingCommands.push({
        id: `polyline_${pl.id}_${i}`,
        type: 'line',
        x1,
        y1,
        x2,
        y2,
        xloc,
        extend: 'none',
        color,
        style,
        width,
      });
    }
  }

  // Extract tables (__tables__)
  const rawTables: any[] = rawPlots.__tables__?.data?.[0]?.value || [];
  const tables: PineTableModel[] = [];
  for (const tbl of rawTables) {
    if (!tbl || tbl._deleted) continue;
    const cells: PineTableCell[] = [];
    if (Array.isArray(tbl.cells)) {
      for (let r = 0; r < tbl.cells.length; r++) {
        const row = tbl.cells[r];
        if (!Array.isArray(row)) continue;
        for (let c = 0; c < row.length; c++) {
          const cell = row[c];
          if (!cell || cell._merged) continue;
          cells.push({
            column: c,
            row: r,
            text: cell.text !== undefined ? String(cell.text) : undefined,
            width: typeof cell.width === 'number' && cell.width > 0 ? cell.width : undefined,
            height: typeof cell.height === 'number' && cell.height > 0 ? cell.height : undefined,
            textColor: normalizeColor(cell.text_color),
            textSize: (String(cell.text_size || 'normal').replace(/^size\./, '') as PineTableCell['textSize']) || 'normal',
            textAlign: (String(cell.text_halign || 'center').replace(/^text\.align_/, '') as PineTableCell['textAlign']) || 'center',
            bgcolor: normalizeColor(cell.bgcolor),
            tooltip: cell.tooltip ? String(cell.tooltip) : undefined,
          });
        }
      }
    }
    const model: PineTableModel = {
      id: `table_${tbl.id}`,
      position: normalizeTablePosition(tbl.position),
      columns: Number(tbl.columns) || 1,
      rows: Number(tbl.rows) || 1,
      bgcolor: normalizeColor(tbl.bgcolor),
      frameColor: normalizeColor(tbl.frame_color),
      frameWidth: Number(tbl.frame_width) || 0,
      borderWidth: Number(tbl.border_width) || 0,
      borderColor: normalizeColor(tbl.border_color),
      cells,
    };
    tables.push(model);
    drawingCommands.push({
      id: model.id,
      type: 'table',
      tableData: model,
    });
  }

  // Compile updated metaInfo & plotStyles using authoritative runtime metadata
  const effectiveHeader: AnalyzedHeader = {
    type: compiled.type,
    title: ctx.indicator?.title || compiled.name,
    shortTitle: ctx.indicator?.shorttitle || compiled.shortName,
    overlay: ctx.indicator?.overlay !== undefined ? Boolean(ctx.indicator.overlay) : compiled.overlay,
  };
  const effectiveAnalysis: AnalysisResult = {
    header: effectiveHeader,
    inputs: compiled.inputs,
    plots: runtimePlotsMeta.length > 0 ? runtimePlotsMeta : compiled.plots,
    hlines: runtimeHlines.length > 0 ? runtimeHlines : compiled.hlines,
    fills: runtimeFills.length > 0 ? runtimeFills : compiled.fills,
    diagnostics: compiled.diagnostics,
    userFunctions: new Set<string>(),
    declaredVariables: new Set<string>(),
  };
  const { metaInfo, metainfoHash } = compileStudyMetaInfo(effectiveAnalysis, options.styleOverrides);
  const plotStyles: Record<string, PinePlotStyleMeta> = compilePlotStyles(effectiveAnalysis, options.styleOverrides);

  // Apply plot visibility / color overrides
  if (options.styleOverrides) {
    for (const [plotId, ov] of Object.entries(options.styleOverrides)) {
      if (ov.visible === false && plotsData[plotId]) {
        plotsData[plotId] = plotsData[plotId].map(() => null);
      }
      if (ov.color && plotColorsData[plotId]) {
        plotColorsData[plotId] = plotColorsData[plotId].map((c) => (c !== null ? ov.color! : null));
      }
    }
  }

  const logs: PineLogEntry[] = [
    ...(Array.isArray(ctx.logs) ? ctx.logs : []),
    ...((Array.isArray(ctx.warnings) ? ctx.warnings : []).map((w: any) => ({
      timestamp: Date.now(),
      barIndex: Number(w.bar) || 0,
      message: String(w.message || ''),
      level: 'warn' as const,
    }))),
  ];

  const alerts: PineAlertEvent[] = (Array.isArray(ctx.alerts) ? ctx.alerts : []).map((a: any) => ({
    alertId: String(a.id || 'alert'),
    callsiteId: typeof a.callsiteId === 'string' ? a.callsiteId : undefined,
    occurrence: Number.isInteger(a.occurrence) && a.occurrence >= 0 ? a.occurrence : undefined,
    title: a.title ? String(a.title) : undefined,
    message: String(a.message || ''),
    freq: a.freq === 'once_per_bar_close' || a.freq === 'all' ? a.freq : 'once_per_bar',
    barIndex: Number(a.bar_index) || 0,
    barTime: Number(a.time) || 0,
    timestamp: Date.now(),
    symbol: options.symbol || 'BTCUSDT',
  }));

  const strategyReport = mapStrategyReport(ctx, bars, compiled);

  return {
    metaInfo,
    metainfoHash,
    plotsData,
    plotStyles,
    plotColorsData,
    ohlcPlotsData,
    barColors,
    bgColors,
    plotsMeta: effectiveAnalysis.plots,
    hlines: effectiveAnalysis.hlines,
    drawings: {
      lines,
      labels,
      boxes,
      tables,
      commands: drawingCommands,
    },
    logs,
    alerts,
    strategyReport,
  };
}
