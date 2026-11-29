/**
 * TradingOpen Pine Script Recursive Descent & Pratt Parser
 */

import { Token, TokenType } from './lexer';
import {
  Program,
  Statement,
  Expression,
  VariableDeclaration,
  AssignmentStatement,
  FunctionDeclaration,
  IfStatement,
  SwitchStatement,
  SwitchExpression,
  ImportStatement,
  ForStatement,
  ForInStatement,
  WhileStatement,
  TypeDeclaration,
  TypeField,
  ExpressionStatement,
  ReturnStatement,
  BreakStatement,
  ContinueStatement,
  Literal,
  Identifier,
  MemberAccess,
  CallExpression,
  IndexExpression,
  UnaryExpression,
  BinaryExpression,
  TernaryExpression,
  TupleExpression,
  ArrayLiteral,
  IfExpression,
  CallArg,
  FunctionParam,
  SwitchCase,
} from './ast';
import { PineDiagnostic } from './types';

// Operator Precedence
const PRECEDENCE = {
  NONE: 0,
  TERNARY: 1,      // ?:
  OR: 2,           // or
  AND: 3,          // and
  EQUALITY: 4,     // == !=
  RELATIONAL: 5,   // < <= > >=
  ADDITIVE: 6,     // + -
  MULTIPLICATIVE: 7,// * / %
  UNARY: 8,        // - + not !
  POSTFIX: 9,      // call(), index[], .prop
};

// Pine v4 built-in indicators mapped to v5/v6 ta.*
const V4_TO_TA_MAP: Record<string, string> = {
  sma: 'ta.sma',
  ema: 'ta.ema',
  rsi: 'ta.rsi',
  macd: 'ta.macd',
  bb: 'ta.bb',
  bbw: 'ta.bbw',
  atr: 'ta.atr',
  crossover: 'ta.crossover',
  crossunder: 'ta.crossunder',
  cross: 'ta.cross',
  rising: 'ta.rising',
  falling: 'ta.falling',
  highest: 'ta.highest',
  lowest: 'ta.lowest',
  highestbars: 'ta.highestbars',
  lowestbars: 'ta.lowestbars',
  change: 'ta.change',
  cum: 'ta.cum',
  stoch: 'ta.stoch',
  pivothigh: 'ta.pivothigh',
  pivotlow: 'ta.pivotlow',
  supertrend: 'ta.supertrend',
  wma: 'ta.wma',
  alma: 'ta.alma',
  hma: 'ta.hma',
  rma: 'ta.rma',
  vwap: 'ta.vwap',
  valuewhen: 'ta.valuewhen',
  barssince: 'ta.barssince',
  stdev: 'ta.stdev',
  variance: 'ta.variance',
  correlation: 'ta.correlation',
  tr: 'ta.tr',
  sar: 'ta.sar',
  cci: 'ta.cci',
  mfi: 'ta.mfi',
  tsi: 'ta.tsi',
  mom: 'ta.mom',
  roc: 'ta.roc',
};

// Pine v4 math functions mapped to math.*
const V4_TO_MATH_MAP: Record<string, string> = {
  abs: 'math.abs',
  round: 'math.round',
  ceil: 'math.ceil',
  floor: 'math.floor',
  max: 'math.max',
  min: 'math.min',
  pow: 'math.pow',
  sqrt: 'math.sqrt',
  log: 'math.log',
  log10: 'math.log10',
  exp: 'math.exp',
  sign: 'math.sign',
  sin: 'math.sin',
  cos: 'math.cos',
  tan: 'math.tan',
  asin: 'math.asin',
  acos: 'math.acos',
  atan: 'math.atan',
};

export class Parser {
  private tokens: Token[];
  private pos: number = 0;
  private version: 4 | 5 | 6;
  public diagnostics: PineDiagnostic[] = [];

  constructor(tokens: Token[], version: 4 | 5 | 6 = 5) {
    this.tokens = tokens;
    this.version = version;
  }

  public parse(): Program {
    const body: Statement[] = [];

    this.skipNewlines();

    while (!this.isAtEnd()) {
      try {
        const stmt = this.parseStatement();
        if (stmt) {
          body.push(stmt);
        }
      } catch (err: any) {
        this.addError(err.message || 'Syntax error', this.peek());
        this.synchronize();
      }
      this.skipNewlines();
    }

    return {
      type: 'Program',
      version: this.version,
      body,
    };
  }

  // --- Statement Parsing ---

