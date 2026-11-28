// Stack-based bytecode interpreter with call frames and closures.
//
// Closures use the "upvalue" technique (as in Lua): while a captured variable's frame is alive,
// the upvalue points at its stack slot ("open"); when the frame or block ends, the value is
// copied into the upvalue ("closed"). Every closure sharing a variable shares one upvalue, so
// mutations are visible to all of them, and variables cost nothing unless they are captured.
import { Op } from './opcodes.js';
import { QuillError } from './errors.js';
import { RuntimeFault, createNatives, display, typeOf, truthy } from './runtime.js';

class Upvalue {
  constructor(slot) {
    this.slot = slot;
    this.closed = false;
    this.value = null;
  }
}

export class Closure {
  constructor(fn, upvalues) {
    this.fn = fn;
    this.upvalues = upvalues;
  }
}

const isKey = (k) => typeof k === 'string' || typeof k === 'number' || typeof k === 'boolean';

export class VM {
  /** @param {{print?: (line: string) => void, maxSteps?: number, maxFrames?: number}} opts */
  constructor({ print = (s) => console.log(s), maxSteps = Infinity, maxFrames = 2000 } = {}) {
    this.print = print;
    this.maxSteps = maxSteps;
    this.maxFrames = maxFrames;
    this.globals = createNatives(this);
    this.steps = 0;
  }

  /** Run a compiled script. Globals persist between runs (the REPL relies on this). */
  run(script) {
    const closure = new Closure(script, []);
    this.stack = [closure];
    this.frames = [{ closure, ip: 0, base: 0 }];
    this.open = [];
    this.steps = 0;
    return this.execute();
  }

  capture(slot) {
    let up = this.open.find((u) => u.slot === slot);
    if (!up) {
      up = new Upvalue(slot);
      this.open.push(up);
    }
    return up;
  }

  /** Close every open upvalue at or above `from` (the frame or block that owns them is ending). */
  closeUpvalues(from) {
    if (!this.open.length) return;
    this.open = this.open.filter((u) => {
      if (u.slot < from) return true;
      u.value = this.stack[u.slot];
      u.closed = true;
      return false;
    });
  }

  error(message) {
    const trace = [...this.frames].reverse().map((f) => {
      const ln = f.closure.fn.chunk.lines[Math.max(0, f.ip - 1)];
      return `${f.closure.fn.name === 'script' ? 'script' : `${f.closure.fn.name}()`} at line ${ln}`;
    });
    const top = this.frames[this.frames.length - 1];
    const line = top.closure.fn.chunk.lines[Math.max(0, top.ip - 1)];
    return new QuillError('runtime', message, line, 0, trace.length > 1 ? trace : []);
  }

