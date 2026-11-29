/**
 * TradingOpen Pine Script Lexer
 * Indentation-aware tokenizer with version directives, comments, bracket suppression, and color literals.
 */

export enum TokenType {
  // Special
  EOF = 'EOF',
  NEWLINE = 'NEWLINE',
  INDENT = 'INDENT',
  DEDENT = 'DEDENT',

  // Literals
  IDENTIFIER = 'IDENTIFIER',
  NUMBER = 'NUMBER',
  STRING = 'STRING',
  COLOR_LITERAL = 'COLOR_LITERAL',
  BOOL_LITERAL = 'BOOL_LITERAL',
  NA_LITERAL = 'NA_LITERAL',

  // Keywords
  VAR = 'VAR',
  VARIP = 'VARIP',
  CONST = 'CONST',
  IF = 'IF',
  ELSE = 'ELSE',
  FOR = 'FOR',
  TO = 'TO',
  BY = 'BY',
  IN = 'IN',
  WHILE = 'WHILE',
  SWITCH = 'SWITCH',
  RETURN = 'RETURN',
  BREAK = 'BREAK',
  CONTINUE = 'CONTINUE',
  AND = 'AND',
  OR = 'OR',
  NOT = 'NOT',
  TYPE = 'TYPE',
  METHOD = 'METHOD',
  IMPORT = 'IMPORT',
  EXPORT = 'EXPORT',

  // Operators
  ASSIGN = 'ASSIGN',           // =
  REASSIGN = 'REASSIGN',       // :=
  PLUS_ASSIGN = 'PLUS_ASSIGN', // +=
  MINUS_ASSIGN = 'MINUS_ASSIGN', // -=
  STAR_ASSIGN = 'STAR_ASSIGN', // *=
  SLASH_ASSIGN = 'SLASH_ASSIGN', // /=
  MOD_ASSIGN = 'MOD_ASSIGN',   // %=

  ARROW = 'ARROW',             // =>
  QUESTION = 'QUESTION',       // ?
  COLON = 'COLON',             // :

  PLUS = 'PLUS',               // +
  MINUS = 'MINUS',             // -
  STAR = 'STAR',               // *
  SLASH = 'SLASH',             // /
  PERCENT = 'PERCENT',         // %

  EQ = 'EQ',                   // ==
  NEQ = 'NEQ',                 // !=
  LT = 'LT',                   // <
  LTE = 'LTE',                 // <=
  GT = 'GT',                   // >
  GTE = 'GTE',                 // >=

  // Delimiters
  LPAREN = 'LPAREN',           // (
  RPAREN = 'RPAREN',           // )
  LBRACKET = 'LBRACKET',       // [
  RBRACKET = 'RBRACKET',       // ]
  LBRACE = 'LBRACE',           // {
  RBRACE = 'RBRACE',           // }
  COMMA = 'COMMA',             // ,
  DOT = 'DOT',                 // .

  // Version directive
  VERSION_DIRECTIVE = 'VERSION_DIRECTIVE',
}

export interface Token {
  type: TokenType;
  value: any;
  raw: string;
  line: number;
  column: number;
}

const KEYWORDS: Record<string, TokenType> = {
  var: TokenType.VAR,
  varip: TokenType.VARIP,
  const: TokenType.CONST,
  if: TokenType.IF,
  else: TokenType.ELSE,
  for: TokenType.FOR,
  to: TokenType.TO,
  by: TokenType.BY,
  in: TokenType.IN,
  while: TokenType.WHILE,
  switch: TokenType.SWITCH,
  return: TokenType.RETURN,
  break: TokenType.BREAK,
  continue: TokenType.CONTINUE,
  and: TokenType.AND,
  or: TokenType.OR,
  not: TokenType.NOT,
  type: TokenType.TYPE,
  method: TokenType.METHOD,
  import: TokenType.IMPORT,
  export: TokenType.EXPORT,
  true: TokenType.BOOL_LITERAL,
  false: TokenType.BOOL_LITERAL,
  na: TokenType.NA_LITERAL,
};

export class Lexer {
  private source: string;
  private pos: number = 0;
  private line: number = 1;
  private column: number = 1;
  private length: number;
  private version: 4 | 5 | 6 = 5;

