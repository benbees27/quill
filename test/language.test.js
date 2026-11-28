import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { run, compileSource, disassemble, tokenize, VM, QuillError } from '../src/index.js';

const out = (src) => run(src).join('\n');
const fails = (src, kind, pattern) => {
  assert.throws(() => run(src), (e) => {
    assert.ok(e instanceof QuillError, `expected QuillError, got ${e}`);
    assert.equal(e.kind, kind, `wrong error kind for: ${e.message}`);
    assert.match(e.message, pattern);
    return true;
  });
};

test('arithmetic and precedence', () => {
  assert.equal(out('print(1 + 2 * 3 - 4 / 2, (1 + 2) * 3, -2 * -3, 7 % 3, -7 % 3)'), '5 9 6 1 2');
  assert.equal(out('print(1 < 2 == true, 1_000_000, 0.5 + 0.25)'), 'true 1000000 0.75');
});

test('strings', () => {
  assert.equal(out('print("a" + 1 + true, "ab" * 3, len("héllo"), "tab\\there", "q\\"uote")'), 'a1true ababab 5 tab\there q"uote');
  assert.equal(out('print("abc"[1], "abc"[-1], upper("x"), split("a,b", ","))'), 'b c X ["a", "b"]');
});

test('only nil and false are falsy; and/or short-circuit and return operands', () => {
  assert.equal(out('print(!nil, !false, !0, !"", nil or "d", 0 and "x", false and undefined_fn())'), 'true true false false d x false');
});

test('block scoping and shadowing', () => {
  assert.equal(out('let x = "global"\n{ let x = "outer"\n { let x = "inner"\n print(x) }\n print(x) }\nprint(x)'), 'inner\nouter\nglobal');
});

test('closures share captured variables', () => {
  const src = `
    fn pair() {
      let n = 0
      return [fn() { n = n + 1 }, fn() { return n }]
    }
    let p = pair()
    p[0](); p[0]()
    print(p[1]())`;
  assert.equal(out(src), '2');
});

test('closures capture through several levels', () => {
  const src = `
    fn outer() {
      let x = "x"
      fn middle() {
        fn inner() { return x + "!" }
        return inner
      }
      return middle
    }
    print(outer()()())`;
  assert.equal(out(src), 'x!');
});

test('captured variables outlive their block (closed upvalues)', () => {
  const src = `
    let f = nil
    { let secret = 42
      f = fn() { return secret } }
    print(f())`;
  assert.equal(out(src), '42');
});

test('each for-loop iteration has a fresh variable', () => {
  assert.equal(out('let fs = []\nfor i in [1, 2, 3] { push(fs, fn() { return i }) }\nfor f in fs { print(f()) }'), '1\n2\n3');
});

test('break and continue clean up locals, including captured ones', () => {
  const src = `
    let keep = []
    for i in range(10) {
      let sq = i * i
      push(keep, fn() { return sq })
      if i == 1 { continue }
      if i == 3 { break }
    }
    let total = 0
    for f in keep { total = total + f() }
    print(len(keep), total)
    let n = 0
    while true { n = n + 1; let tmp = n; if tmp >= 5 { break } }
    print(n)`;
  assert.equal(out(src), '4 14\n5');
});

test('nested loops: break only exits the inner loop', () => {
  assert.equal(out('let s = ""\nfor a in range(3) { for b in range(3) { if b == 2 { break } s = s + a + b + " " } }\nprint(s)'), '00 01 10 11 20 21 ');
});

test('recursion and mutual recursion between globals', () => {
  assert.equal(out('fn fact(n) { if n <= 1 { return 1 } return n * fact(n - 1) }\nprint(fact(10))'), '3628800');
  assert.equal(out('fn even(n) { if n == 0 { return true } return odd(n - 1) }\nfn odd(n) { if n == 0 { return false } return even(n - 1) }\nprint(even(10), odd(7))'), 'true true');
  assert.equal(out('fn go() { fn loop(n) { if n == 0 { return "done" } return loop(n - 1) } return loop(50) }\nprint(go())'), 'done');
});

test('lists and maps', () => {
  assert.equal(out('let l = [1, 2, 3]\nl[-1] = 30\npush(l, 4)\nprint(l, l[2], len(l), pop(l), [1] + [2])'), '[1, 2, 30] 30 4 4 [1, 2]', 'args are evaluated left to right; pop() mutates the same list before print runs');
  assert.equal(out('let m = {a: 1, "b c": 2, [1 + 1]: "two"}\nm.d = m.a + 10\nprint(m, m["b c"], m[2], m.missing, keys(m))'), '{a: 1, "b c": 2, 2: "two", d: 11} 2 two nil ["a", "b c", 2, "d"]');
  assert.equal(out('let total = 0\nfor k in {x: 1, y: 2} { total = total + len(k) }\nprint(total)'), '2');
  assert.equal(out('let l = [1]\npush(l, l)\nprint(l)'), '[1, [...]]');
});

test('assignment is an expression and chains right to left', () => {
  assert.equal(out('let a = 0\nlet b = 0\na = b = 5\nprint(a, b)'), '5 5');
});

