/**
 * TradingOpen Pine Script Semantic Analyzer
 * Extracts headers, inputs, plots, hlines, fills, and validates AST.
 */

import {
  Program,
  Statement,
  Expression,
  VariableDeclaration,
  CallExpression,
  Literal,
  Identifier,
  MemberAccess,
  AssignmentStatement,
} from './ast';
import {
  PineInputDef,
  PineInputType,
  PinePlotDef,
  PinePlotType,
  PineHlineDef,
  PineFillDef,
  PineDiagnostic,
} from './types';

export interface AnalyzedHeader {
  type: 'indicator' | 'strategy' | 'library';
  title: string;
  shortTitle: string;
  overlay: boolean;
  precision?: number;
  format?: 'price' | 'volume' | 'inherit';
  strategyParams?: {
    initialCapital?: number;
    defaultQtyType?: 'fixed' | 'percent_of_equity' | 'cash';
    defaultQtyValue?: number;
    commissionType?: 'percent' | 'cash_per_contract' | 'cash_per_order';
    commissionValue?: number;
    slippage?: number;
    pyramiding?: number;
  };
}

export interface AnalysisResult {
  header: AnalyzedHeader;
  inputs: PineInputDef[];
  plots: PinePlotDef[];
  hlines: PineHlineDef[];
  fills: PineFillDef[];
  diagnostics: PineDiagnostic[];
  userFunctions: Set<string>;
  declaredVariables: Set<string>;
}

export class Analyzer {
  private program: Program;
  private diagnostics: PineDiagnostic[] = [];
  private header: AnalyzedHeader = {
    type: 'indicator',
    title: 'Custom Script',
    shortTitle: 'Script',
    overlay: false,
  };
  private inputs: PineInputDef[] = [];
  private plots: PinePlotDef[] = [];
  private hlines: PineHlineDef[] = [];
  private fills: PineFillDef[] = [];
  private userFunctions = new Set<string>();
  private declaredVariables = new Set<string>();
  private plotCounter = 0;
  private hlineCounter = 0;
  private fillCounter = 0;

  constructor(program: Program) {
    this.program = program;
  }

  public analyze(): AnalysisResult {
    // 1. First pass: find header call (indicator or strategy or study)
    this.extractHeader();

    // 2. Second pass: scan statements for declarations, inputs, plots, user functions
    for (const stmt of this.program.body) {
      this.analyzeStatement(stmt);
    }

    return {
      header: this.header,
      inputs: this.inputs,
      plots: this.plots,
      hlines: this.hlines,
      fills: this.fills,
      diagnostics: this.diagnostics,
      userFunctions: this.userFunctions,
      declaredVariables: this.declaredVariables,
    };
  }