  private parseStatement(): Statement | null {
    this.skipNewlines();
    if (this.isAtEnd()) return null;

    const tok = this.peek();

    // Version directive (just consume)
    if (tok.type === TokenType.VERSION_DIRECTIVE) {
      this.advance();
      return null;
    }

    // Import directive: import owner/lib/ver as alias
    if (tok.type === TokenType.IMPORT) {
      return this.parseImportStatement();
    }

    // Control flow keywords
    if (tok.type === TokenType.IF) {
      return this.parseIfStatement();
    }
    if (tok.type === TokenType.SWITCH) {
      return this.parseSwitchStatement();
    }
    if (tok.type === TokenType.FOR) {
      return this.parseForStatement();
    }
    if (tok.type === TokenType.WHILE) {
      return this.parseWhileStatement();
    }
    if (tok.type === TokenType.RETURN) {
      this.advance();
      const val = !this.check(TokenType.NEWLINE) && !this.check(TokenType.EOF) && !this.check(TokenType.DEDENT)
        ? this.parseExpression()
        : undefined;
      this.consumeStatementEnd();
      return { type: 'ReturnStatement', value: val, loc: { line: tok.line, column: tok.column } };
    }
    if (tok.type === TokenType.BREAK) {
      this.advance();
      this.consumeStatementEnd();
      return { type: 'BreakStatement', loc: { line: tok.line, column: tok.column } };
    }
    if (tok.type === TokenType.CONTINUE) {
      this.advance();
      this.consumeStatementEnd();
      return { type: 'ContinueStatement', loc: { line: tok.line, column: tok.column } };
    }

    // Method keyword: method foo(x) => ...
    if (tok.type === TokenType.METHOD) {
      this.advance();
      return this.parseFunctionDeclaration(true);
    }

    // Type declaration: type MyType
    if (tok.type === TokenType.TYPE) {
      return this.parseTypeDeclaration();
    }

    // Variable declaration with var / varip / const: var float x = ...
    if (tok.type === TokenType.VAR || tok.type === TokenType.VARIP || tok.type === TokenType.CONST) {
      return this.parseVariableDeclaration();
    }

    // Tuple destructuring: [a, b, c] = expr
    if (tok.type === TokenType.LBRACKET) {
      // Lookahead to see if this is [a, b] = ...
      if (this.isTupleDestructuringLookahead()) {
        return this.parseTupleDestructuring();
      }
    }

    // Check if it's a type-annotated variable declaration e.g. "int x = 1" or "float y = 2"
    if (this.isTypeAnnotatedDeclaration()) {
      return this.parseVariableDeclaration();
    }

    // Check if it's a function declaration e.g. "f(x) => ..."
    if (this.isFunctionDeclarationLookahead()) {
      return this.parseFunctionDeclaration(false);
    }

    // Check if it's an assignment or expression statement
    return this.parseAssignmentOrExpression();
  }

  private isTupleDestructuringLookahead(): boolean {
    let i = this.pos + 1;
    let depth = 1;
    while (i < this.tokens.length && depth > 0) {
      if (this.tokens[i].type === TokenType.LBRACKET) depth++;
      else if (this.tokens[i].type === TokenType.RBRACKET) depth--;
      i++;
    }
    if (i < this.tokens.length) {
      const nextType = this.tokens[i].type;
      return nextType === TokenType.ASSIGN || nextType === TokenType.REASSIGN;
    }
    return false;
  }

  private parseTupleDestructuring(): VariableDeclaration {
    const startTok = this.consume(TokenType.LBRACKET, 'Expected "["');
    const names: string[] = [];

    while (!this.check(TokenType.RBRACKET) && !this.isAtEnd()) {
      const nameTok = this.consume(TokenType.IDENTIFIER, 'Expected variable name in tuple destructuring');
      names.push(nameTok.value);
      if (this.match(TokenType.COMMA)) {
        continue;
      } else {
        break;
      }
    }

    this.consume(TokenType.RBRACKET, 'Expected "]"');
    this.consume(TokenType.ASSIGN, 'Expected "=" after tuple destructuring');

    const init = this.parseExpression();
    this.consumeStatementEnd();

    return {
      type: 'VariableDeclaration',
      modifier: 'none',
      names,
      init,
      loc: { line: startTok.line, column: startTok.column },
    };
  }

  private isTypeAnnotatedDeclaration(): boolean {
    const typeKeywords = new Set([
      'int', 'float', 'bool', 'color', 'string', 'line', 'label', 'box', 'table',
      'series', 'simple'
    ]);
    const first = this.peek();
    if (first.type === TokenType.IDENTIFIER) {
      if (this.peek(1)?.type === TokenType.LBRACKET && this.peek(2)?.type === TokenType.RBRACKET && this.peek(3)?.type === TokenType.IDENTIFIER) {
        return true;
      }
      if (typeKeywords.has(first.value)) {
        const second = this.peek(1);
        if (second && (second.type === TokenType.IDENTIFIER || second.type === TokenType.LBRACKET)) {
          return true;
        }
      }
    }
    return false;
  }