  private indentStack: number[] = [0];
  private bracketDepth: number = 0;
  private atLineStart: boolean = true;
  private inLineContinuation: boolean = false;

  constructor(source: string) {
    this.source = source.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    this.length = this.source.length;
  }

  public getVersion(): 4 | 5 | 6 {
    return this.version;
  }

  public tokenize(): { tokens: Token[]; version: 4 | 5 | 6 } {
    const tokens: Token[] = [];

    // First scan for //@version directive at beginning of script
    this.detectVersionDirective();

    while (this.pos < this.length) {
      if (this.atLineStart) {
        const indentTokens = this.handleLineStart();
        for (const tok of indentTokens) {
          tokens.push(tok);
        }
        if (this.pos >= this.length) break;
      }

      const ch = this.peek();

      // Whitespace (inline)
      if (ch === ' ' || ch === '\t') {
        this.advance();
        continue;
      }

      // Newlines
      if (ch === '\n') {
        const line = this.line;
        const col = this.column;
        this.advance();
        this.atLineStart = true;

        if (this.bracketDepth === 0) {
          const prev = tokens[tokens.length - 1];
          const isPrevCont = prev && this.isContinuationOperator(prev.type);
          const isNextCont = this.nextLineStartsWithContinuation();

          if (isPrevCont || isNextCont) {
            this.inLineContinuation = true;
          } else {
            this.inLineContinuation = false;
            // Only emit NEWLINE if not inside brackets and not consecutive
            if (prev && prev.type !== TokenType.NEWLINE && prev.type !== TokenType.INDENT && prev.type !== TokenType.DEDENT) {
              tokens.push({
                type: TokenType.NEWLINE,
                value: '\n',
                raw: '\n',
                line,
                column: col,
              });
            }
          }
        }
        continue;
      }

      // Comments
      if (ch === '/' && this.peek(1) === '/') {
        const comment = this.readComment();
        // Check if it's a version directive
        const vMatch = comment.match(/^\/\/\s*@version\s*=\s*([456])/);
        if (vMatch) {
          this.version = parseInt(vMatch[1], 10) as 4 | 5 | 6;
          tokens.push({
            type: TokenType.VERSION_DIRECTIVE,
            value: this.version,
            raw: comment,
            line: this.line,
            column: this.column,
          });
        }
        continue;
      }

      // Numbers
      if (this.isDigit(ch) || (ch === '.' && this.isDigit(this.peek(1)))) {
        tokens.push(this.readNumber());
        continue;
      }

      // Color Literals (#RRGGBB or #RRGGBBAA or #RGB)
      if (ch === '#' && this.isHexDigit(this.peek(1))) {
        tokens.push(this.readColorLiteral());
        continue;
      }

      // Strings ('...' or "...")
      if (ch === '"' || ch === "'") {
        tokens.push(this.readString(ch));
        continue;
      }

      // Identifiers and keywords
      if (this.isAlpha(ch) || ch === '_') {
        tokens.push(this.readIdentifier());
        continue;
      }

      // Operators and punctuation
      const opToken = this.readOperatorOrPunctuation();
      if (opToken) {
        if (opToken.type === TokenType.LPAREN || opToken.type === TokenType.LBRACKET || opToken.type === TokenType.LBRACE) {
          this.bracketDepth++;
        } else if (opToken.type === TokenType.RPAREN || opToken.type === TokenType.RBRACKET || opToken.type === TokenType.RBRACE) {
          if (this.bracketDepth > 0) this.bracketDepth--;
        }
        tokens.push(opToken);
        continue;
      }

      // Unknown character, skip
      this.advance();
    }

    // Emit remaining DEDENT tokens at EOF
    while (this.indentStack.length > 1) {
      this.indentStack.pop();
      tokens.push({
        type: TokenType.DEDENT,
        value: null,
        raw: '',
        line: this.line,
        column: this.column,
      });
    }

    // Add trailing NEWLINE if needed before EOF
    const lastTok = tokens[tokens.length - 1];
    if (lastTok && lastTok.type !== TokenType.NEWLINE && lastTok.type !== TokenType.DEDENT) {
      tokens.push({
        type: TokenType.NEWLINE,
        value: '\n',
        raw: '\n',
        line: this.line,
        column: this.column,
      });
    }

    tokens.push({
      type: TokenType.EOF,
      value: null,
      raw: '',
      line: this.line,
      column: this.column,
    });

    return { tokens, version: this.version };
  }

