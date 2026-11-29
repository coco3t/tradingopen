/**
 * Pine Script AST, Engine, and Compilation Contracts
 */

export interface PineDiagnostic {
  severity: 'error' | 'warning' | 'info' | 'hint';
  message: string;
  line: number; // 1-based line number
  column: number; // 1-based column number
  endLine?: number;
  endColumn?: number;
  code?: string | number;
  source?: string;
}

export type PineInputType =
  | 'bool'
  | 'integer'
  | 'float'
  | 'string'
  | 'color'
  | 'source'
  | 'resolution'
  | 'session'
  | 'text_area';

export interface PineInputDef {
  id: string;
  name: string;
  title?: string;
  type: PineInputType;
  default: unknown;
  value?: unknown;
  minval?: number;
  maxval?: number;
  step?: number;
  options?: (string | number)[];
  group?: string;
  inline?: string;
  tooltip?: string;
  confirm?: boolean;
  display?: number;
}

export type PinePlotType =
  | 'line'
  | 'histogram'
  | 'cross'
  | 'circles'
  | 'columns'
  | 'area'
  | 'linebr'
  | 'areabr'
  | 'shape'
  | 'char'
  | 'barcolor'
  | 'bgcolor'
  | 'candles'
  | 'bars'
  | 'arrow_up'
  | 'arrow_down';

export interface PinePlotDef {
  id: string;
  title: string;
  type: PinePlotType;
  color?: string;
  linewidth?: number;
  style?: number;
  trackprice?: boolean;
  transp?: number;
  histbase?: number;
  offset?: number;
  join?: boolean;
  editable?: boolean;
  showLast?: number;
  display?: number;
  isHline?: boolean;
  hlinePrice?: number;
  // Specific attributes for shape/char/arrow
  shape?: string;
  char?: string;
  location?: 'abovebar' | 'belowbar' | 'top' | 'bottom' | 'absolute';
  text?: string;
  textColor?: string;
  size?: 'tiny' | 'small' | 'normal' | 'large' | 'huge' | 'auto';
}

export interface PineOhlcPoint {
  open: number;
  high: number;
  low: number;
  close: number;
  color?: string;
  wickColor?: string;
  borderColor?: string;
}

export interface PineTableCell {
  column: number;
  row: number;
  text?: string;
  width?: number;
  height?: number;
  textColor?: string;
  textSize?: 'tiny' | 'small' | 'normal' | 'large' | 'huge';
  textAlign?: 'left' | 'center' | 'right';
  bgcolor?: string;
  tooltip?: string;
}

export interface PineTableModel {
  id: string;
  position:
    | 'top_left'
    | 'top_center'
    | 'top_right'
    | 'middle_left'
    | 'middle_center'
    | 'middle_right'
    | 'bottom_left'
    | 'bottom_center'
    | 'bottom_right';
  columns: number;
  rows: number;
  bgcolor?: string;
  frameColor?: string;
  frameWidth?: number;
  borderWidth?: number;
  borderColor?: string;
  cells: PineTableCell[];
}

export interface PineDrawingCommand {
  id: string;
  type: 'line' | 'label' | 'box' | 'table' | 'fill' | 'shape' | 'char' | 'arrow';
  barIndex?: number;
  time?: number;
  price?: number;
  x1?: number; // barIndex or timestamp
  y1?: number;
  x2?: number;
  y2?: number;
  xloc?: 'bar_index' | 'bar_time';
  color?: string;
  bgcolor?: string;
  textColor?: string;
  text?: string;
  size?: string;
  style?: string;
  width?: number;
  extend?: 'none' | 'left' | 'right' | 'both';
  tableData?: PineTableModel;
  raw?: Record<string, unknown>;
}

export interface PineLogEntry {
  timestamp: number;
  barIndex: number;
  message: string;
  level: 'info' | 'warn' | 'error' | 'debug';
  time?: number;
}

export interface PineAlertEvent {
  alertId?: string;
  /** Stable within the same compiled script; absent when the runtime cannot identify the call site. */
  callsiteId?: string;
  /** Invocation ordinal within one bar execution; it does not identify a realtime update. */
  occurrence?: number;
  title?: string;
  message: string;
  freq: 'once_per_bar' | 'once_per_bar_close' | 'all';
  barIndex: number;
  barTime: number;
  timestamp: number;
  symbol: string;
}