  private extractHeader(): void {
    for (const stmt of this.program.body) {
      if (stmt.type === 'ExpressionStatement' && stmt.expression.type === 'CallExpression') {
        const call = stmt.expression as CallExpression;
        const calleeName = this.getCalleeName(call.callee);

        if (calleeName === 'indicator' || calleeName === 'strategy' || calleeName === 'study') {
          const type = calleeName === 'strategy' ? 'strategy' : 'indicator';
          let title = 'Custom Script';
          let shortTitle = 'Script';
          let overlay = false;
          let precision: number | undefined;

          // Process args
          call.args.forEach((arg, idx) => {
            if (arg.name === 'title' || (idx === 0 && !arg.name)) {
              title = this.extractLiteralString(arg.value) || title;
            } else if (arg.name === 'shorttitle' || (idx === 1 && !arg.name && typeof this.extractLiteralString(arg.value) === 'string')) {
              shortTitle = this.extractLiteralString(arg.value) || shortTitle;
            } else if (arg.name === 'overlay' || (idx === 1 && typeof this.extractLiteralBoolean(arg.value) === 'boolean')) {
              const val = this.extractLiteralBoolean(arg.value);
              if (val !== undefined) overlay = val;
            } else if (arg.name === 'precision') {
              const num = this.extractLiteralNumber(arg.value);
              if (num !== undefined) precision = num;
            }
          });

          let strategyParams: any = undefined;
          if (type === 'strategy') {
            strategyParams = {
              initialCapital: 100000,
              defaultQtyType: 'cash',
              defaultQtyValue: 1000,
              commissionType: 'percent',
              commissionValue: 0.1,
              slippage: 0,
              pyramiding: 1,
            };

            for (const arg of call.args) {
              if (arg.name === 'initial_capital') {
                const v = this.extractLiteralNumber(arg.value);
                if (v !== undefined) strategyParams.initialCapital = v;
              } else if (arg.name === 'commission_value') {
                const v = this.extractLiteralNumber(arg.value);
                if (v !== undefined) strategyParams.commissionValue = v;
              } else if (arg.name === 'slippage') {
                const v = this.extractLiteralNumber(arg.value);
                if (v !== undefined) strategyParams.slippage = v;
              } else if (arg.name === 'pyramiding') {
                const v = this.extractLiteralNumber(arg.value);
                if (v !== undefined) strategyParams.pyramiding = v;
              }
            }
          }

          this.header = {
            type,
            title,
            shortTitle: shortTitle || title,
            overlay,
            precision,
            strategyParams,
          };
          break;
        }
      }
    }
  }

  private analyzeStatement(stmt: Statement): void {
    switch (stmt.type) {
      case 'VariableDeclaration': {
        const decl = stmt as VariableDeclaration;
        for (const name of decl.names) {
          this.declaredVariables.add(name);
        }

        // Check if init is an input.* call
        if (decl.init.type === 'CallExpression') {
          const call = decl.init as CallExpression;
          if (this.isInputCall(call)) {
            const inputDef = this.extractInputDef(decl.names[0], call);
            if (inputDef) {
              this.inputs.push(inputDef);
            }
          }
        }

        // Check nested expressions for plot/hline/etc.
        this.analyzeExpression(decl.init);
        break;
      }

      case 'AssignmentStatement': {
        const assign = stmt as AssignmentStatement;
        this.analyzeExpression(assign.value);
        break;
      }

      case 'FunctionDeclaration': {
        this.userFunctions.add(stmt.name);
        break;
      }

      case 'ExpressionStatement': {
        this.analyzeExpression(stmt.expression);
        break;
      }

      case 'IfStatement': {
        for (const s of stmt.thenBranch) this.analyzeStatement(s);
        if (stmt.elseBranch) {
          for (const s of stmt.elseBranch) this.analyzeStatement(s);
        }
        break;
      }

      case 'ForStatement':
      case 'ForInStatement':
      case 'WhileStatement': {
        for (const s of (stmt as any).body) this.analyzeStatement(s);
        break;
      }

      case 'TypeDeclaration': {
        break;
      }
    }
  }

  private analyzeExpression(expr: Expression): void {
    if (expr.type === 'CallExpression') {
      const call = expr as CallExpression;
      const name = this.getCalleeName(call.callee);

      if (name === 'plot') {
        this.extractPlotDef(call, 'line');
      } else if (name === 'plotshape') {
        this.extractPlotDef(call, 'shape');
      } else if (name === 'plotchar') {
        this.extractPlotDef(call, 'char');
      } else if (name === 'plotarrow') {
        this.extractPlotDef(call, 'arrow_up');
      } else if (name === 'barcolor') {
        this.extractPlotDef(call, 'barcolor');
      } else if (name === 'bgcolor') {
        this.extractPlotDef(call, 'bgcolor');
      } else if (name === 'hline') {
        this.extractHlineDef(call);
      } else if (name === 'fill') {
        this.extractFillDef(call);
      }

      for (const arg of call.args) {
        this.analyzeExpression(arg.value);
      }
    }
  }

  private isInputCall(call: CallExpression): boolean {
    const name = this.getCalleeName(call.callee);
    return name === 'input' || name.startsWith('input.');
  }

