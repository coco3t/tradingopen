import { describe, expect, it } from 'vitest';
import type { Bar } from '@tradingopen/shared';
import {
  SpreadExpressionError,
  evaluateSpreadAst,
  evaluateSpreadBars,
  evaluateSpreadCloseSeries,
  extractSpreadSymbols,
  isSpreadExpression,
  parseSpreadExpression,
  tokenizeSpreadExpression,
} from './spread-expression';

function makeBar(sec: number, close: number, open = close, high = close, low = close): Bar {
  return {
    time: sec * 1000,
    open,
    high,
    low,
    close,
    volume: 100,
  };
}

describe('spread-expression tokenizer and parser', () => {
  it('parses operator precedence and associativity accurately', () => {
    const parsed = parseSpreadExpression('BTCUSDT - ETHUSDT * 20');
    const val = evaluateSpreadAst(parsed.ast, { BTCUSDT: 60000, ETHUSDT: 2500 });
    expect(val).toBe(60000 - 2500 * 20);
    expect(parsed.symbols.map(s => s.key)).toEqual(['BTCUSDT', 'ETHUSDT']);
  });

  it('respects parentheses overriding precedence', () => {
    const parsed = parseSpreadExpression('(BTCUSDT + ETHUSDT) / 2');
    const val = evaluateSpreadAst(parsed.ast, { BTCUSDT: 60000, ETHUSDT: 4000 });
    expect(val).toBe(32000);
  });

  it('handles left-associative subtraction and division', () => {
    const sub = parseSpreadExpression('A - B - C');
    expect(evaluateSpreadAst(sub.ast, { A: 10, B: 3, C: 2 })).toBe(5);

    const div = parseSpreadExpression('A / B / C');
    expect(evaluateSpreadAst(div.ast, { A: 100, B: 5, C: 2 })).toBe(10);
  });

  it('supports unary negation and nested negation', () => {
    const neg = parseSpreadExpression('-BTCUSDT');
    expect(evaluateSpreadAst(neg.ast, { BTCUSDT: 42000 })).toBe(-42000);

    const doubleNeg = parseSpreadExpression('--BTCUSDT');
    expect(evaluateSpreadAst(doubleNeg.ast, { BTCUSDT: 42000 })).toBe(42000);

    const mulNeg = parseSpreadExpression('BTCUSDT * -2');
    expect(evaluateSpreadAst(mulNeg.ast, { BTCUSDT: 100 })).toBe(-200);
  });

  it('supports exchange-qualified symbols and deduplicates extracted symbols', () => {
    const parsed = parseSpreadExpression('binance:btcusdt / BINANCE:ETHUSDT + binance:btcusdt');
    expect(parsed.symbols).toEqual([
      { exchange: 'BINANCE', symbol: 'BTCUSDT', key: 'BINANCE:BTCUSDT' },
      { exchange: 'BINANCE', symbol: 'ETHUSDT', key: 'BINANCE:ETHUSDT' },
    ]);
    expect(extractSpreadSymbols(parsed.ast)).toEqual(parsed.symbols);
    expect(
      evaluateSpreadAst(parsed.ast, {
        'BINANCE:BTCUSDT': 60000,
        'BINANCE:ETHUSDT': 3000,
      }),
    ).toBe(60020);
  });

  it('supports numeric constants, reciprocals, and digit-prefixed crypto symbols', () => {
    const reciprocal = parseSpreadExpression('1 / BTCUSDT');
    expect(evaluateSpreadAst(reciprocal.ast, { BTCUSDT: 4 })).toBe(0.25);

    const digitSym = parseSpreadExpression('1000PEPEUSDT / 0.5');
    expect(digitSym.symbols.map(s => s.key)).toEqual(['1000PEPEUSDT']);
    expect(evaluateSpreadAst(digitSym.ast, { '1000PEPEUSDT': 0.01 })).toBeCloseTo(0.02);
  });

  it('detects whether a string is a spread expression', () => {
    expect(isSpreadExpression('BTCUSDT/ETHUSDT')).toBe(true);
    expect(isSpreadExpression('-BTCUSDT')).toBe(true);
    expect(isSpreadExpression('BTCUSDT')).toBe(false);
    expect(isSpreadExpression('BINANCE:BTCUSDT')).toBe(false);
    expect(isSpreadExpression('BTCUSDT +')).toBe(false);
  });

  it('throws explicit SpreadExpressionError on invalid syntax and unsupported operators', () => {
    const cases: Array<[string, SpreadExpressionError['code']]> = [
      ['', 'EMPTY_EXPRESSION'],
      ['   ', 'EMPTY_EXPRESSION'],
      ['BTCUSDT +', 'EMPTY_OPERAND'],
      ['* BTCUSDT', 'EMPTY_OPERAND'],
      ['()', 'EMPTY_OPERAND'],
      ['(BTCUSDT + ETHUSDT', 'UNBALANCED_PARENTHESES'],
      ['BTCUSDT + ETHUSDT)', 'UNBALANCED_PARENTHESES'],
      ['BTCUSDT ^ 2', 'UNSUPPORTED_OPERATOR'],
      ['BTCUSDT % 2', 'UNSUPPORTED_OPERATOR'],
      [':BTCUSDT', 'INVALID_SYMBOL'],
      ['BINANCE:', 'INVALID_SYMBOL'],
      ['A:B:C', 'INVALID_SYMBOL'],
      ['1.2.3 + BTCUSDT', 'INVALID_NUMBER'],
      ['BTCUSDT ETHUSDT', 'UNEXPECTED_TOKEN'],
      ['BTCUSDT @ ETHUSDT', 'UNEXPECTED_CHARACTER'],
    ];

    for (const [expr, expectedCode] of cases) {
      let caught: unknown;
      try {
        parseSpreadExpression(expr);
      } catch (err) {
        caught = err;
      }
      expect(caught, `Expected "${expr}" to fail with ${expectedCode}`).toBeInstanceOf(SpreadExpressionError);
      expect((caught as SpreadExpressionError).code).toBe(expectedCode);
    }

    expect(() => tokenizeSpreadExpression('BTCUSDT & ETHUSDT')).toThrow(SpreadExpressionError);
  });
});