  private parseVariableDeclaration(): VariableDeclaration {
    const startTok = this.peek();
    let modifier: 'none' | 'var' | 'varip' | 'const' = 'none';

    if (this.match(TokenType.VAR)) {
      modifier = 'var';
    } else if (this.match(TokenType.VARIP)) {
      modifier = 'varip';
    } else if (this.match(TokenType.CONST)) {
      modifier = 'const';
    }

    let typeAnnotation: string | undefined;
    const typeKeywords = new Set([
      'int', 'float', 'bool', 'color', 'string', 'line', 'label', 'box', 'table',
      'series', 'simple'
    ]);

    // Check optional type annotation
    if (this.check(TokenType.IDENTIFIER)) {
      if (this.peek(1)?.type === TokenType.LBRACKET && this.peek(2)?.type === TokenType.RBRACKET && this.peek(3)?.type === TokenType.IDENTIFIER) {
        const typeTok = this.advance();
        this.advance(); // [
        this.advance(); // ]
        typeAnnotation = typeTok.value + '[]';
      } else if (typeKeywords.has(this.peek().value)) {
        typeAnnotation = this.advance().value;
        // Handle "series float" etc.
        if (this.check(TokenType.IDENTIFIER) && typeKeywords.has(this.peek().value)) {
          typeAnnotation += ' ' + this.advance().value;
        }
        if (this.check(TokenType.LBRACKET) && this.peek(1)?.type === TokenType.RBRACKET && this.peek(2)?.type === TokenType.IDENTIFIER) {
          this.advance();
          this.advance();
          typeAnnotation += '[]';
        }
      } else if (modifier !== 'none' && this.peek(1)?.type === TokenType.IDENTIFIER) {
        typeAnnotation = this.advance().value;
      }
    }

    // Name or tuple destructuring
    const names: string[] = [];
    if (this.match(TokenType.LBRACKET)) {
      while (!this.check(TokenType.RBRACKET) && !this.isAtEnd()) {
        const nTok = this.consume(TokenType.IDENTIFIER, 'Expected variable name');
        names.push(nTok.value);
        if (!this.match(TokenType.COMMA)) break;
      }
      this.consume(TokenType.RBRACKET, 'Expected "]"');
    } else {
      const nameTok = this.consume(TokenType.IDENTIFIER, 'Expected variable name');
      names.push(nameTok.value);
    }

    this.consume(TokenType.ASSIGN, 'Expected "=" in variable declaration');
    const init = this.parseExpression();
    this.consumeStatementEnd();

    return {
      type: 'VariableDeclaration',
      modifier,
      typeAnnotation,
      names,
      init,
      loc: { line: startTok.line, column: startTok.column },
    };
  }

  private isFunctionDeclarationLookahead(): boolean {
    if (this.peek().type !== TokenType.IDENTIFIER) return false;
    if (this.peek(1).type !== TokenType.LPAREN) return false;

    // Scan forward to match closing parenthesis and find '=>'
    let i = this.pos + 2;
    let depth = 1;
    while (i < this.tokens.length && depth > 0) {
      if (this.tokens[i].type === TokenType.LPAREN) depth++;
      else if (this.tokens[i].type === TokenType.RPAREN) depth--;
      i++;
    }

    if (i < this.tokens.length) {
      // Optional return type: f(x) => ... or f(x) => series float => ...
      if (this.tokens[i].type === TokenType.ARROW) return true;
      if (this.tokens[i].type === TokenType.IDENTIFIER && this.tokens[i + 1]?.type === TokenType.ARROW) return true;
    }

    return false;
  }

  private parseFunctionDeclaration(isMethod: boolean): FunctionDeclaration {
    const nameTok = this.consume(TokenType.IDENTIFIER, 'Expected function name');
    this.consume(TokenType.LPAREN, 'Expected "("');

    const params: FunctionParam[] = [];
    while (!this.check(TokenType.RPAREN) && !this.isAtEnd()) {
      let typeAnnotation: string | undefined;
      // Optional type annotation before param name
      if (this.check(TokenType.IDENTIFIER) && this.peek(1).type === TokenType.IDENTIFIER) {
        typeAnnotation = this.advance().value;
      }
      const paramNameTok = this.consume(TokenType.IDENTIFIER, 'Expected parameter name');
      let defval: Expression | undefined;
      if (this.match(TokenType.ASSIGN)) {
        defval = this.parseExpression();
      }

      params.push({
        name: paramNameTok.value,
        typeAnnotation,
        defval,
      });

      if (!this.match(TokenType.COMMA)) break;
    }

    this.consume(TokenType.RPAREN, 'Expected ")"');

    // Optional return type
    let returnType: string | undefined;
    if (this.check(TokenType.IDENTIFIER) && this.peek(1).type === TokenType.ARROW) {
      returnType = this.advance().value;
    }

    this.consume(TokenType.ARROW, 'Expected "=>" in function declaration');

    // Body: can be single expression or indented block of statements
    let body: Statement[] | Expression;
    if (this.match(TokenType.NEWLINE)) {
      body = this.parseBlock();
    } else {
      body = this.parseExpression();
      this.consumeStatementEnd();
    }

    return {
      type: 'FunctionDeclaration',
      name: nameTok.value,
      params,
      returnType,
      body,
      isMethod,
      loc: { line: nameTok.line, column: nameTok.column },
    };
  }