  private extractInputDef(varName: string, call: CallExpression): PineInputDef | null {
    const callee = this.getCalleeName(call.callee);
    let type: PineInputType = 'float';

    if (callee === 'input.int') type = 'integer';
    else if (callee === 'input.float') type = 'float';
    else if (callee === 'input.bool') type = 'bool';
    else if (callee === 'input.string') type = 'string';
    else if (callee === 'input.color') type = 'color';
    else if (callee === 'input.source') type = 'source';
    else if (callee === 'input.timeframe' || callee === 'input.resolution') type = 'resolution';
    else if (callee === 'input.symbol') type = 'string';
    else if (callee === 'input.session') type = 'session';

    let defval: any = null;
    let title = varName;
    let minval: number | undefined;
    let maxval: number | undefined;
    let step: number | undefined;
    let options: any[] | undefined;
    let tooltip: string | undefined;
    let group: string | undefined;
    let inline: string | undefined;

    const priceSources = new Set(['open', 'high', 'low', 'close', 'hl2', 'hlc3', 'ohlc4']);

    call.args.forEach((arg, idx) => {
      if (arg.name === 'defval' || (idx === 0 && !arg.name)) {
        if (
          (callee === 'input' || callee === 'input.source' || type === 'source') &&
          arg.value.type === 'Identifier' &&
          priceSources.has((arg.value as Identifier).name)
        ) {
          type = 'source';
          defval = (arg.value as Identifier).name;
        } else if (type === 'source' && arg.value.type === 'Identifier') {
          defval = (arg.value as any).name;
        } else if (type === 'color') {
          defval = this.extractLiteralColorOrString(arg.value) ?? null;
        } else {
          defval = this.extractLiteralValue(arg.value) ?? this.extractLiteralColorOrString(arg.value) ?? null;
        }
        if (callee === 'input' && defval !== null && type !== 'source') {
          if (typeof defval === 'boolean') type = 'bool';
          else if (Number.isInteger(defval)) type = 'integer';
          else if (typeof defval === 'number') type = 'float';
          else if (typeof defval === 'string') {
            if (defval.startsWith('#')) type = 'color';
            else type = 'string';
          }
        }
      } else if (arg.name === 'title' || (idx === 1 && !arg.name && typeof this.extractLiteralValue(arg.value) === 'string')) {
        const val = this.extractLiteralString(arg.value);
        if (val !== undefined) title = val;
      } else if (arg.name === 'options' && arg.value.type === 'ArrayLiteral') {
        options = (arg.value as any).elements
          .map((el: Expression) => this.extractLiteralValue(el))
          .filter((v: any) => v !== null && v !== undefined);
      } else if (arg.name === 'minval') {
        minval = this.extractLiteralNumber(arg.value);
      } else if (arg.name === 'maxval') {
        maxval = this.extractLiteralNumber(arg.value);
      } else if (arg.name === 'step') {
        step = this.extractLiteralNumber(arg.value);
      } else if (arg.name === 'tooltip') {
        tooltip = this.extractLiteralString(arg.value);
      } else if (arg.name === 'group') {
        group = this.extractLiteralString(arg.value);
      } else if (arg.name === 'inline') {
        inline = this.extractLiteralString(arg.value);
      }
    });

    if (defval === null) {
      if (type === 'integer' || type === 'float') defval = 0;
      else if (type === 'bool') defval = false;
      else if (type === 'string') defval = '';
      else if (type === 'color') defval = '#2196F3';
      else if (type === 'source') defval = 'close';
    }

    return {
      id: varName,
      name: title,
      title,
      type,
      default: defval,
      value: defval,
      minval,
      maxval,
      step,
      options,
      tooltip,
      group,
      inline,
    };
  }

