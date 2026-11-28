// Closures capture variables, not values, and every closure sharing a
// variable sees the same one. The compiler only "boxes" variables that
// are actually captured (upvalues), so ordinary locals stay on the stack.

fn make_counter() {
  let count = 0
  return {
    inc: fn() { count = count + 1; return count },
    get: fn() { return count },
  }
}

let a = make_counter()
let b = make_counter()
a.inc(); a.inc(); a.inc()
b.inc()
print("a:", a.get(), "b:", b.get())

// Each loop iteration gets a fresh variable, so these remember 0, 1, 2
let callbacks = []
for i in range(3) {
  push(callbacks, fn() { return "callback " + i })
}
for cb in callbacks { print(cb()) }

// Functions returning functions
fn compose(f, g) { return fn(x) { return f(g(x)) } }
let inc = fn(x) { return x + 1 }
let dbl = fn(x) { return x * 2 }
print("compose(inc, dbl)(5) =", compose(inc, dbl)(5))

// Memoization with a closed-over map
fn memo(f) {
  let cache = {}
  return fn(n) {
    if !has(cache, n) { cache[n] = f(n) }
    return cache[n]
  }
}
let calls = 0
let slow_square = fn(n) { calls = calls + 1; return n * n }
let fast = memo(slow_square)
fast(12); fast(12); fast(12)
print("memoized: 3 lookups,", calls, "real call")