  private detectVersionDirective(): void {
    const match = this.source.match(/\/\/\s*@version\s*=\s*([456])/);
    if (match) {
      this.version = parseInt(match[1], 10) as 4 | 5 | 6;
    }
  }

  private isContinuationOperator(type: TokenType): boolean {
    switch (type) {
      case TokenType.QUESTION:
      case TokenType.COLON:
      case TokenType.PLUS:
      case TokenType.MINUS:
      case TokenType.STAR:
      case TokenType.SLASH:
      case TokenType.PERCENT:
      case TokenType.EQ:
      case TokenType.NEQ:
      case TokenType.LT:
      case TokenType.LTE:
      case TokenType.GT:
      case TokenType.GTE:
      case TokenType.AND:
      case TokenType.OR:
      case TokenType.NOT:
      case TokenType.COMMA:
      case TokenType.DOT:
      case TokenType.ASSIGN:
      case TokenType.REASSIGN:
      case TokenType.PLUS_ASSIGN:
      case TokenType.MINUS_ASSIGN:
      case TokenType.STAR_ASSIGN:
      case TokenType.SLASH_ASSIGN:
      case TokenType.MOD_ASSIGN:
        return true;
      default:
        return false;
    }
  }

  private nextLineStartsWithContinuation(): boolean {
    let i = this.pos;
    while (i < this.length && (this.source[i] === ' ' || this.source[i] === '\t')) {
      i++;
    }
    if (i >= this.length) return false;

    const ch = this.source[i];
    const ch2 = i + 1 < this.length ? this.source[i + 1] : '';

    if (ch === ':' && ch2 !== '=') return true;
    if (ch === '?') return true;
    if (ch === ',') return true;
    if (ch === '.' && !this.isDigit(ch2)) return true;
    if (ch === '*' || ch === '/' || ch === '%') return true;
    if ((ch === '=' || ch === '!' || ch === '<' || ch === '>') && ch2 === '=') return true;

    const nextWord4 = this.source.slice(i, i + 4);
    if (nextWord4 === 'and ' || nextWord4 === 'and\t') return true;
    const nextWord3 = this.source.slice(i, i + 3);
    if (nextWord3 === 'or ' || nextWord3 === 'or\t') return true;

    return false;
  }

  private handleLineStart(): Token[] {
    const tokens: Token[] = [];
    const lineStartPos = this.pos;
    let spaces = 0;

    // Count leading indentation
    while (this.pos < this.length) {
      const c = this.peek();
      if (c === ' ') {
        spaces++;
        this.advance();
      } else if (c === '\t') {
        spaces += 4;
        this.advance();
      } else {
        break;
      }
    }

    const nextChar = this.peek();

    // Blank line or comment-only line -> do not emit INDENT/DEDENT
    if (nextChar === '\n' || (nextChar === '/' && this.peek(1) === '/') || nextChar === '') {
      this.atLineStart = (nextChar === '\n');
      return tokens;
    }

    this.atLineStart = false;

    // If inside brackets or in line continuation, indentation does not alter block structure
    if (this.bracketDepth > 0 || this.inLineContinuation) {
      return tokens;
    }

    const currentIndent = this.indentStack[this.indentStack.length - 1];

    if (spaces > currentIndent) {
      this.indentStack.push(spaces);
      tokens.push({
        type: TokenType.INDENT,
        value: spaces,
        raw: ' '.repeat(spaces),
        line: this.line,
        column: 1,
      });
    } else if (spaces < currentIndent) {
      while (this.indentStack.length > 1 && spaces < this.indentStack[this.indentStack.length - 1]) {
        this.indentStack.pop();
        tokens.push({
          type: TokenType.DEDENT,
          value: spaces,
          raw: '',
          line: this.line,
          column: 1,
        });
      }
    }

    return tokens;
  }

  private peek(offset: number = 0): string {
    const idx = this.pos + offset;
    return idx < this.length ? this.source[idx] : '';
  }

  private advance(): string {
    const ch = this.source[this.pos++];
    if (ch === '\n') {
      this.line++;
      this.column = 1;
    } else {
      this.column++;
    }
    return ch;
  }

