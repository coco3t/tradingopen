import { store } from '../db/store';
import type {
  PineScript,
  CreatePineScriptDto,
  UpdatePineScriptDto,
  PineScriptQueryDto,
} from '@tradingopen/shared';

export const BUILTIN_TEMPLATES: Array<{
  id: string;
  title: string;
  description: string;
  category: string;
  type: 'indicator' | 'strategy';
  code: string;
}> = [
  {
    id: 'template-ema-ribbon',
    title: 'EMA Ribbon (8 EMAs)',
    description: 'Exponential Moving Average ribbon displaying 8 trend lines (20, 25, 30, 35, 40, 45, 50, 55).',
    category: 'trend',
    type: 'indicator',
    code: `//@version=5
indicator("EMA Ribbon", overlay=true)

e20 = ta.ema(close, 20)
e25 = ta.ema(close, 25)
e30 = ta.ema(close, 30)
e35 = ta.ema(close, 35)
e40 = ta.ema(close, 40)
e45 = ta.ema(close, 45)
e50 = ta.ema(close, 50)
e55 = ta.ema(close, 55)

plot(e20, color=color.rgb(0, 255, 128), title="EMA 20")
plot(e25, color=color.rgb(30, 230, 140), title="EMA 25")
plot(e30, color=color.rgb(60, 200, 160), title="EMA 30")
plot(e35, color=color.rgb(90, 180, 180), title="EMA 35")
plot(e40, color=color.rgb(120, 150, 200), title="EMA 40")
plot(e45, color=color.rgb(150, 120, 220), title="EMA 45")
plot(e50, color=color.rgb(180, 90, 240), title="EMA 50")
plot(e55, color=color.rgb(210, 60, 255), title="EMA 55")
`,
  },
  {
    id: 'template-rsi-bb',
    title: 'RSI with Bollinger Bands',
    description: 'Relative Strength Index with integrated Bollinger Bands to detect extreme momentum exhaustion.',
    category: 'oscillator',
    type: 'indicator',
    code: `//@version=5
indicator("RSI with Bollinger Bands", overlay=false)

len = input.int(14, "RSI Length")
src = input.source(close, "Source")
bbLen = input.int(20, "BB Length")
bbMult = input.float(2.0, "BB StdDev")

vrsi = ta.rsi(src, len)
bbBasis = ta.sma(vrsi, bbLen)
bbDev = bbMult * ta.stdev(vrsi, bbLen)
bbUpper = bbBasis + bbDev
bbLower = bbBasis - bbDev

plot(vrsi, "RSI", color=color.yellow, linewidth=2)
plot(bbBasis, "BB Basis", color=color.gray)
p1 = plot(bbUpper, "BB Upper", color=color.red)
p2 = plot(bbLower, "BB Lower", color=color.green)
fill(p1, p2, color=color.new(color.blue, 90), title="BB Background")

hline(70, "Overbought", color=color.red, linestyle=hline.style_dashed)
hline(30, "Oversold", color=color.green, linestyle=hline.style_dashed)
`,
  },
  {
    id: 'template-macd',
    title: 'MACD Pro with Color Histogram',
    description: 'Standard Moving Average Convergence Divergence with gradient colored histogram bars.',
    category: 'oscillator',
    type: 'indicator',
    code: `//@version=5
indicator("MACD Pro", overlay=false)

fastLen = input.int(12, "Fast Length")
slowLen = input.int(26, "Slow Length")
sigLen = input.int(9, "Signal Length")

[macdLine, signalLine, histLine] = ta.macd(close, fastLen, slowLen, sigLen)

histColor = histLine >= 0 ? (histLine > histLine[1] ? color.green : color.lime) : (histLine < histLine[1] ? color.red : color.maroon)

plot(histLine, "Histogram", color=histColor, style=plot.style_columns)
plot(macdLine, "MACD", color=color.blue, linewidth=2)
plot(signalLine, "Signal", color=color.orange, linewidth=2)
`,
  },
  {
    id: 'template-supertrend',
    title: 'SuperTrend Indicator',
    description: 'ATR-based adaptive trend following trailing line for dynamic support and resistance.',
    category: 'trend',
    type: 'indicator',
    code: `//@version=5
indicator("Supertrend", overlay=true)

atrPeriod = input.int(10, "ATR Period")
factor = input.float(3.0, "Multiplier")

[supertrend, direction] = ta.supertrend(factor, atrPeriod)

bodyColor = direction < 0 ? color.green : color.red
plot(supertrend, "Supertrend", color=bodyColor, linewidth=2)
`,
  },
  {
    id: 'template-dual-ema-strategy',
    title: 'Dual EMA Cross Strategy',
    description: 'Backtest strategy going long when fast EMA crosses above slow EMA, and short when crossing below.',
    category: 'strategy',
    type: 'strategy',
    code: `//@version=5
strategy("Dual EMA Cross Strategy", overlay=true, initial_capital=100000, default_qty_type=strategy.percent_of_equity, default_qty_value=20)

fastLen = input.int(9, "Fast EMA")
slowLen = input.int(21, "Slow EMA")

fastEMA = ta.ema(close, fastLen)
slowEMA = ta.ema(close, slowLen)

plot(fastEMA, "Fast EMA", color=color.teal, linewidth=2)
plot(slowEMA, "Slow EMA", color=color.orange, linewidth=2)

longCondition = ta.crossover(fastEMA, slowEMA)
shortCondition = ta.crossunder(fastEMA, slowEMA)

if (longCondition)
    strategy.entry("Long", strategy.long)

if (shortCondition)
    strategy.entry("Short", strategy.short)
`,
  },
  {
    id: 'template-bollinger-breakout',
    title: 'Bollinger Bands Breakout Strategy',
    description: 'Enters positions when price closes outside bands with trailing stop loss.',
    category: 'strategy',
    type: 'strategy',
    code: `//@version=5
strategy("Bollinger Bands Breakout", overlay=true, initial_capital=100000)

bbLength = input.int(20, "BB Length")
bbMult = input.float(2.0, "BB Multiplier")

[basis, upper, lower] = ta.bb(close, bbLength, bbMult)

plot(basis, "Basis", color=color.gray)
plot(upper, "Upper", color=color.red)
plot(lower, "Lower", color=color.green)

if (ta.crossover(close, upper))
    strategy.entry("BB Long", strategy.long)

if (ta.crossunder(close, lower))
    strategy.entry("BB Short", strategy.short)
`,
  },
  {
    id: 'template-multi-timeframe-table',
    title: 'Multi-Timeframe Trend Dashboard',
    description: 'Pine Table displaying trend status across 5m, 15m, 1h, 4h, and 1D timeframes in real time.',
    category: 'custom',
    type: 'indicator',
    code: `//@version=5
indicator("MTF Trend Dashboard", overlay=true)

// Calculate trend direction
trend(src) =>
    ta.ema(src, 9) > ta.ema(src, 21)

t1 = request.security(syminfo.tickerid, "5", trend(close))
t2 = request.security(syminfo.tickerid, "15", trend(close))
t3 = request.security(syminfo.tickerid, "60", trend(close))
t4 = request.security(syminfo.tickerid, "240", trend(close))
t5 = request.security(syminfo.tickerid, "D", trend(close))

var tbl = table.new(position.top_right, 2, 6, bgcolor=color.black, border_width=1)

if barstate.islast
    table.cell(tbl, 0, 0, "Timeframe", text_color=color.white)
    table.cell(tbl, 1, 0, "Trend", text_color=color.white)

    table.cell(tbl, 0, 1, "5m", text_color=color.white)
    table.cell(tbl, 1, 1, t1 ? "BULLISH" : "BEARISH", bgcolor=t1 ? color.green : color.red, text_color=color.white)

    table.cell(tbl, 0, 2, "15m", text_color=color.white)
    table.cell(tbl, 1, 2, t2 ? "BULLISH" : "BEARISH", bgcolor=t2 ? color.green : color.red, text_color=color.white)

    table.cell(tbl, 0, 3, "1h", text_color=color.white)
    table.cell(tbl, 1, 3, t3 ? "BULLISH" : "BEARISH", bgcolor=t3 ? color.green : color.red, text_color=color.white)

    table.cell(tbl, 0, 4, "4h", text_color=color.white)
    table.cell(tbl, 1, 4, t4 ? "BULLISH" : "BEARISH", bgcolor=t4 ? color.green : color.red, text_color=color.white)

    table.cell(tbl, 0, 5, "1D", text_color=color.white)
    table.cell(tbl, 1, 5, t5 ? "BULLISH" : "BEARISH", bgcolor=t5 ? color.green : color.red, text_color=color.white)
`,
  },
];

