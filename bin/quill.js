#!/usr/bin/env node
// quill CLI:  quill file.ql   |   quill --disasm file.ql   |   quill --tokens/--ast file.ql   |   quill  (REPL)
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { tokenize, parse, compileSource, disassemble, display, VM, QuillError } from '../src/index.js';

const args = process.argv.slice(2);
const flag = args.find((a) => a.startsWith('--'));
const file = args.find((a) => !a.startsWith('--'));

function report(e) {
  if (!(e instanceof QuillError)) throw e;
  console.error(`\x1b[31m${e}\x1b[0m`);
}

if (flag === '--help' || flag === '-h') {
  console.log('usage: quill [--disasm | --tokens | --ast] [file.ql]\n  no file: start the REPL');
} else if (file) {
  let src;
  try {
    src = readFileSync(file, 'utf8');
  } catch (e) {
    console.error(`quill: can't read ${file}: ${e.code ?? e.message}`);
    process.exit(2);
  }
  try {
    if (flag === '--tokens') for (const t of tokenize(src)) console.log(`${t.line}:${t.col}\t${t.type}${t.value != null && t.value !== t.type ? `\t${JSON.stringify(t.value)}` : ''}`);
    else if (flag === '--ast') console.log(JSON.stringify(parse(tokenize(src)), null, 2));
    else if (flag === '--disasm') console.log(disassemble(compileSource(src)));
    else new VM().run(compileSource(src));
  } catch (e) {
    report(e);
    process.exitCode = 1;
  }
} else {
  repl();
}

function repl() {
  const vm = new VM();
  console.log('quill REPL. Blocks can span lines; Ctrl+D or .exit to quit.');
  const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
  let buffer = '';
  rl.prompt();
  rl.on('line', (line) => {
    if (line.trim() === '.exit') return rl.close();
    buffer += line + '\n';
    // Keep reading while brackets are unbalanced so multi-line functions can be typed naturally.
    const depth = [...buffer.replace(/"(\\.|[^"\\])*"/g, '').replace(/\/\/.*$/gm, '')].reduce((d, c) => d + ('{[('.includes(c) ? 1 : ')]}'.includes(c) ? -1 : 0), 0);
    if (depth > 0) {
      rl.setPrompt('. ');
      return rl.prompt();
    }
    try {
      const result = vm.run(compileSource(buffer, { repl: true }));
      if (result !== null) console.log(`\x1b[36m${display(result, true)}\x1b[0m`);
    } catch (e) {
      report(e);
    }
    buffer = '';
    rl.setPrompt('> ');
    rl.prompt();
  });
  rl.on('close', () => process.exit(0));
}
