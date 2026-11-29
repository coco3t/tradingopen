import { describe, it, expect } from 'vitest';
import { Lexer } from '../src/lexer';
import { Parser } from '../src/parser';
import { VariableDeclaration, CallExpression, BinaryExpression } from '../src/ast';

describe('Pine Script Parser', () => {
  function parseCode(code: string) {
    const lexer = new Lexer(code);
    const { tokens, version } = lexer.tokenize();
    const parser = new Parser(tokens, version);
    return parser.parse();
  }

  it('parses variable declaration and assignment', () => {
    const ast = parseCode(`x = 10\nx := x + 1`);
    expect(ast.body.length).toBe(2);
    expect(ast.body[0].type).toBe('VariableDeclaration');
    expect(ast.body[1].type).toBe('AssignmentStatement');
  });

  it('parses var and varip modifiers', () => {
    const ast = parseCode(`var float count = 0\nvarip int ticks = 0`);
    const decl1 = ast.body[0] as VariableDeclaration;
    const decl2 = ast.body[1] as VariableDeclaration;
    expect(decl1.modifier).toBe('var');
    expect(decl2.modifier).toBe('varip');
  });

  it('parses tuple destructuring', () => {
    const ast = parseCode(`[mLine, sLine, hLine] = ta.macd(close, 12, 26, 9)`);
    const decl = ast.body[0] as VariableDeclaration;
    expect(decl.type).toBe('VariableDeclaration');
    expect(decl.names).toEqual(['mLine', 'sLine', 'hLine']);
  });

  it('parses user functions (single line and multi line)', () => {
    const code = `
f(a, b) => a + b
g(x) =>
    y = x * 2
    y
`;
    const ast = parseCode(code);
    expect(ast.body[0].type).toBe('FunctionDeclaration');
    expect(ast.body[1].type).toBe('FunctionDeclaration');
  });

  it('parses history reference index expr[n]', () => {
    const ast = parseCode(`prevClose = close[1]`);
    const decl = ast.body[0] as VariableDeclaration;
    expect(decl.init.type).toBe('IndexExpression');
  });

  it('normalizes v4 aliases to v5 equivalents', () => {
    const code = `//@version=4\nstudy("Old")\ns = sma(close, 14)\nr = iff(close > open, 1, 0)`;
    const ast = parseCode(code);

    // study -> indicator
    const headerCall = (ast.body[0] as any).expression as CallExpression;
    expect((headerCall.callee as any).name).toBe('indicator');

    // sma -> ta.sma
    const smaDecl = ast.body[1] as VariableDeclaration;
    const smaCall = smaDecl.init as CallExpression;
    expect(smaCall.callee.type).toBe('MemberAccess');
    expect((smaCall.callee as any).object.name).toBe('ta');
    expect((smaCall.callee as any).property).toBe('sma');

    // iff -> ternary
    const iffDecl = ast.body[2] as VariableDeclaration;
    expect(iffDecl.init.type).toBe('TernaryExpression');
  });
});