  private isDigit(ch: string): boolean {
    return ch >= '0' && ch <= '9';
  }

  private isHexDigit(ch: string): boolean {
    return (
      (ch >= '0' && ch <= '9') ||
      (ch >= 'a' && ch <= 'f') ||
      (ch >= 'A' && ch <= 'F')
    );
  }

  private isAlpha(ch: string): boolean {
    return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z');
  }

  private readComment(): string {
    const start = this.pos;
    while (this.pos < this.length && this.peek() !== '\n') {
      this.advance();
    }
    return this.source.slice(start, this.pos);
  }

  private readNumber(): Token {
    const line = this.line;
    const col = this.column;
    const start = this.pos;

    // Handle leading dot e.g. .5
    if (this.peek() === '.') {
      this.advance();
      while (this.isDigit(this.peek())) this.advance();
    } else {
      while (this.isDigit(this.peek())) this.advance();
      if (
        this.peek() === '.' &&
        (this.isDigit(this.peek(1)) || (!this.isAlpha(this.peek(1)) && this.peek(1) !== '_' && this.peek(1) !== '.'))
      ) {
        this.advance(); // consume '.'
        while (this.isDigit(this.peek())) this.advance();
      }
    }

    // Exponent notation e.g. 1e-5 or 2E10
    if (this.peek() === 'e' || this.peek() === 'E') {
      this.advance();
      if (this.peek() === '+' || this.peek() === '-') {
        this.advance();
      }
      while (this.isDigit(this.peek())) this.advance();
    }

    const raw = this.source.slice(start, this.pos);
    const value = parseFloat(raw);

    return {
      type: TokenType.NUMBER,
      value,
      raw,
      line,
      column: col,
    };
  }

  private readColorLiteral(): Token {
    const line = this.line;
    const col = this.column;
    const start = this.pos;

    this.advance(); // consume '#'
    while (this.isHexDigit(this.peek())) {
      this.advance();
    }

    const raw = this.source.slice(start, this.pos);
    return {
      type: TokenType.COLOR_LITERAL,
      value: raw,
      raw,
      line,
      column: col,
    };
  }

  private readString(quote: string): Token {
    const line = this.line;
    const col = this.column;
    const start = this.pos;

    this.advance(); // consume quote
    let value = '';

    while (this.pos < this.length && this.peek() !== quote) {
      if (this.peek() === '\\') {
        this.advance(); // consume '\'
        const escaped = this.peek();
        if (escaped === 'n') value += '\n';
        else if (escaped === 't') value += '\t';
        else if (escaped === 'r') value += '\r';
        else if (escaped === '"') value += '"';
        else if (escaped === "'") value += "'";
        else if (escaped === '\\') value += '\\';
        else value += escaped;
        this.advance();
      } else if (this.peek() === '\n') {
        // Unterminated string or multiline string
        value += '\n';
        this.advance();
      } else {
        value += this.advance();
      }
    }

    if (this.peek() === quote) {
      this.advance(); // consume closing quote
    }

    const raw = this.source.slice(start, this.pos);
    return {
      type: TokenType.STRING,
      value,
      raw,
      line,
      column: col,
    };
  }

  private readIdentifier(): Token {
    const line = this.line;
    const col = this.column;
    const start = this.pos;

    while (
      this.pos < this.length &&
      (this.isAlpha(this.peek()) || this.isDigit(this.peek()) || this.peek() === '_')
    ) {
      this.advance();
    }

    const raw = this.source.slice(start, this.pos);
    const lower = raw.toLowerCase();

    if (lower in KEYWORDS) {
      const type = KEYWORDS[lower];
      let value: any = raw;
      if (type === TokenType.BOOL_LITERAL) {
        value = lower === 'true';
      } else if (type === TokenType.NA_LITERAL) {
        value = NaN;
      }
      return {
        type,
        value,
        raw,
        line,
        column: col,
      };
    }

    return {
      type: TokenType.IDENTIFIER,
      value: raw,
      raw,
      line,
      column: col,
    };
  }

