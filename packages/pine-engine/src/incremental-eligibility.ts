import type { CallExpression, Expression } from './ast';
import { Lexer } from './lexer';
import { Parser } from './parser';

const marketValues = new Set(['open', 'high', 'low', 'close', 'volume', 'hl2', 'hlc3', 'ohlc4', 'hlcc4', 'bar_index']);
const inputs = new Set(['input', 'input.int', 'input.float', 'input.bool', 'input.source', 'input.color']);
const indicators = new Set(['ta.ema', 'ta.sma', 'ta.stdev', 'ta.bb', 'ta.rsi', 'ta.supertrend']);
const plotOptions = new Set(['series', 'title', 'color', 'linewidth', 'style', 'trackprice', 'histbase', 'join', 'editable', 'display', 'offset']);

function nameOf(expression: Expression): string {
  if (expression.type === 'Identifier') return expression.name;
  if (expression.type === 'MemberAccess' && expression.object.type === 'Identifier') {
    return expression.object.name + '.' + expression.property;
  }
  return '';
}

export function supportsIncrementalPlots(source: string): boolean {
  try {
    return analyzePlotScript(source);
  } catch {
    // The compatibility parser is only an optimization gate.
    return false;
  }
}

function analyzePlotScript(source: string): boolean {
  const { tokens, version } = new Lexer(source).tokenize();
  const parser = new Parser(tokens, version);
  const { body } = parser.parse();
  if (parser.diagnostics.length || version < 5) return false;

  const variables = new Set(marketValues);
  const constants = new Set<string>();
  const stable = (expression: Expression): boolean => {
    if (expression.type === 'Literal') return true;
    if (expression.type === 'Identifier') return constants.has(expression.name);
    if (expression.type === 'UnaryExpression') return stable(expression.argument);
    if (expression.type === 'BinaryExpression') return stable(expression.left) && stable(expression.right);
    return false;
  };
  const valid = (expression: Expression, allowTA = true): boolean => {
    switch (expression.type) {
      case 'Literal': return true;
      case 'Identifier': return variables.has(expression.name);
      case 'MemberAccess': return /^(color|plot|display)\.[a-z_]+$/i.test(nameOf(expression));
      case 'UnaryExpression': return valid(expression.argument, allowTA);
      case 'BinaryExpression': return valid(expression.left, allowTA) &&
        valid(expression.right, allowTA && expression.operator !== 'and' && expression.operator !== 'or');
      case 'TernaryExpression': return valid(expression.condition, allowTA) &&
        valid(expression.consequent, false) && valid(expression.alternate, false);
      case 'IndexExpression': return expression.object.type === 'Identifier' &&
        variables.has(expression.object.name) && stable(expression.index);
      case 'CallExpression': {
        const name = nameOf(expression.callee);
        if (name === 'na' || name === 'nz' || name === 'color.new') {
          return expression.args.every(arg => valid(arg.value, allowTA));
        }
        if (!allowTA || !indicators.has(name)) return false;
        return expression.args.every((arg, index) => {
          const isSeries = name !== 'ta.supertrend' && (arg.name ? arg.name === 'source' : index === 0);
          return isSeries ? valid(arg.value, allowTA) : stable(arg.value);
        });
      }
      default: return false;
    }
  };
  const constantPlotOption = (value: Expression): boolean => {
    if (stable(value)) return true;
    if (value.type === 'MemberAccess') return valid(value, false);
    return value.type === 'CallExpression' && nameOf(value.callee) === 'color.new' &&
      value.args.every(arg => constantPlotOption(arg.value));
  };
  const validPlot = (call: CallExpression) => call.args.every(({ name, value }, index) => {
    if (!name) return index === 0 ? valid(value) : index <= 4 && constantPlotOption(value);
    if (!plotOptions.has(name)) return false;
    if (name === 'offset') return value.type === 'Literal' && value.value === 0;
    return name === 'series' ? valid(value) : constantPlotOption(value);
  });

  let plots = 0;
  for (const [index, statement] of body.entries()) {
    if (statement.type === 'ExpressionStatement' && statement.expression.type === 'CallExpression') {
      const call = statement.expression;
      const name = nameOf(call.callee);
      if (index === 0 && name === 'indicator' && call.args.every((arg, position) =>
        arg.value.type === 'Literal' && (arg.name ? !['timeframe', 'timeframe_gaps'].includes(arg.name) : position <= 2))) continue;
      if (name === 'plot' && validPlot(call)) {
        plots++;
        continue;
      }
      return false;
    }
    if (statement.type !== 'VariableDeclaration' || !['none', 'const'].includes(statement.modifier)) return false;
    const { init, names } = statement;
    if (names.some(name => variables.has(name))) return false;
    const input = init.type === 'CallExpression' && inputs.has(nameOf(init.callee)) &&
      init.args.every(arg => valid(arg.value, false) &&
        (stable(arg.value) || arg.value.type === 'MemberAccess' || nameOf(init.callee) === 'input.source'));
    if (!input && !valid(init)) return false;
    for (const name of names) {
      variables.add(name);
      if (stable(init) || (input && init.type === 'CallExpression' && nameOf(init.callee) !== 'input.source')) constants.add(name);
    }
  }
  return plots > 0;
}
