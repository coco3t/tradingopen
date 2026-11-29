/**
 * TradingOpen Pine Script Bar-by-Bar Runtime Execution Engine
 * Historical series tracking, call-site state isolation, var/varip rollback semantics,
 * and built-in indicators execution.
 */

import { Bar, PineExecutionResult, PineLogEntry, PineAlertEvent, PineStyleOverrides, PinePlotStyleMeta } from './types';
import { Program, Statement, Expression, Literal, Identifier, MemberAccess, CallExpression, BinaryExpression, UnaryExpression, TernaryExpression, IndexExpression, VariableDeclaration, AssignmentStatement, IfStatement, SwitchStatement, SwitchExpression, ImportStatement, ForStatement, ForInStatement, WhileStatement, TypeDeclaration } from './ast';
import { SeriesBuffer } from './series';
import { AnalysisResult } from './analyzer';
import { compileStudyMetaInfo, compilePlotStyles } from './cl-compiler';
import { TechnicalAnalysis, CallSiteContext } from './stdlib/ta';
import { PineMath } from './stdlib/math';
import { PineStr } from './stdlib/str';
import { PineColor } from './stdlib/color';
import { PineArray } from './stdlib/array';
import { PineMap } from './stdlib/map';
import { PineFontilab, FontilabState } from './stdlib/fontilab';
import { DrawingManager } from './stdlib/drawings';
import { SecurityManager } from './stdlib/security';
import { StrategyBroker } from './broker';

export interface RuntimeOptions {
  inputs?: Record<string, any>;
  symbol?: string;
  timeframe?: string;
  styleOverrides?: PineStyleOverrides;
}

const BREAK_SIGNAL = Symbol('PINE_BREAK');
const CONTINUE_SIGNAL = Symbol('PINE_CONTINUE');

export class Runtime {
  private program: Program;
  private analysis: AnalysisResult;
  private options: RuntimeOptions;

  // Environment built-in series
  private openSeries = new SeriesBuffer<number>();
  private highSeries = new SeriesBuffer<number>();
  private lowSeries = new SeriesBuffer<number>();
  private closeSeries = new SeriesBuffer<number>();
  private volumeSeries = new SeriesBuffer<number>();
  private timeSeries = new SeriesBuffer<number>();
  private barIndexSeries = new SeriesBuffer<number>();

  private hl2Series = new SeriesBuffer<number>();
  private hlc3Series = new SeriesBuffer<number>();
  private ohlc4Series = new SeriesBuffer<number>();

  // User variable storage: name -> SeriesBuffer
  private userSeries = new Map<string, SeriesBuffer<any>>();
  private userSeriesBarIndex = new Map<string, number>();
  private varState = new Map<string, any>(); // 'var' variable storage
  private varipState = new Map<string, any>(); // 'varip' variable storage
  private varRollback = new Map<string, any>();
  private currentDeclName: string | null = null;
  private inputCallIndex: number = 0;

  // Call-site isolated states for ta.* functions
  private callSiteContexts = new Map<string, CallSiteContext>();

  // User functions & types
  private userFunctions = new Map<string, any>();
  private userTypes = new Map<string, TypeDeclaration>();
  private importedLibraries = new Map<string, string>();
  private fontilabStates = new Map<string, FontilabState>();
  private seriesAliases = new Map<string, SeriesBuffer<any>>();
  private allBars: Bar[] = [];
  private hlineCallCounter: number = 0;

  // Execution outputs
  private plotsData: Record<string, (number | null)[]> = {};
  private plotColorsData: Record<string, (string | null)[]> = {};
  private barColors: (string | null)[] = [];
  private bgColors: (string | null)[] = [];
  private drawings = new DrawingManager();
  private logs: PineLogEntry[] = [];
  private alerts: PineAlertEvent[] = [];
  private broker: StrategyBroker;

  // Current bar context
  private currentBarIndex: number = 0;
  private currentBar: Bar | null = null;
  private isBarConfirmed: boolean = true;
  private isNewBar: boolean = true;
  private isFirstBar: boolean = true;
  private isLastBar: boolean = false;

  constructor(program: Program, analysis: AnalysisResult, options: RuntimeOptions = {}) {
    this.program = program;
    this.analysis = analysis;
    this.options = options;

    const stratParams = analysis.header.strategyParams || {};
    this.broker = new StrategyBroker({
      initialCapital: stratParams.initialCapital ?? 100000,
      commissionValue: stratParams.commissionValue ?? 0.0004,
      slippage: stratParams.slippage ?? 0,
      pyramiding: stratParams.pyramiding ?? 1,
    });

    // Initialize plot series arrays
    for (const plot of analysis.plots) {
      this.plotsData[plot.id] = [];
      this.plotColorsData[plot.id] = [];
    }

    // Register user functions
    this.registerFunctions();
  }

  private registerFunctions(): void {
    for (const stmt of this.program.body) {
      if (stmt.type === 'FunctionDeclaration') {
        this.userFunctions.set(stmt.name, stmt);
      } else if (stmt.type === 'TypeDeclaration') {
        this.userTypes.set((stmt as TypeDeclaration).name, stmt as TypeDeclaration);
      }
    }
  }

  public execute(bars: Bar[]): PineExecutionResult {
    this.allBars = bars;
    if (bars.length === 0) {
      const { metaInfo, metainfoHash } = compileStudyMetaInfo(this.analysis, this.options.styleOverrides);
      const plotStyles = compilePlotStyles(this.analysis, this.options.styleOverrides);
      return {
        metaInfo,
        metainfoHash,
        plotsData: this.plotsData,
        plotStyles,
        plotColorsData: this.plotColorsData,
        barColors: this.barColors,
        bgColors: this.bgColors,
        drawings: {
          lines: Array.from(this.drawings.lines.values()),
          labels: Array.from(this.drawings.labels.values()),
          boxes: Array.from(this.drawings.boxes.values()),
          tables: Array.from(this.drawings.tables.values()),
          commands: this.drawings.commands,
        },
        logs: this.logs,
        alerts: this.alerts,
        strategyReport: this.analysis.header.type === 'strategy' ? this.broker.generateReport() : undefined,
      };
    }

    for (let i = 0; i < bars.length; i++) {
      this.currentBarIndex = i;
      this.currentBar = bars[i];
      this.isFirstBar = (i === 0);
      this.isLastBar = (i === bars.length - 1);
      this.isNewBar = true;
      this.isBarConfirmed = true;

      this.stepBar(bars[i], i);
    }

    const { metaInfo, metainfoHash } = compileStudyMetaInfo(this.analysis, this.options.styleOverrides);
    const plotStyles = compilePlotStyles(this.analysis, this.options.styleOverrides);

    return {
      metaInfo,
      metainfoHash,
      plotsData: this.plotsData,
      plotStyles,
      plotColorsData: this.plotColorsData,
      barColors: this.barColors,
      bgColors: this.bgColors,
      drawings: {
        lines: Array.from(this.drawings.lines.values()),
        labels: Array.from(this.drawings.labels.values()),
        boxes: Array.from(this.drawings.boxes.values()),
        tables: Array.from(this.drawings.tables.values()),
        commands: this.drawings.commands,
      },
      logs: this.logs,
      alerts: this.alerts,
      strategyReport: this.analysis.header.type === 'strategy' ? this.broker.generateReport() : undefined,
    };
  }

  public stepBar(bar: Bar, index: number, isConfirmed: boolean = true): void {
    this.currentBarIndex = index;
    this.currentBar = bar;
    this.isBarConfirmed = isConfirmed;

    // Push bar built-ins
    this.openSeries.push(bar.open);
    this.highSeries.push(bar.high);
    this.lowSeries.push(bar.low);
    this.closeSeries.push(bar.close);
    this.volumeSeries.push(bar.volume ?? NaN);
    this.timeSeries.push(bar.time);
    this.barIndexSeries.push(index);

    this.hl2Series.push((bar.high + bar.low) / 2);
    this.hlc3Series.push((bar.high + bar.low + bar.close) / 3);
    this.ohlc4Series.push((bar.open + bar.high + bar.low + bar.close) / 4);

    // Save var rollback state at start of bar
    for (const [k, v] of this.varState.entries()) {
      this.varRollback.set(k, v);
    }

    // Default bar color/bgcolor for this bar
    this.barColors.push(null);
    this.bgColors.push(null);
    this.plotTypeCounters.clear();
    this.hlineCallCounter = 0;
    this.inputCallIndex = 0;

    // Execute script body statements
    for (const stmt of this.program.body) {
      if (stmt.type === 'FunctionDeclaration') continue;
      this.executeStatement(stmt);
    }

    // Execute strategy broker if strategy script
    if (this.analysis.header.type === 'strategy') {
      this.broker.onBar(bar, index);
    }

    if (isConfirmed) {
      this.varRollback.clear();
    }
  }

