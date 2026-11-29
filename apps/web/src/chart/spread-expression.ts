import type { Bar } from '@tradingopen/shared';
import { barTimeToSeconds } from './bar-time';

export type SpreadErrorCode =
  | 'EMPTY_EXPRESSION'
  | 'UNEXPECTED_CHARACTER'
  | 'UNEXPECTED_TOKEN'
  | 'UNBALANCED_PARENTHESES'
  | 'EMPTY_OPERAND'
  | 'INVALID_NUMBER'
  | 'INVALID_SYMBOL'
  | 'UNSUPPORTED_OPERATOR';

export class SpreadExpressionError extends Error {
  readonly code: SpreadErrorCode;
  readonly position: number;

  constructor(code: SpreadErrorCode, message: string, position: number) {
    super(message);
    this.name = 'SpreadExpressionError';
    this.code = code;
    this.position = position;
  }
}

export type SpreadOperator = '+' | '-' | '*' | '/';

export type SpreadToken =
  | { type: 'number'; value: number; raw: string; pos: number }
  | { type: 'symbol'; exchange: string | null; symbol: string; key: string; raw: string; pos: number }
  | { type: 'operator'; value: SpreadOperator; pos: number }
  | { type: 'lparen'; pos: number }
  | { type: 'rparen'; pos: number };

export interface SpreadSymbolRef {
  exchange: string | null;
  symbol: string;
  key: string;
}

export type SpreadAstNode =
  | { type: 'number'; value: number }
  | { type: 'symbol'; exchange: string | null; symbol: string; key: string }
  | { type: 'unary'; operator: '-'; operand: SpreadAstNode }
  | { type: 'binary'; operator: SpreadOperator; left: SpreadAstNode; right: SpreadAstNode };

export interface ParsedSpreadExpression {
  raw: string;
  ast: SpreadAstNode;
  symbols: SpreadSymbolRef[];
}

export interface SpreadClosePoint {
  /** UTC Unix timestamp in seconds. */
  time: number;
  value: number;
}

export interface SpreadEvaluationOptions {
  /**
   * 'ohlc' evaluates open/high/low/close and normalizes high/low bounds (default).
   * 'close' evaluates close only and mirrors close into open/high/low on output bars.
   */
  mode?: 'ohlc' | 'close';
}

export interface SpreadEvaluationResult {
  /** Synthetic bars with UTC millisecond `time` matching `@tradingopen/shared` `Bar`. */
  bars: Bar[];
  /** Close-only points with UTC second `time` matching `ComparisonPoint`. */
  points: SpreadClosePoint[];
  symbols: SpreadSymbolRef[];
  /** Timestamps present in at least one leg but missing in another leg. */
  skippedMissingCount: number;
  /** Timestamps where evaluation produced NaN or non-finite values (e.g. divide-by-zero). */
  skippedInvalidCount: number;
}

const UNSUPPORTED_OPERATOR_CHARS = new Set(['^', '%', '&', '|', '=', '!', '<', '>', ',', ';', '?', '~']);

function isWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function isSymbolStartChar(ch: string): boolean {
  return (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || ch === '_';
}

function isSymbolBodyChar(ch: string): boolean {
  return isSymbolStartChar(ch) || isDigit(ch) || ch === '.' || ch === ':';
}

export function normalizeSpreadSymbolKey(raw: string): string {
  return raw.trim().toUpperCase();
}

function parseSymbolToken(raw: string, pos: number): SpreadToken {
  const parts = raw.split(':');
  if (parts.length > 2) {
    throw new SpreadExpressionError('INVALID_SYMBOL', `Invalid symbol "${raw}" at position ${pos}`, pos);
  }
  if (parts.length === 2) {
    const [exchangeRaw, symbolRaw] = parts;
    if (!exchangeRaw || !symbolRaw) {
      throw new SpreadExpressionError('INVALID_SYMBOL', `Invalid qualified symbol "${raw}" at position ${pos}`, pos);
    }
    const exchange = exchangeRaw.toUpperCase();
    const symbol = symbolRaw.toUpperCase();
    return { type: 'symbol', exchange, symbol, key: `${exchange}:${symbol}`, raw, pos };
  }
  const symbol = raw.toUpperCase();
  return { type: 'symbol', exchange: null, symbol, key: symbol, raw, pos };
}

/**
 * Tokenize a TradingView-compatible spread/ratio expression.
 * Supports `+`, `-`, `*`, `/`, parentheses, numeric constants, and qualified/unqualified symbols.
 */
export function tokenizeSpreadExpression(input: string): SpreadToken[] {
  const tokens: SpreadToken[] = [];
  const len = input.length;
  let i = 0;

  while (i < len) {
    const ch = input[i];
    if (isWhitespace(ch)) {
      i++;
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push({ type: 'operator', value: ch, pos: i });
      i++;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'lparen', pos: i });
      i++;
      continue;
    }

    if (ch === ')') {
      tokens.push({ type: 'rparen', pos: i });
      i++;
      continue;
    }

    if (UNSUPPORTED_OPERATOR_CHARS.has(ch)) {
      throw new SpreadExpressionError(
        'UNSUPPORTED_OPERATOR',
        `Unsupported operator "${ch}" at position ${i}`,
        i,
      );
    }

    if (ch === ':') {
      throw new SpreadExpressionError('INVALID_SYMBOL', `Unexpected ":" without exchange at position ${i}`, i);
    }

    // Numeric literal or digit-prefixed symbol (e.g. 1000PEPEUSDT, 1INCH)
    if (isDigit(ch) || ch === '.') {
      const start = i;
      let dotCount = 0;
      let hasLetterOrColon = false;
      while (i < len && (isDigit(input[i]) || input[i] === '.' || isSymbolStartChar(input[i]) || input[i] === ':')) {
        if (input[i] === '.') dotCount++;
        if (isSymbolStartChar(input[i]) || input[i] === ':') hasLetterOrColon = true;
        i++;
      }
      const raw = input.slice(start, i);

      if (hasLetterOrColon) {
        if (raw.startsWith('.')) {
          throw new SpreadExpressionError('INVALID_NUMBER', `Invalid numeric literal "${raw}" at position ${start}`, start);
        }
        tokens.push(parseSymbolToken(raw, start));
      } else {
        if (dotCount > 1 || raw === '.') {
          throw new SpreadExpressionError('INVALID_NUMBER', `Invalid numeric literal "${raw}" at position ${start}`, start);
        }
        const value = Number(raw);
        if (!Number.isFinite(value)) {
          throw new SpreadExpressionError('INVALID_NUMBER', `Non-finite numeric literal "${raw}" at position ${start}`, start);
        }
        tokens.push({ type: 'number', value, raw, pos: start });
      }
      continue;
    }

    if (isSymbolStartChar(ch)) {
      const start = i;
      while (i < len && isSymbolBodyChar(input[i])) {
        i++;
      }
      const raw = input.slice(start, i);
      tokens.push(parseSymbolToken(raw, start));
      continue;
    }

    throw new SpreadExpressionError('UNEXPECTED_CHARACTER', `Unexpected character "${ch}" at position ${i}`, i);
  }

  return tokens;
}

/** Extract unique symbols referenced by an AST in order of first appearance. */
export function extractSpreadSymbols(ast: SpreadAstNode): SpreadSymbolRef[] {
  const seen = new Set<string>();
  const result: SpreadSymbolRef[] = [];

  function visit(node: SpreadAstNode): void {
    switch (node.type) {
      case 'number':
        return;
      case 'symbol':
        if (!seen.has(node.key)) {
          seen.add(node.key);
          result.push({ exchange: node.exchange, symbol: node.symbol, key: node.key });
        }
        return;
      case 'unary':
        visit(node.operand);
        return;
      case 'binary':
        visit(node.left);
        visit(node.right);
        return;
    }
  }

  visit(ast);
  return result;
}

/**
 * Recursive-descent parser for TradingView spread/ratio expressions.
 * Precedence: parentheses > unary `-` > `*` / `/` > `+` / `-` (left-associative).
 */
