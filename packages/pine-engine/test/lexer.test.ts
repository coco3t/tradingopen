import { describe, it, expect } from 'vitest';
import { Lexer, TokenType } from '../src/lexer';

describe('Pine Script Lexer', () => {
  it('detects version directive', () => {
    const code = `//@version=5\nindicator("Test")`;
    const lexer = new Lexer(code);
    const { version, tokens } = lexer.tokenize();
    expect(version).toBe(5);
    expect(tokens.some((t) => t.type === TokenType.VERSION_DIRECTIVE)).toBe(true);
  });

  it('detects version 4 and 6', () => {
    expect(new Lexer(`//@version=4\nstudy("V4")`).tokenize().version).toBe(4);
    expect(new Lexer(`//@version=6\nindicator("V6")`).tokenize().version).toBe(6);
  });

  it('handles indentation and dedentation', () => {
    const code = `
if true
    x = 10
    y = 20
z = 30
`;
    const lexer = new Lexer(code);
    const { tokens } = lexer.tokenize();
    const types = tokens.map((t) => t.type);

    expect(types).toContain(TokenType.INDENT);
    expect(types).toContain(TokenType.DEDENT);
  });

  it('suppresses newlines inside parentheses and brackets', () => {
    const code = `
[a,
 b] = ta.macd(
   close,
   12,
   26
 )
`;
    const lexer = new Lexer(code);
    const { tokens } = lexer.tokenize();
    // Inside parentheses there should be no INDENT or DEDENT
    const indentTokens = tokens.filter((t) => t.type === TokenType.INDENT);
    expect(indentTokens.length).toBe(0);
  });

  it('tokenizes color literals', () => {
    const code = `c1 = #FF5252\nc2 = #00FF0080`;
    const lexer = new Lexer(code);
    const { tokens } = lexer.tokenize();
    const colors = tokens.filter((t) => t.type === TokenType.COLOR_LITERAL);
    expect(colors.length).toBe(2);
    expect(colors[0].value).toBe('#FF5252');
    expect(colors[1].value).toBe('#00FF0080');
  });

  it('tokenizes reassign := and compound operators +=, -=', () => {
    const code = `x := 5\nx += 1\nx -= 2`;
    const lexer = new Lexer(code);
    const { tokens } = lexer.tokenize();
    const ops = tokens.map((t) => t.type);
    expect(ops).toContain(TokenType.REASSIGN);
    expect(ops).toContain(TokenType.PLUS_ASSIGN);
    expect(ops).toContain(TokenType.MINUS_ASSIGN);
  });
});
