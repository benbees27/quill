// Value helpers shared by the VM, the REPL and the playground, plus the built-in functions.
//
// Value representation (plain JS values, so the VM stays fast and simple):
//   nil → null, bool → boolean, number → number, string → string,
//   list → Array, map → Map, function → Closure (vm.js) or native {native, name, fn, min, max}

/** Thrown by built-ins; the VM turns it into a runtime error with a stack trace. */
export class RuntimeFault extends Error {}

export const isFunction = (v) => v != null && (v.native === true || (v.fn && v.upvalues));
export const truthy = (v) => v !== null && v !== false;

export function typeOf(v) {
  if (v === null) return 'nil';
  if (Array.isArray(v)) return 'list';
  if (v instanceof Map) return 'map';
  if (isFunction(v)) return 'function';
  if (typeof v === 'boolean') return 'bool';
  return typeof v;
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Human-readable form. Strings are quoted only inside collections, like most REPLs. */
export function display(v, nested = false, seen = new Set()) {
  if (v === null) return 'nil';
  if (typeof v === 'string') return nested ? JSON.stringify(v) : v;
  if (typeof v === 'number') return Object.is(v, -0) ? '0' : String(v);
  if (typeof v === 'boolean') return String(v);
  if (seen.has(v)) return Array.isArray(v) ? '[...]' : '{...}';
  if (Array.isArray(v)) {
    seen.add(v);
    const s = `[${v.map((x) => display(x, true, seen)).join(', ')}]`;
    seen.delete(v);
    return s;
  }
  if (v instanceof Map) {
    seen.add(v);
    const s = `{${[...v].map(([k, x]) => `${typeof k === 'string' && IDENT.test(k) ? k : display(k, true)}: ${display(x, true, seen)}`).join(', ')}}`;
    seen.delete(v);
    return s;
  }
  if (v.native) return `<native ${v.name}>`;
  if (v.fn) return `<fn ${v.fn.name}>`;
  return String(v);
}

const fault = (msg) => {
  throw new RuntimeFault(msg);
};
const need = (cond, msg) => cond || fault(msg);
const isInt = (n) => Number.isInteger(n);

export function createNatives(vm) {
  const natives = new Map();
  const def = (name, min, max, fn) => natives.set(name, { native: true, name, min, max, fn });

  def('print', 0, Infinity, (...args) => {
    vm.print(args.map((a) => display(a)).join(' '));
    return null;
  });
  def('len', 1, 1, (x) => {
    if (typeof x === 'string' || Array.isArray(x)) return x.length;
    if (x instanceof Map) return x.size;
    return fault(`len() needs a string, list or map, got ${typeOf(x)}`);
  });
  def('type', 1, 1, typeOf);
  def('str', 1, 1, (x) => display(x));
  def('num', 1, 1, (x) => {
    const n = typeof x === 'number' ? x : Number(String(x).trim());
    return Number.isNaN(n) || String(x).trim() === '' ? null : n;
  });
  def('push', 2, 2, (list, v) => {
    need(Array.isArray(list), `push() needs a list, got ${typeOf(list)}`);
    list.push(v);
    return list;
  });
  def('pop', 1, 1, (list) => {
    need(Array.isArray(list), `pop() needs a list, got ${typeOf(list)}`);
    need(list.length > 0, 'pop() from an empty list');
    return list.pop();
  });
  def('keys', 1, 1, (m) => (need(m instanceof Map, `keys() needs a map, got ${typeOf(m)}`), [...m.keys()]));
  def('values', 1, 1, (m) => (need(m instanceof Map, `values() needs a map, got ${typeOf(m)}`), [...m.values()]));
  def('has', 2, 2, (c, k) => {
    if (c instanceof Map) return c.has(k);
    if (Array.isArray(c)) return c.includes(k);
    if (typeof c === 'string') return c.includes(String(k));
    return fault(`has() needs a map, list or string, got ${typeOf(c)}`);
  });
  def('range', 1, 3, (a, b, step = 1) => {
    const [from, to] = b === undefined ? [0, a] : [a, b];
    need(isInt(from) && isInt(to) && isInt(step), 'range() needs integers');
    need(step !== 0, 'range() step cannot be 0');
    need(Math.abs((to - from) / step) <= 10_000_000, 'range() is too large');
    const out = [];
    for (let i = from; step > 0 ? i < to : i > to; i += step) out.push(i);
    return out;
  });
  def('slice', 2, 3, (x, from, to) => {
    need(Array.isArray(x) || typeof x === 'string', `slice() needs a list or string, got ${typeOf(x)}`);
    return x.slice(from, to ?? undefined);
  });
  def('join', 1, 2, (list, sep = '') => {
    need(Array.isArray(list), `join() needs a list, got ${typeOf(list)}`);
    return list.map((x) => display(x)).join(display(sep));
  });
  def('split', 2, 2, (s, sep) => {
    need(typeof s === 'string' && typeof sep === 'string', 'split() needs two strings');
    return s.split(sep);
  });
  def('upper', 1, 1, (s) => (need(typeof s === 'string', 'upper() needs a string'), s.toUpperCase()));
  def('lower', 1, 1, (s) => (need(typeof s === 'string', 'lower() needs a string'), s.toLowerCase()));
  def('sort', 1, 1, (list) => {
    need(Array.isArray(list), `sort() needs a list, got ${typeOf(list)}`);
    const allNums = list.every((x) => typeof x === 'number');
    need(allNums || list.every((x) => typeof x === 'string'), 'sort() needs a list of all numbers or all strings');
    return [...list].sort(allNums ? (a, b) => a - b : undefined);
  });
  for (const name of ['floor', 'ceil', 'round', 'sqrt', 'abs']) {
    def(name, 1, 1, (x) => (need(typeof x === 'number', `${name}() needs a number, got ${typeOf(x)}`), Math[name](x)));
  }
  def('min', 1, Infinity, (...xs) => (need(xs.every((x) => typeof x === 'number'), 'min() needs numbers'), Math.min(...xs)));
  def('max', 1, Infinity, (...xs) => (need(xs.every((x) => typeof x === 'number'), 'max() needs numbers'), Math.max(...xs)));
  def('random', 0, 0, () => Math.random());
  def('clock', 0, 0, () => performance.now() / 1000);
  def('assert', 1, 2, (cond, msg) => (truthy(cond) ? null : fault(`assertion failed${msg == null ? '' : `: ${display(msg)}`}`)));
  def('error', 1, 1, (msg) => fault(display(msg)));
  return natives;
}
