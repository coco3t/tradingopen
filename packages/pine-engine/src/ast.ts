/**
 * TradingOpen Pine Script AST Node Definitions
 */

export interface SourceLocation {
  line: number;
  column: number;
}

export type ASTNode = Program | Statement | Expression;

export interface BaseNode {
  type: string;
  loc?: SourceLocation;
}

export interface Program extends BaseNode {
  type: 'Program';
  version: 4 | 5 | 6;
  body: Statement[];
}

export type Statement =
  | VariableDeclaration
  | AssignmentStatement
  | FunctionDeclaration
  | IfStatement
  | SwitchStatement
  | ForStatement
  | ForInStatement
  | WhileStatement
  | TypeDeclaration
  | ExpressionStatement
  | ReturnStatement
  | BreakStatement
  | ContinueStatement
  | ImportStatement;

export type VariableModifier = 'none' | 'var' | 'varip' | 'const';

export interface VariableDeclaration extends BaseNode {
  type: 'VariableDeclaration';
  modifier: VariableModifier;
  typeAnnotation?: string;
  names: string[]; // Supports single e.g. ["x"] or tuple destructuring e.g. ["macdLine", "signalLine", "histLine"]
  init: Expression;
}

export interface AssignmentStatement extends BaseNode {
  type: 'AssignmentStatement';
  operator: ':=' | '+=' | '-=' | '*=' | '/=' | '%=';
  target: Expression; // Usually Identifier or MemberAccess
  value: Expression;
}

export interface FunctionParam {
  name: string;
  typeAnnotation?: string;
  defval?: Expression;
}

export interface FunctionDeclaration extends BaseNode {
  type: 'FunctionDeclaration';
  name: string;
  params: FunctionParam[];
  returnType?: string;
  body: Statement[] | Expression;
  isMethod?: boolean;
}

export interface IfStatement extends BaseNode {
  type: 'IfStatement';
  condition: Expression;
  thenBranch: Statement[];
  elseBranch?: Statement[];
}

export interface SwitchCase {
  value?: Expression; // undefined represents 'default'
  body: Statement[];
}

export interface SwitchStatement extends BaseNode {
  type: 'SwitchStatement';
  discriminant?: Expression;
  cases: SwitchCase[];
}

export interface ForStatement extends BaseNode {
  type: 'ForStatement';
  variable: string;
  from: Expression;
  to: Expression;
  step?: Expression;
  body: Statement[];
}

export interface ForInStatement extends BaseNode {
  type: 'ForInStatement';
  itemVar: string;
  indexVar?: string;
  collection: Expression;
  body: Statement[];
}

export interface TypeField {
  name: string;
  typeName?: string;
  defval?: Expression;
}

export interface TypeDeclaration extends BaseNode {
  type: 'TypeDeclaration';
  name: string;
  fields: TypeField[];
}

export interface WhileStatement extends BaseNode {
  type: 'WhileStatement';
  condition: Expression;
  body: Statement[];
}

export interface ExpressionStatement extends BaseNode {
  type: 'ExpressionStatement';
  expression: Expression;
}

export interface ReturnStatement extends BaseNode {
  type: 'ReturnStatement';
  value?: Expression;
}

export interface BreakStatement extends BaseNode {
  type: 'BreakStatement';
}

export interface ContinueStatement extends BaseNode {
  type: 'ContinueStatement';
}

export interface ImportStatement extends BaseNode {
  type: 'ImportStatement';
  path: string;
  alias?: string;
}

export interface SwitchExpression extends BaseNode {
  type: 'SwitchExpression';
  discriminant?: Expression;
  cases: SwitchCase[];
}

export type Expression =
  | Literal
  | Identifier
  | MemberAccess
  | CallExpression
  | IndexExpression
  | UnaryExpression
  | BinaryExpression
  | TernaryExpression
  | TupleExpression
  | ArrayLiteral
  | IfExpression
  | SwitchExpression;

export interface Literal extends BaseNode {
  type: 'Literal';
  value: number | string | boolean | null;
  raw: string;
  literalType: 'number' | 'string' | 'bool' | 'color' | 'na';
}

export interface Identifier extends BaseNode {
  type: 'Identifier';
  name: string;
}

export interface MemberAccess extends BaseNode {
  type: 'MemberAccess';
  object: Expression;
  property: string;
}

export interface CallArg {
  name?: string; // named argument e.g. length=14
  value: Expression;
}

export interface CallExpression extends BaseNode {
  type: 'CallExpression';
  callee: Expression;
  args: CallArg[];
}

export interface IndexExpression extends BaseNode {
  type: 'IndexExpression';
  object: Expression;
  index: Expression; // e.g. close[1] or arr[i]
}

export interface UnaryExpression extends BaseNode {
  type: 'UnaryExpression';
  operator: '+' | '-' | 'not' | '!';
  argument: Expression;
}

export interface BinaryExpression extends BaseNode {
  type: 'BinaryExpression';
  operator:
    | '+'
    | '-'
    | '*'
    | '/'
    | '%'
    | '=='
    | '!='
    | '<'
    | '<='
    | '>'
    | '>='
    | 'and'
    | 'or';
  left: Expression;
  right: Expression;
}

export interface TernaryExpression extends BaseNode {
  type: 'TernaryExpression';
  condition: Expression;
  consequent: Expression;
  alternate: Expression;
}

export interface TupleExpression extends BaseNode {
  type: 'TupleExpression';
  elements: Expression[];
}

export interface ArrayLiteral extends BaseNode {
  type: 'ArrayLiteral';
  elements: Expression[];
}

export interface IfExpression extends BaseNode {
  type: 'IfExpression';
  condition: Expression;
  thenBranch: Statement[] | Expression;
  elseBranch?: Statement[] | Expression;
}