  private readOperatorOrPunctuation(): Token | null {
    const line = this.line;
    const col = this.column;
    const ch = this.peek();
    const ch2 = this.peek(1);

    // Two-character operators
    if (ch === ':' && ch2 === '=') {
      this.advance(); this.advance();
      return { type: TokenType.REASSIGN, value: ':=', raw: ':=', line, column: col };
    }
    if (ch === '=' && ch2 === '>') {
      this.advance(); this.advance();
      return { type: TokenType.ARROW, value: '=>', raw: '=>', line, column: col };
    }
    if (ch === '=' && ch2 === '=') {
      this.advance(); this.advance();
      return { type: TokenType.EQ, value: '==', raw: '==', line, column: col };
    }
    if (ch === '!' && ch2 === '=') {
      this.advance(); this.advance();
      return { type: TokenType.NEQ, value: '!=', raw: '!=', line, column: col };
    }
    if (ch === '<' && ch2 === '=') {
      this.advance(); this.advance();
      return { type: TokenType.LTE, value: '<=', raw: '<=', line, column: col };
    }
    if (ch === '>' && ch2 === '=') {
      this.advance(); this.advance();
      return { type: TokenType.GTE, value: '>=', raw: '>=', line, column: col };
    }
    if (ch === '+' && ch2 === '=') {
      this.advance(); this.advance();
      return { type: TokenType.PLUS_ASSIGN, value: '+=', raw: '+=', line, column: col };
    }
    if (ch === '-' && ch2 === '=') {
      this.advance(); this.advance();
      return { type: TokenType.MINUS_ASSIGN, value: '-=', raw: '-=', line, column: col };
    }
    if (ch === '*' && ch2 === '=') {
      this.advance(); this.advance();
      return { type: TokenType.STAR_ASSIGN, value: '*=', raw: '*=', line, column: col };
    }
    if (ch === '/' && ch2 === '=') {
      this.advance(); this.advance();
      return { type: TokenType.SLASH_ASSIGN, value: '/=', raw: '/=', line, column: col };
    }
    if (ch === '%' && ch2 === '=') {
      this.advance(); this.advance();
      return { type: TokenType.MOD_ASSIGN, value: '%=', raw: '%=', line, column: col };
    }

    // Single-character operators & delimiters
    switch (ch) {
      case '=':
        this.advance();
        return { type: TokenType.ASSIGN, value: '=', raw: '=', line, column: col };
      case '+':
        this.advance();
        return { type: TokenType.PLUS, value: '+', raw: '+', line, column: col };
      case '-':
        this.advance();
        return { type: TokenType.MINUS, value: '-', raw: '-', line, column: col };
      case '*':
        this.advance();
        return { type: TokenType.STAR, value: '*', raw: '*', line, column: col };
      case '/':
        this.advance();
        return { type: TokenType.SLASH, value: '/', raw: '/', line, column: col };
      case '%':
        this.advance();
        return { type: TokenType.PERCENT, value: '%', raw: '%', line, column: col };
      case '<':
        this.advance();
        return { type: TokenType.LT, value: '<', raw: '<', line, column: col };
      case '>':
        this.advance();
        return { type: TokenType.GT, value: '>', raw: '>', line, column: col };
      case '?':
        this.advance();
        return { type: TokenType.QUESTION, value: '?', raw: '?', line, column: col };
      case ':':
        this.advance();
        return { type: TokenType.COLON, value: ':', raw: ':', line, column: col };
      case '(':
        this.advance();
        return { type: TokenType.LPAREN, value: '(', raw: '(', line, column: col };
      case ')':
        this.advance();
        return { type: TokenType.RPAREN, value: ')', raw: ')', line, column: col };
      case '[':
        this.advance();
        return { type: TokenType.LBRACKET, value: '[', raw: '[', line, column: col };
      case ']':
        this.advance();
        return { type: TokenType.RBRACKET, value: ']', raw: ']', line, column: col };
      case '{':
        this.advance();
        return { type: TokenType.LBRACE, value: '{', raw: '{', line, column: col };
      case '}':
        this.advance();
        return { type: TokenType.RBRACE, value: '}', raw: '}', line, column: col };
      case ',':
        this.advance();
        return { type: TokenType.COMMA, value: ',', raw: ',', line, column: col };
      case '.':
        this.advance();
        return { type: TokenType.DOT, value: '.', raw: '.', line, column: col };
    }

    return null;
  }
}