  private extractPlotDef(call: CallExpression, type: PinePlotType): void {
    this.plotCounter++;
    const id = `plot_${this.plotCounter}`;
    let resolvedType: PinePlotType = type;
    let title = `Plot ${this.plotCounter}`;
    let color: string | undefined;
    let linewidth: number = 1;
    let style: number | undefined;
    let display: number | undefined;
    let join: boolean | undefined;
    let location: 'abovebar' | 'belowbar' | 'top' | 'bottom' | 'absolute' | undefined;
    let shape: string | undefined;
    let char: string | undefined;
    let text: string | undefined;

    call.args.forEach((arg, idx) => {
      if (arg.name === 'title') {
        title = this.extractLiteralString(arg.value) || title;
      } else if (arg.name === 'color') {
        color = this.extractLiteralColorOrString(arg.value);
      } else if (arg.name === 'linewidth') {
        linewidth = this.extractLiteralNumber(arg.value) || 1;
      } else if (arg.name === 'style') {
        const numStyle = this.extractLiteralNumber(arg.value);
        if (numStyle !== undefined) {
          style = numStyle;
        } else {
          const styleStr = this.getCalleeName(arg.value);
          if (styleStr.includes('histogram')) {
            resolvedType = 'histogram';
            style = 1;
          } else if (styleStr.includes('columns')) {
            resolvedType = 'columns';
            style = 5;
          } else if (styleStr.includes('area')) {
            resolvedType = 'area';
            style = 4;
          } else if (styleStr.includes('circles')) {
            resolvedType = 'circles';
            style = 6;
          } else if (styleStr.includes('cross')) {
            resolvedType = 'cross';
            style = 3;
          } else if (styleStr.includes('linebr')) {
            resolvedType = 'line';
            style = 0;
            join = false;
          } else if (styleStr.includes('stepline')) {
            resolvedType = 'line';
            style = 9;
          }
        }
      } else if (arg.name === 'display') {
        const dispNum = this.extractLiteralNumber(arg.value);
        if (dispNum !== undefined) {
          display = dispNum;
        } else {
          const dispStr = this.getCalleeName(arg.value);
          if (dispStr.includes('none')) display = 0;
        }
      } else if (arg.name === 'location') {
        const locStr = this.getCalleeName(arg.value);
        if (locStr.includes('abovebar')) location = 'abovebar';
        else if (locStr.includes('belowbar')) location = 'belowbar';
        else if (locStr.includes('top')) location = 'top';
        else if (locStr.includes('bottom')) location = 'bottom';
        else location = 'absolute';
      } else if (arg.name === 'char') {
        char = this.extractLiteralString(arg.value);
      } else if (arg.name === 'text') {
        text = this.extractLiteralString(arg.value);
      } else if (idx === 1 && !arg.name && type === 'line') {
        // plot(series, title)
        const t = this.extractLiteralString(arg.value);
        if (t) title = t;
      }
    });

    this.plots.push({
      id,
      title,
      type: resolvedType,
      color,
      linewidth,
      style,
      display,
      join,
      location,
      shape,
      char,
      text,
    });
  }

  private extractHlineDef(call: CallExpression): void {
    this.hlineCounter++;
    const id = `hline_${this.hlineCounter}`;
    let price = 0;
    let title = `HLine ${this.hlineCounter}`;
    let color = '#787B86';
    let linestyle: string | undefined;
    let linewidth: number = 1;

    call.args.forEach((arg, idx) => {
      if (arg.name === 'price' || (idx === 0 && !arg.name)) {
        price = this.extractLiteralNumber(arg.value) || 0;
      } else if (arg.name === 'title' || (idx === 1 && !arg.name && typeof this.extractLiteralValue(arg.value) === 'string')) {
        title = this.extractLiteralString(arg.value) || title;
      } else if (arg.name === 'color') {
        color = this.extractLiteralColorOrString(arg.value) || color;
      } else if (arg.name === 'linestyle') {
        linestyle = this.getCalleeName(arg.value);
      } else if (arg.name === 'linewidth') {
        linewidth = this.extractLiteralNumber(arg.value) || 1;
      }
    });

    this.hlines.push({
      id,
      price,
      title,
      color,
      linestyle,
      linewidth,
    });
  }

