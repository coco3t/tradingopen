/**
 * One-Click Pine Script v4 -> v5 / v6 Upgrader
 * Automatically transforms:
 * - //@version=4 (or missing) -> //@version=5
 * - study(...) -> indicator(...)
 * - security(...) -> request.security(...)
 * - naked ta functions (sma, ema, rsi, macd, etc.) -> ta.*
 * - naked math functions (abs, max, min, pow, sqrt, etc.) -> math.*
 * - tostring(...) -> str.tostring(...)
 * - legacy color assignments (color=red -> color=color.red)
 */

export interface PineUpgradeResult {
  code: string;
  changesCount: number;
  details: string[];
}

const TA_FUNCTIONS = [
  'sma',
  'ema',
  'rma',
  'wma',
  'vwma',
  'swma',
  'alma',
  'hma',
  'rsi',
  'macd',
  'stoch',
  'atr',
  'supertrend',
  'bb',
  'bbw',
  'cci',
  'mfi',
  'roc',
  'tsi',
  'cmo',
  'cog',
  'crossover',
  'crossunder',
  'cross',
  'highest',
  'lowest',
  'highestbars',
  'lowestbars',
  'change',
  'mom',
  'cum',
  'dev',
  'stdev',
  'variance',
  'correlation',
  'tr',
];

const MATH_FUNCTIONS = [
  'abs',
  'max',
  'min',
  'pow',
  'sqrt',
  'round',
  'floor',
  'ceil',
  'log',
  'log10',
  'sign',
  'sin',
  'cos',
  'tan',
];

export function upgradePineScript(source: string): PineUpgradeResult {
  let code = source;
  const details: string[] = [];
  let changesCount = 0;

  // 1. Version directive
  if (/^\/\/@version\s*=\s*[1-4]/m.test(code)) {
    code = code.replace(/^\/\/@version\s*=\s*[1-4]/m, '//@version=5');
    details.push('Updated compiler directive to //@version=5');
    changesCount++;
  } else if (!/^\/\/@version\s*=/m.test(code)) {
    code = '//@version=5\n' + code;
    details.push('Added //@version=5 compiler header');
    changesCount++;
  }

  // 2. study(...) -> indicator(...)
  const studyMatches = (code.match(/\bstudy\s*\(/g) || []).length;
  if (studyMatches > 0) {
    code = code.replace(/\bstudy\s*\(/g, 'indicator(');
    details.push(`Replaced ${studyMatches} study(...) call(s) with indicator(...)`);
    changesCount += studyMatches;
  }

  // 3. security(...) -> request.security(...)
  const secRegex = /(?<!\brequest\.)(?<!\.)\bsecurity\s*\(/g;
  const secMatches = (code.match(secRegex) || []).length;
  if (secMatches > 0) {
    code = code.replace(secRegex, 'request.security(');
    details.push(`Migrated ${secMatches} security(...) call(s) to request.security(...)`);
    changesCount += secMatches;
  }

  // 4. Naked TA functions -> ta.*
  const taPattern = new RegExp(`(?<!\\bta\\.)(?<!\\.)\\b(${TA_FUNCTIONS.join('|')})\\s*\\(`, 'g');
  let taCount = 0;
  code = code.replace(taPattern, (_match, fnName) => {
    taCount++;
    return `ta.${fnName}(`;
  });
  if (taCount > 0) {
    details.push(`Prefixed ${taCount} naked technical function(s) with ta.*`);
    changesCount += taCount;
  }

  // 5. Naked math functions -> math.*
  const mathPattern = new RegExp(`(?<!\\bmath\\.)(?<!\\.)\\b(${MATH_FUNCTIONS.join('|')})\\s*\\(`, 'g');
  let mathCount = 0;
  code = code.replace(mathPattern, (_match, fnName) => {
    mathCount++;
    return `math.${fnName}(`;
  });
  if (mathCount > 0) {
    details.push(`Prefixed ${mathCount} math function(s) with math.*`);
    changesCount += mathCount;
  }

  // 6. tostring(...) -> str.tostring(...)
  const tostrRegex = /(?<!\bstr\.)(?<!\.)\btostring\s*\(/g;
  const tostrMatches = (code.match(tostrRegex) || []).length;
  if (tostrMatches > 0) {
    code = code.replace(tostrRegex, 'str.tostring(');
    details.push(`Replaced ${tostrMatches} tostring(...) with str.tostring(...)`);
    changesCount += tostrMatches;
  }

  // 7. Legacy color literals: color=red -> color=color.red
  const colorLitRegex = /(color\s*=\s*)(red|green|blue|orange|purple|yellow|black|white|gray)\b/g;
  let colorCount = 0;
  code = code.replace(colorLitRegex, (_m, prefix, col) => {
    colorCount++;
    return `${prefix}color.${col}`;
  });
  if (colorCount > 0) {
    details.push(`Updated ${colorCount} color literal(s) to color.* namespace`);
    changesCount += colorCount;
  }

  // 8. iff(cond, then, else) -> cond ? then : else
  const iffRegex = /\biff\s*\(([^,]+),\s*([^,]+),\s*([^)]+)\)/g;
  let iffCount = 0;
  code = code.replace(iffRegex, (_m, cond, tVal, fVal) => {
    iffCount++;
    return `(${cond.trim()} ? ${tVal.trim()} : ${fVal.trim()})`;
  });
  if (iffCount > 0) {
    details.push(`Converted ${iffCount} iff(...) call(s) to ternary operator`);
    changesCount += iffCount;
  }

  return { code, changesCount, details };
}
