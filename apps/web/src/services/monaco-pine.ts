/**
 * Monaco Editor Language Definition for Pine Script v5 / v6
 * Comprehensive language support:
 * - Syntax highlighter & Monarch tokenizer
 * - Dot-completion trigger ('.') with categorized suggestions for namespaces
 *   (ta.*, strategy.*, request.*, color.*, input.*, math.*, str.*, array.*, matrix.*, map.*, line.*, label.*, box.*, table.*)
 * - Signature Help Provider ('(', ',') with active parameter highlighting and docstrings
 * - Folding Range Provider for blocks (if, for, while, functions)
 * - Definition Provider (F12) to jump to user variable / function definitions
 * - Hover documentation
 */

import type * as Monaco from 'monaco-editor';

// Signature and documentation metadata for Pine Script functions
interface PineFunctionSignature {
  label: string;
  parameters: { label: string; documentation?: string }[];
  documentation: string;
}

const PINE_SIGNATURES: Record<string, PineFunctionSignature> = {
  // ta.*
  'ta.sma': {
    label: 'ta.sma(source, length)',
    parameters: [
      { label: 'source', documentation: 'Series of values to process (e.g. close, hl2)' },
      { label: 'length', documentation: 'Number of bars (integer length >= 1)' },
    ],
    documentation: 'Simple Moving Average. Sum of last length values divided by length.',
  },
  'ta.ema': {
    label: 'ta.ema(source, length)',
    parameters: [
      { label: 'source', documentation: 'Series of values to process' },
      { label: 'length', documentation: 'Number of bars (integer length >= 1)' },
    ],
    documentation: 'Exponential Moving Average. Exponentially weighted moving average.',
  },
  'ta.rsi': {
    label: 'ta.rsi(source, length)',
    parameters: [
      { label: 'source', documentation: 'Series of values to process' },
      { label: 'length', documentation: 'Number of bars (default 14)' },
    ],
    documentation: 'Relative Strength Index (0~100).',
  },
  'ta.macd': {
    label: 'ta.macd(source, fastLength, slowLength, signalLength)',
    parameters: [
      { label: 'source', documentation: 'Series of values' },
      { label: 'fastLength', documentation: 'Fast period (e.g. 12)' },
      { label: 'slowLength', documentation: 'Slow period (e.g. 26)' },
      { label: 'signalLength', documentation: 'Signal smoothing period (e.g. 9)' },
    ],
    documentation: 'Moving Average Convergence Divergence. Returns [macdLine, signalLine, histLine].',
  },
  'ta.bb': {
    label: 'ta.bb(series, length, mult)',
    parameters: [
      { label: 'series', documentation: 'Series of values' },
      { label: 'length', documentation: 'Number of bars' },
      { label: 'mult', documentation: 'Standard deviation multiplier (e.g. 2.0)' },
    ],
    documentation: 'Bollinger Bands. Returns [middle, upper, lower].',
  },
  'ta.atr': {
    label: 'ta.atr(length)',
    parameters: [{ label: 'length', documentation: 'Number of bars' }],
    documentation: 'Average True Range (volatility indicator).',
  },
  'ta.supertrend': {
    label: 'ta.supertrend(factor, atrPeriod)',
    parameters: [
      { label: 'factor', documentation: 'Multiplier factor (e.g. 3.0)' },
      { label: 'atrPeriod', documentation: 'ATR calculation length (e.g. 10)' },
    ],
    documentation: 'Supertrend indicator. Returns [supertrendValue, direction].',
  },
  'ta.crossover': {
    label: 'ta.crossover(source1, source2)',
    parameters: [
      { label: 'source1', documentation: 'First series' },
      { label: 'source2', documentation: 'Second series' },
    ],
    documentation: 'Returns true if source1 crossed above source2 on the current bar.',
  },
  'ta.crossunder': {
    label: 'ta.crossunder(source1, source2)',
    parameters: [
      { label: 'source1', documentation: 'First series' },
      { label: 'source2', documentation: 'Second series' },
    ],
    documentation: 'Returns true if source1 crossed below source2 on the current bar.',
  },
  'ta.highest': {
    label: 'ta.highest(source, length)',
    parameters: [
      { label: 'source', documentation: 'Series of values' },
      { label: 'length', documentation: 'Lookback length in bars' },
    ],
    documentation: 'Returns highest value of source over length bars.',
  },
  'ta.lowest': {
    label: 'ta.lowest(source, length)',
    parameters: [
      { label: 'source', documentation: 'Series of values' },
      { label: 'length', documentation: 'Lookback length in bars' },
    ],
    documentation: 'Returns lowest value of source over length bars.',
  },

  // strategy.*
  'strategy.entry': {
    label: 'strategy.entry(id, direction, qty, limit, stop)',
    parameters: [
      { label: 'id', documentation: 'Order identifier string' },
      { label: 'direction', documentation: 'strategy.long or strategy.short' },
      { label: 'qty', documentation: 'Quantity of shares / contracts' },
      { label: 'limit', documentation: 'Limit order execution price' },
      { label: 'stop', documentation: 'Stop order execution price' },
    ],
    documentation: 'Submits a strategy market or limit position entry order.',
  },
  'strategy.close': {
    label: 'strategy.close(id, comment, qty, qty_percent)',
    parameters: [
      { label: 'id', documentation: 'Order identifier string to close' },
      { label: 'comment', documentation: 'Optional trade comment' },
      { label: 'qty', documentation: 'Optional quantity to close' },
      { label: 'qty_percent', documentation: 'Optional percentage to close (0~100)' },
    ],
    documentation: 'Closes an open position with a market order.',
  },
  'strategy.exit': {
    label: 'strategy.exit(id, from_entry, qty, profit, limit, loss, stop, trail_points)',
    parameters: [
      { label: 'id', documentation: 'Order identifier string' },
      { label: 'from_entry', documentation: 'Entry trade ID this exit applies to' },
      { label: 'qty', documentation: 'Quantity to exit' },
      { label: 'profit', documentation: 'Take-profit in ticks' },
      { label: 'limit', documentation: 'Take-profit price' },
      { label: 'loss', documentation: 'Stop-loss in ticks' },
      { label: 'stop', documentation: 'Stop-loss price' },
      { label: 'trail_points', documentation: 'Trailing stop trigger points' },
    ],
    documentation: 'Places conditional take-profit and stop-loss bracket exits.',
  },

  // plot & drawing
  plot: {
    label: 'plot(series, title, color, linewidth, style, display)',
    parameters: [
      { label: 'series', documentation: 'Data series to plot' },
      { label: 'title', documentation: 'Plot title in legend' },
      { label: 'color', documentation: 'Plot color (e.g. color.blue)' },
      { label: 'linewidth', documentation: 'Line width in pixels (1~4)' },
      { label: 'style', documentation: 'Plot style (plot.style_line, plot.style_histogram, etc.)' },
      { label: 'display', documentation: 'display.all or display.none' },
    ],
    documentation: 'Plots a visual line or histogram on the chart.',
  },
  'input.int': {
    label: 'input.int(defval, title, minval, maxval, step, inline, group)',
    parameters: [
      { label: 'defval', documentation: 'Default integer value' },
      { label: 'title', documentation: 'Display label title in settings' },
      { label: 'minval', documentation: 'Minimum allowed value' },
      { label: 'maxval', documentation: 'Maximum allowed value' },
      { label: 'step', documentation: 'Step increment' },
      { label: 'inline', documentation: 'Inline layout group identifier' },
      { label: 'group', documentation: 'Collapsible group header' },
    ],
    documentation: 'Creates an integer configuration input widget.',
  },
  'input.float': {
    label: 'input.float(defval, title, minval, maxval, step, inline, group)',
    parameters: [
      { label: 'defval', documentation: 'Default floating point value' },
      { label: 'title', documentation: 'Display label title in settings' },
      { label: 'minval', documentation: 'Minimum allowed value' },
      { label: 'maxval', documentation: 'Maximum allowed value' },
      { label: 'step', documentation: 'Step increment (e.g. 0.1)' },
      { label: 'inline', documentation: 'Inline layout group' },
      { label: 'group', documentation: 'Group header' },
    ],
    documentation: 'Creates a float configuration input widget.',
  },
  'request.security': {
    label: 'request.security(symbol, timeframe, expression, gaps, lookahead)',
    parameters: [
      { label: 'symbol', documentation: 'Symbol ticker string (e.g. syminfo.tickerid)' },
      { label: 'timeframe', documentation: 'Resolution string (e.g. "D", "60", "240")' },
      { label: 'expression', documentation: 'Expression or series to evaluate' },
      { label: 'gaps', documentation: 'barmerge.gaps_on or barmerge.gaps_off' },
      { label: 'lookahead', documentation: 'barmerge.lookahead_on or barmerge.lookahead_off' },
    ],
    documentation: 'Requests data series from another symbol or timeframe.',
  },
  'line.new': {
    label: 'line.new(x1, y1, x2, y2, xloc, extend, color, style, width)',
    parameters: [
      { label: 'x1', documentation: 'First point X (bar_index or time)' },
      { label: 'y1', documentation: 'First point Y (price)' },
      { label: 'x2', documentation: 'Second point X' },
      { label: 'y2', documentation: 'Second point Y' },
      { label: 'xloc', documentation: 'xloc.bar_index or xloc.bar_time' },
      { label: 'extend', documentation: 'extend.none, extend.right, extend.left' },
      { label: 'color', documentation: 'Line color' },
      { label: 'style', documentation: 'line.style_solid, line.style_dashed, line.style_dotted' },
      { label: 'width', documentation: 'Line width in pixels' },
    ],
    documentation: 'Creates a new line drawing object on the chart canvas.',
  },
  'label.new': {
    label: 'label.new(x, y, text, xloc, yloc, color, textcolor, size, style)',
    parameters: [
      { label: 'x', documentation: 'X coordinate (bar_index or time)' },
      { label: 'y', documentation: 'Y coordinate (price)' },
      { label: 'text', documentation: 'Label text content' },
      { label: 'xloc', documentation: 'xloc.bar_index or xloc.bar_time' },
      { label: 'yloc', documentation: 'yloc.price, yloc.abovebar, yloc.belowbar' },
      { label: 'color', documentation: 'Box background color' },
      { label: 'textcolor', documentation: 'Text color' },
      { label: 'size', documentation: 'size.tiny, size.small, size.normal, size.large' },
      { label: 'style', documentation: 'label.style_label_down, label.style_none, etc.' },
    ],
    documentation: 'Creates a text label on the chart canvas.',
  },
  'table.new': {
    label: 'table.new(position, columns, rows, bgcolor, frame_color, frame_width)',
    parameters: [
      { label: 'position', documentation: 'position.top_right, position.bottom_left, etc.' },
      { label: 'columns', documentation: 'Number of columns' },
      { label: 'rows', documentation: 'Number of rows' },
      { label: 'bgcolor', documentation: 'Table background color' },
      { label: 'frame_color', documentation: 'Border frame color' },
      { label: 'frame_width', documentation: 'Border width' },
    ],
    documentation: 'Initializes a HUD overlay table on the chart screen.',
  },
};