  public rollbackTick(): void {
    // Revert var states
    for (const [k, v] of this.varRollback.entries()) {
      this.varState.set(k, v);
    }
    // Revert series buffers
    this.openSeries.rollback();
    this.highSeries.rollback();
    this.lowSeries.rollback();
    this.closeSeries.rollback();
    this.volumeSeries.rollback();
    this.timeSeries.rollback();
    this.barIndexSeries.rollback();
    for (const s of this.userSeries.values()) {
      s.rollback();
    }
  }

  // --- Statement Evaluation ---

  private executeStatement(stmt: Statement): any {
    switch (stmt.type) {
      case 'VariableDeclaration': {
        const decl = stmt as VariableDeclaration;
        if (decl.names.length === 1) {
          const name = decl.names[0];

          if (decl.modifier === 'var') {
            if (this.isFirstBar && !this.varState.has(name)) {
              const prevDeclName = this.currentDeclName;
              this.currentDeclName = name;
              const val = this.evaluateExpression(decl.init);
              this.currentDeclName = prevDeclName;
              this.varState.set(name, val);
            }
            this.setSeriesValue(name, this.varState.get(name));
          } else if (decl.modifier === 'varip') {
            if (this.isFirstBar && !this.varipState.has(name)) {
              const prevDeclName = this.currentDeclName;
              this.currentDeclName = name;
              const val = this.evaluateExpression(decl.init);
              this.currentDeclName = prevDeclName;
              this.varipState.set(name, val);
            }
            this.setSeriesValue(name, this.varipState.get(name));
          } else {
            // Normal variable
            const prevDeclName = this.currentDeclName;
            this.currentDeclName = name;
            const val = this.evaluateExpression(decl.init);
            this.currentDeclName = prevDeclName;
            this.setSeriesValue(name, val);
          }
        } else {
          const val = this.evaluateExpression(decl.init);
          if (Array.isArray(val)) {
            // Tuple destructuring: [a, b, c] = val
            decl.names.forEach((n, idx) => {
              this.setSeriesValue(n, val[idx] !== undefined ? val[idx] : null);
            });
          }
        }
        return;
      }

      case 'AssignmentStatement': {
        const assign = stmt as AssignmentStatement;
        const rightVal = this.evaluateExpression(assign.value);

        if (assign.target.type === 'Identifier') {
          const name = (assign.target as Identifier).name;
          const currentVal = this.getSeriesValue(name);
          let newVal = rightVal;

          if (assign.operator === '+=') newVal = currentVal + rightVal;
          else if (assign.operator === '-=') newVal = currentVal - rightVal;
          else if (assign.operator === '*=') newVal = currentVal * rightVal;
          else if (assign.operator === '/=') newVal = currentVal / rightVal;
          else if (assign.operator === '%=') newVal = currentVal % rightVal;

          if (this.varState.has(name)) {
            this.varState.set(name, newVal);
          }
          if (this.varipState.has(name)) {
            this.varipState.set(name, newVal);
          }
          this.setSeriesValue(name, newVal);
        } else if (assign.target.type === 'MemberAccess') {
          const ma = assign.target as MemberAccess;
          const obj = this.evaluateExpression(ma.object);
          if (obj && typeof obj === 'object') {
            const prop = ma.property;
            const currentVal = obj[prop];
            let newVal = rightVal;

            if (assign.operator === '+=') newVal = currentVal + rightVal;
            else if (assign.operator === '-=') newVal = currentVal - rightVal;
            else if (assign.operator === '*=') newVal = currentVal * rightVal;
            else if (assign.operator === '/=') newVal = currentVal / rightVal;
            else if (assign.operator === '%=') newVal = currentVal % rightVal;

            obj[prop] = newVal;
          }
        }
        return;
      }

      case 'ImportStatement': {
        const imp = stmt as ImportStatement;
        const alias = imp.alias || imp.path.split('/')[1] || imp.path;
        this.importedLibraries.set(alias, imp.path);
        return;
      }

      case 'SwitchStatement': {
        const sw = stmt as SwitchStatement;
        return this.executeSwitchCases(sw.discriminant, sw.cases);
      }

      case 'TypeDeclaration': {
        const typeDecl = stmt as TypeDeclaration;
        this.userTypes.set(typeDecl.name, typeDecl);
        return;
      }

      case 'IfStatement': {
        const ifStmt = stmt as IfStatement;
        const cond = this.evaluateExpression(ifStmt.condition);
        if (Boolean(cond)) {
          for (const s of ifStmt.thenBranch) {
            const res = this.executeStatement(s);
            if (res === BREAK_SIGNAL || res === CONTINUE_SIGNAL) return res;
          }
        } else if (ifStmt.elseBranch) {
          for (const s of ifStmt.elseBranch) {
            const res = this.executeStatement(s);
            if (res === BREAK_SIGNAL || res === CONTINUE_SIGNAL) return res;
          }
        }
        return;
      }

      case 'ForStatement': {
        const forStmt = stmt as ForStatement;
        const from = this.evaluateExpression(forStmt.from);
        const to = this.evaluateExpression(forStmt.to);
        if (typeof from !== 'number' || typeof to !== 'number' || Number.isNaN(from) || Number.isNaN(to)) {
          return;
        }
        const rawStep = forStmt.step ? this.evaluateExpression(forStmt.step) : 1;
        if (typeof rawStep !== 'number' || Number.isNaN(rawStep) || rawStep === 0) {
          return;
        }
        // In Pine Script, `by N` specifies positive magnitude and auto-decrements when `from > to`.
        const dirStep = from <= to ? Math.abs(rawStep) : -Math.abs(rawStep);

        for (let i = from; dirStep > 0 ? i <= to : i >= to; i += dirStep) {
          this.setSeriesValue(forStmt.variable, i);
          let shouldBreak = false;
          for (const s of forStmt.body) {
            const res = this.executeStatement(s);
            if (res === BREAK_SIGNAL) {
              shouldBreak = true;
              break;
            }
            if (res === CONTINUE_SIGNAL) {
              break;
            }
          }
          if (shouldBreak) break;
        }
        return;
      }

      case 'ForInStatement': {
        const forIn = stmt as ForInStatement;
        const coll = this.evaluateExpression(forIn.collection);

        const setLoopVar = (name: string, val: any) => {
          if (this.varState.has(name)) {
            this.varState.set(name, val);
          }
          this.setSeriesValue(name, val);
        };

        if (Array.isArray(coll)) {
          for (let i = 0; i < coll.length; i++) {
            const item = coll[i];
            if (forIn.indexVar) {
              setLoopVar(forIn.indexVar, i);
            }
            setLoopVar(forIn.itemVar, item);

            let shouldBreak = false;
            for (const s of forIn.body) {
              const res = this.executeStatement(s);
              if (res === BREAK_SIGNAL) {
                shouldBreak = true;
                break;
              }
              if (res === CONTINUE_SIGNAL) {
                break;
              }
            }
            if (shouldBreak) break;
          }
        } else if (coll instanceof Map) {
          let idx = 0;
          for (const [key, val] of coll.entries()) {
            if (forIn.indexVar) {
              setLoopVar(forIn.indexVar, key);
              setLoopVar(forIn.itemVar, val);
            } else {
              setLoopVar(forIn.itemVar, key);
            }
            idx++;

            let shouldBreak = false;
            for (const s of forIn.body) {
              const res = this.executeStatement(s);
              if (res === BREAK_SIGNAL) {
                shouldBreak = true;
                break;
              }
              if (res === CONTINUE_SIGNAL) {
                break;
              }
            }
            if (shouldBreak) break;
          }
        }
        return;
      }

      case 'WhileStatement': {
        const whileStmt = stmt as WhileStatement;
        let iter = 0;
        while (Boolean(this.evaluateExpression(whileStmt.condition)) && iter++ < 10000) {
          let shouldBreak = false;
          for (const s of whileStmt.body) {
            const res = this.executeStatement(s);
            if (res === BREAK_SIGNAL) {
              shouldBreak = true;
              break;
            }
            if (res === CONTINUE_SIGNAL) {
              break;
            }
          }
          if (shouldBreak) break;
        }
        return;
      }

      case 'BreakStatement':
        return BREAK_SIGNAL;

      case 'ContinueStatement':
        return CONTINUE_SIGNAL;

      case 'ExpressionStatement': {
        this.evaluateExpression(stmt.expression);
        return;
      }

      case 'ReturnStatement': {
        return stmt.value ? this.evaluateExpression(stmt.value) : undefined;
      }
    }
  }

  // --- Expression Evaluation ---