describe('spread-expression bar-aligned evaluation', () => {
  it('aligns strictly on UTC second timestamps and skips missing bars without substituting 0', () => {
    const btc = [makeBar(1000, 60000), makeBar(1060, 61000), makeBar(1120, 62000)];
    const eth = [makeBar(1000, 3000), makeBar(1120, 3100)]; // missing t=1060

    const result = evaluateSpreadBars('BINANCE:BTCUSDT / BINANCE:ETHUSDT', {
      'binance:btcusdt': btc,
      'BINANCE:ETHUSDT': eth,
    });

    expect(result.skippedMissingCount).toBe(1);
    expect(result.skippedInvalidCount).toBe(0);
    expect(result.bars).toHaveLength(2);
    expect(result.bars[0]).toMatchObject({ time: 1000 * 1000, close: 20 });
    expect(result.bars[1]).toMatchObject({ time: 1120 * 1000, close: 20 });
    expect(result.points).toEqual([
      { time: 1000, value: 20 },
      { time: 1120, value: 20 },
    ]);
  });

  it('skips divide-by-zero cleanly and returns NaN from evaluateSpreadAst', () => {
    const parsed = parseSpreadExpression('A / B');
    expect(Number.isNaN(evaluateSpreadAst(parsed.ast, { A: 100, B: 0 }))).toBe(true);
    expect(Number.isNaN(evaluateSpreadAst(parsed.ast, { A: 100, B: -0 }))).toBe(true);

    const result = evaluateSpreadBars(parsed, {
      A: [makeBar(100, 100), makeBar(200, 150)],
      B: [makeBar(100, 0), makeBar(200, 3)],
    });

    expect(result.skippedInvalidCount).toBe(1);
    expect(result.skippedMissingCount).toBe(0);
    expect(result.bars).toHaveLength(1);
    expect(result.bars[0]).toMatchObject({ time: 200 * 1000, close: 50 });
  });

  it('handles negative prices and normalizes OHLC bounds for inversions and spreads', () => {
    // Reciprocal 1/A: when A has high=4, low=2, 1/high=0.25 < 1/low=0.5, so normalized high=0.5, low=0.25
    const inv = evaluateSpreadBars('1 / A', {
      A: [makeBar(100, 2.5, 2, 4, 2)],
    });
    expect(inv.bars).toHaveLength(1);
    expect(inv.bars[0]).toMatchObject({
      time: 100 * 1000,
      open: 0.5,
      high: 0.5,
      low: 0.25,
      close: 0.4,
    });

    // Negative spread values (e.g. A - B < 0, or negative input prices like WTI futures)
    const neg = evaluateSpreadBars('A - B', {
      A: [makeBar(100, -10, -5, -2, -15)],
      B: [makeBar(100, 20, 20, 25, 18)],
    });
    expect(neg.bars).toHaveLength(1);
    expect(neg.bars[0].close).toBe(-30);
    expect(neg.bars[0].low).toBeLessThanOrEqual(neg.bars[0].open);
    expect(neg.bars[0].low).toBeLessThanOrEqual(neg.bars[0].close);
    expect(neg.bars[0].high).toBeGreaterThanOrEqual(neg.bars[0].open);
    expect(neg.bars[0].high).toBeGreaterThanOrEqual(neg.bars[0].close);
  });

  it('supports close-only evaluation mode via evaluateSpreadCloseSeries', () => {
    const points = evaluateSpreadCloseSeries('(BTCUSDT + ETHUSDT) / 2', {
      BTCUSDT: [makeBar(500, 100, Number.NaN, Number.NaN, Number.NaN)],
      ETHUSDT: [makeBar(500, 50, Number.NaN, Number.NaN, Number.NaN)],
    });
    expect(points).toEqual([{ time: 500, value: 75 }]);
  });
});
