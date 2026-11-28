// Functional quicksort on lists
fn quicksort(xs) {
  if len(xs) <= 1 { return xs }
  let pivot = xs[0]
  let less = []
  let more = []
  for x in slice(xs, 1) {
    if x < pivot { push(less, x) } else { push(more, x) }
  }
  return quicksort(less) + [pivot] + quicksort(more)
}

print(quicksort([38, 27, 43, 3, 9, 82, 10, 3]))
print(quicksort(split("the quick brown fox jumps over the lazy dog", " ")))