  private evaluateExpression(expr: Expression): any {
    switch (expr.type) {
      case 'Literal': {
        const lit = expr as Literal;
        return lit.value;
      }

      case 'Identifier': {
        const name = (expr as Identifier).name;
        return this.resolveIdentifier(name);
      }

      case 'MemberAccess': {
        const ma = expr as MemberAccess;
        if (ma.object.type === 'Identifier' && (ma.object as Identifier).name === 'dayofweek') {
          const dowMap: Record<string, number> = {
            sunday: 1,
            monday: 2,
            tuesday: 3,
            wednesday: 4,
            thursday: 5,
            friday: 6,
            saturday: 7,
          };
          if (dowMap[ma.property] !== undefined) {
            return dowMap[ma.property];
          }
        }
        const obj = this.evaluateExpression(ma.object);
        if (obj && (typeof obj === 'object' || typeof obj === 'function')) {
          return obj[ma.property];
        }
        return undefined;
      }

      case 'IndexExpression': {
        const idxExpr = expr as IndexExpression;
        const obj = this.resolveSeriesBuffer(idxExpr.object);
        const index = this.evaluateExpression(idxExpr.index);
        return obj.get(Math.round(index));
      }

      case 'UnaryExpression': {
        const u = expr as UnaryExpression;
        const arg = this.evaluateExpression(u.argument);
        if (u.operator === '-') return -arg;
        if (u.operator === '+') return +arg;
        if (u.operator === 'not' || u.operator === '!') return !arg;
        return arg;
      }

      case 'BinaryExpression': {
        const bin = expr as BinaryExpression;
        const left = this.evaluateExpression(bin.left);
        const right = this.evaluateExpression(bin.right);

        switch (bin.operator) {
          case '+': return left + right;
          case '-': return left - right;
          case '*': return left * right;
          case '/': return right === 0 ? NaN : left / right;
          case '%': return left % right;
          case '==': return left === right;
          case '!=': return left !== right;
          case '<': return left < right;
          case '<=': return left <= right;
          case '>': return left > right;
          case '>=': return left >= right;
          case 'and': return Boolean(left) && Boolean(right);
          case 'or': return Boolean(left) || Boolean(right);
        }
        return undefined;
      }

      case 'TernaryExpression': {
        const t = expr as TernaryExpression;
        const cond = this.evaluateExpression(t.condition);
        return Boolean(cond)
          ? this.evaluateExpression(t.consequent)
          : this.evaluateExpression(t.alternate);
      }

      case 'TupleExpression': {
        return expr.elements.map((e) => this.evaluateExpression(e));
      }

      case 'ArrayLiteral': {
        return expr.elements.map((e) => this.evaluateExpression(e));
      }

      case 'CallExpression': {
        return this.executeCall(expr as CallExpression);
      }

      case 'SwitchExpression': {
        const sw = expr as SwitchExpression;
        return this.executeSwitchCases(sw.discriminant, sw.cases);
      }
    }
  }

  private executeSwitchCases(discriminant: Expression | undefined, cases: any[]): any {
    const targetVal = discriminant ? this.evaluateExpression(discriminant) : undefined;
    for (const c of cases) {
      let matched = false;
      if (!c.value) {
        matched = true;
      } else {
        const caseVal = this.evaluateExpression(c.value);
        matched = discriminant ? caseVal === targetVal : Boolean(caseVal);
      }
      if (matched) {
        let lastVal: any = undefined;
        for (const s of c.body) {
          if (s.type === 'ExpressionStatement') {
            lastVal = this.evaluateExpression(s.expression);
          } else if (s.type === 'ReturnStatement') {
            return s.value ? this.evaluateExpression(s.value) : undefined;
          } else {
            const res = this.executeStatement(s);
            if (res === BREAK_SIGNAL) break;
            if (res === CONTINUE_SIGNAL) return res;
            lastVal = res;
          }
        }
        return lastVal;
      }
    }
    return undefined;
  }

  // --- Call Dispatcher ---

