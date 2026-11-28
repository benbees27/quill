// Runtime errors come with a line number and a stack trace.
fn average(xs) {
  let total = 0
  for x in xs { total = total + x }
  return total / len(xs)
}

fn report(data) {
  return "average: " + average(data)
}

print(report([3, 4, 5]))
print(report([]))  // division by zero, three frames deep