// Namespace members for dot-completion trigger ('.')
const NAMESPACE_MEMBERS: Record<
  string,
  Array<{ name: string; kind: 'function' | 'property'; doc: string; snippet?: string }>
> = {
  ta: [
    { name: 'sma', kind: 'function', doc: 'Simple Moving Average', snippet: 'sma(${1:close}, ${2:14})' },
    { name: 'ema', kind: 'function', doc: 'Exponential Moving Average', snippet: 'ema(${1:close}, ${2:20})' },
    { name: 'rma', kind: 'function', doc: 'RMA (Used in RSI)', snippet: 'rma(${1:close}, ${2:14})' },
    { name: 'wma', kind: 'function', doc: 'Weighted Moving Average', snippet: 'wma(${1:close}, ${2:14})' },
    { name: 'vwma', kind: 'function', doc: 'Volume Weighted Moving Average', snippet: 'vwma(${1:close}, ${2:20})' },
    { name: 'rsi', kind: 'function', doc: 'Relative Strength Index (0~100)', snippet: 'rsi(${1:close}, ${2:14})' },
    { name: 'macd', kind: 'function', doc: 'MACD indicator', snippet: 'macd(${1:close}, ${2:12}, ${3:26}, ${4:9})' },
    { name: 'stoch', kind: 'function', doc: 'Stochastic Oscillator', snippet: 'stoch(${1:close}, ${2:high}, ${3:low}, ${4:14})' },
    { name: 'atr', kind: 'function', doc: 'Average True Range', snippet: 'atr(${1:14})' },
    { name: 'supertrend', kind: 'function', doc: 'SuperTrend indicator', snippet: 'supertrend(${1:3.0}, ${2:10})' },
    { name: 'bb', kind: 'function', doc: 'Bollinger Bands', snippet: 'bb(${1:close}, ${2:20}, ${3:2.0})' },
    { name: 'bbw', kind: 'function', doc: 'Bollinger Bands Width', snippet: 'bbw(${1:close}, ${2:20}, ${3:2.0})' },
    { name: 'cci', kind: 'function', doc: 'Commodity Channel Index', snippet: 'cci(${1:close}, ${2:20})' },
    { name: 'crossover', kind: 'function', doc: 'True when source1 crosses above source2', snippet: 'crossover(${1:source1}, ${2:source2})' },
    { name: 'crossunder', kind: 'function', doc: 'True when source1 crosses below source2', snippet: 'crossunder(${1:source1}, ${2:source2})' },
    { name: 'highest', kind: 'function', doc: 'Highest value over lookback length', snippet: 'highest(${1:high}, ${2:20})' },
    { name: 'lowest', kind: 'function', doc: 'Lowest value over lookback length', snippet: 'lowest(${1:low}, ${2:20})' },
    { name: 'highestbars', kind: 'function', doc: 'Offset to highest value', snippet: 'highestbars(${1:high}, ${2:20})' },
    { name: 'lowestbars', kind: 'function', doc: 'Offset to lowest value', snippet: 'lowestbars(${1:low}, ${2:20})' },
    { name: 'change', kind: 'function', doc: 'Difference between current and previous value', snippet: 'change(${1:close})' },
    { name: 'cum', kind: 'function', doc: 'Cumulative sum', snippet: 'cum(${1:close})' },
    { name: 'stdev', kind: 'function', doc: 'Standard Deviation', snippet: 'stdev(${1:close}, ${2:20})' },
    { name: 'variance', kind: 'function', doc: 'Variance', snippet: 'variance(${1:close}, ${2:20})' },
    { name: 'correlation', kind: 'function', doc: 'Correlation coefficient', snippet: 'correlation(${1:source1}, ${2:source2}, ${3:20})' },
  ],
  strategy: [
    { name: 'entry', kind: 'function', doc: 'Open a market or limit position', snippet: 'entry("${1:Buy}", strategy.long, qty=${2:1})' },
    { name: 'close', kind: 'function', doc: 'Close position by ID', snippet: 'close("${1:Buy}")' },
    { name: 'close_all', kind: 'function', doc: 'Close all open positions', snippet: 'close_all()' },
    { name: 'exit', kind: 'function', doc: 'Bracket exit with TP/SL', snippet: 'exit("${1:Exit}", from_entry="${2:Buy}", profit=${3:100}, loss=${4:50})' },
    { name: 'order', kind: 'function', doc: 'Place order unconditionally', snippet: 'order("${1:Order}", strategy.long, qty=${2:1})' },
    { name: 'cancel', kind: 'function', doc: 'Cancel pending order by ID', snippet: 'cancel("${1:Order}")' },
    { name: 'cancel_all', kind: 'function', doc: 'Cancel all pending orders', snippet: 'cancel_all()' },
    { name: 'position_size', kind: 'property', doc: 'Current position size (>0 long, <0 short, 0 flat)' },
    { name: 'position_avg_price', kind: 'property', doc: 'Average entry price of open position' },
    { name: 'equity', kind: 'property', doc: 'Current strategy equity balance' },
    { name: 'initial_capital', kind: 'property', doc: 'Initial capital setting' },
    { name: 'long', kind: 'property', doc: 'Constant for long orders' },
    { name: 'short', kind: 'property', doc: 'Constant for short orders' },
    { name: 'percent_of_equity', kind: 'property', doc: 'Position sizing by percent of equity' },
  ],
  request: [
    { name: 'security', kind: 'function', doc: 'Request data from another symbol or timeframe', snippet: 'security(${1:syminfo.tickerid}, "${2:D}", ${3:close})' },
    { name: 'financial', kind: 'function', doc: 'Request fundamental financial metrics', snippet: 'financial(${1:syminfo.tickerid}, "${2:FINANCIAL_ID}", "${3:FY}")' },
    { name: 'quandl', kind: 'function', doc: 'Request Quandl economic series', snippet: 'quandl("${1:TICKER}")' },
  ],
  color: [
    { name: 'new', kind: 'function', doc: 'Create color with transparency (0~100)', snippet: 'new(${1:color.blue}, ${2:50})' },
    { name: 'rgb', kind: 'function', doc: 'Create color from RGB + transparency', snippet: 'rgb(${1:255}, ${2:0}, ${3:0}, ${4:0})' },
    { name: 'blue', kind: 'property', doc: 'Blue color constant (#2962FF)' },
    { name: 'red', kind: 'property', doc: 'Red color constant (#F23645)' },
    { name: 'green', kind: 'property', doc: 'Green color constant (#089981)' },
    { name: 'orange', kind: 'property', doc: 'Orange color constant (#FF9800)' },
    { name: 'purple', kind: 'property', doc: 'Purple color constant (#7E57C2)' },
    { name: 'yellow', kind: 'property', doc: 'Yellow color constant (#FFEB3B)' },
    { name: 'black', kind: 'property', doc: 'Black color constant' },
    { name: 'white', kind: 'property', doc: 'White color constant' },
    { name: 'gray', kind: 'property', doc: 'Gray color constant' },
  ],
  input: [
    { name: 'int', kind: 'function', doc: 'Integer input parameter widget', snippet: 'int(${1:14}, "${2:Length}", minval=${3:1})' },
    { name: 'float', kind: 'function', doc: 'Float input parameter widget', snippet: 'float(${1:2.0}, "${2:Multiplier}", step=${3:0.1})' },
    { name: 'bool', kind: 'function', doc: 'Boolean checkbox input widget', snippet: 'bool(${1:true}, "${2:Show Signals}")' },
    { name: 'string', kind: 'function', doc: 'String or dropdown selector widget', snippet: 'string("${1:Default}", "${2:Title}", options=[${3:"Option1", "Option2"}])' },
    { name: 'color', kind: 'function', doc: 'Color picker input widget', snippet: 'color(${1:color.blue}, "${2:Color}")' },
    { name: 'source', kind: 'function', doc: 'Source selector widget', snippet: 'source(${1:close}, "${2:Price Source}")' },
    { name: 'timeframe', kind: 'function', doc: 'Timeframe selector widget', snippet: 'timeframe("${1:D}", "${2:Resolution}")' },
  ],
  math: [
    { name: 'abs', kind: 'function', doc: 'Absolute value', snippet: 'abs(${1:x})' },
    { name: 'max', kind: 'function', doc: 'Maximum of arguments', snippet: 'max(${1:x}, ${2:y})' },
    { name: 'min', kind: 'function', doc: 'Minimum of arguments', snippet: 'min(${1:x}, ${2:y})' },
    { name: 'pow', kind: 'function', doc: 'Base raised to power', snippet: 'pow(${1:base}, ${2:exponent})' },
    { name: 'sqrt', kind: 'function', doc: 'Square root', snippet: 'sqrt(${1:x})' },
    { name: 'round', kind: 'function', doc: 'Round to nearest integer or precision', snippet: 'round(${1:x})' },
    { name: 'floor', kind: 'function', doc: 'Largest integer <= x', snippet: 'floor(${1:x})' },
    { name: 'ceil', kind: 'function', doc: 'Smallest integer >= x', snippet: 'ceil(${1:x})' },
    { name: 'sign', kind: 'function', doc: 'Sign of number (-1, 0, 1)', snippet: 'sign(${1:x})' },
    { name: 'log', kind: 'function', doc: 'Natural logarithm', snippet: 'log(${1:x})' },
    { name: 'log10', kind: 'function', doc: 'Base-10 logarithm', snippet: 'log10(${1:x})' },
  ],
  str: [
    { name: 'tostring', kind: 'function', doc: 'Convert value to formatted string', snippet: 'tostring(${1:close}, "${2:#.##}")' },
    { name: 'length', kind: 'function', doc: 'Length of string', snippet: 'length(${1:s})' },
    { name: 'contains', kind: 'function', doc: 'Check if string contains substring', snippet: 'contains(${1:source}, ${2:target})' },
    { name: 'substring', kind: 'function', doc: 'Extract substring', snippet: 'substring(${1:source}, ${2:start}, ${3:end})' },
    { name: 'replace', kind: 'function', doc: 'Replace first occurrence', snippet: 'replace(${1:source}, ${2:target}, ${3:replacement})' },
    { name: 'replace_all', kind: 'function', doc: 'Replace all occurrences', snippet: 'replace_all(${1:source}, ${2:target}, ${3:replacement})' },
    { name: 'lower', kind: 'function', doc: 'Convert to lowercase', snippet: 'lower(${1:source})' },
    { name: 'upper', kind: 'function', doc: 'Convert to uppercase', snippet: 'upper(${1:source})' },
    { name: 'split', kind: 'function', doc: 'Split string by delimiter into array', snippet: 'split(${1:source}, "${2:,}")' },
  ],
  array: [
    { name: 'new_float', kind: 'function', doc: 'Create a new float array', snippet: 'new_float(${1:size}, ${2:initial_val})' },
    { name: 'new_int', kind: 'function', doc: 'Create a new int array', snippet: 'new_int(${1:size}, ${2:initial_val})' },
    { name: 'new_bool', kind: 'function', doc: 'Create a new bool array', snippet: 'new_bool(${1:size}, ${2:initial_val})' },
    { name: 'push', kind: 'function', doc: 'Append element to array end', snippet: 'push(${1:id}, ${2:value})' },
    { name: 'pop', kind: 'function', doc: 'Remove and return last element', snippet: 'pop(${1:id})' },
    { name: 'get', kind: 'function', doc: 'Get element at index', snippet: 'get(${1:id}, ${2:index})' },
    { name: 'set', kind: 'function', doc: 'Set element value at index', snippet: 'set(${1:id}, ${2:index}, ${3:value})' },
    { name: 'size', kind: 'function', doc: 'Get current array element count', snippet: 'size(${1:id})' },
    { name: 'clear', kind: 'function', doc: 'Remove all elements from array', snippet: 'clear(${1:id})' },
    { name: 'min', kind: 'function', doc: 'Return minimum value in array', snippet: 'min(${1:id})' },
    { name: 'max', kind: 'function', doc: 'Return maximum value in array', snippet: 'max(${1:id})' },
    { name: 'avg', kind: 'function', doc: 'Return average of array elements', snippet: 'avg(${1:id})' },
  ],
  matrix: [
    { name: 'new_float', kind: 'function', doc: 'Create float matrix (rows, cols)', snippet: 'new_float(${1:rows}, ${2:cols}, ${3:initial_value})' },
    { name: 'get', kind: 'function', doc: 'Get matrix cell value', snippet: 'get(${1:id}, ${2:row}, ${3:col})' },
    { name: 'set', kind: 'function', doc: 'Set matrix cell value', snippet: 'set(${1:id}, ${2:row}, ${3:col}, ${4:val})' },
    { name: 'rows', kind: 'function', doc: 'Number of rows in matrix', snippet: 'rows(${1:id})' },
    { name: 'columns', kind: 'function', doc: 'Number of columns in matrix', snippet: 'columns(${1:id})' },
  ],
  map: [
    { name: 'new', kind: 'function', doc: 'Create a new key-value map', snippet: 'new<string, float>()' },
    { name: 'put', kind: 'function', doc: 'Store key-value pair in map', snippet: 'put(${1:map_id}, ${2:key}, ${3:val})' },
    { name: 'get', kind: 'function', doc: 'Retrieve value for key from map', snippet: 'get(${1:map_id}, ${2:key})' },
    { name: 'remove', kind: 'function', doc: 'Delete key from map', snippet: 'remove(${1:map_id}, ${2:key})' },
    { name: 'size', kind: 'function', doc: 'Number of entries in map', snippet: 'size(${1:map_id})' },
  ],
  line: [
    { name: 'new', kind: 'function', doc: 'Create line between (x1, y1) and (x2, y2)', snippet: 'new(${1:bar_index - 10}, ${2:low[10]}, ${3:bar_index}, ${4:high}, color=${5:color.blue}, width=${6:2})' },
    { name: 'set_xy1', kind: 'function', doc: 'Set first point coordinates', snippet: 'set_xy1(${1:id}, ${2:x}, ${3:y})' },
    { name: 'set_xy2', kind: 'function', doc: 'Set second point coordinates', snippet: 'set_xy2(${1:id}, ${2:x}, ${3:y})' },
    { name: 'set_color', kind: 'function', doc: 'Change line color', snippet: 'set_color(${1:id}, ${2:color.blue})' },
    { name: 'set_width', kind: 'function', doc: 'Change line width', snippet: 'set_width(${1:id}, ${2:2})' },
    { name: 'delete', kind: 'function', doc: 'Delete line object from chart', snippet: 'delete(${1:id})' },
  ],
  label: [
    { name: 'new', kind: 'function', doc: 'Create text label on chart', snippet: 'new(${1:bar_index}, ${2:high}, "${3:Text}", color=${4:color.blue}, textcolor=${5:color.white})' },
    { name: 'set_text', kind: 'function', doc: 'Update label text', snippet: 'set_text(${1:id}, "${2:New Text}")' },
    { name: 'set_color', kind: 'function', doc: 'Update label background color', snippet: 'set_color(${1:id}, ${2:color.green})' },
    { name: 'delete', kind: 'function', doc: 'Delete label from chart', snippet: 'delete(${1:id})' },
  ],
  box: [
    { name: 'new', kind: 'function', doc: 'Draw rectangle box between points', snippet: 'new(${1:bar_index - 5}, ${2:high[5]}, ${3:bar_index}, ${4:low[5]}, border_color=${5:color.blue})' },
    { name: 'set_border_color', kind: 'function', doc: 'Set box border color', snippet: 'set_border_color(${1:id}, ${2:color.blue})' },
    { name: 'set_bgcolor', kind: 'function', doc: 'Set box background color', snippet: 'set_bgcolor(${1:id}, ${2:color.new(color.blue, 80)})' },
    { name: 'delete', kind: 'function', doc: 'Delete box from chart', snippet: 'delete(${1:id})' },
  ],
  table: [
    { name: 'new', kind: 'function', doc: 'Create HUD table', snippet: 'new(position.${1:top_right}, columns=${2:2}, rows=${3:2})' },
    { name: 'cell', kind: 'function', doc: 'Configure table cell content and style', snippet: 'cell(${1:table_id}, ${2:col}, ${3:row}, "${4:Text}", text_color=${5:color.white})' },
    { name: 'set_bgcolor', kind: 'function', doc: 'Set table background color', snippet: 'set_bgcolor(${1:table_id}, ${2:color.black})' },
    { name: 'clear', kind: 'function', doc: 'Clear table contents', snippet: 'clear(${1:table_id})' },
    { name: 'delete', kind: 'function', doc: 'Delete table from chart', snippet: 'delete(${1:table_id})' },
  ],
};