  private executeCall(call: CallExpression): any {
    const loc = call.loc || { line: 0, column: 0 };
    const callSiteId = `call_${loc.line}_${loc.column}`;
    const ctx = this.getOrCreateCallSiteContext(callSiteId);

    const fullCallee = this.getCalleeFullName(call.callee);

    // Evaluate arguments
    const evaluatedArgs: any[] = [];
    const namedArgs: Record<string, any> = {};

    call.args.forEach((arg, idx) => {
      const v = this.evaluateExpression(arg.value);
      evaluatedArgs.push(v);
      if (arg.name) {
        namedArgs[arg.name] = v;
      }
    });

    // 1. Built-in Plot & Display calls
    if (fullCallee === 'plot') {
      const seriesVal = evaluatedArgs[0];
      const plotIdx = this.getNextPlotId('line');
      if (plotIdx && this.plotsData[plotIdx]) {
        const cleanVal = typeof seriesVal === 'number' && !Number.isNaN(seriesVal) ? seriesVal : null;
        const rawColor =
          namedArgs['color'] !== undefined
            ? namedArgs['color']
            : typeof evaluatedArgs[2] === 'string'
              ? evaluatedArgs[2]
              : null;
        const cleanColor = typeof rawColor === 'string' && rawColor.length > 0 ? rawColor : null;
        const offsetVal = typeof namedArgs['offset'] === 'number' ? Math.trunc(namedArgs['offset']) : 0;

        this.plotsData[plotIdx].push(offsetVal < 0 ? null : cleanVal);
        this.plotColorsData[plotIdx].push(offsetVal < 0 ? null : cleanColor);

        if (offsetVal < 0 && cleanVal !== null) {
          const targetIdx = this.plotsData[plotIdx].length - 1 + offsetVal;
          if (targetIdx >= 0 && targetIdx < this.plotsData[plotIdx].length) {
            this.plotsData[plotIdx][targetIdx] = cleanVal;
            this.plotColorsData[plotIdx][targetIdx] = cleanColor;
          }
        }
      }
      return plotIdx || 'plot_0';
    }

    if (fullCallee === 'plotshape' || fullCallee === 'plotchar' || fullCallee === 'plotarrow') {
      const seriesVal = evaluatedArgs[0];
      const plotType = fullCallee === 'plotshape' ? 'shape' : fullCallee === 'plotchar' ? 'char' : 'arrow_up';
      const plotIdx = this.getNextPlotId(plotType);
      if (plotIdx && this.plotsData[plotIdx]) {
        const isNum = typeof seriesVal === 'number' && !Number.isNaN(seriesVal);
        const isTrue = seriesVal === true || (isNum && seriesVal !== 0);
        this.plotsData[plotIdx].push(isTrue ? (isNum ? seriesVal : 1) : null);
      }
      return plotIdx || seriesVal;
    }

    // Built-in functions: na, nz, type casting
    if (fullCallee === 'na') {
      const val = evaluatedArgs[0];
      return val === null || val === undefined || (typeof val === 'number' && Number.isNaN(val));
    }
    if (fullCallee === 'nz') {
      const val = evaluatedArgs[0];
      const repl = evaluatedArgs[1] !== undefined ? evaluatedArgs[1] : 0;
      const isNa = val === null || val === undefined || (typeof val === 'number' && Number.isNaN(val));
      return isNa ? repl : val;
    }
    if (fullCallee === 'int') {
      const val = evaluatedArgs[0];
      return typeof val === 'number' ? Math.trunc(val) : (parseInt(val, 10) || 0);
    }
    if (fullCallee === 'float') {
      const val = evaluatedArgs[0];
      return typeof val === 'number' ? val : (parseFloat(val) || 0);
    }
    if (fullCallee === 'bool') {
      return Boolean(evaluatedArgs[0]);
    }
    if (fullCallee === 'string') {
      return String(evaluatedArgs[0] ?? '');
    }

    if (fullCallee === 'hline') {
      this.hlineCallCounter++;
      return `hline_${this.hlineCallCounter}`;
    }
    if (fullCallee === 'fill') {
      const p1 = namedArgs['plot1'] ?? evaluatedArgs[0];
      const p2 = namedArgs['plot2'] ?? evaluatedArgs[1];
      const color = namedArgs['color'] ?? evaluatedArgs[2] ?? '#2196F3';
      const title = namedArgs['title'] ?? evaluatedArgs[3];
      const transp = namedArgs['transp'] ?? evaluatedArgs[4];
      const fillColor = typeof color === 'string' ? color : '#2196F3';

      let fillCmd = ctx.state.get('fill_cmd');
      if (!fillCmd) {
        const colorsArr: (string | null)[] = new Array(Math.max(0, this.currentBarIndex)).fill(null);
        fillCmd = {
          id: `fill_${this.drawings.commands.filter((c) => c.type === 'fill').length + 1}`,
          type: 'fill',
          color: fillColor,
          raw: {
            plot1: typeof p1 === 'string' ? p1 : String(p1),
            plot2: typeof p2 === 'string' ? p2 : String(p2),
            color: fillColor,
            colors: colorsArr,
            title,
            transp,
          },
        };
        ctx.state.set('fill_cmd', fillCmd);
        this.drawings.commands.push(fillCmd);
      }
      if (fillCmd?.raw?.colors) {
        fillCmd.raw.colors[this.currentBarIndex] = fillColor;
      }
      return null;
    }

    if (fullCallee === 'barcolor') {
      const colorVal = namedArgs['color'] !== undefined ? namedArgs['color'] : evaluatedArgs[0];
      if (typeof colorVal === 'string' && this.barColors.length > 0) {
        this.barColors[this.barColors.length - 1] = colorVal;
      }
      return colorVal;
    }

    if (fullCallee === 'bgcolor') {
      const colorVal = namedArgs['color'] !== undefined ? namedArgs['color'] : evaluatedArgs[0];
      if (typeof colorVal === 'string' && this.bgColors.length > 0) {
        this.bgColors[this.bgColors.length - 1] = colorVal;
      }
      return colorVal;
    }

    // Time functions: year, month, dayofmonth, dayofweek, hour, minute, second, timestamp, time
    if (
      fullCallee === 'year' ||
      fullCallee === 'month' ||
      fullCallee === 'dayofmonth' ||
      fullCallee === 'dayofweek' ||
      fullCallee === 'hour' ||
      fullCallee === 'minute' ||
      fullCallee === 'second'
    ) {
      const timeMs = evaluatedArgs[0] ?? this.currentBar?.time ?? 0;
      const d = new Date(timeMs);
      if (fullCallee === 'year') return d.getUTCFullYear();
      if (fullCallee === 'month') return d.getUTCMonth() + 1;
      if (fullCallee === 'dayofmonth') return d.getUTCDate();
      if (fullCallee === 'dayofweek') return d.getUTCDay() + 1;
      if (fullCallee === 'hour') return d.getUTCHours();
      if (fullCallee === 'minute') return d.getUTCMinutes();
      if (fullCallee === 'second') return d.getUTCSeconds();
    }

    if (fullCallee === 'timestamp') {
      let offset = 0;
      if (typeof evaluatedArgs[0] === 'string') {
        offset = 1;
      }
      const yr = evaluatedArgs[offset] ?? 1970;
      const mo = (evaluatedArgs[offset + 1] ?? 1) - 1;
      const dy = evaluatedArgs[offset + 2] ?? 1;
      const hr = evaluatedArgs[offset + 3] ?? 0;
      const mn = evaluatedArgs[offset + 4] ?? 0;
      const sc = evaluatedArgs[offset + 5] ?? 0;
      return Date.UTC(yr, mo, dy, hr, mn, sc);
    }

    if (fullCallee === 'time') {
      const session = evaluatedArgs[1] ?? namedArgs['session'];
      const barTime = this.currentBar?.time ?? 0;
      if (!session) {
        return barTime;
      }
      const d = new Date(barTime);
      const currentHhMm = d.getUTCHours() * 100 + d.getUTCMinutes();
      const parts = String(session).split('-');
      if (parts.length === 2) {
        const start = parseInt(parts[0], 10);
        const end = parseInt(parts[1], 10);
        if (!isNaN(start) && !isNaN(end)) {
          if (start <= end) {
            if (currentHhMm >= start && currentHhMm <= end) return barTime;
          } else {
            if (currentHhMm >= start || currentHhMm <= end) return barTime;
          }
          return NaN;
        }
      }
      return barTime;
    }

    // request.security & security
    if (fullCallee === 'request.security' || fullCallee === 'security') {
      const symbol = namedArgs['symbol'] ?? evaluatedArgs[0] ?? this.options.symbol ?? 'BTCUSDT';
      const timeframe = namedArgs['timeframe'] ?? evaluatedArgs[1] ?? 'D';
      const lookahead = namedArgs['lookahead'] ?? evaluatedArgs[4] ?? 'lookahead_off';
      const lookaheadMode = lookahead === 'lookahead_on' ? 'lookahead_on' : 'lookahead_off';

      const cacheKey = `sec_${symbol}_${timeframe}_${lookaheadMode}`;
      let alignedValues = ctx.state.get(cacheKey) as number[] | undefined;

      if (!alignedValues) {
        const exprNode = call.args[2]?.value;
        let field = 'close';
        if (exprNode && exprNode.type === 'Identifier') {
          field = (exprNode as Identifier).name;
        }
        const extractor = (b: Bar) => {
          if (field === 'open') return b.open;
          if (field === 'high') return b.high;
          if (field === 'low') return b.low;
          if (field === 'volume') return b.volume ?? NaN;
          if (field === 'hl2') return (b.high + b.low) / 2;
          if (field === 'hlc3') return (b.high + b.low + b.close) / 3;
          if (field === 'ohlc4') return (b.open + b.high + b.low + b.close) / 4;
          return b.close;
        };

        const barsToUse = this.allBars.length > 0 ? this.allBars : (this.currentBar ? [this.currentBar] : []);
        alignedValues = SecurityManager.alignMultiTimeframe(barsToUse, String(timeframe), extractor, lookaheadMode);
        ctx.state.set(cacheKey, alignedValues);
      }

      return alignedValues[this.currentBarIndex] !== undefined ? alignedValues[this.currentBarIndex] : null;
    }

    // UDT Constructors: MyType.new(...) & MyType.copy(...)
    if (fullCallee.endsWith('.new')) {
      const typeName = fullCallee.slice(0, -4);
      if (this.userTypes.has(typeName)) {
        const typeDecl = this.userTypes.get(typeName)!;
        const instance: Record<string, any> = {};
        for (const field of typeDecl.fields) {
          instance[field.name] = field.defval ? this.evaluateExpression(field.defval) : null;
        }
        typeDecl.fields.forEach((field, idx) => {
          if (namedArgs[field.name] !== undefined) {
            instance[field.name] = namedArgs[field.name];
          } else if (idx < evaluatedArgs.length && evaluatedArgs[idx] !== undefined) {
            instance[field.name] = evaluatedArgs[idx];
          }
        });
        return instance;
      }
    }

    if (fullCallee.endsWith('.copy')) {
      const typeName = fullCallee.slice(0, -5);
      if (this.userTypes.has(typeName)) {
        const orig = evaluatedArgs[0];
        return orig && typeof orig === 'object' ? { ...orig } : orig;
      }
    }

    // Map functions: map.*
    if (fullCallee.startsWith('map.')) {
      const method = fullCallee.replace('map.', '');
      if ((PineMap as any)[method]) {
        return (PineMap as any)[method](...evaluatedArgs);
      }
    }

    // 2. Technical Analysis functions: ta.*
    if (fullCallee.startsWith('ta.')) {
      return this.executeTaFunction(fullCallee, call, evaluatedArgs, namedArgs, ctx);
    }

    // 3. Math functions: math.*
    if (fullCallee.startsWith('math.')) {
      const method = fullCallee.replace('math.', '');
      if ((PineMath as any)[method]) {
        return (PineMath as any)[method](...evaluatedArgs);
      }
    }

    // 4. String functions: str.*
    if (fullCallee.startsWith('str.')) {
      const method = fullCallee.replace('str.', '');
      if ((PineStr as any)[method]) {
        return (PineStr as any)[method](...evaluatedArgs);
      }
    }

    // 5. Color functions: color.*
    if (fullCallee.startsWith('color.')) {
      const method = fullCallee.replace('color.', '');
      if ((PineColor as any)[method]) {
        return (PineColor as any)[method](...evaluatedArgs);
      }
    }

    // 6. Array functions: array.*
    if (fullCallee.startsWith('array.')) {
      const method = fullCallee.replace('array.', '');
      if ((PineArray as any)[method]) {
        return (PineArray as any)[method](...evaluatedArgs);
      }
    }

    // 7. Drawing functions (line, label, box, table)
    if (fullCallee.startsWith('line.') || fullCallee.startsWith('label.') || fullCallee.startsWith('box.') || fullCallee.startsWith('table.')) {
      if (fullCallee === 'line.new') {
        const x1 = namedArgs['x1'] ?? evaluatedArgs[0];
        const y1 = namedArgs['y1'] ?? evaluatedArgs[1];
        const x2 = namedArgs['x2'] ?? evaluatedArgs[2];
        const y2 = namedArgs['y2'] ?? evaluatedArgs[3];
        const xloc = namedArgs['xloc'] ?? (namedArgs['color'] ? 'bar_index' : (evaluatedArgs[4] ?? 'bar_index'));
        const extend = namedArgs['extend'] ?? 'none';
        const color = namedArgs['color'] ?? (namedArgs['xloc'] ? evaluatedArgs[5] : evaluatedArgs[4]) ?? '#2196F3';
        const style = namedArgs['style'] ?? (namedArgs['xloc'] ? evaluatedArgs[6] : evaluatedArgs[5]) ?? 'solid';
        const width = namedArgs['width'] ?? (namedArgs['xloc'] ? evaluatedArgs[7] : evaluatedArgs[6]) ?? 1;
        return this.drawings.line_new(x1, y1, x2, y2, xloc, color, style, width, extend);
      }
      if (fullCallee === 'line.set_color') {
        return this.drawings.line_set_color(namedArgs['id'] ?? evaluatedArgs[0], namedArgs['color'] ?? evaluatedArgs[1]);
      }
      if (fullCallee === 'label.set_text') {
        return this.drawings.label_set_text(namedArgs['id'] ?? evaluatedArgs[0], String(namedArgs['text'] ?? evaluatedArgs[1] ?? ''));
      }
      if (fullCallee === 'label.set_x') {
        return this.drawings.label_set_x(namedArgs['id'] ?? evaluatedArgs[0], namedArgs['x'] ?? evaluatedArgs[1]);
      }
      if (fullCallee === 'label.set_y') {
        return this.drawings.label_set_y(namedArgs['id'] ?? evaluatedArgs[0], namedArgs['y'] ?? evaluatedArgs[1]);
      }
      if (fullCallee === 'label.set_color') {
        return this.drawings.label_set_color(namedArgs['id'] ?? evaluatedArgs[0], namedArgs['color'] ?? evaluatedArgs[1]);
      }
      if (fullCallee === 'label.set_textcolor') {
        return this.drawings.label_set_textcolor(namedArgs['id'] ?? evaluatedArgs[0], namedArgs['textcolor'] ?? evaluatedArgs[1]);
      }
      if (fullCallee === 'label.set_style') {
        return this.drawings.label_set_style(namedArgs['id'] ?? evaluatedArgs[0], namedArgs['style'] ?? evaluatedArgs[1]);
      }
      if (fullCallee === 'label.new') {
        const x = namedArgs['x'] ?? evaluatedArgs[0];
        const y = namedArgs['y'] ?? evaluatedArgs[1];
        const text = String(namedArgs['text'] ?? evaluatedArgs[2] ?? '');
        const xloc = namedArgs['xloc'] ?? 'bar_index';
        const color = namedArgs['color'] ?? (namedArgs['xloc'] ? evaluatedArgs[4] : evaluatedArgs[3]) ?? '#2196F3';
        const textcolor = namedArgs['textcolor'] ?? (namedArgs['xloc'] ? evaluatedArgs[5] : evaluatedArgs[4]) ?? '#FFFFFF';
        const style = namedArgs['style'] ?? (namedArgs['xloc'] ? evaluatedArgs[6] : evaluatedArgs[5]) ?? 'label_down';
        const size = namedArgs['size'] ?? evaluatedArgs[7] ?? 'normal';
        const textalign = namedArgs['textalign'] ?? evaluatedArgs[8] ?? 'center';
        const tooltip = namedArgs['tooltip'] ?? evaluatedArgs[9] ?? '';
        return this.drawings.label_new(x, y, text, xloc, color, textcolor, style, size, textalign, tooltip);
      }
      if (fullCallee === 'table.new') {
        const position = (namedArgs['position'] ?? evaluatedArgs[0] ?? 'top_right') as any;
        const columns = namedArgs['columns'] ?? evaluatedArgs[1] ?? 2;
        const rows = namedArgs['rows'] ?? evaluatedArgs[2] ?? 2;
        const bgcolor = namedArgs['bgcolor'] ?? evaluatedArgs[3] ?? 'transparent';
        const frameColor = namedArgs['frame_color'] ?? evaluatedArgs[4] ?? '#787B86';
        const frameWidth = namedArgs['frame_width'] ?? evaluatedArgs[5] ?? 1;
        const borderColor = namedArgs['border_color'] ?? evaluatedArgs[6] ?? '#787B86';
        const borderWidth = namedArgs['border_width'] ?? evaluatedArgs[7] ?? 1;
        return this.drawings.table_new(position, columns, rows, bgcolor, frameColor, frameWidth, borderColor, borderWidth);
      }
      if (fullCallee === 'table.cell') {
        const tableId = namedArgs['table_id'] ?? evaluatedArgs[0];
        const col = namedArgs['column'] ?? evaluatedArgs[1] ?? 0;
        const row = namedArgs['row'] ?? evaluatedArgs[2] ?? 0;
        const text = String(namedArgs['text'] ?? evaluatedArgs[3] ?? '');
        const width = namedArgs['width'] ?? 0;
        const height = namedArgs['height'] ?? 0;
        const textColor = namedArgs['text_color'] ?? '#FFFFFF';
        const textHalign = (namedArgs['text_halign'] ?? 'center') as any;
        const textValign = namedArgs['text_valign'] ?? 'center';
        const textSize = (namedArgs['text_size'] ?? 'normal') as any;
        const bgcolor = namedArgs['bgcolor'] ?? 'transparent';
        const tooltip = namedArgs['tooltip'] ?? '';
        return this.drawings.table_cell(tableId, col, row, text, width, height, textColor, textHalign, textValign, textSize, bgcolor, tooltip);
      }
      const normalizedMethod = fullCallee.replace('.', '_');
      if ((this.drawings as any)[normalizedMethod]) {
        return (this.drawings as any)[normalizedMethod](...evaluatedArgs);
      }
    }

    // 8. Strategy functions: strategy.*
    if (fullCallee.startsWith('strategy.')) {
      return this.executeStrategyFunction(fullCallee, evaluatedArgs, namedArgs);
    }

    // 9. Input functions: input.*
    if (fullCallee === 'input' || fullCallee.startsWith('input.')) {
      const idx = this.inputCallIndex++;
      const defval = namedArgs['defval'] !== undefined ? namedArgs['defval'] : evaluatedArgs[0];
      const titleKey = namedArgs['title'] ?? (typeof evaluatedArgs[1] === 'string' ? evaluatedArgs[1] : undefined);
      const userInputs = this.options.inputs;
      let resolved = defval;
      if (userInputs) {
        if (this.currentDeclName && Object.prototype.hasOwnProperty.call(userInputs, this.currentDeclName)) {
          resolved = userInputs[this.currentDeclName];
        } else if (titleKey && Object.prototype.hasOwnProperty.call(userInputs, titleKey)) {
          resolved = userInputs[titleKey];
        } else if (Object.prototype.hasOwnProperty.call(userInputs, `in_${idx}`)) {
          resolved = userInputs[`in_${idx}`];
        }
      }
      const inputMeta = this.analysis.inputs[idx] || (this.currentDeclName ? this.analysis.inputs.find((inp) => inp.id === this.currentDeclName) : undefined);
      const isSourceInput = fullCallee === 'input.source' || inputMeta?.type === 'source';

      if (isSourceInput) {
        if (typeof resolved === 'string') {
          if (resolved === 'open') return this.openSeries.get(0);
          if (resolved === 'high') return this.highSeries.get(0);
          if (resolved === 'low') return this.lowSeries.get(0);
          if (resolved === 'close') return this.closeSeries.get(0);
          if (resolved === 'hl2') return this.hl2Series.get(0);
          if (resolved === 'hlc3') return this.hlc3Series.get(0);
          if (resolved === 'ohlc4') return this.ohlc4Series.get(0);
        } else if (typeof evaluatedArgs[0] === 'number') {
          return evaluatedArgs[0];
        }
      }
      return resolved;
    }

    // 10. Logging & Alerts
    if (fullCallee.startsWith('log.')) {
      const level = fullCallee.replace('log.', '') as 'info' | 'warning' | 'error';
      const msg = evaluatedArgs.map(String).join(' ');
      this.logs.push({
        timestamp: this.currentBar?.time ?? Date.now(),
        barIndex: this.currentBarIndex,
        message: msg,
        level: level === 'warning' ? 'warn' : level === 'error' ? 'error' : 'info',
      });
      return;
    }

    if (fullCallee === 'alert') {
      const msg = String(evaluatedArgs[0]);
      const freq = evaluatedArgs[1] || 'once_per_bar';
      this.alerts.push({
        barIndex: this.currentBarIndex,
        barTime: this.currentBar?.time ?? Date.now(),
        timestamp: Date.now(),
        symbol: this.options.symbol || 'BTCUSDT',
        message: msg,
        freq,
      });
      return;
    }

    if (fullCallee === 'alertcondition') {
      return;
    }

    // Built-in Fontiramisu/fontilab community library functions
    if (fullCallee.includes('.getDeviationPivots') || fullCallee.includes('.getInterTrend')) {
      const [ns, fnName] = fullCallee.split('.');
      const libPath = this.importedLibraries.get(ns) || ns;
      if (libPath.toLowerCase().includes('fontilab') || ns === 'fontilab') {
        const stateKey = `${ns}_state`;
        let fState = this.fontilabStates.get(stateKey);
        if (!fState) {
          fState = PineFontilab.createState();
          this.fontilabStates.set(stateKey, fState);
        }
        if (fnName === 'getDeviationPivots') {
          return PineFontilab.getDeviationPivots(
            fState,
            this.currentBarIndex,
            evaluatedArgs[0],
            evaluatedArgs[1],
            evaluatedArgs[2],
            evaluatedArgs[3],
            evaluatedArgs[4],
            evaluatedArgs[5],
            evaluatedArgs[6],
            evaluatedArgs[7],
            evaluatedArgs[8],
            evaluatedArgs[9]
          );
        }
        if (fnName === 'getInterTrend') {
          return PineFontilab.getInterTrend(
            fState,
            evaluatedArgs[0],
            evaluatedArgs[1],
            evaluatedArgs[2],
            evaluatedArgs[3],
            evaluatedArgs[4],
            evaluatedArgs[5],
            evaluatedArgs[6],
            evaluatedArgs[7],
            evaluatedArgs[8],
            evaluatedArgs[9],
            evaluatedArgs[10]
          );
        }
      }
    }

    // 11. User functions
    if (this.userFunctions.has(fullCallee)) {
      return this.executeUserFunction(fullCallee, evaluatedArgs, call.args);
    }

    // 12. Method calls on objects: arr.push(x), tbl.cell(...), l.set_xy(...), s.sma(14), etc.
    if (call.callee.type === 'MemberAccess') {
      const ma = call.callee as MemberAccess;
      const targetObj = this.evaluateExpression(ma.object);
      const method = ma.property;

      // Arrays: arr.push(x), arr.get(i), arr.set(i, v), etc.
      if (Array.isArray(targetObj)) {
        if ((PineArray as any)[method]) {
          return (PineArray as any)[method](targetObj, ...evaluatedArgs);
        }
        if (typeof (targetObj as any)[method] === 'function') {
          return (targetObj as any)[method](...evaluatedArgs);
        }
      }

      // Maps: m.put(k, v), m.get(k), m.keys(), m.size(), etc.
      if (targetObj instanceof Map) {
        if ((PineMap as any)[method]) {
          return (PineMap as any)[method](targetObj, ...evaluatedArgs);
        }
      }

      // Objects: obj.copy()
      if (method === 'copy' && typeof targetObj === 'object' && targetObj !== null && !(targetObj instanceof Map)) {
        return { ...targetObj };
      }

      // Tables: tbl.cell(c, r, text, ...), tbl.set_bgcolor(...)
      if (typeof targetObj === 'string' && targetObj.startsWith('table_')) {
        if (method === 'cell') {
          const col = namedArgs['column'] ?? evaluatedArgs[0] ?? 0;
          const row = namedArgs['row'] ?? evaluatedArgs[1] ?? 0;
          const text = String(namedArgs['text'] ?? evaluatedArgs[2] ?? '');
          const width = namedArgs['width'] ?? 0;
          const height = namedArgs['height'] ?? 0;
          const textColor = namedArgs['text_color'] ?? '#FFFFFF';
          const textHalign = (namedArgs['text_halign'] ?? 'center') as any;
          const textValign = namedArgs['text_valign'] ?? 'center';
          const textSize = (namedArgs['text_size'] ?? 'normal') as any;
          const bgcolor = namedArgs['bgcolor'] ?? 'transparent';
          const tooltip = namedArgs['tooltip'] ?? '';
          return this.drawings.table_cell(targetObj, col, row, text, width, height, textColor, textHalign, textValign, textSize, bgcolor, tooltip);
        }
        if (method === 'set_bgcolor') {
          return this.drawings.table_set_bgcolor(targetObj, evaluatedArgs[0]);
        }
        if (method === 'delete') {
          return this.drawings.tables.delete(targetObj);
        }
        const drawingFn = (this.drawings as any)[`table_${method}`];
        if (typeof drawingFn === 'function') {
          return drawingFn.call(this.drawings, targetObj, ...evaluatedArgs);
        }
      }

      // Lines: l.set_xy1(x, y), l.delete()
      if (typeof targetObj === 'string' && targetObj.startsWith('line_')) {
        const drawingFn = (this.drawings as any)[`line_${method}`];
        if (typeof drawingFn === 'function') {
          return drawingFn.call(this.drawings, targetObj, ...evaluatedArgs);
        }
      }

      // Labels: lbl.set_text(t), lbl.set_xy(x, y), lbl.delete()
      if (typeof targetObj === 'string' && targetObj.startsWith('label_')) {
        const drawingFn = (this.drawings as any)[`label_${method}`];
        if (typeof drawingFn === 'function') {
          return drawingFn.call(this.drawings, targetObj, ...evaluatedArgs);
        }
      }

      // Boxes: b.set_lefttop(x, y), b.delete()
      if (typeof targetObj === 'string' && targetObj.startsWith('box_')) {
        const drawingFn = (this.drawings as any)[`box_${method}`];
        if (typeof drawingFn === 'function') {
          return drawingFn.call(this.drawings, targetObj, ...evaluatedArgs);
        }
      }

      // Series / TA methods: s.sma(14), s.ema(14)
      if (targetObj instanceof SeriesBuffer) {
        if ((TechnicalAnalysis as any)[method]) {
          return this.executeTaFunction(`ta.${method}`, call, [targetObj, ...evaluatedArgs], namedArgs, ctx);
        }
      }

      // User-defined methods: method foo(this, ...)
      if (this.userFunctions.has(method)) {
        return this.executeUserFunction(method, [targetObj, ...evaluatedArgs], call.args);
      }
    }

    return undefined;
  }

