// Bytecode → readable listing, one section per function (nested functions follow their parent).
import { Op, OP_NAMES, OP_ARGS } from './opcodes.js';
import { display } from './runtime.js';

const NAMED = new Set([Op.CONST, Op.GET_GLOBAL, Op.SET_GLOBAL, Op.DEFINE_GLOBAL]);

export function disassemble(script) {
  const out = [];
  const queue = [script];
  while (queue.length) {
    const fn = queue.shift();
    out.push(fn.name === 'script' ? '== script ==' : `== fn ${fn.name} (${fn.arity} params, ${fn.upvalueCount} upvalues) ==`);
    const { code, lines, consts } = fn.chunk;
    let ip = 0;
    let lastLine = -1;
    while (ip < code.length) {
      const at = ip;
      const op = code[ip++];
      const args = [];
      let note = '';
      if (op === Op.CLOSURE) {
        const inner = consts[code[ip++]];
        queue.push(inner);
        note = `<fn ${inner.name}>`;
        for (let i = 0; i < inner.upvalueCount; i++) {
          const isLocal = code[ip++];
          note += ` ${isLocal ? 'local' : 'upvalue'}[${code[ip++]}]`;
        }
      } else {
        for (let k = 0; k < (OP_ARGS[op] ?? 0); k++) args.push(code[ip++]);
        if (NAMED.has(op)) note = display(consts[args[0]], true);
        else if (op === Op.JUMP || op === Op.JUMP_IF_FALSE) note = `→ ${String(ip + args[0]).padStart(4, '0')}`;
        else if (op === Op.LOOP) note = `→ ${String(ip - args[0]).padStart(4, '0')}`;
        else if (op === Op.ITER_NEXT) note = `done → ${String(ip + args[1]).padStart(4, '0')}`;
      }
      const ln = lines[at] === lastLine ? '   |' : String(lines[at]).padStart(4);
      lastLine = lines[at];
      out.push(`${String(at).padStart(4, '0')} ${ln}  ${(OP_NAMES[op] ?? `?${op}`).padEnd(14)}${args.join(' ').padEnd(7)}${note}`.trimEnd());
    }
    out.push('');
  }
  return out.join('\n');
}
