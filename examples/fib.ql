// Recursion benchmark. Try changing N.
let N = 25

fn fib(n) {
  if n < 2 { return n }
  return fib(n - 1) + fib(n - 2)
}

let start = clock()
let result = fib(N)
print("fib(" + N + ") =", result)
print("took", round((clock() - start) * 1000), "ms")