  private executeTaFunction(
    callee: string,
    call: CallExpression,
    args: any[],
    namedArgs: Record<string, any>,
    ctx: CallSiteContext
  ): any {
    const fn = callee.replace('ta.', '');

    // Convert source argument to SeriesBuffer (persisting computed expressions per call-site)
    const getSourceBuffer = (argIndex: number = 0): SeriesBuffer<number> => {
      const argNode = call.args[argIndex]?.value;
      if (argNode) {
        if (argNode.type === 'Identifier' || argNode.type === 'TernaryExpression') {
          return this.resolveSeriesBuffer(argNode);
        }
        const bufKey = `arg_${argIndex}`;
        let buf = ctx.buffers.get(bufKey);
        if (!buf) {
          buf = new SeriesBuffer<number>();
          ctx.buffers.set(bufKey, buf);
        }
        const val = args[argIndex];
        const numVal = typeof val === 'number' && !Number.isNaN(val) ? val : NaN;
        const lastBarKey = `arg_bar_${argIndex}`;
        if (ctx.state.get(lastBarKey) === this.currentBarIndex) {
          buf.update(numVal);
        } else {
          buf.push(numVal);
          ctx.state.set(lastBarKey, this.currentBarIndex);
        }
        return buf;
      }
      return this.closeSeries;
    };

    switch (fn) {
      case 'sma':
        return TechnicalAnalysis.sma(getSourceBuffer(0), args[1] ?? namedArgs['length'] ?? 14);
      case 'ema':
        return TechnicalAnalysis.ema(getSourceBuffer(0), args[1] ?? namedArgs['length'] ?? 14, ctx);
      case 'rma':
        return TechnicalAnalysis.rma(getSourceBuffer(0), args[1] ?? namedArgs['length'] ?? 14, ctx);
      case 'wma':
        return TechnicalAnalysis.wma(getSourceBuffer(0), args[1] ?? namedArgs['length'] ?? 14);
      case 'alma':
        return TechnicalAnalysis.alma(getSourceBuffer(0), args[1] ?? 9, args[2] ?? 0.85, args[3] ?? 6);
      case 'hma':
        return TechnicalAnalysis.hma(getSourceBuffer(0), args[1] ?? 14, ctx);
      case 'swma':
        return TechnicalAnalysis.swma(getSourceBuffer(0));
      case 'vwma':
        return TechnicalAnalysis.vwma(getSourceBuffer(0), this.volumeSeries, args[1] ?? 14);

      case 'rsi':
        return TechnicalAnalysis.rsi(getSourceBuffer(0), args[1] ?? namedArgs['length'] ?? 14, ctx);
      case 'macd':
        return TechnicalAnalysis.macd(
          getSourceBuffer(0),
          args[1] ?? namedArgs['fast'] ?? 12,
          args[2] ?? namedArgs['slow'] ?? 26,
          args[3] ?? namedArgs['signal'] ?? 9,
          ctx
        );
      case 'stoch':
        return TechnicalAnalysis.stoch(this.closeSeries, this.highSeries, this.lowSeries, args[3] ?? 14);
      case 'cci':
        return TechnicalAnalysis.cci(getSourceBuffer(0), args[1] ?? 20);
      case 'cmo':
        return TechnicalAnalysis.cmo(getSourceBuffer(0), args[1] ?? 14);
      case 'mom':
        return TechnicalAnalysis.mom(getSourceBuffer(0), args[1] ?? 10);
      case 'roc':
        return TechnicalAnalysis.roc(getSourceBuffer(0), args[1] ?? 10);

      case 'bb':
        return TechnicalAnalysis.bb(getSourceBuffer(0), args[1] ?? 20, args[2] ?? 2);
      case 'bbw':
        return TechnicalAnalysis.bbw(getSourceBuffer(0), args[1] ?? 20, args[2] ?? 2);
      case 'tr':
        return TechnicalAnalysis.tr(this.highSeries, this.lowSeries, this.closeSeries);
      case 'atr':
        return TechnicalAnalysis.atr(this.highSeries, this.lowSeries, this.closeSeries, args[0] ?? 14, ctx);
      case 'supertrend':
        return TechnicalAnalysis.supertrend(this.highSeries, this.lowSeries, this.closeSeries, args[0] ?? 3, args[1] ?? 10, ctx);
      case 'kc':
        return TechnicalAnalysis.kc(this.highSeries, this.lowSeries, this.closeSeries, args[0] ?? 20, args[1] ?? 2, true, ctx);

      case 'stdev':
        return TechnicalAnalysis.stdev(getSourceBuffer(0), args[1] ?? 14);
      case 'variance':
        return TechnicalAnalysis.variance(getSourceBuffer(0), args[1] ?? 14);
      case 'correlation':
        return TechnicalAnalysis.correlation(getSourceBuffer(0), getSourceBuffer(1), args[2] ?? 14);

      case 'highest':
        return args.length === 1
          ? TechnicalAnalysis.highest(this.highSeries, args[0] ?? 14)
          : TechnicalAnalysis.highest(getSourceBuffer(0), args[1] ?? 14);
      case 'lowest':
        return args.length === 1
          ? TechnicalAnalysis.lowest(this.lowSeries, args[0] ?? 14)
          : TechnicalAnalysis.lowest(getSourceBuffer(0), args[1] ?? 14);
      case 'highestbars':
        return args.length === 1
          ? TechnicalAnalysis.highestbars(this.highSeries, args[0] ?? 14)
          : TechnicalAnalysis.highestbars(getSourceBuffer(0), args[1] ?? 14);
      case 'lowestbars':
        return args.length === 1
          ? TechnicalAnalysis.lowestbars(this.lowSeries, args[0] ?? 14)
          : TechnicalAnalysis.lowestbars(getSourceBuffer(0), args[1] ?? 14);
      case 'change':
        return TechnicalAnalysis.change(getSourceBuffer(0), args[1] ?? 1);
      case 'cum':
        return TechnicalAnalysis.cum(getSourceBuffer(0), ctx);

      case 'crossover':
        return TechnicalAnalysis.crossover(getSourceBuffer(0), getSourceBuffer(1));
      case 'crossunder':
        return TechnicalAnalysis.crossunder(getSourceBuffer(0), getSourceBuffer(1));
      case 'cross':
        return TechnicalAnalysis.cross(getSourceBuffer(0), getSourceBuffer(1));
      case 'rising':
        return TechnicalAnalysis.rising(getSourceBuffer(0), args[1] ?? 1);
      case 'falling':
        return TechnicalAnalysis.falling(getSourceBuffer(0), args[1] ?? 1);
      case 'pivothigh':
        return TechnicalAnalysis.pivothigh(getSourceBuffer(0), args[1] ?? 5, args[2] ?? 5);
      case 'pivotlow':
        return TechnicalAnalysis.pivotlow(getSourceBuffer(0), args[1] ?? 5, args[2] ?? 5);
      case 'sar':
        return TechnicalAnalysis.sar(this.highSeries, this.lowSeries, args[0] ?? 0.02, args[1] ?? 0.02, args[2] ?? 0.2, ctx);
      case 'vwap':
        return TechnicalAnalysis.vwap(this.hlc3Series, this.volumeSeries, ctx);
      case 'obv':
        return TechnicalAnalysis.obv(this.closeSeries, this.volumeSeries, ctx);
      case 'mfi':
        return TechnicalAnalysis.mfi(this.hlc3Series, this.volumeSeries, args[0] ?? 14);
      case 'cog':
        return TechnicalAnalysis.cog(getSourceBuffer(0), args[1] ?? namedArgs['length'] ?? 10);
      case 'tsi':
        return TechnicalAnalysis.tsi(
          getSourceBuffer(0),
          args[1] ?? namedArgs['short'] ?? 13,
          args[2] ?? namedArgs['long'] ?? 25,
          ctx
        );
      case 'dmi':
        return TechnicalAnalysis.dmi(
          this.highSeries,
          this.lowSeries,
          this.closeSeries,
          args[0] ?? namedArgs['diLength'] ?? 14,
          args[1] ?? namedArgs['adxSmooth'] ?? 14,
          ctx
        );
      case 'adx':
        return TechnicalAnalysis.adx(
          this.highSeries,
          this.lowSeries,
          this.closeSeries,
          args[0] ?? namedArgs['diLength'] ?? 14,
          args[1] ?? namedArgs['adxSmooth'] ?? 14,
          ctx
        );
    }

    return NaN;
  }

