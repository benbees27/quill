// A quick tour of quill. Edit anything and press Ctrl+Enter.

// Variables, numbers, strings
let name = "quill"
let version = 0.1
print("Hello from " + name + " v" + version)

// Functions are values; `fn name()` is sugar for `let name = fn()`
fn greet(who) {
  return "hi, " + who + "!"
}
print(greet("reader"))

// Lists and maps
let langs = ["rust", "js", "python"]
push(langs, "quill")
let me = {name: "Ada", likes: langs, level: 9000}
me.level = me.level + 1
print(me.name, "likes", len(me.likes), "languages, last is", me.likes[-1])
print(me)

// Control flow: if / else if / else, while, for-in, break, continue
for n in range(1, 6) {
  if n == 3 { continue }
  print(n, "squared is", n * n)
}

let x = 100
while x > 1 {
  if x % 2 == 0 { x = x / 2 } else { x = 3 * x + 1 }
}
print("collatz reached", x)

// Only nil and false are falsy
if 0 and "" and [] { print("0, \"\" and [] are all truthy") }
