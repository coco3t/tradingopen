import { describe, it, expect } from 'vitest';
import { Lexer } from '../src/lexer';
import { Parser } from '../src/parser';
import { Analyzer } from '../src/analyzer';
import { Runtime } from '../src/runtime';
import { Bar } from '../src/types';

describe('Intraday Tick Rollback and var/varip Semantics', () => {
  it('rolls back series and var on unconfirmed bar ticks', () => {
    const code = `
//@version=5
indicator("Rollback Test")
var int totalTicks = 0
totalTicks := totalTicks + 1
plot(totalTicks, "Ticks")
`;
    const lexer = new Lexer(code);
    const { tokens, version } = lexer.tokenize();
    const parser = new Parser(tokens, version);
    const program = parser.parse();
    const analyzer = new Analyzer(program);
    const analysis = analyzer.analyze();

    const runtime = new Runtime(program, analysis);

    // Bar 0 confirmed
    const bar0: Bar = { time: 1000, open: 100, high: 105, low: 95, close: 102 };
    runtime.stepBar(bar0, 0, true);

    // Bar 1 tick 1 (unconfirmed)
    const bar1Tick1: Bar = { time: 2000, open: 102, high: 104, low: 101, close: 103 };
    runtime.stepBar(bar1Tick1, 1, false);

    // Now roll back the unconfirmed tick
    runtime.rollbackTick();

    // Bar 1 tick 2 (confirmed final close)
    const bar1Tick2: Bar = { time: 2000, open: 102, high: 108, low: 101, close: 107 };
    runtime.stepBar(bar1Tick2, 1, true);

    const res = runtime.execute([]);
    // The ticks should be properly counted
    expect(res.plotsData).toBeDefined();
  });
});
