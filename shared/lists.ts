export function groupBy<T>(list: Iterable<T>, key: (t: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const t of list) {
    const k = key(t)
    const same = out.get(k)
    if (same) same.push(t)
    else out.set(k, [t])
  }
  return out
}

/** The one in the middle, so that one odd edition doesn't count for much. */
export const median = (list: number[]): number => {
  const [sorted, half] = [[...list].sort((a, b) => a - b), Math.floor(list.length / 2)]
  return list.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2
}

/** The first of them, when several are just as common. */
export const mostCommon = (list: string[]): string | undefined => [...groupBy(list, (x) => x)].sort((a, b) => b[1].length - a[1].length)[0]?.[0]