test('built-ins', () => {
  assert.equal(out('print(range(3), range(2, 5), range(5, 0, -2), num("4.5"), num("x"), str([1]), type({}), sort([3, 1, 2]))'), '[0, 1, 2] [2, 3, 4] [5, 3, 1] 4.5 nil [1] map [1, 2, 3]');
  assert.equal(out('print(min(3, 1), max(3, 1), floor(2.7), abs(-2), join([1, 2], "-"), slice([1, 2, 3], 1), has([1, 2], 2))'), '1 3 2 2 1-2 [2, 3] true');
});

test('syntax errors point at the problem', () => {
  for (const [src, pattern, line, col] of [
    ['let = 3', /expected a variable name/, 1, 5],
    ['print(1 +)', /expected an expression but found '\)'/, 1, 10],
    ['if x {\n  print(1)', /expected '}'/, 1, 6],
    ['let s = "open', /unterminated string/, 1, 9],
    ['1 + 2 = 3', /invalid assignment target/, 1, 7],
    ['let x = 1 # 2', /unexpected character '#'/, 1, 11],
  ]) {
    try {
      run(src);
      assert.fail(`should not parse: ${src}`);
    } catch (e) {
      assert.equal(e.kind, 'syntax', src);
      assert.match(e.message, pattern);
      assert.deepEqual([e.line, e.col], [line, col], `position for ${src}`);
    }
  }
});

test('compile errors', () => {
  fails('return 1', 'compile', /can't return from top-level/);
  fails('break', 'compile', /outside of a loop/);
  fails('fn f() { while true { fn g() { break } } }', 'compile', /outside of a loop/);
  fails('{ let a = 1\nlet a = 2 }', 'compile', /already declared/);
  fails('{ let a = a }', 'compile', /own initializer/);
});

test('runtime errors have line numbers and stack traces', () => {
  fails('print(nope)', 'runtime', /undefined variable 'nope'/);
  fails('fn f(a, b) {}\nf(1)', 'runtime', /f\(\) takes 2 arguments but got 1/);
  fails('[1, 2][5]', 'runtime', /index 5 out of range/);
  fails('1 + nil', 'runtime', /can't add number and nil/);
  fails('"a" < 1', 'runtime', /can't compare string and number/);
  fails('for x in 5 {}', 'runtime', /range\(n\)/);
  fails('len(1, 2)', 'runtime', /len\(\) takes 1 argument but got 2/);
  fails('assert(1 == 2, "math")', 'runtime', /assertion failed: math/);
  fails('undefined_global = 1', 'runtime', /declare it with let/);
  try {
    run('fn a() { return b() }\nfn b() { return 1 / 0 }\na()');
  } catch (e) {
    assert.equal(e.line, 2);
    assert.deepEqual(e.trace, ['b() at line 2', 'a() at line 1', 'script at line 3']);
  }
});

test('runaway programs are stopped', () => {
  assert.throws(() => run('while true {}', { maxSteps: 10_000 }), /step limit of 10,000 instructions exceeded/);
  assert.throws(() => run('fn f() { return f() }\nf()'), /stack overflow/);
});

test('REPL mode returns the last expression and keeps globals', () => {
  const vm = new VM({ print: () => {} });
  vm.run(compileSource('let x = 20', { repl: true }));
  assert.equal(vm.run(compileSource('x + 1', { repl: true })), 21);
  assert.equal(vm.run(compileSource('let y = 1', { repl: true })), null);
});

test('tokens carry positions', () => {
  const [let_, name, eq, num] = tokenize('let x =\n  42');
  assert.deepEqual([let_.type, name.value, eq.type], ['let', 'x', '=']);
  assert.deepEqual([num.value, num.line, num.col], [42, 2, 3]);
});

test('disassembler lists nested functions and upvalues', () => {
  const listing = disassemble(compileSource('fn adder(a) { return fn(b) { return a + b } }'));
  assert.match(listing, /== script ==/);
  assert.match(listing, /== fn adder \(1 params, 0 upvalues\) ==/);
  assert.match(listing, /CLOSURE\s+<fn anonymous> local\[1\]/);
  assert.match(listing, /GET_UPVALUE\s+0/);
});

test('every example runs, with the expected results', () => {
  const dir = new URL('../examples/', import.meta.url);
  const expected = {
    'closures.ql': ['a: 3 b: 1', 'callback 2', 'compose(inc, dbl)(5) = 11', 'memoized: 3 lookups, 1 real call'],
    'fib.ql': ['fib(25) = 75025'],
    'primes.ql': ['25 primes below 100:', 'primes below 100000: 9592'],
    'quicksort.ql': ['[3, 3, 9, 10, 27, 38, 43, 82]'],
    'tour.ql': ['hi, reader!', 'collatz reached 1'],
    'life.ql': ['generation 8', '··███·····'],
  };
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.ql'))) {
    const src = readFileSync(new URL(file, dir), 'utf8');
    if (file === 'errors.ql') {
      assert.throws(() => run(src), /division by zero/);
      continue;
    }
    const lines = run(src);
    for (const line of expected[file] ?? []) assert.ok(lines.includes(line), `${file} should print "${line}"\n${lines.join('\n')}`);
  }
});
