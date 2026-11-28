// Source text → tokens. Each token keeps its line and column for error messages.
import { QuillError } from './errors.js';

export const KEYWORDS = new Set([
  'let', 'fn', 'if', 'else', 'while', 'for', 'in', 'return', 'break', 'continue', 'true', 'false', 'nil', 'and', 'or',
]);

const TWO_CHAR = new Set(['==', '!=', '<=', '>=']);
const ONE_CHAR = new Set(['+', '-', '*', '/', '%', '<', '>', '=', '!', '(', ')', '{', '}', '[', ']', ',', '.', ':', ';']);
const ESCAPES = { n: '\n', t: '\t', r: '\r', '"': '"', '\\': '\\', '0': '\0' };

/** @returns {{type: string, value: any, line: number, col: number}[]} */
export function tokenize(src) {
  const tokens = [];
  let i = 0;
  let line = 1;
  let lineStart = 0;
  const push = (type, value, start) => tokens.push({ type, value, line, col: start - lineStart + 1 });
  const fail = (msg, at = i) => {
    throw new QuillError('syntax', msg, line, at - lineStart + 1);
  };

  while (i < src.length) {
    const c = src[i];
    if (c === '\n') {
      line++;
      lineStart = ++i;
    } else if (c === ' ' || c === '\t' || c === '\r') {
      i++;
    } else if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (/[0-9]/.test(c)) {
      const start = i;
      while (/[0-9_]/.test(src[i] ?? '')) i++;
      if (src[i] === '.' && /[0-9]/.test(src[i + 1] ?? '')) {
        i++;
        while (/[0-9_]/.test(src[i] ?? '')) i++;
      }
      push('num', Number(src.slice(start, i).replaceAll('_', '')), start);
    } else if (/[A-Za-z_]/.test(c)) {
      const start = i;
      while (/[A-Za-z0-9_]/.test(src[i] ?? '')) i++;
      const word = src.slice(start, i);
      push(KEYWORDS.has(word) ? word : 'ident', word, start);
    } else if (c === '"') {
      const start = i++;
      let s = '';
      while (src[i] !== '"') {
        if (i >= src.length || src[i] === '\n') fail('unterminated string', start);
        if (src[i] === '\\') {
          const e = ESCAPES[src[i + 1]];
          if (e === undefined) fail(`unknown escape \\${src[i + 1] ?? ''}`);
          s += e;
          i += 2;
        } else {
          s += src[i++];
        }
      }
      i++;
      push('str', s, start);
    } else if (TWO_CHAR.has(src.slice(i, i + 2))) {
      push(src.slice(i, i + 2), null, i);
      i += 2;
    } else if (ONE_CHAR.has(c)) {
      push(c, null, i);
      i++;
    } else {
      fail(`unexpected character '${c}'`);
    }
  }
  tokens.push({ type: 'eof', value: null, line, col: i - lineStart + 1 });
  return tokens;
}