  private executeStrategyFunction(callee: string, args: any[], namedArgs: Record<string, any>): any {
    const fn = callee.replace('strategy.', '');
    switch (fn) {
      case 'entry': {
        const id = args[0];
        const direction = (args[1] === 'long' || args[1] === 1 || namedArgs['direction'] === 'long') ? 'long' : 'short';
        const qty = args[2] ?? namedArgs['qty'];
        const limit = args[3] ?? namedArgs['limit'];
        const stop = args[4] ?? namedArgs['stop'];
        const comment = args[5] ?? namedArgs['comment'];
        this.broker.entry(id, direction, qty, limit, stop, comment);
        return;
      }
      case 'close': {
        const id = args[0];
        const comment = args[1] ?? namedArgs['comment'];
        const qty = args[2] ?? namedArgs['qty'];
        this.broker.close(id, comment, qty);
        return;
      }
      case 'close_all': {
        const comment = args[0] ?? namedArgs['comment'];
        this.broker.close_all(comment);
        return;
      }
      case 'exit': {
        const id = args[0];
        const fromEntry = args[1] ?? namedArgs['from_entry'];
        const qty = namedArgs['qty'] ?? (typeof args[2] === 'number' ? args[2] : undefined);
        const profit = namedArgs['profit'] ?? args[3];
        const limit = namedArgs['limit'] ?? args[4];
        const loss = namedArgs['loss'] ?? args[5];
        const stop = namedArgs['stop'] ?? args[6];
        const trailPoints = namedArgs['trail_points'];
        const trailOffset = namedArgs['trail_offset'];
        const trailPrice = namedArgs['trail_price'];
        const comment = namedArgs['comment'];
        this.broker.exit(id, fromEntry, qty, profit, limit, loss, stop, trailPoints, trailOffset, comment, trailPrice);
        return;
      }
    }
  }