function toPineScriptDto(raw: any, authorUsername?: string): PineScript {
  return {
    id: raw.id,
    title: raw.title,
    description: raw.description || undefined,
    code: raw.code,
    isPublic: raw.isPublic,
    authorId: raw.userId,
    authorUsername,
    version: raw.version,
    type: raw.type,
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    starsCount: raw.likesCount || 0,
    forkFromId: raw.forkFromId || undefined,
    createdAt: raw.createdAt instanceof Date ? raw.createdAt.toISOString() : String(raw.createdAt),
    updatedAt: raw.updatedAt instanceof Date ? raw.updatedAt.toISOString() : String(raw.updatedAt),
  };
}

export async function createScript(userId: string, data: CreatePineScriptDto): Promise<PineScript> {
  const user = await store.getUserById(userId);
  const created = await store.createScript({
    userId,
    title: data.title,
    description: data.description,
    code: data.code,
    version: data.version || 5,
    type: data.type || 'indicator',
    isPublic: data.isPublic ?? false,
    tags: data.tags || [],
    forkFromId: data.forkFromId,
  });

  return toPineScriptDto(created, user?.username);
}

export async function getScriptById(id: string): Promise<PineScript | null> {
  const script = await store.getScriptById(id);
  if (!script) return null;
  const author = await store.getUserById(script.userId);
  return toPineScriptDto(script, author?.username);
}

