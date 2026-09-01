/**
 * Every random choice the seed makes comes from here. A demo world that
 * shifts between runs makes screenshots unreproducible and "did that number
 * change because of my code?" unanswerable, so there is no Math.random
 * anywhere under src/seed.
 */

const hashSeed = (seed: string): number => {
  let h = 2166136261
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export type Rng = {
  next: () => number
  int: (min: number, max: number) => number
  pick: <T>(items: readonly T[]) => T
  weighted: <T>(entries: readonly (readonly [T, number])[]) => T
  bool: (probability: number) => boolean
  shuffle: <T>(items: readonly T[]) => T[]
}

/** mulberry32 — 32 bits of state, uniform enough for demo data and tiny. */
export const createRng = (seed: string): Rng => {
  let state = hashSeed(seed)

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  const int = (min: number, max: number): number =>
    min + Math.floor(next() * (max - min + 1))

  const pick = <T>(items: readonly T[]): T => {
    if (items.length === 0) throw new Error("cannot pick from an empty list")
    return items[int(0, items.length - 1)]
  }

  const weighted = <T>(entries: readonly (readonly [T, number])[]): T => {
    const total = entries.reduce((sum, [, weight]) => sum + weight, 0)
    let cursor = next() * total
    for (const [value, weight] of entries) {
      cursor -= weight
      if (cursor <= 0) return value
    }
    return entries[entries.length - 1][0]
  }

  const bool = (probability: number): boolean => next() < probability

  const shuffle = <T>(items: readonly T[]): T[] => {
    const copy = [...items]
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = int(0, i)
      const swap = copy[i]
      copy[i] = copy[j]
      copy[j] = swap
    }
    return copy
  }

  return { next, int, pick, weighted, bool, shuffle }
}
