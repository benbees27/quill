// Sieve of Eratosthenes
fn primes_below(limit) {
  let is_prime = []
  for i in range(limit) { push(is_prime, i >= 2) }
  let p = 2
  while p * p < limit {
    if is_prime[p] {
      let m = p * p
      while m < limit {
        is_prime[m] = false
        m = m + p
      }
    }
    p = p + 1
  }
  let out = []
  for i in range(limit) {
    if is_prime[i] { push(out, i) }
  }
  return out
}

let ps = primes_below(100)
print(len(ps), "primes below 100:")
print(join(ps, " "))
print("primes below 100000:", len(primes_below(100000)))