export interface StrategyTrade {
  tradeId: string;
  entryId: string;
  entryIndex: number;
  entryBarTime: number;
  entryPrice: number;
  direction: 'long' | 'short';
  size: number;
  exitId?: string;
  exitIndex?: number;
  exitBarTime?: number;
  exitPrice?: number;
  pnl: number;
  pnlPercent: number;
  commission: number;
  slippage: number;
  cumulativeProfit: number;
  barsInTrade: number;
  isOpen: boolean;
}

export interface StrategyEquityPoint {
  time: number;
  barIndex: number;
  equity: number;
  drawdown: number;
  drawdownPercent: number;
}

export interface StrategyMetrics {
  netProfit: number;
  netProfitPercent: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number;
  maxDrawdown: number;
  maxDrawdownPercent: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  evenTrades: number;
  winRate: number; // Fraction from 0 to 1
  avgTrade: number;
  avgTradePercent: number;
  avgWinTrade: number;
  avgLossTrade: number;
  winLossRatio: number;
  sharpeRatio: number;
  sortinoRatio: number;
  calmarRatio: number;
  maxConsecutiveWins: number;
  maxConsecutiveLosses: number;
  equityCurve: StrategyEquityPoint[];
}

export interface StrategyReport {
  trades: StrategyTrade[];
  metrics: StrategyMetrics;
  initialCapital: number;
  currency: string;
  commission: number;
  commissionType?: 'percent' | 'cash_per_contract' | 'cash_per_order';
  slippage: number; // in price ticks
  pyramiding: number;
  defaultQty: number;
  defaultQtyType: 'fixed' | 'percent_of_equity' | 'cash';
}

/**
 * TradingView Charting Library v29 StudyMetaInfo (_metainfoVersion: 53) Contract
 */
export interface StudyMetaInfoPlot {
  id: string;
  type: string;
}

export interface StudyMetaInfoStyle {
  title: string;
  histogramBase?: number;
  joinPoints?: boolean;
  isHidden?: boolean;
}

export interface StudyMetaInfoDefaultStyle {
  linestyle?: number;
  linewidth?: number;
  plottype?: number;
  trackPrice?: boolean;
  transparency?: number;
  color?: string;
  visible?: boolean;
}

export interface StudyMetaInfoInput {
  id: string;
  name: string;
  type: string;
  defval: unknown;
  options?: (string | number)[];
  min?: number;
  max?: number;
  step?: number;
  isHidden?: boolean;
  tooltip?: string;
}

export interface StudyMetaInfoBand {
  id: string;
  name: string;
  defval: number;
}

export interface StudyMetaInfoFilledArea {
  id: string;
  objAId: string;
  objBId: string;
  type: string;
  title: string;
}

export interface StudyMetaInfo {
  _metainfoVersion: number; // 53 for CL v29
  id: string;
  name: string;
  description: string;
  shortDescription: string;
  is_price_study: boolean;
  isCustomIndicator: boolean;
  format: {
    type: 'price' | 'volume' | 'inherit';
    precision?: number;
  };
  plots: StudyMetaInfoPlot[];
  styles?: Record<string, StudyMetaInfoStyle>;
  defaults?: {
    styles?: Record<string, StudyMetaInfoDefaultStyle>;
    inputs?: Record<string, unknown>;
    precision?: number;
    palettes?: Record<string, unknown>;
  };
  inputs: StudyMetaInfoInput[];
  palettes?: Record<string, unknown>;
  bands?: StudyMetaInfoBand[];
  filledAreas?: StudyMetaInfoFilledArea[];
}

/**
 * Pine AST Nodes & Syntax Tree Contracts
 */
export interface PineSourceLocation {
  line: number;
  column: number;
  offset: number;
}

export interface PineSourceRange {
  start: PineSourceLocation;
  end: PineSourceLocation;
}

export interface PineBaseNode {
  type: string;
  loc?: PineSourceRange;
}

export interface PineProgramNode extends PineBaseNode {
  type: 'Program';
  version: number;
  scriptType: 'indicator' | 'strategy' | 'library';
  header?: PineHeaderNode;
  body: PineStatementNode[];
}

export interface PineHeaderNode extends PineBaseNode {
  type: 'Header';
  call: string; // 'indicator' | 'strategy' | 'library' | 'study'
  title: string;
  shortTitle?: string;
  overlay?: boolean;
  format?: string;
  precision?: number;
  scale?: string;
  args: Record<string, unknown>;
}

export type PineStatementNode =
  | PineVariableDeclarationNode
  | PineAssignmentNode
  | PineCompoundAssignmentNode
  | PineFunctionDeclarationNode
  | PineIfStatementNode
  | PineForStatementNode
  | PineWhileStatementNode
  | PineSwitchStatementNode
  | PineExpressionStatementNode
  | PineReturnStatementNode;