  private extractFillDef(call: CallExpression): void {
    this.fillCounter++;
    const id = `fill_${this.fillCounter}`;
    let plot1 = '';
    let plot2 = '';
    let color = '#2196F3';
    let title = `Fill ${this.fillCounter}`;

    call.args.forEach((arg, idx) => {
      if (arg.name === 'plot1' || idx === 0) {
        plot1 = this.getCalleeName(arg.value);
      } else if (arg.name === 'plot2' || idx === 1) {
        plot2 = this.getCalleeName(arg.value);
      } else if (arg.name === 'color' || idx === 2) {
        color = this.extractLiteralColorOrString(arg.value) || color;
      } else if (arg.name === 'title') {
        title = this.extractLiteralString(arg.value) || title;
      }
    });

    this.fills.push({
      id,
      plot1,
      plot2,
      color,
      title,
    });
  }

  // --- Helpers ---

  private getCalleeName(expr: Expression): string {
    if (expr.type === 'Identifier') {
      return (expr as Identifier).name;
    }
    if (expr.type === 'MemberAccess') {
      const ma = expr as MemberAccess;
      return `${this.getCalleeName(ma.object)}.${ma.property}`;
    }
    return '';
  }

  private extractLiteralValue(expr: Expression): any {
    if (expr.type === 'Literal') {
      return (expr as Literal).value;
    }
    return null;
  }

  private extractLiteralString(expr: Expression): string | undefined {
    if (expr.type === 'Literal' && typeof (expr as Literal).value === 'string') {
      return (expr as Literal).value as string;
    }
    return undefined;
  }

  private extractLiteralNumber(expr: Expression): number | undefined {
    if (expr.type === 'Literal' && typeof (expr as Literal).value === 'number') {
      return (expr as Literal).value as number;
    }
    if (expr.type === 'UnaryExpression') {
      const u = expr as any;
      if (u.operator === '-' && u.argument.type === 'Literal') {
        return -(u.argument.value as number);
      }
    }
    return undefined;
  }

  private extractLiteralBoolean(expr: Expression): boolean | undefined {
    if (expr.type === 'Literal' && typeof (expr as Literal).value === 'boolean') {
      return (expr as Literal).value as boolean;
    }
    return undefined;
  }

  private extractLiteralColorOrString(expr: Expression): string | undefined {
    if (expr.type === 'Literal') {
      const val = (expr as Literal).value;
      if (typeof val === 'string') return val;
    }
    if (expr.type === 'TernaryExpression') {
      const t = expr as any;
      return (
        this.extractLiteralColorOrString(t.consequent) ||
        this.extractLiteralColorOrString(t.alternate)
      );
    }
    if (expr.type === 'CallExpression') {
      const call = expr as CallExpression;
      const callee = this.getCalleeName(call.callee);
      if ((callee === 'color.new' || callee === 'color.rgb') && call.args.length > 0) {
        if (callee === 'color.new') {
          return this.extractLiteralColorOrString(call.args[0].value);
        }
      }
    }
    if (expr.type === 'MemberAccess') {
      const ma = expr as MemberAccess;
      if (ma.object.type === 'Identifier' && (ma.object as Identifier).name === 'color') {
        const colorMap: Record<string, string> = {
          red: '#FF5252',
          green: '#4CAF50',
          blue: '#2196F3',
          yellow: '#FFEB3B',
          orange: '#FF9800',
          purple: '#9C27B0',
          teal: '#009688',
          navy: '#1A237E',
          maroon: '#880E4F',
          olive: '#827717',
          lime: '#00E676',
          aqua: '#00E5FF',
          fuchsia: '#E040FB',
          black: '#000000',
          white: '#FFFFFF',
          gray: '#787B86',
          silver: '#B2B5BE',
        };
        return colorMap[ma.property] || ma.property;
      }
    }
    return undefined;
  }
}