  private parseAssignmentOrExpression(): Statement {
    const startTok = this.peek();
    const expr = this.parseExpression();

    // Check for assignment operator :=, +=, -=, *=, /=, %=
    if (
      this.check(TokenType.REASSIGN) ||
      this.check(TokenType.PLUS_ASSIGN) ||
      this.check(TokenType.MINUS_ASSIGN) ||
      this.check(TokenType.STAR_ASSIGN) ||
      this.check(TokenType.SLASH_ASSIGN) ||
      this.check(TokenType.MOD_ASSIGN)
    ) {
      const opTok = this.advance();
      const val = this.parseExpression();
      this.consumeStatementEnd();
      return {
        type: 'AssignmentStatement',
        operator: opTok.value as any,
        target: expr,
        value: val,
        loc: { line: startTok.line, column: startTok.column },
      };
    }

    // Check for simple assignment '=' where expr is an Identifier -> VariableDeclaration
    if (this.match(TokenType.ASSIGN)) {
      const val = this.parseExpression();
      this.consumeStatementEnd();

      if (expr.type === 'Identifier') {
        return {
          type: 'VariableDeclaration',
          modifier: 'none',
          names: [(expr as Identifier).name],
          init: val,
          loc: { line: startTok.line, column: startTok.column },
        };
      } else {
        // e.g. member assignment
        return {
          type: 'AssignmentStatement',
          operator: ':=' as any,
          target: expr,
          value: val,
          loc: { line: startTok.line, column: startTok.column },
        };
      }
    }

    this.consumeStatementEnd();
    return {
      type: 'ExpressionStatement',
      expression: expr,
      loc: { line: startTok.line, column: startTok.column },
    };
  }

  private parseIfStatement(): IfStatement {
    const startTok = this.consume(TokenType.IF, 'Expected "if"');
    const condition = this.parseExpression();

    // The body can be indented block or on same line
    let thenBranch: Statement[] = [];
    if (this.match(TokenType.NEWLINE)) {
      thenBranch = this.parseBlock();
    } else {
      const stmt = this.parseStatement();
      if (stmt) thenBranch.push(stmt);
    }

    let elseBranch: Statement[] | undefined;
    this.skipNewlines();
    if (this.match(TokenType.ELSE)) {
      if (this.check(TokenType.IF)) {
        // else if
        elseBranch = [this.parseIfStatement()];
      } else if (this.match(TokenType.NEWLINE)) {
        elseBranch = this.parseBlock();
      } else {
        const stmt = this.parseStatement();
        if (stmt) elseBranch = [stmt];
      }
    }

    return {
      type: 'IfStatement',
      condition,
      thenBranch,
      elseBranch,
      loc: { line: startTok.line, column: startTok.column },
    };
  }

  private parseImportStatement(): ImportStatement {
    const startTok = this.consume(TokenType.IMPORT, 'Expected "import"');
    const parts: string[] = [];
    let alias: string | undefined;

    while (!this.check(TokenType.NEWLINE) && !this.check(TokenType.EOF) && !this.check(TokenType.DEDENT)) {
      const t = this.peek();
      if (t.type === TokenType.IDENTIFIER && t.value === 'as') {
        this.advance();
        if (this.check(TokenType.IDENTIFIER)) {
          alias = this.advance().value;
        }
        break;
      }
      parts.push(t.raw || t.value);
      this.advance();
    }
    this.consumeStatementEnd();
    return {
      type: 'ImportStatement',
      path: parts.join(''),
      alias,
      loc: { line: startTok.line, column: startTok.column },
    };
  }

  private parseSwitchStatement(): SwitchStatement {
    const startTok = this.consume(TokenType.SWITCH, 'Expected "switch"');
    let discriminant: Expression | undefined;

    // If next is not NEWLINE and not INDENT, it's a switch expression
    if (!this.check(TokenType.NEWLINE) && !this.check(TokenType.INDENT)) {
      discriminant = this.parseExpression();
    }

    this.match(TokenType.NEWLINE);
    this.consume(TokenType.INDENT, 'Expected indented block for switch');

    const cases: SwitchCase[] = [];

    while (!this.check(TokenType.DEDENT) && !this.isAtEnd()) {
      this.skipNewlines();
      if (this.check(TokenType.DEDENT)) break;

      // Case condition or default '=>'
      let cond: Expression | undefined;
      if (!this.check(TokenType.ARROW)) {
        cond = this.parseExpression();
      }
      this.consume(TokenType.ARROW, 'Expected "=>" in switch case');

      const caseBody: Statement[] = [];
      if (this.match(TokenType.NEWLINE)) {
        const block = this.parseBlock();
        caseBody.push(...block);
      } else {
        const stmt = this.parseStatement();
        if (stmt) caseBody.push(stmt);
      }

      cases.push({ value: cond, body: caseBody });
      this.skipNewlines();
    }

    this.match(TokenType.DEDENT);

    return {
      type: 'SwitchStatement',
      discriminant,
      cases,
      loc: { line: startTok.line, column: startTok.column },
    };
  }