  private executeUserFunction(name: string, args: any[], callArgs: any[] = []): any {
    const decl = this.userFunctions.get(name);
    if (!decl) return undefined;

    // Save shadowed aliases & bind parameters
    const prevAliases = new Map<string, SeriesBuffer<any> | undefined>();
    const prevLocalValues = new Map<string, any>();

    decl.params.forEach((param: any, idx: number) => {
      prevAliases.set(param.name, this.seriesAliases.get(param.name));
      const rawExpr = callArgs[idx]?.value;
      if (rawExpr && rawExpr.type === 'Identifier') {
        const buf = this.resolveSeriesBuffer(rawExpr);
        this.seriesAliases.set(param.name, buf);
      } else {
        this.seriesAliases.delete(param.name);
        prevLocalValues.set(param.name, this.varState.get(param.name));
        this.varState.set(param.name, args[idx] !== undefined ? args[idx] : null);
      }
    });

    try {
      if (Array.isArray(decl.body)) {
        let lastVal: any = undefined;
        for (const s of decl.body) {
          if (s.type === 'ReturnStatement') {
            return s.value ? this.evaluateExpression(s.value) : undefined;
          }
          if (s.type === 'ExpressionStatement') {
            lastVal = this.evaluateExpression((s as any).expression);
          } else {
            lastVal = this.executeStatement(s);
          }
        }
        return lastVal;
      } else {
        return this.evaluateExpression(decl.body);
      }
    } finally {
      // Restore aliases & local bindings
      for (const [k, oldAlias] of prevAliases.entries()) {
        if (oldAlias) this.seriesAliases.set(k, oldAlias);
        else this.seriesAliases.delete(k);
      }
      for (const [k, oldVal] of prevLocalValues.entries()) {
        if (oldVal !== undefined) this.varState.set(k, oldVal);
        else this.varState.delete(k);
      }
    }
  }

  // --- Identifier Resolution ---