export function parseSpreadExpression(input: string): ParsedSpreadExpression {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new SpreadExpressionError('EMPTY_EXPRESSION', 'Spread expression cannot be empty', 0);
  }

  const tokens = tokenizeSpreadExpression(trimmed);
  if (tokens.length === 0) {
    throw new SpreadExpressionError('EMPTY_EXPRESSION', 'Spread expression cannot be empty', 0);
  }

  let cursor = 0;

  const peek = (): SpreadToken | undefined => tokens[cursor];
  const consume = (): SpreadToken => tokens[cursor++];

  function parseAdditive(): SpreadAstNode {
    let left = parseMultiplicative();
    while (true) {
      const tok = peek();
      if (tok && tok.type === 'operator' && (tok.value === '+' || tok.value === '-')) {
        consume();
        const right = parseMultiplicative();
        left = { type: 'binary', operator: tok.value, left, right };
      } else {
        break;
      }
    }
    return left;
  }

  function parseMultiplicative(): SpreadAstNode {
    let left = parseUnary();
    while (true) {
      const tok = peek();
      if (tok && tok.type === 'operator' && (tok.value === '*' || tok.value === '/')) {
        consume();
        const right = parseUnary();
        left = { type: 'binary', operator: tok.value, left, right };
      } else {
        break;
      }
    }
    return left;
  }

  function parseUnary(): SpreadAstNode {
    const tok = peek();
    if (tok && tok.type === 'operator' && tok.value === '-') {
      consume();
      const operand = parseUnary();
      return { type: 'unary', operator: '-', operand };
    }
    return parsePrimary();
  }

  function parsePrimary(): SpreadAstNode {
    const tok = peek();
    if (!tok) {
      const pos = tokens.length > 0 ? tokens[tokens.length - 1].pos + 1 : 0;
      throw new SpreadExpressionError('EMPTY_OPERAND', `Expected operand at position ${pos}`, pos);
    }

    if (tok.type === 'number') {
      consume();
      return { type: 'number', value: tok.value };
    }

    if (tok.type === 'symbol') {
      consume();
      return { type: 'symbol', exchange: tok.exchange, symbol: tok.symbol, key: tok.key };
    }

    if (tok.type === 'lparen') {
      const openPos = tok.pos;
      consume();
      const next = peek();
      if (next && next.type === 'rparen') {
        throw new SpreadExpressionError('EMPTY_OPERAND', `Empty parentheses at position ${openPos}`, openPos);
      }
      const expr = parseAdditive();
      const closing = peek();
      if (!closing || closing.type !== 'rparen') {
        throw new SpreadExpressionError(
          'UNBALANCED_PARENTHESES',
          `Unclosed "(" starting at position ${openPos}`,
          openPos,
        );
      }
      consume();
      return expr;
    }

    if (tok.type === 'rparen') {
      throw new SpreadExpressionError(
        'UNBALANCED_PARENTHESES',
        `Unexpected ")" at position ${tok.pos}`,
        tok.pos,
      );
    }

    throw new SpreadExpressionError(
      'EMPTY_OPERAND',
      `Unexpected operator "${tok.value}" at position ${tok.pos}`,
      tok.pos,
    );
  }

  const ast = parseAdditive();

  const trailing = peek();
  if (trailing) {
    if (trailing.type === 'rparen') {
      throw new SpreadExpressionError(
        'UNBALANCED_PARENTHESES',
        `Unexpected ")" at position ${trailing.pos}`,
        trailing.pos,
      );
    }
    throw new SpreadExpressionError(
      'UNEXPECTED_TOKEN',
      `Unexpected token at position ${trailing.pos}`,
      trailing.pos,
    );
  }

  return {
    raw: trimmed,
    ast,
    symbols: extractSpreadSymbols(ast),
  };
}

/** Returns true if the input is a valid spread/ratio expression containing at least one operator. */
export function isSpreadExpression(input: string): boolean {
  try {
    const parsed = parseSpreadExpression(input);
    return parsed.ast.type === 'binary' || parsed.ast.type === 'unary';
  } catch {
    return false;
  }
}

function isReadonlyMap<K, V>(value: ReadonlyMap<K, V> | Record<string, V>): value is ReadonlyMap<K, V> {
  return value instanceof Map;
}

/**
 * Evaluate a parsed spread AST for a single point in time.
 * Missing symbols, non-finite inputs, or divide-by-zero (`|denom| === 0`) return `NaN`.
 */
export function evaluateSpreadAst(
  node: SpreadAstNode,
  values: ReadonlyMap<string, number> | Record<string, number>,
): number {
  switch (node.type) {
    case 'number':
      return Number.isFinite(node.value) ? node.value : Number.NaN;
    case 'symbol': {
      const val = isReadonlyMap(values) ? values.get(node.key) : values[node.key];
      return typeof val === 'number' && Number.isFinite(val) ? val : Number.NaN;
    }
    case 'unary': {
      const operand = evaluateSpreadAst(node.operand, values);
      return Number.isFinite(operand) ? -operand : Number.NaN;
    }
    case 'binary': {
      const left = evaluateSpreadAst(node.left, values);
      const right = evaluateSpreadAst(node.right, values);
      if (!Number.isFinite(left) || !Number.isFinite(right)) return Number.NaN;
      let result: number;
      switch (node.operator) {
        case '+':
          result = left + right;
          break;
        case '-':
          result = left - right;
          break;
        case '*':
          result = left * right;
          break;
        case '/':
          if (Math.abs(right) === 0) return Number.NaN;
          result = left / right;
          break;
      }
      return Number.isFinite(result) ? result : Number.NaN;
    }
  }
}

function normalizeBarMap(
  barsBySymbol: ReadonlyMap<string, readonly Bar[]> | Record<string, readonly Bar[]>,
): Map<string, Map<number, Bar>> {
  const normalized = new Map<string, Map<number, Bar>>();
  const entries = barsBySymbol instanceof Map ? [...barsBySymbol.entries()] : Object.entries(barsBySymbol);

  for (const [rawKey, bars] of entries) {
    const key = normalizeSpreadSymbolKey(rawKey);
    const bySecond = new Map<number, Bar>();
    for (const bar of bars) {
      if (!Number.isFinite(bar.time)) continue;
      const sec = Math.trunc(barTimeToSeconds(bar.time));
      bySecond.set(sec, bar);
    }
    normalized.set(key, bySecond);
  }
  return normalized;
}