export interface PineVariableDeclarationNode extends PineBaseNode {
  type: 'VariableDeclaration';
  modifier?: 'var' | 'varip' | null;
  typeName?: string | null;
  identifier: string | string[]; // string[] for tuple destructuring [a, b] = ...
  init: PineExpressionNode;
}

export interface PineAssignmentNode extends PineBaseNode {
  type: 'Assignment'; // ':=' reassignment
  identifier: string | string[];
  operator: ':=';
  value: PineExpressionNode;
}

export interface PineCompoundAssignmentNode extends PineBaseNode {
  type: 'CompoundAssignment'; // '+=', '-=', '*=', '/=', '%='
  identifier: string;
  operator: '+=' | '-=' | '*=' | '/=' | '%=';
  value: PineExpressionNode;
}

export interface PineFunctionDeclarationNode extends PineBaseNode {
  type: 'FunctionDeclaration';
  name: string;
  params: Array<{
    name: string;
    type?: string;
    defval?: PineExpressionNode;
  }>;
  body: PineStatementNode[] | PineExpressionNode;
  isExported?: boolean;
}

export interface PineIfStatementNode extends PineBaseNode {
  type: 'IfStatement';
  condition: PineExpressionNode;
  consequent: PineStatementNode[] | PineExpressionNode;
  alternate?: PineStatementNode[] | PineExpressionNode;
}

export interface PineForStatementNode extends PineBaseNode {
  type: 'ForStatement';
  counter: string;
  from: PineExpressionNode;
  to: PineExpressionNode;
  step?: PineExpressionNode;
  body: PineStatementNode[];
}

export interface PineWhileStatementNode extends PineBaseNode {
  type: 'WhileStatement';
  condition: PineExpressionNode;
  body: PineStatementNode[];
}

export interface PineSwitchStatementNode extends PineBaseNode {
  type: 'SwitchStatement';
  expression?: PineExpressionNode;
  cases: Array<{
    value?: PineExpressionNode;
    consequent: PineStatementNode[] | PineExpressionNode;
  }>;
  defaultCase?: PineStatementNode[] | PineExpressionNode;
}

export interface PineExpressionStatementNode extends PineBaseNode {
  type: 'ExpressionStatement';
  expression: PineExpressionNode;
}

export interface PineReturnStatementNode extends PineBaseNode {
  type: 'ReturnStatement';
  argument?: PineExpressionNode;
}

export type PineExpressionNode =
  | PineLiteralNode
  | PineIdentifierNode
  | PineBinaryExpressionNode
  | PineUnaryExpressionNode
  | PineConditionalExpressionNode
  | PineCallExpressionNode
  | PineMemberExpressionNode
  | PineIndexExpressionNode // series historical reference expr[n]
  | PineTupleExpressionNode
  | PineColorLiteralNode;

export interface PineLiteralNode extends PineBaseNode {
  type: 'Literal';
  value: string | number | boolean | null;
  raw?: string;
}

export interface PineIdentifierNode extends PineBaseNode {
  type: 'Identifier';
  name: string;
}

export interface PineBinaryExpressionNode extends PineBaseNode {
  type: 'BinaryExpression';
  operator: string;
  left: PineExpressionNode;
  right: PineExpressionNode;
}

export interface PineUnaryExpressionNode extends PineBaseNode {
  type: 'UnaryExpression';
  operator: string;
  argument: PineExpressionNode;
  prefix: boolean;
}

export interface PineConditionalExpressionNode extends PineBaseNode {
  type: 'ConditionalExpression'; // condition ? truthy : falsy
  test: PineExpressionNode;
  consequent: PineExpressionNode;
  alternate: PineExpressionNode;
}

export interface PineCallExpressionNode extends PineBaseNode {
  type: 'CallExpression';
  callee: PineExpressionNode;
  args: Array<{
    name?: string; // named argument support
    value: PineExpressionNode;
  }>;
}

export interface PineMemberExpressionNode extends PineBaseNode {
  type: 'MemberExpression';
  object: PineExpressionNode;
  property: PineIdentifierNode;
  computed: boolean;
}

export interface PineIndexExpressionNode extends PineBaseNode {
  type: 'IndexExpression';
  object: PineExpressionNode;
  index: PineExpressionNode; // e.g. close[1]
}

export interface PineTupleExpressionNode extends PineBaseNode {
  type: 'TupleExpression';
  elements: PineExpressionNode[];
}

export interface PineColorLiteralNode extends PineBaseNode {
  type: 'ColorLiteral';
  hex: string;
  transparency?: number;
}
