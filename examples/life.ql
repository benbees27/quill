// Conway's Game of Life: a glider crossing a small wrapped board
let W = 10
let H = 8

fn blank() {
  let g = []
  for y in range(H) {
    let row = []
    for x in range(W) { push(row, false) }
    push(g, row)
  }
  return g
}

fn neighbours(g, x, y) {
  let n = 0
  for dy in [-1, 0, 1] {
    for dx in [-1, 0, 1] {
      if dx == 0 and dy == 0 { continue }
      if g[(y + dy) % H][(x + dx) % W] { n = n + 1 }
    }
  }
  return n
}

fn step(g) {
  let next = blank()
  for y in range(H) {
    for x in range(W) {
      let n = neighbours(g, x, y)
      next[y][x] = n == 3 or (g[y][x] and n == 2)
    }
  }
  return next
}

fn show(g, gen) {
  print("generation " + gen)
  for row in g {
    let line = ""
    for cell in row { if cell { line = line + "█" } else { line = line + "·" } }
    print(line)
  }
}

let g = blank()
for p in [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]] { g[p[1]][p[0]] = true }
for gen in range(0, 9, 4) {
  show(g, gen)
  for i in range(4) { g = step(g) }
}