  private parseForStatement(): ForStatement | ForInStatement {
    const startTok = this.consume(TokenType.FOR, 'Expected "for"');

    // Case 1: for [idx, item] in arr
    if (this.match(TokenType.LBRACKET)) {
      const indexTok = this.consume(TokenType.IDENTIFIER, 'Expected index variable');
      this.consume(TokenType.COMMA, 'Expected "," between index and item');
      const itemTok = this.consume(TokenType.IDENTIFIER, 'Expected item variable');
      this.consume(TokenType.RBRACKET, 'Expected "]"');
      this.consume(TokenType.IN, 'Expected "in"');
      const collection = this.parseExpression();
      this.consume(TokenType.NEWLINE, 'Expected newline after for header');
      const body = this.parseBlock();
      return {
        type: 'ForInStatement',
        indexVar: indexTok.value,
        itemVar: itemTok.value,
        collection,
        body,
        loc: { line: startTok.line, column: startTok.column },
      };
    }

    // Case 2: for x in arr OR for x = from to to
    const varTok = this.consume(TokenType.IDENTIFIER, 'Expected loop variable name');

    if (this.match(TokenType.IN)) {
      const collection = this.parseExpression();
      this.consume(TokenType.NEWLINE, 'Expected newline after for header');
      const body = this.parseBlock();
      return {
        type: 'ForInStatement',
        itemVar: varTok.value,
        collection,
        body,
        loc: { line: startTok.line, column: startTok.column },
      };
    }

    this.consume(TokenType.ASSIGN, 'Expected "=" in for loop');
    const from = this.parseExpression();
    this.consume(TokenType.TO, 'Expected "to" in for loop');
    const to = this.parseExpression();

    let step: Expression | undefined;
    if (this.match(TokenType.BY)) {
      step = this.parseExpression();
    }

    this.consume(TokenType.NEWLINE, 'Expected newline after for header');
    const body = this.parseBlock();

    return {
      type: 'ForStatement',
      variable: varTok.value,
      from,
      to,
      step,
      body,
      loc: { line: startTok.line, column: startTok.column },
    };
  }

  private parseTypeDeclaration(): TypeDeclaration {
    const startTok = this.consume(TokenType.TYPE, 'Expected "type"');
    const nameTok = this.consume(TokenType.IDENTIFIER, 'Expected type name');
    this.consume(TokenType.NEWLINE, 'Expected newline after type declaration header');
    this.consume(TokenType.INDENT, 'Expected indented block for type fields');

    const fields: TypeField[] = [];
    while (!this.check(TokenType.DEDENT) && !this.isAtEnd()) {
      this.skipNewlines();
      if (this.check(TokenType.DEDENT) || this.isAtEnd()) break;

      let typeName: string | undefined;
      let fieldName: string;

      const firstTok = this.consume(TokenType.IDENTIFIER, 'Expected field name or type');
      if (this.check(TokenType.LBRACKET) && this.peek(1)?.type === TokenType.RBRACKET) {
        this.advance();
        this.advance();
        typeName = firstTok.value + '[]';
        const secondTok = this.consume(TokenType.IDENTIFIER, 'Expected field name');
        fieldName = secondTok.value;
      } else if (this.check(TokenType.IDENTIFIER)) {
        typeName = firstTok.value;
        const secondTok = this.advance();
        fieldName = secondTok.value;
      } else {
        fieldName = firstTok.value;
      }

      let defval: Expression | undefined;
      if (this.match(TokenType.ASSIGN)) {
        defval = this.parseExpression();
      }

      fields.push({
        name: fieldName,
        typeName,
        defval,
      });

      this.consumeStatementEnd();
      this.skipNewlines();
    }

    this.match(TokenType.DEDENT);
    return {
      type: 'TypeDeclaration',
      name: nameTok.value,
      fields,
      loc: { line: startTok.line, column: startTok.column },
    };
  }

  private parseWhileStatement(): WhileStatement {
    const startTok = this.consume(TokenType.WHILE, 'Expected "while"');
    const condition = this.parseExpression();

    this.consume(TokenType.NEWLINE, 'Expected newline after while condition');
    const body = this.parseBlock();

    return {
      type: 'WhileStatement',
      condition,
      body,
      loc: { line: startTok.line, column: startTok.column },
    };
  }

  private parseBlock(): Statement[] {
    const statements: Statement[] = [];
    this.consume(TokenType.INDENT, 'Expected indented block');

    while (!this.check(TokenType.DEDENT) && !this.isAtEnd()) {
      this.skipNewlines();
      if (this.check(TokenType.DEDENT) || this.isAtEnd()) break;
      const stmt = this.parseStatement();
      if (stmt) {
        statements.push(stmt);
      }
      this.skipNewlines();
    }

    this.match(TokenType.DEDENT);
    return statements;
  }

  // --- Pratt Expression Parsing ---

  public parseExpression(): Expression {
    return this.parsePrecedence(PRECEDENCE.TERNARY);
  }

