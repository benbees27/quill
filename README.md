# quill
**Live: [https://benbees27.github.io/quill/](https://benbees27.github.io/quill/)**

A small dynamic programming language, built from scratch: **lexer → Pratt parser → single-pass bytecode compiler → stack-based virtual machine**, with real closures. About 1,200 lines of dependency-free JavaScript that run unchanged in Node (CLI + REPL) and in the browser (playground).

![playground](docs/playground.jpg)

```
fn make_counter() {
  let count = 0
  return { inc: fn() { count = count + 1; return count } }
}
let c = make_counter()
c.inc(); c.inc()
print(c.inc())            // 3

for i in range(1, 6) {
  if i % 2 == 0 { continue }
  print(i, "squared is", i * i)
}
```

## Try it

```
node bin/quill.js examples/life.ql      # run a file
node bin/quill.js --disasm examples/closures.ql
node bin/quill.js                       # REPL (multi-line blocks supported)
npm run playground                      # browser playground → http://127.0.0.1:8790
npm test                                # 22 test groups
```

The playground shows **Output, Bytecode, Tokens and AST** for whatever you type, highlights the failing line on errors, can share programs as links, and stops runaway loops after 50M instructions so the tab never freezes.

## The language

| | |
|---|---|
| Values | `nil`, booleans, numbers, strings, lists `[1, 2]`, maps `{name: "ada", [key]: v}`, functions |
| Variables | `let x = 1`; block scoped; shadowing allowed |
| Functions | first-class, `fn name(a, b) { }` or `fn(a) { }`, closures, recursion |
| Control flow | `if / else if / else`, `while`, `for x in list/map/string`, `break`, `continue`, `return` |
| Operators | `+ - * / %`, `== != < <= > >=`, `and or !` (short-circuit), `l[-1]`, `m.field` |
| Truthiness | only `nil` and `false` are falsy |
| Built-ins | `print len type str num push pop keys values has range slice join split upper lower sort min max floor ceil round sqrt abs random clock assert error` |

Errors are reported with line/column and a stack trace:

```
runtime error at line 5: division by zero
  in average() at line 5
  in report() at line 9
  in script at line 13
```

## How it works

```
source ──lexer.js──▶ tokens ──parser.js──▶ AST ──compiler.js──▶ bytecode ──vm.js──▶ result
                     (line:col)     (Pratt)        (scopes resolved)   (stack + call frames)
```

**Parser** (`src/parser.js`): recursive descent for statements, Pratt precedence climbing for expressions. Assignment is right-associative and validated (`1 + 2 = 3` is a syntax error pointing at the `=`).

**Compiler** (`src/compiler.js`) resolves every variable *at compile time* to one of three kinds:

- **local**: an index into the current call frame's stack window, so access is O(1) with no name lookup
- **upvalue**: a variable captured from an enclosing function
- **global**: a top-level `let`, looked up by name (late-bound, so top-level functions can be mutually recursive)

Jumps are emitted with placeholder offsets and back-patched. `break`/`continue` pop exactly the locals they jump past. A `for` loop desugars into hidden `(seq)` and `(i)` locals plus one `ITER_NEXT` instruction, and the loop variable is a fresh local each iteration, so closures made inside a loop capture that iteration's value, not the last one.

**VM** (`src/vm.js`): a single `switch` dispatch loop over 38 opcodes, with the hot frame state (`code`, `ip`, `base`) cached in local variables. Closures use **upvalues**: while the enclosing frame is alive, an upvalue points at the variable's stack slot (*open*). When the frame or block ends, `CLOSE_UPVALUE`/`RETURN` copy the value into the upvalue (*closed*). Closures sharing a variable share one upvalue object, so mutations are visible to all of them, and variables that are never captured cost nothing extra. The VM also enforces an instruction budget and a frame limit, so `while true {}` and runaway recursion produce clean errors instead of hangs or JS stack overflows.

![bytecode view](docs/bytecode.jpg)

Example listing (`node bin/quill.js --disasm`):

```
== fn adder (1 params, 0 upvalues) ==
0000    1  CLOSURE              <fn anonymous> local[1]
0004    |  RETURN
== fn anonymous (1 params, 1 upvalues) ==
0000    1  GET_UPVALUE   0
0002    |  GET_LOCAL     1
0004    |  ADD
0005    |  RETURN
```

## Performance

`fib(25)` (242,785 calls) runs in about 100 ms on Node 24, with all values as plain JS values (lists are Arrays, maps are Maps), so the VM avoids boxing.

## Tests

`npm test` covers precedence, scoping and shadowing, closures (shared mutation, three-level capture, values surviving their block, per-iteration loop variables), `break`/`continue` cleanup with captured locals, recursion, every error class with exact line:column positions, stack traces, runaway-program limits, REPL mode, the disassembler, and the output of every example program.

## Possible next steps

Classes/methods, string interpolation, a mark-and-sweep GC over a custom heap (currently delegated to the JS GC), constant folding, and calling quill closures from built-ins (`map`/`filter`).