  execute() {
    const stack = this.stack;
    let frame = this.frames[this.frames.length - 1];
    let { code, consts } = frame.closure.fn.chunk;
    let base = frame.base;
    let ip = frame.ip;
    const fail = (msg) => {
      frame.ip = ip;
      throw this.error(msg);
    };
    const pop = () => stack.pop();
    const numbers = (a, b, what) => {
      if (typeof a !== 'number' || typeof b !== 'number') fail(`can't ${what} ${typeOf(a)} and ${typeOf(b)}`);
    };

    for (;;) {
      if (++this.steps > this.maxSteps) fail(`step limit of ${this.maxSteps.toLocaleString()} instructions exceeded (infinite loop?)`);
      switch (code[ip++]) {
        case Op.CONST:
          stack.push(consts[code[ip++]]);
          break;
        case Op.NIL:
          stack.push(null);
          break;
        case Op.TRUE:
          stack.push(true);
          break;
        case Op.FALSE:
          stack.push(false);
          break;
        case Op.POP:
          stack.pop();
          break;
        case Op.GET_LOCAL:
          stack.push(stack[base + code[ip++]]);
          break;
        case Op.SET_LOCAL:
          stack[base + code[ip++]] = stack[stack.length - 1];
          break;
        case Op.GET_GLOBAL: {
          const name = consts[code[ip++]];
          if (!this.globals.has(name)) fail(`undefined variable '${name}'`);
          stack.push(this.globals.get(name));
          break;
        }
        case Op.SET_GLOBAL: {
          const name = consts[code[ip++]];
          if (!this.globals.has(name)) fail(`undefined variable '${name}' (declare it with let first)`);
          this.globals.set(name, stack[stack.length - 1]);
          break;
        }
        case Op.DEFINE_GLOBAL:
          this.globals.set(consts[code[ip++]], pop());
          break;
        case Op.GET_UPVALUE: {
          const u = frame.closure.upvalues[code[ip++]];
          stack.push(u.closed ? u.value : stack[u.slot]);
          break;
        }
        case Op.SET_UPVALUE: {
          const u = frame.closure.upvalues[code[ip++]];
          if (u.closed) u.value = stack[stack.length - 1];
          else stack[u.slot] = stack[stack.length - 1];
          break;
        }
        case Op.CLOSE_UPVALUE:
          this.closeUpvalues(stack.length - 1);
          stack.pop();
          break;
        case Op.GET_INDEX: {
          const key = pop();
          const obj = pop();
          if (Array.isArray(obj) || typeof obj === 'string') {
            if (!Number.isInteger(key)) fail(`${typeOf(obj)} index must be an integer, got ${typeOf(key)}`);
            const i = key < 0 ? obj.length + key : key;
            if (i < 0 || i >= obj.length) fail(`index ${key} out of range (length ${obj.length})`);
            stack.push(obj[i]);
          } else if (obj instanceof Map) {
            stack.push(obj.has(key) ? obj.get(key) : null);
          } else {
            fail(`can't index into ${typeOf(obj)}${typeof key === 'string' ? ` (looking up '${key}')` : ''}`);
          }
          break;
        }
        case Op.SET_INDEX: {
          const value = pop();
          const key = pop();
          const obj = pop();
          if (Array.isArray(obj)) {
            if (!Number.isInteger(key)) fail(`list index must be an integer, got ${typeOf(key)}`);
            const i = key < 0 ? obj.length + key : key;
            if (i < 0 || i >= obj.length) fail(`index ${key} out of range (length ${obj.length}); use push() to append`);
            obj[i] = value;
          } else if (obj instanceof Map) {
            if (!isKey(key)) fail(`map keys must be strings, numbers or bools, got ${typeOf(key)}`);
            obj.set(key, value);
          } else {
            fail(`can't assign into ${typeOf(obj)}`);
          }
          stack.push(value);
          break;
        }
        case Op.EQ: {
          const b = pop();
          stack.push(pop() === b);
          break;
        }
        case Op.NE: {
          const b = pop();
          stack.push(pop() !== b);
          break;
        }
        case Op.LT:
        case Op.LE:
        case Op.GT:
        case Op.GE: {
          const op = code[ip - 1];
          const b = pop();
          const a = pop();
          if (!((typeof a === 'number' && typeof b === 'number') || (typeof a === 'string' && typeof b === 'string'))) {
            fail(`can't compare ${typeOf(a)} and ${typeOf(b)}`);
          }
          stack.push(op === Op.LT ? a < b : op === Op.LE ? a <= b : op === Op.GT ? a > b : a >= b);
          break;
        }
        case Op.ADD: {
          const b = pop();
          const a = pop();
          if (typeof a === 'number' && typeof b === 'number') stack.push(a + b);
          else if (typeof a === 'string' || typeof b === 'string') stack.push(display(a) + display(b));
          else if (Array.isArray(a) && Array.isArray(b)) stack.push([...a, ...b]);
          else fail(`can't add ${typeOf(a)} and ${typeOf(b)}`);
          break;
        }
        case Op.SUB: {
          const b = pop();
          const a = pop();
          numbers(a, b, 'subtract');
          stack.push(a - b);
          break;
        }
        case Op.MUL: {
          const b = pop();
          const a = pop();
          if (typeof a === 'string' && Number.isInteger(b) && b >= 0) stack.push(a.repeat(b));
          else {
            numbers(a, b, 'multiply');
            stack.push(a * b);
          }
          break;
        }
        case Op.DIV:
        case Op.MOD: {
          const op = code[ip - 1];
          const b = pop();
          const a = pop();
          numbers(a, b, op === Op.DIV ? 'divide' : 'take the remainder of');
          if (b === 0) fail(op === Op.DIV ? 'division by zero' : 'modulo by zero');
          stack.push(op === Op.DIV ? a / b : ((a % b) + b) % b);
          break;
        }
        case Op.NEG: {
          const a = pop();
          if (typeof a !== 'number') fail(`can't negate ${typeOf(a)}`);
          stack.push(-a);
          break;
        }
        case Op.NOT:
          stack.push(!truthy(pop()));
          break;
        case Op.JUMP: {
          const off = code[ip++];
          ip += off;
          break;
        }
        case Op.JUMP_IF_FALSE: {
          const off = code[ip++];
          if (!truthy(stack[stack.length - 1])) ip += off;
          break;
        }
        case Op.LOOP: {
          const off = code[ip++];
          ip -= off;
          break;
        }
        case Op.CALL: {
          const argc = code[ip++];
          const callee = stack[stack.length - 1 - argc];
          if (callee instanceof Closure) {
            const { arity, name } = callee.fn;
            if (argc !== arity) fail(`${name}() takes ${arity} argument${arity === 1 ? '' : 's'} but got ${argc}`);
            if (this.frames.length >= this.maxFrames) fail('stack overflow (recursion too deep)');
            frame.ip = ip;
            frame = { closure: callee, ip: 0, base: stack.length - 1 - argc };
            this.frames.push(frame);
            ({ code, consts } = callee.fn.chunk);
            base = frame.base;
            ip = 0;
          } else if (callee?.native) {
            if (argc < callee.min || argc > callee.max) {
              const want = callee.min === callee.max ? callee.min : callee.max === Infinity ? `at least ${callee.min}` : `${callee.min}-${callee.max}`;
              fail(`${callee.name}() takes ${want} argument${want === 1 ? '' : 's'} but got ${argc}`);
            }
            const args = stack.splice(stack.length - argc, argc);
            stack.pop();
            let result;
            try {
              result = callee.fn(...args);
            } catch (e) {
              if (e instanceof RuntimeFault) fail(e.message);
              throw e;
            }
            stack.push(result === undefined ? null : result);
          } else {
            fail(`can't call ${typeOf(callee)}, only functions`);
          }
          break;
        }
        case Op.CLOSURE: {
          const fn = consts[code[ip++]];
          const upvalues = new Array(fn.upvalueCount);
          for (let i = 0; i < fn.upvalueCount; i++) {
            const isLocal = code[ip++];
            const index = code[ip++];
            upvalues[i] = isLocal ? this.capture(base + index) : frame.closure.upvalues[index];
          }
          stack.push(new Closure(fn, upvalues));
          break;
        }
        case Op.RETURN: {
          const result = pop();
          this.closeUpvalues(base);
          this.frames.pop();
          if (!this.frames.length) {
            stack.length = 0;
            return result;
          }
          stack.length = base;
          stack.push(result);
          frame = this.frames[this.frames.length - 1];
          ({ code, consts } = frame.closure.fn.chunk);
          base = frame.base;
          ip = frame.ip;
          break;
        }
        case Op.LIST: {
          const n = code[ip++];
          stack.push(stack.splice(stack.length - n, n));
          break;
        }
        case Op.MAP: {
          const n = code[ip++];
          const items = stack.splice(stack.length - 2 * n, 2 * n);
          const m = new Map();
          for (let i = 0; i < items.length; i += 2) {
            if (!isKey(items[i])) fail(`map keys must be strings, numbers or bools, got ${typeOf(items[i])}`);
            m.set(items[i], items[i + 1]);
          }
          stack.push(m);
          break;
        }
        case Op.ITER_PREP: {
          const v = pop();
          if (Array.isArray(v)) stack.push(v.slice());
          else if (v instanceof Map) stack.push([...v.keys()]);
          else if (typeof v === 'string') stack.push([...v]);
          else fail(`can't loop over ${typeOf(v)}; try range(n) for numbers`);
          break;
        }
        case Op.ITER_NEXT: {
          const slot = base + code[ip++];
          const off = code[ip++];
          const seq = stack[slot];
          const i = stack[slot + 1];
          if (i < seq.length) {
            stack[slot + 1] = i + 1;
            stack.push(seq[i]);
          } else {
            ip += off;
          }
          break;
        }
        default:
          fail(`corrupt bytecode: unknown opcode ${code[ip - 1]}`);
      }
    }
  }
}