  private parsePrecedence(precedence: number): Expression {
    let left = this.parsePrefix();

    while (precedence <= this.getCurrentPrecedence()) {
      left = this.parseInfix(left);
    }

    return left;
  }

  private getCurrentPrecedence(): number {
    const tok = this.peek();
    switch (tok.type) {
      case TokenType.QUESTION:
        return PRECEDENCE.TERNARY;
      case TokenType.OR:
        return PRECEDENCE.OR;
      case TokenType.AND:
        return PRECEDENCE.AND;
      case TokenType.EQ:
      case TokenType.NEQ:
        return PRECEDENCE.EQUALITY;
      case TokenType.LT:
        if (this.isGenericCallLookahead()) {
          return PRECEDENCE.POSTFIX;
        }
        return PRECEDENCE.RELATIONAL;
      case TokenType.LTE:
      case TokenType.GT:
      case TokenType.GTE:
        return PRECEDENCE.RELATIONAL;
      case TokenType.PLUS:
      case TokenType.MINUS:
        return PRECEDENCE.ADDITIVE;
      case TokenType.STAR:
      case TokenType.SLASH:
      case TokenType.PERCENT:
        return PRECEDENCE.MULTIPLICATIVE;
      case TokenType.LPAREN:
      case TokenType.LBRACKET:
      case TokenType.DOT:
        return PRECEDENCE.POSTFIX;
      default:
        return PRECEDENCE.NONE;
    }
  }

  private parsePrefix(): Expression {
    const tok = this.peek();

    // Unary operators: +, -, not, !
    if (tok.type === TokenType.PLUS || tok.type === TokenType.MINUS || tok.type === TokenType.NOT) {
      const opTok = this.advance();
      const arg = this.parsePrecedence(PRECEDENCE.UNARY);
      return {
        type: 'UnaryExpression',
        operator: opTok.type === TokenType.NOT ? 'not' : (opTok.value as any),
        argument: arg,
        loc: { line: tok.line, column: tok.column },
      };
    }

    // Literals
    if (tok.type === TokenType.NUMBER) {
      this.advance();
      return {
        type: 'Literal',
        value: tok.value,
        raw: tok.raw,
        literalType: 'number',
        loc: { line: tok.line, column: tok.column },
      };
    }
    if (tok.type === TokenType.STRING) {
      this.advance();
      return {
        type: 'Literal',
        value: tok.value,
        raw: tok.raw,
        literalType: 'string',
        loc: { line: tok.line, column: tok.column },
      };
    }
    if (tok.type === TokenType.BOOL_LITERAL) {
      this.advance();
      return {
        type: 'Literal',
        value: tok.value,
        raw: tok.raw,
        literalType: 'bool',
        loc: { line: tok.line, column: tok.column },
      };
    }
    if (tok.type === TokenType.NA_LITERAL) {
      this.advance();
      if (this.check(TokenType.LPAREN)) {
        return {
          type: 'Identifier',
          name: 'na',
          loc: { line: tok.line, column: tok.column },
        };
      }
      return {
        type: 'Literal',
        value: null,
        raw: 'na',
        literalType: 'na',
        loc: { line: tok.line, column: tok.column },
      };
    }
    if (tok.type === TokenType.COLOR_LITERAL) {
      this.advance();
      return {
        type: 'Literal',
        value: tok.value,
        raw: tok.raw,
        literalType: 'color',
        loc: { line: tok.line, column: tok.column },
      };
    }

    // Identifiers (with v4 normalization for standalone identifiers like tr -> ta.tr)
    if (tok.type === TokenType.IDENTIFIER) {
      this.advance();
      let name = tok.value;

      // v4 alias normalization
      if (this.version === 4 && name === 'tr') {
        name = 'ta.tr';
      }

      return {
        type: 'Identifier',
        name,
        loc: { line: tok.line, column: tok.column },
      };
    }

    // Parentheses (grouping or tuple)
    if (tok.type === TokenType.LPAREN) {
      this.advance();
      const expr = this.parseExpression();
      if (this.match(TokenType.COMMA)) {
        // Tuple
        const elements = [expr];
        while (!this.check(TokenType.RPAREN) && !this.isAtEnd()) {
          elements.push(this.parseExpression());
          if (!this.match(TokenType.COMMA)) break;
        }
        this.consume(TokenType.RPAREN, 'Expected ")" after tuple');
        return {
          type: 'TupleExpression',
          elements,
          loc: { line: tok.line, column: tok.column },
        };
      }
      this.consume(TokenType.RPAREN, 'Expected ")"');
      return expr;
    }

    // Array / Bracket expression: [a, b, c]
    if (tok.type === TokenType.LBRACKET) {
      this.advance();
      const elements: Expression[] = [];
      while (!this.check(TokenType.RBRACKET) && !this.isAtEnd()) {
        elements.push(this.parseExpression());
        if (!this.match(TokenType.COMMA)) break;
      }
      this.consume(TokenType.RBRACKET, 'Expected "]"');
      return {
        type: 'ArrayLiteral',
        elements,
        loc: { line: tok.line, column: tok.column },
      };
    }

    // If expression: if cond \n expr \n else \n expr
    if (tok.type === TokenType.IF) {
      this.advance();
      const condition = this.parseExpression();
      let thenBranch: Statement[] | Expression;
      if (this.match(TokenType.NEWLINE)) {
        thenBranch = this.parseBlock();
      } else {
        thenBranch = this.parseExpression();
      }

      let elseBranch: Statement[] | Expression | undefined;
      this.skipNewlines();
      if (this.match(TokenType.ELSE)) {
        if (this.match(TokenType.NEWLINE)) {
          elseBranch = this.parseBlock();
        } else {
          elseBranch = this.parseExpression();
        }
      }

      return {
        type: 'IfExpression',
        condition,
        thenBranch,
        elseBranch,
        loc: { line: tok.line, column: tok.column },
      };
    }

    // Switch expression: x = switch val \n "A" => expr1 ...
    if (tok.type === TokenType.SWITCH) {
      const sw = this.parseSwitchStatement();
      return {
        type: 'SwitchExpression',
        discriminant: sw.discriminant,
        cases: sw.cases,
        loc: sw.loc,
      };
    }

    throw new Error(`Unexpected token '${tok.raw}' at line ${tok.line}:${tok.column}`);
  }

