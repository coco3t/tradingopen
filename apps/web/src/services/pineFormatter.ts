/**
 * Pine Script Code Formatter
 * Formats Pine Script source code:
 * - Normalizes indentation to standard 4 spaces per block level
 * - Spaces around binary and assignment operators (=, ==, !=, :=, +=, -=, =>, etc.)
 * - Standardizes comma spacing
 * - Trims trailing whitespace and collapses excessive blank lines
 * - Preserves string literals and comment blocks
 */

export function formatPineScript(source: string): string {
  if (!source || !source.trim()) return source;

  const rawLines = source.split(/\r?\n/);
  const formattedLines: string[] = [];
  let currentIndentLevel = 0;
  let consecutiveBlankLines = 0;

  for (let i = 0; i < rawLines.length; i++) {
    const rawLine = rawLines[i];
    const trimmed = rawLine.trim();

    // Handle blank lines: allow max 1 empty line consecutively
    if (!trimmed) {
      consecutiveBlankLines++;
      if (consecutiveBlankLines <= 1) {
        formattedLines.push('');
      }
      continue;
    }
    consecutiveBlankLines = 0;

    // Preserve compiler directives unchanged
    if (trimmed.startsWith('//@')) {
      formattedLines.push(trimmed);
      continue;
    }

    // Preserve full line comments
    if (trimmed.startsWith('//')) {
      const commentContent = trimmed.slice(2).trim();
      const prefix = ' '.repeat(currentIndentLevel * 4);
      formattedLines.push(`${prefix}// ${commentContent}`);
      continue;
    }

    // Determine if previous line was a block opener
    const prevLine = i > 0 ? rawLines[i - 1].trim() : '';
    const isPrevBlockOpener =
      prevLine.endsWith('=>') ||
      /^(if|else\s+if|else|for|while)\b/.test(prevLine);

    // Calculate current indentation level based on raw indentation or block state
    // Measure leading spaces of rawLine to determine nesting
    const leadingSpaces = rawLine.match(/^[ \t]*/)?.[0] || '';
    let spaceCount = 0;
    for (const ch of leadingSpaces) {
      if (ch === '\t') spaceCount += 4;
      else if (ch === ' ') spaceCount += 1;
    }

    if (spaceCount === 0) {
      currentIndentLevel = 0;
    } else {
      currentIndentLevel = Math.max(1, Math.round(spaceCount / 4));
    }

    if (isPrevBlockOpener && currentIndentLevel === 0) {
      currentIndentLevel = 1;
    }

    // Format code content (preserving string literals)
    const formattedCode = formatLineTokens(trimmed);
    const indentPrefix = ' '.repeat(currentIndentLevel * 4);

    formattedLines.push(`${indentPrefix}${formattedCode}`);

    // If this line itself opens a block, next lines should be indented
    if (
      trimmed.endsWith('=>') ||
      /^(if|else\s+if|else|for|while)\b/.test(trimmed)
    ) {
      currentIndentLevel++;
    }
  }

  // Ensure trailing newline
  return formattedLines.join('\n').trimEnd() + '\n';
}

function formatLineTokens(line: string): string {
  // Split line into code and trailing inline comment if present
  let code = line;
  let inlineComment = '';

  const commentIdx = findCommentIndex(line);
  if (commentIdx >= 0) {
    code = line.slice(0, commentIdx).trimEnd();
    inlineComment = ' ' + line.slice(commentIdx).trim();
  }

  // Protect string literals from spacing changes
  const stringLiterals: string[] = [];
  const placeholder = '__STR_LITERAL_';

  const maskedCode = code.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, (match) => {
    stringLiterals.push(match);
    return `${placeholder}${stringLiterals.length - 1}__`;
  });

  // Normalize assignment and comparison operators: :=, ==, !=, <=, >=, =>, =, <, >
  let res = maskedCode;

  // Commas: ensure space after comma, no space before
  res = res.replace(/\s*,\s*/g, ', ');

  // Colons in ternary: ensure spaces around ? and : (when not part of :=)
  res = res.replace(/(?<!:)\s*\?\s*/g, ' ? ');
  res = res.replace(/(?<!:)\s*:\s*(?!=)/g, ' : ');

  // Compound assignments & equality
  res = res.replace(/\s*(:=|\+=|-=|\*=|\/=|==|!=|<=|>=|=>)\s*/g, ' $1 ');

  // Single equals (assignment or named arg):
  // in function call args like `length=14` or `color=color.blue`, keep or standardize as ` = `
  res = res.replace(/(?<![:!<>=])=(?![=<>])/g, ' = ');

  // Math operators +, -, *, / (when used as binary operators)
  res = res.replace(/\s*(\+|-)\s*(?=[a-zA-Z0-9_(])/g, ' $1 ');
  res = res.replace(/\s*(\*|\/)\s*/g, ' $1 ');

  // Clean up excessive whitespace
  res = res.replace(/[ \t]{2,}/g, ' ');

  // Restore string literals
  res = res.replace(/__STR_LITERAL_(\d+)__/g, (_m, idxStr) => {
    const idx = parseInt(idxStr, 10);
    return stringLiterals[idx] ?? '';
  });

  return res.trim() + inlineComment;
}

function findCommentIndex(line: string): number {
  let inDoubleQuote = false;
  let inSingleQuote = false;

  for (let i = 0; i < line.length - 1; i++) {
    const ch = line[i];
    if (ch === '"' && !inSingleQuote && (i === 0 || line[i - 1] !== '\\')) {
      inDoubleQuote = !inDoubleQuote;
    } else if (ch === "'" && !inDoubleQuote && (i === 0 || line[i - 1] !== '\\')) {
      inSingleQuote = !inSingleQuote;
    } else if (!inDoubleQuote && !inSingleQuote && ch === '/' && line[i + 1] === '/') {
      return i;
    }
  }
  return -1;
}