  private resolveIdentifier(name: string): any {
    // 1. Built-in series
    if (name === 'open') return this.openSeries.get(0);
    if (name === 'high') return this.highSeries.get(0);
    if (name === 'low') return this.lowSeries.get(0);
    if (name === 'close') return this.closeSeries.get(0);
    if (name === 'volume') return this.volumeSeries.get(0);
    if (name === 'time') return this.timeSeries.get(0);
    if (name === 'bar_index') return this.currentBarIndex;

    // Time built-ins
    if (name === 'year') return new Date(this.currentBar?.time ?? 0).getUTCFullYear();
    if (name === 'month') return new Date(this.currentBar?.time ?? 0).getUTCMonth() + 1;
    if (name === 'dayofmonth') return new Date(this.currentBar?.time ?? 0).getUTCDate();
    if (name === 'dayofweek') {
      return new Date(this.currentBar?.time ?? 0).getUTCDay() + 1;
    }
    if (name === 'hour') return new Date(this.currentBar?.time ?? 0).getUTCHours();
    if (name === 'minute') return new Date(this.currentBar?.time ?? 0).getUTCMinutes();
    if (name === 'second') return new Date(this.currentBar?.time ?? 0).getUTCSeconds();

    if (name === 'hl2') return this.hl2Series.get(0);
    if (name === 'hlc3') return this.hlc3Series.get(0);
    if (name === 'ohlc4') return this.ohlc4Series.get(0);

    // 2. Barstate
    if (name === 'barstate') {
      return {
        isfirst: this.isFirstBar,
        islast: this.isLastBar,
        ishistory: !this.isLastBar,
        isrealtime: this.isLastBar,
        isnew: this.isNewBar,
        isconfirmed: this.isBarConfirmed,
      };
    }

    // 3. Syminfo & Timeframe
    if (name === 'syminfo') {
      return {
        ticker: this.options.symbol || 'BTCUSDT',
        tickerid: this.options.symbol || 'BTCUSDT',
        prefix: 'BINANCE',
        root: 'BTC',
        pointvalue: 1,
        mintick: 0.01,
        timezone: 'UTC',
      };
    }

    if (name === 'timeframe') {
      return {
        period: this.options.timeframe || '15',
        isintraday: true,
        isdaily: false,
        isweekly: false,
        ismonthly: false,
      };
    }

    // 4. Built-in Namespaces
    if (name === 'map') {
      return PineMap;
    }
    if (name === 'barmerge') {
      return {
        gaps_on: 'gaps_on',
        gaps_off: 'gaps_off',
        lookahead_on: 'lookahead_on',
        lookahead_off: 'lookahead_off',
      };
    }
    if (name === 'color') {
      return PineColor;
    }
    if (name === 'math') {
      return PineMath;
    }
    if (name === 'str') {
      return PineStr;
    }
    if (name === 'array') {
      return PineArray;
    }
    if (name === 'line') {
      return {
        style_solid: 'solid',
        style_dashed: 'dashed',
        style_dotted: 'dotted',
        style_arrow_left: 'arrow_left',
        style_arrow_right: 'arrow_right',
        style_arrow_both: 'arrow_both',
      };
    }
    if (name === 'extend') {
      return {
        none: 'none',
        left: 'left',
        right: 'right',
        both: 'both',
      };
    }
    if (name === 'xloc') {
      return {
        bar_index: 'bar_index',
        bar_time: 'bar_time',
      };
    }
    if (name === 'text') {
      return {
        align_left: 'left',
        align_center: 'center',
        align_right: 'right',
      };
    }
    if (name === 'label') {
      return {
        style_label_down: 'label_down',
        style_label_up: 'label_up',
        style_label_left: 'label_left',
        style_label_right: 'label_right',
        style_none: 'none',
      };
    }
    if (name === 'shape') {
      return {
        labeldown: 'label_down',
        labelup: 'label_up',
        circle: 'circle',
        cross: 'cross',
        triangleup: 'triangleup',
        triangledown: 'triangledown',
        arrowup: 'arrowup',
        arrowdown: 'arrowdown',
        square: 'square',
        diamond: 'diamond',
      };
    }
    if (name === 'location') {
      return {
        abovebar: 'abovebar',
        belowbar: 'belowbar',
        top: 'top',
        bottom: 'bottom',
        absolute: 'absolute',
      };
    }
    if (name === 'size') {
      return {
        auto: 'auto',
        tiny: 'tiny',
        small: 'small',
        normal: 'normal',
        large: 'large',
        huge: 'huge',
      };
    }
    if (name === 'plot') {
      return {
        style_line: 0,
        style_histogram: 1,
        style_cross: 3,
        style_area: 4,
        style_columns: 5,
        style_circles: 6,
        style_linebr: 0,
        style_stepline: 9,
      };
    }
    if (name === 'display') {
      return {
        none: 0,
        all: 1,
        pane: 2,
        data_window: 4,
        status_line: 8,
        price_scale: 16,
      };
    }
    if (name === 'position') {
      return {
        top_left: 'top_left',
        top_center: 'top_center',
        top_right: 'top_right',
        middle_left: 'middle_left',
        middle_center: 'middle_center',
        middle_right: 'middle_right',
        bottom_left: 'bottom_left',
        bottom_center: 'bottom_center',
        bottom_right: 'bottom_right',
      };
    }
    if (name === 'hline') {
      return {
        style_solid: 0,
        style_dashed: 1,
        style_dotted: 2,
      };
    }
    if (name === 'ta') {
      return new Proxy(TechnicalAnalysis, {
        get: (target, prop) => {
          if (prop === 'obv') {
            const ctx = this.getOrCreateCallSiteContext('builtin_ta_obv');
            return TechnicalAnalysis.obv(this.closeSeries, this.volumeSeries, ctx);
          }
          return (target as any)[prop];
        },
      });
    }

    // 5. Series alias, var state, or user series
    if (this.seriesAliases.has(name)) {
      return this.seriesAliases.get(name)!.get(0);
    }
    if (this.varState.has(name)) {
      return this.varState.get(name);
    }
    if (this.varipState.has(name)) {
      return this.varipState.get(name);
    }
    if (this.userSeries.has(name)) {
      return this.userSeries.get(name)!.get(0);
    }

    return null;
  }

  private resolveSeriesBuffer(expr: Expression): SeriesBuffer<number> {
    if (expr.type === 'Identifier') {
      const name = (expr as Identifier).name;
      if (this.seriesAliases.has(name)) {
        return this.seriesAliases.get(name)!;
      }
      if (name === 'open') return this.openSeries;
      if (name === 'high') return this.highSeries;
      if (name === 'low') return this.lowSeries;
      if (name === 'close') return this.closeSeries;
      if (name === 'volume') return this.volumeSeries;
      if (name === 'time') return this.timeSeries;
      if (name === 'hl2') return this.hl2Series;
      if (name === 'hlc3') return this.hlc3Series;
      if (name === 'ohlc4') return this.ohlc4Series;

      let s = this.userSeries.get(name);
      if (!s) {
        s = new SeriesBuffer<number>();
        this.userSeries.set(name, s);
      }
      return s;
    }

    if (expr.type === 'TernaryExpression') {
      const t = expr as TernaryExpression;
      const cond = this.evaluateExpression(t.condition);
      return this.resolveSeriesBuffer(Boolean(cond) ? t.consequent : t.alternate);
    }

    // If expression is another expression, evaluate and push to temporary series
    const val = this.evaluateExpression(expr);
    const temp = new SeriesBuffer<number>();
    temp.push(typeof val === 'number' ? val : NaN);
    return temp;
  }

  private setSeriesValue(name: string, value: any): void {
    let s = this.userSeries.get(name);
    if (!s) {
      s = new SeriesBuffer<any>();
      this.userSeries.set(name, s);
    }
    if (this.userSeriesBarIndex.get(name) === this.currentBarIndex) {
      s.update(value);
    } else {
      s.push(value);
      this.userSeriesBarIndex.set(name, this.currentBarIndex);
    }
  }

  private getSeriesValue(name: string): any {
    const s = this.userSeries.get(name);
    return s ? s.get(0) : (this.varState.get(name) ?? null);
  }

  private getOrCreateCallSiteContext(id: string): CallSiteContext {
    let ctx = this.callSiteContexts.get(id);
    if (!ctx) {
      ctx = {
        id,
        buffers: new Map(),
        state: new Map(),
      };
      this.callSiteContexts.set(id, ctx);
    }
    return ctx;
  }

  private getCalleeFullName(expr: Expression): string {
    if (expr.type === 'Identifier') {
      return (expr as Identifier).name;
    }
    if (expr.type === 'MemberAccess') {
      const ma = expr as MemberAccess;
      return `${this.getCalleeFullName(ma.object)}.${ma.property}`;
    }
    return '';
  }

  private plotTypeCounters = new Map<string, number>();
  private getNextPlotId(type: string): string | null {
    const plotsOfType = this.analysis.plots.filter(
      (p) =>
        p.type === type ||
        (type === 'line' &&
          (p.type === 'line' ||
            p.type === 'histogram' ||
            p.type === 'cross' ||
            p.type === 'area' ||
            p.type === 'circles' ||
            p.type === 'columns'))
    );
    if (plotsOfType.length === 0) return null;
    const count = this.plotTypeCounters.get(type) ?? 0;
    const p = plotsOfType[count % plotsOfType.length];
    this.plotTypeCounters.set(type, count + 1);
    return p.id;
  }
}
