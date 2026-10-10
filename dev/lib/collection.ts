/**
 * @file collection
 *
 * @description Small collection helpers exposed to `Inject_js` blocks.
 * They cover exactly the array calls those blocks used to make with lodash,
 * without pulling lodash in.
 */

/** Keep the first item of every distinct key. */
export function uniqBy<T>(arr: readonly T[], key: (item: T) => unknown): T[] {
  if (!arr) return []
  const seen = new Set<unknown>()
  return arr.filter((item) => {
    const id = key(item)
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
}

/** Bucket items by key, in first-seen order. */
export function groupBy<T>(arr: readonly T[], key: (item: T) => string): Record<string, T[]> {
  const out: Record<string, T[]> = {}
  if (!arr) return out
  for (const item of arr) {
    const id = key(item)
    out[id] ??= []
    out[id].push(item)
  }
  return out
}

/** Count items per key, in first-seen order. */
export function countBy<T>(arr: readonly T[], key: (item: T) => string): Record<string, number> {
  const out: Record<string, number> = {}
  if (!arr) return out
  for (const item of arr) {
    const id = key(item)
    out[id] = (out[id] ?? 0) + 1
  }
  return out
}

/** Split into consecutive slices of at most `size` items. */
export function chunk<T>(arr: readonly T[], size: number): T[][] {
  if (!arr) return []
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size))
  return out
}
