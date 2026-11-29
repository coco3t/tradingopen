import { describe, expect, it } from 'vitest';
import { PineEngine } from '../src/engine';

const bars = [3, 5, 7, 9].map((close, index) => ({
  time: Date.UTC(2024, 0, 1, 0, index),
  open: close - 1,
  high: close + 1,
  low: close - 2,
  close,
}));

describe('Pine compilation compatibility', () => {
  it('migrates v4 named and nested iff calls while evaluating both branches', async () => {
    const source = `//@version=4
study("Keep iff( and study( in strings")
// security( and iff( in this comment are not calls
var values = array.new_int(0)
remember(n) =>
    array.push(values, n)
    n
selected = iff(condition = bar_index % 2 == 0, then = remember(max(0, 1)), else = remember(2))
plot(selected, "Selected")
plot(array.size(values), "Evaluations")`;
    const compiled = PineEngine.compile(source);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.version).toBe(4);
    expect(compiled.name).toBe('Keep iff( and study( in strings');

    const result = await PineEngine.executeCompiled(compiled, bars, { timeframe: '1' });
    const byTitle = Object.fromEntries(result.plotsMeta!.map((plot) => [plot.title, result.plotsData[plot.id]]));
    expect(byTitle.Selected).toEqual([1, 2, 1, 2]);
    expect(byTitle.Evaluations).toEqual([2, 4, 6, 8]);
  });

  it('migrates a v4 security call including its named resolution', async () => {
    const result = await PineEngine.execute(`//@version=4
study("Legacy security")
plot(security(symbol = syminfo.tickerid, resolution = "1", expression = close))`, bars, { timeframe: '1' });

    expect(Object.values(result.plotsData)).toEqual([[3, 5, 7, 9]]);
  });

  it.each([
    { body: 'if close > open\n    plot(close)', line: 4, column: 5 },
    { body: 'for index = 0 to 1\n    plot(close)', line: 4, column: 5 },
    { body: 'draw() => plot(close)\ndraw()', line: 3, column: 11 },
    { body: 'value = if close > open\n    plot(close)\nelse\n    na', line: 4, column: 5 },
    { body: 'switch\n    close > open => plot(close)', line: 4, column: 21 },
  ])('rejects plotting in local scope at $line:$column', ({ body, line, column }) => {
    const result = PineEngine.compile(`//@version=6\nindicator("Local plot")\n${body}`);

    expect(result.diagnostics).toEqual([expect.objectContaining({
      severity: 'error', line, column,
      message: expect.stringContaining("Cannot use 'plot' in local scope"),
    })]);
  });

  it('checks the main script before resolving imports', () => {
    const result = PineEngine.compile(`//@version=6
import Example/SomeLibrary/1 as myLibrary
indicator("Local plot with import")
if close > open
    plot(close)`);

    expect(result.diagnostics).toEqual([expect.objectContaining({ line: 5, column: 5 })]);
  });

  it('allows a global conditional plot and a local alert call', () => {
    const result = PineEngine.compile(`//@version=6
indicator("Conditional plot")
if close > open
    alert("Greater than open")
plot(close > open ? close : na)`);

    expect(result.diagnostics).toEqual([]);
  });

  it.each([
    { source: '//@version=4\nstudy("Migrated")\nplot(sma(close, 2) + @)', line: 3, column: 22 },
    { source: 'indicator("No header")\nplot(close + @)', line: 2, column: 14 },
    { source: '//@version=6\nindicator("Missing name")\nplot(unknownPrice)', line: 3, column: 6 },
  ])('reports the original editor line and column $line:$column', ({ source, line, column }) => {
    expect(PineEngine.compile(source).diagnostics).toEqual([expect.objectContaining({ severity: 'error', line, column })]);
  });
});
