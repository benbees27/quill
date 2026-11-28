// Public API: works the same in Node and in the browser (plain ES modules, no build step).
import { tokenize } from './lexer.js';
import { parse } from './parser.js';
import { compile } from './compiler.js';
import { VM } from './vm.js';

export { tokenize, parse, compile, VM };
export { disassemble } from './disassembler.js';
export { display } from './runtime.js';
export { QuillError } from './errors.js';

export const compileSource = (src, opts) => compile(parse(tokenize(src)), opts);

/** Compile and run `src`; returns the printed lines. */
export function run(src, { maxSteps } = {}) {
  const lines = [];
  new VM({ print: (s) => lines.push(s), maxSteps }).run(compileSource(src));
  return lines;
}