/**
 * Evaluate a spread/ratio expression across bar series aligned strictly on UTC second timestamps.
 * - Missing bar on ANY leg skips that timestamp (never substitutes 0).
 * - Divide-by-zero (`|denom| === 0`) or non-finite results are skipped cleanly.
 * - OHLC mode normalizes `high = max(o, h, l, c)` and `low = min(o, h, l, c)` so inversions
 *   (`1/X`, `-X`) and negative spreads always produce valid OHLC bars.
 */
export function evaluateSpreadBars(
  expression: string | ParsedSpreadExpression,
  barsBySymbol: ReadonlyMap<string, readonly Bar[]> | Record<string, readonly Bar[]>,
  options: SpreadEvaluationOptions = {},
): SpreadEvaluationResult {
  const parsed = typeof expression === 'string' ? parseSpreadExpression(expression) : expression;
  const mode = options.mode ?? 'ohlc';
  const normalized = normalizeBarMap(barsBySymbol);

  if (parsed.symbols.length === 0) {
    return {
      bars: [],
      points: [],
      symbols: [],
      skippedMissingCount: 0,
      skippedInvalidCount: 0,
    };
  }

  const legMaps: Array<{ key: string; map: Map<number, Bar> }> = parsed.symbols.map(ref => ({
    key: ref.key,
    map: normalized.get(ref.key) ?? new Map<number, Bar>(),
  }));

  // Collect union of all timestamps to count missing-leg skips accurately.
  const allTimestamps = new Set<number>();
  for (const leg of legMaps) {
    for (const sec of leg.map.keys()) {
      allTimestamps.add(sec);
    }
  }

  const sortedTimestamps = [...allTimestamps].sort((a, b) => a - b);
  const bars: Bar[] = [];
  const points: SpreadClosePoint[] = [];
  let skippedMissingCount = 0;
  let skippedInvalidCount = 0;

  const openValues = new Map<string, number>();
  const highValues = new Map<string, number>();
  const lowValues = new Map<string, number>();
  const closeValues = new Map<string, number>();

  for (const sec of sortedTimestamps) {
    let missing = false;
    for (const leg of legMaps) {
      if (!leg.map.has(sec)) {
        missing = true;
        break;
      }
    }
    if (missing) {
      skippedMissingCount++;
      continue;
    }

    closeValues.clear();
    if (mode === 'ohlc') {
      openValues.clear();
      highValues.clear();
      lowValues.clear();
    }

    for (const leg of legMaps) {
      const bar = leg.map.get(sec)!;
      closeValues.set(leg.key, bar.close);
      if (mode === 'ohlc') {
        openValues.set(leg.key, bar.open);
        highValues.set(leg.key, bar.high);
        lowValues.set(leg.key, bar.low);
      }
    }

    const close = evaluateSpreadAst(parsed.ast, closeValues);
    if (!Number.isFinite(close)) {
      skippedInvalidCount++;
      continue;
    }

    if (mode === 'close') {
      points.push({ time: sec, value: close });
      bars.push({
        time: sec * 1000,
        open: close,
        high: close,
        low: close,
        close,
        volume: 0,
      });
      continue;
    }

    const open = evaluateSpreadAst(parsed.ast, openValues);
    const rawHigh = evaluateSpreadAst(parsed.ast, highValues);
    const rawLow = evaluateSpreadAst(parsed.ast, lowValues);
    if (!Number.isFinite(open) || !Number.isFinite(rawHigh) || !Number.isFinite(rawLow)) {
      skippedInvalidCount++;
      continue;
    }

    const high = Math.max(open, rawHigh, rawLow, close);
    const low = Math.min(open, rawHigh, rawLow, close);

    points.push({ time: sec, value: close });
    bars.push({
      time: sec * 1000,
      open,
      high,
      low,
      close,
      volume: 0,
    });
  }

  return {
    bars,
    points,
    symbols: parsed.symbols,
    skippedMissingCount,
    skippedInvalidCount,
  };
}

/** Convenience helper returning only the aligned close points (UTC seconds). */
export function evaluateSpreadCloseSeries(
  expression: string | ParsedSpreadExpression,
  barsBySymbol: ReadonlyMap<string, readonly Bar[]> | Record<string, readonly Bar[]>,
): SpreadClosePoint[] {
  return evaluateSpreadBars(expression, barsBySymbol, { mode: 'close' }).points;
}