export async function getUserScripts(userId: string): Promise<PineScript[]> {
  const scripts = await store.getUserScripts(userId);
  const author = await store.getUserById(userId);
  return scripts.map((s) => toPineScriptDto(s, author?.username));
}

export async function getCommunityScripts(query: PineScriptQueryDto): Promise<{
  scripts: PineScript[];
  total: number;
}> {
  const { scripts, total } = await store.getPublicScripts({
    search: query.search,
    category: query.tag,
    type: query.type,
    limit: query.limit || 20,
    offset: query.page && query.limit ? (query.page - 1) * query.limit : 0,
  });

  const dtoList = await Promise.all(
    scripts.map(async (s) => {
      const author = await store.getUserById(s.userId);
      return toPineScriptDto(s, author?.username);
    })
  );

  return { scripts: dtoList, total };
}

export async function updateScript(
  id: string,
  userId: string,
  data: UpdatePineScriptDto
): Promise<PineScript> {
  const existing = await store.getScriptById(id);
  if (!existing) {
    throw new Error('Script not found');
  }
  if (existing.userId !== userId) {
    throw new Error('Unauthorized to update this script');
  }

  const updated = await store.updateScript(id, {
    title: data.title,
    description: data.description,
    code: data.code,
    version: data.version,
    type: data.type,
    isPublic: data.isPublic,
    tags: data.tags,
  });

  const author = await store.getUserById(userId);
  return toPineScriptDto(updated, author?.username);
}

export async function deleteScript(id: string, userId: string): Promise<void> {
  const existing = await store.getScriptById(id);
  if (!existing) {
    throw new Error('Script not found');
  }
  if (existing.userId !== userId) {
    throw new Error('Unauthorized to delete this script');
  }
  await store.deleteScript(id);
}

export async function starScript(id: string): Promise<PineScript> {
  const updated = await store.toggleStarScript(id);
  if (!updated) throw new Error('Script not found');
  const author = await store.getUserById(updated.userId);
  return toPineScriptDto(updated, author?.username);
}

export function getTemplates() {
  return BUILTIN_TEMPLATES;
}