  private isGenericCallLookahead(): boolean {
    let i = this.pos + 1;
    let depth = 1;
    while (i < this.tokens.length && depth > 0) {
      if (this.tokens[i].type === TokenType.LT) depth++;
      else if (this.tokens[i].type === TokenType.GT) depth--;
      else if (this.tokens[i].type === TokenType.NEWLINE || this.tokens[i].type === TokenType.EOF) return false;
      i++;
    }
    if (depth === 0 && i < this.tokens.length) {
      return this.tokens[i].type === TokenType.LPAREN;
    }
    return false;
  }

  private parseInfix(left: Expression): Expression {
    const tok = this.peek();

    // Generic Call Expression: array.new<Zone>(0) or map.new<string, float>()
    if (tok.type === TokenType.LT && this.isGenericCallLookahead()) {
      this.advance(); // consume '<'
      while (!this.check(TokenType.GT) && !this.isAtEnd()) {
        this.advance();
      }
      this.consume(TokenType.GT, 'Expected ">" after generic type argument');
      if (this.check(TokenType.LPAREN)) {
        const parenTok = this.advance();
        const args = this.parseCallArgs();
        this.consume(TokenType.RPAREN, 'Expected ")" after arguments');
        return this.normalizeCall(left, args, parenTok);
      }
      return left;
    }

    // Call Expression: f(args)
    if (tok.type === TokenType.LPAREN) {
      this.advance();
      const args = this.parseCallArgs();
      this.consume(TokenType.RPAREN, 'Expected ")" after arguments');

      // Normalize v4 aliases on CallExpression
      const normalized = this.normalizeCall(left, args, tok);
      return normalized;
    }

    // Index Expression: close[1] or arr[0]
    if (tok.type === TokenType.LBRACKET) {
      this.advance();
      const index = this.parseExpression();
      this.consume(TokenType.RBRACKET, 'Expected "]"');
      return {
        type: 'IndexExpression',
        object: left,
        index,
        loc: { line: tok.line, column: tok.column },
      };
    }

    // Member Access: ta.sma or obj.prop or arr.push()
    if (tok.type === TokenType.DOT) {
      this.advance();
      const propTok = this.consume(TokenType.IDENTIFIER, 'Expected property identifier after "."');
      return {
        type: 'MemberAccess',
        object: left,
        property: propTok.value,
        loc: { line: tok.line, column: tok.column },
      };
    }

    // Ternary Operator: cond ? consequent : alternate
    if (tok.type === TokenType.QUESTION) {
      this.advance();
      this.skipNewlines();
      const consequent = this.parseExpression();
      this.skipNewlines();
      this.consume(TokenType.COLON, 'Expected ":" in ternary expression');
      this.skipNewlines();
      const alternate = this.parsePrecedence(PRECEDENCE.TERNARY);
      return {
        type: 'TernaryExpression',
        condition: left,
        consequent,
        alternate,
        loc: { line: tok.line, column: tok.column },
      };
    }

    // Binary Operators
    const prec = this.getCurrentPrecedence();
    const op = this.advance();
    this.skipNewlines();
    const right = this.parsePrecedence(prec + 1);

    return {
      type: 'BinaryExpression',
      operator: op.value as any,
      left,
      right,
      loc: { line: tok.line, column: tok.column },
    };
  }