export function registerPineLanguage(monaco: typeof Monaco) {
  const languageId = 'pinescript';

  // Prevent duplicate registration
  const languages = monaco.languages.getLanguages();
  if (languages.some((lang) => lang.id === languageId)) {
    return;
  }

  monaco.languages.register({ id: languageId });

  // 1. Language Configuration
  monaco.languages.setLanguageConfiguration(languageId, {
    comments: {
      lineComment: '//',
    },
    brackets: [
      ['{', '}'],
      ['[', ']'],
      ['(', ')'],
    ],
    autoClosingPairs: [
      { open: '{', close: '}' },
      { open: '[', close: ']' },
      { open: '(', close: ')' },
      { open: '"', close: '"' },
      { open: "'", close: "'" },
    ],
    surroundingPairs: [
      { open: '{', close: '}' },
      { open: '[', close: ']' },
      { open: '(', close: ')' },
      { open: '"', close: '"' },
      { open: "'", close: "'" },
    ],
    indentationRules: {
      increaseIndentPattern: /^.*(=>|\b(if|else|for|while)\b.*:?)\s*$/,
      decreaseIndentPattern: /^\s*(else|else\s+if)\b.*$/,
    },
  });

  // 2. Monarch Tokenizer
  monaco.languages.setMonarchTokensProvider(languageId, {
    defaultToken: '',
    tokenPostfix: '.pine',

    keywords: [
      'indicator',
      'strategy',
      'library',
      'var',
      'varip',
      'if',
      'else',
      'for',
      'to',
      'by',
      'while',
      'switch',
      'break',
      'continue',
      'return',
      'export',
      'import',
      'type',
      'method',
      'true',
      'false',
      'na',
    ],

    typeKeywords: [
      'int',
      'float',
      'bool',
      'string',
      'color',
      'line',
      'label',
      'box',
      'table',
      'series',
      'simple',
      'input',
    ],

    builtins: [
      'open',
      'high',
      'low',
      'close',
      'volume',
      'time',
      'bar_index',
      'last_bar_index',
      'hl2',
      'hlc3',
      'ohlc4',
      'hlcc4',
      'plot',
      'plotshape',
      'plotchar',
      'plotarrow',
      'plotbar',
      'plotcandle',
      'bgcolor',
      'barcolor',
      'hline',
      'fill',
      'alert',
      'alertcondition',
    ],

    namespaces: [
      'ta',
      'math',
      'str',
      'color',
      'array',
      'matrix',
      'map',
      'request',
      'syminfo',
      'timeframe',
      'barstate',
      'log',
      'table',
      'line',
      'box',
      'label',
      'input',
      'strategy',
    ],

    operators: [
      ':=',
      '=',
      '+=',
      '-=',
      '*=',
      '/=',
      '%=',
      '==',
      '!=',
      '>=',
      '<=',
      '>',
      '<',
      '+',
      '-',
      '*',
      '/',
      '%',
      '=>',
      '?',
      ':',
      '!',
      '&&',
      '||',
      'and',
      'or',
      'not',
    ],

    symbols: /[=><!~?:&|+\-*\/\^%]+/,

    tokenizer: {
      root: [
        // Compiler Directives
        [/\/\/[@]version=\d+/, 'meta.directive'],

        // Identifiers and keywords
        [
          /[a-zA-Z_]\w*/,
          {
            cases: {
              '@keywords': 'keyword',
              '@typeKeywords': 'type',
              '@builtins': 'variable.predefined',
              '@namespaces': 'namespace',
              '@default': 'identifier',
            },
          },
        ],

        // Whitespace
        { include: '@whitespace' },

        // Numbers
        [/\d*\.\d+([eE][\-+]?\d+)?/, 'number.float'],
        [/0[xX][0-9a-fA-F]+/, 'number.hex'],
        [/\d+/, 'number'],

        // Strings
        [/"([^"\\]|\\.)*$/, 'string.invalid'],
        [/'([^'\\]|\\.)*$/, 'string.invalid'],
        [/"/, 'string', '@string_double'],
        [/'/, 'string', '@string_single'],

        // Delimiters
        [/\./, 'delimiter'],
        [
          /@symbols/,
          {
            cases: {
              '@operators': 'operator',
              '@default': '',
            },
          },
        ],
        [/[{}()\[\]]/, '@brackets'],
        [/[,;]/, 'delimiter'],
      ],

      whitespace: [
        [/[ \t\r\n]+/, 'white'],
        [/\/\/.*$/, 'comment'],
      ],

      string_double: [
        [/[^\\"]+/, 'string'],
        [/\\./, 'string.escape'],
        [/"/, 'string', '@pop'],
      ],

      string_single: [
        [/[^\\']+/, 'string'],
        [/\\./, 'string.escape'],
        [/'/, 'string', '@pop'],
      ],
    },
  });

  // 3. Autocompletion Provider with Dot-Completion Trigger ('.')
  monaco.languages.registerCompletionItemProvider(languageId, {
    triggerCharacters: ['.'],
    provideCompletionItems: (model, position) => {
      const lineContent = model.getLineContent(position.lineNumber);
      const textUntilPosition = lineContent.substring(0, position.column - 1);

      // Check if preceded by a known namespace like "ta." or "strategy."
      const namespaceMatch = textUntilPosition.match(/\b([a-zA-Z_]\w*)\.$/);

      if (namespaceMatch) {
        const nsName = namespaceMatch[1];
        const members = NAMESPACE_MEMBERS[nsName];

        if (members && members.length > 0) {
          const suggestions: Monaco.languages.CompletionItem[] = members.map((m) => ({
            label: m.name,
            kind:
              m.kind === 'function'
                ? monaco.languages.CompletionItemKind.Function
                : monaco.languages.CompletionItemKind.Property,
            insertText: m.snippet || m.name,
            insertTextRules: m.snippet
              ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet
              : undefined,
            documentation: {
              value: `**${nsName}.${m.name}**\n\n${m.doc}`,
            },
            range: {
              startLineNumber: position.lineNumber,
              endLineNumber: position.lineNumber,
              startColumn: position.column,
              endColumn: position.column,
            },
          }));
          return { suggestions };
        }
      }

      // Normal word completion
      const word = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };

      const suggestions: Monaco.languages.CompletionItem[] = [
        // Standard Snippets
        {
          label: 'indicator',
          kind: monaco.languages.CompletionItemKind.Snippet,
          insertText: '//@version=5\nindicator("${1:Title}", overlay=${2:true})\n$0',
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          documentation: 'Declare a new indicator script header',
          range,
        },
        {
          label: 'strategy',
          kind: monaco.languages.CompletionItemKind.Snippet,
          insertText: '//@version=5\nstrategy("${1:Title}", overlay=${2:true}, initial_capital=${3:100000})\n$0',
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          documentation: 'Declare a new strategy script header',
          range,
        },
        {
          label: 'plot',
          kind: monaco.languages.CompletionItemKind.Function,
          insertText: 'plot(${1:series}, "${2:Title}", color=${3:color.blue}, linewidth=${4:2})',
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          documentation: 'Plot a line or shape on the chart',
          range,
        },
        {
          label: 'input.int',
          kind: monaco.languages.CompletionItemKind.Function,
          insertText: 'input.int(${1:14}, "${2:Length}", minval=${3:1})',
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          documentation: 'Integer user input parameter',
          range,
        },
        {
          label: 'input.float',
          kind: monaco.languages.CompletionItemKind.Function,
          insertText: 'input.float(${1:2.0}, "${2:Multiplier}", step=${3:0.1})',
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          documentation: 'Float user input parameter',
          range,
        },
        {
          label: 'input.bool',
          kind: monaco.languages.CompletionItemKind.Function,
          insertText: 'input.bool(${1:true}, "${2:Show Signals}")',
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          documentation: 'Boolean checkbox parameter',
          range,
        },
        {
          label: 'ta.ema',
          kind: monaco.languages.CompletionItemKind.Function,
          insertText: 'ta.ema(${1:close}, ${2:20})',
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          documentation: 'Exponential Moving Average',
          range,
        },
        {
          label: 'ta.sma',
          kind: monaco.languages.CompletionItemKind.Function,
          insertText: 'ta.sma(${1:close}, ${2:14})',
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          documentation: 'Simple Moving Average',
          range,
        },
        {
          label: 'ta.rsi',
          kind: monaco.languages.CompletionItemKind.Function,
          insertText: 'ta.rsi(${1:close}, ${2:14})',
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          documentation: 'Relative Strength Index',
          range,
        },
        {
          label: 'strategy.entry',
          kind: monaco.languages.CompletionItemKind.Function,
          insertText: 'strategy.entry("${1:Buy}", strategy.long, qty=${2:1})',
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          documentation: 'Submit a strategy order entry',
          range,
        },
        {
          label: 'log.info',
          kind: monaco.languages.CompletionItemKind.Function,
          insertText: 'log.info(${1:"Message: " + str.tostring(close)})',
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          documentation: 'Output runtime log to Pine Console',
          range,
        },
      ];

      return { suggestions };
    },
  });

  // 4. Signature Help Provider ('(', ',')
  monaco.languages.registerSignatureHelpProvider(languageId, {
    signatureHelpTriggerCharacters: ['(', ','],
    signatureHelpRetriggerCharacters: [','],
    provideSignatureHelp: (model, position) => {
      const lineContent = model.getLineContent(position.lineNumber);
      const textBefore = lineContent.substring(0, position.column - 1);

      // Parse the function call before '(' or current parameter index
      let openParenCount = 0;
      let argIndex = 0;
      let fnCallEnd = -1;

      for (let i = textBefore.length - 1; i >= 0; i--) {
        const char = textBefore[i];
        if (char === ')') {
          openParenCount++;
        } else if (char === '(') {
          if (openParenCount === 0) {
            fnCallEnd = i;
            break;
          }
          openParenCount--;
        } else if (char === ',' && openParenCount === 0) {
          argIndex++;
        }
      }

      if (fnCallEnd < 0) return null;

      // Extract function name preceding '('
      const fnNameMatch = textBefore.substring(0, fnCallEnd).match(/([a-zA-Z_]\w*(?:\.[a-zA-Z_]\w*)?)$/);
      if (!fnNameMatch) return null;

      const fnName = fnNameMatch[1];
      const sigMeta = PINE_SIGNATURES[fnName];
      if (!sigMeta) return null;

      const signature: Monaco.languages.SignatureInformation = {
        label: sigMeta.label,
        documentation: { value: sigMeta.documentation },
        parameters: sigMeta.parameters.map((p) => ({
          label: p.label,
          documentation: p.documentation ? { value: p.documentation } : undefined,
        })),
      };

      return {
        value: {
          signatures: [signature],
          activeSignature: 0,
          activeParameter: Math.min(argIndex, sigMeta.parameters.length - 1),
        },
        dispose: () => {},
      };
    },
  });

  // 5. Folding Range Provider (Indentation-based block folding)
  monaco.languages.registerFoldingRangeProvider(languageId, {
    provideFoldingRanges: (model) => {
      const ranges: Monaco.languages.FoldingRange[] = [];
      const lineCount = model.getLineCount();

      for (let i = 1; i <= lineCount; i++) {
        const line = model.getLineContent(i);
        const trimmed = line.trim();

        // Check if line opens a block: if, else, for, while, switch, or user func (=>)
        if (
          trimmed.endsWith('=>') ||
          /^(if|else\s+if|else|for|while|switch)\b/.test(trimmed)
        ) {
          // Find base indentation of current line
          const baseIndent = line.search(/\S/);
          let endLine = i;

          for (let j = i + 1; j <= lineCount; j++) {
            const nextLine = model.getLineContent(j);
            const nextTrimmed = nextLine.trim();
            if (!nextTrimmed) continue;

            const nextIndent = nextLine.search(/\S/);
            if (nextIndent > baseIndent) {
              endLine = j;
            } else {
              break;
            }
          }

          if (endLine > i) {
            ranges.push({
              start: i,
              end: endLine,
              kind: monaco.languages.FoldingRangeKind.Region,
            });
          }
        }
      }

      return ranges;
    },
  });

  // 6. Definition Provider (F12 Jump to Declaration)
  monaco.languages.registerDefinitionProvider(languageId, {
    provideDefinition: (model, position) => {
      const word = model.getWordAtPosition(position);
      if (!word) return null;

      const targetWord = word.word;
      const lineCount = model.getLineCount();

      // Patterns for variable assignments or function definitions
      // e.g.: "fastEMA = ...", "fastEMA := ...", "var fastEMA = ...", "myFunc(x) =>"
      const defRegexes = [
        new RegExp(`^\\s*(?:var\\s+|varip\\s+)?${targetWord}\\s*(?::=|=)`, 'm'),
        new RegExp(`^\\s*${targetWord}\\s*\\([^)]*\\)\\s*=>`, 'm'),
      ];

      for (let i = 1; i <= lineCount; i++) {
        const line = model.getLineContent(i);
        for (const regex of defRegexes) {
          if (regex.test(line)) {
            const col = line.indexOf(targetWord) + 1;
            return {
              uri: model.uri,
              range: {
                startLineNumber: i,
                startColumn: col,
                endLineNumber: i,
                endColumn: col + targetWord.length,
              },
            };
          }
        }
      }

      return null;
    },
  });

  // 7. Hover Provider
  monaco.languages.registerHoverProvider(languageId, {
    provideHover: (model, position) => {
      const word = model.getWordAtPosition(position);
      if (!word) return null;

      const lineContent = model.getLineContent(position.lineNumber);
      const textBefore = lineContent.substring(0, word.endColumn - 1);
      const matchWithNs = textBefore.match(/\b([a-zA-Z_]\w*\.[a-zA-Z_]\w*)$/);
      const lookupKey = matchWithNs ? matchWithNs[1] : word.word;

      const sigMeta = PINE_SIGNATURES[lookupKey];
      if (sigMeta) {
        return {
          contents: [
            { value: `\`\`\`pinescript\n${sigMeta.label}\n\`\`\`` },
            { value: sigMeta.documentation },
          ],
        };
      }

      const HOVER_DOCS: Record<string, string> = {
        indicator: '**indicator()**\n\nDeclares an indicator script header. Required in indicator files.',
        strategy: '**strategy()**\n\nDeclares a strategy script with broker backtesting engine.',
        ta: '**ta namespace**\n\nBuilt-in technical analysis library (SMA, EMA, RSI, MACD, etc.).',
        close: '**close**\n\nCurrent bar closing price series.',
        open: '**open**\n\nCurrent bar opening price series.',
        high: '**high**\n\nCurrent bar high price series.',
        low: '**low**\n\nCurrent bar low price series.',
        volume: '**volume**\n\nCurrent bar volume series.',
        time: '**time**\n\nCurrent bar opening UNIX timestamp in milliseconds.',
        bar_index: '**bar_index**\n\nCurrent bar sequence index (0-based).',
      };

      const doc = HOVER_DOCS[word.word];
      if (doc) {
        return {
          contents: [{ value: doc }],
        };
      }
      return null;
    },
  });
}