  private parseCallArgs(): CallArg[] {
    const args: CallArg[] = [];
    while (!this.check(TokenType.RPAREN) && !this.isAtEnd()) {
      this.skipNewlines();
      if (this.check(TokenType.RPAREN)) break;

      // Check for named argument e.g. length=14
      if (this.check(TokenType.IDENTIFIER) && this.peek(1).type === TokenType.ASSIGN) {
        const nameTok = this.advance();
        this.advance(); // consume '='
        this.skipNewlines();
        const val = this.parseExpression();
        args.push({ name: nameTok.value, value: val });
      } else {
        const val = this.parseExpression();
        args.push({ value: val });
      }

      this.skipNewlines();
      if (!this.match(TokenType.COMMA)) break;
      this.skipNewlines();
    }
    return args;
  }

  private normalizeCall(callee: Expression, args: CallArg[], tok: Token): Expression {
    if (callee.type === 'Identifier') {
      const name = (callee as Identifier).name;

      // v4: study(...) -> indicator(...)
      if (name === 'study') {
        return {
          type: 'CallExpression',
          callee: { type: 'Identifier', name: 'indicator', loc: callee.loc },
          args,
          loc: { line: tok.line, column: tok.column },
        };
      }

      // v4: security(...) -> request.security(...)
      if (name === 'security') {
        return {
          type: 'CallExpression',
          callee: {
            type: 'MemberAccess',
            object: { type: 'Identifier', name: 'request', loc: callee.loc },
            property: 'security',
            loc: callee.loc,
          },
          args,
          loc: { line: tok.line, column: tok.column },
        };
      }

      // v4: iff(cond, a, b) -> cond ? a : b
      if (name === 'iff' && args.length >= 3) {
        return {
          type: 'TernaryExpression',
          condition: args[0].value,
          consequent: args[1].value,
          alternate: args[2].value,
          loc: { line: tok.line, column: tok.column },
        };
      }

      // v4: sma, ema, rsi, macd, etc. -> ta.sma, ta.ema...
      if (V4_TO_TA_MAP[name]) {
        const taProp = V4_TO_TA_MAP[name].replace('ta.', '');
        return {
          type: 'CallExpression',
          callee: {
            type: 'MemberAccess',
            object: { type: 'Identifier', name: 'ta', loc: callee.loc },
            property: taProp,
            loc: callee.loc,
          },
          args,
          loc: { line: tok.line, column: tok.column },
        };
      }

      // v4: round, abs, pow -> math.round, math.abs...
      if (V4_TO_MATH_MAP[name]) {
        const mathProp = V4_TO_MATH_MAP[name].replace('math.', '');
        return {
          type: 'CallExpression',
          callee: {
            type: 'MemberAccess',
            object: { type: 'Identifier', name: 'math', loc: callee.loc },
            property: mathProp,
            loc: callee.loc,
          },
          args,
          loc: { line: tok.line, column: tok.column },
        };
      }
    }

    return {
      type: 'CallExpression',
      callee,
      args,
      loc: { line: tok.line, column: tok.column },
    };
  }

  // --- Helper Methods ---

  private peek(offset: number = 0): Token {
    const idx = this.pos + offset;
    return idx < this.tokens.length
      ? this.tokens[idx]
      : { type: TokenType.EOF, value: null, raw: '', line: -1, column: -1 };
  }

  private advance(): Token {
    if (!this.isAtEnd()) this.pos++;
    return this.tokens[this.pos - 1];
  }

  private match(...types: TokenType[]): boolean {
    for (const t of types) {
      if (this.check(t)) {
        this.advance();
        return true;
      }
    }
    return false;
  }

  private check(type: TokenType): boolean {
    if (this.isAtEnd()) return type === TokenType.EOF;
    return this.peek().type === type;
  }

  private consume(type: TokenType, errorMessage: string): Token {
    if (this.check(type)) {
      return this.advance();
    }
    const tok = this.peek();
    throw new Error(`${errorMessage} at line ${tok.line}:${tok.column}, found '${tok.raw}'`);
  }

  private consumeStatementEnd(): void {
    if (this.match(TokenType.NEWLINE) || this.check(TokenType.EOF) || this.check(TokenType.DEDENT)) {
      return;
    }
    // Allow ending if next token is closing block or delimiter
    if (this.check(TokenType.RBRACE) || this.check(TokenType.RPAREN)) {
      return;
    }
  }

  private skipNewlines(): void {
    while (this.check(TokenType.NEWLINE)) {
      this.advance();
    }
  }

  private isAtEnd(): boolean {
    return this.peek().type === TokenType.EOF;
  }

  private addError(message: string, token: Token): void {
    this.diagnostics.push({
      severity: 'error',
      message,
      line: token.line,
      column: token.column,
    });
  }

  private synchronize(): void {
    this.advance();
    while (!this.isAtEnd()) {
      if (this.tokens[this.pos - 1].type === TokenType.NEWLINE) return;
      const type = this.peek().type;
      if (
        type === TokenType.VAR ||
        type === TokenType.VARIP ||
        type === TokenType.IF ||
        type === TokenType.SWITCH ||
        type === TokenType.FOR ||
        type === TokenType.WHILE ||
        type === TokenType.RETURN
      ) {
        return;
      }
      this.advance();
    }
  }
}
