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

/** The first of them, when several are just as common. */
export const mostCommon = (list: string[]): string | undefined => [...groupBy(list, (x) => x)].sort((a, b) => b[1].length - a[1].length)[0]?.[0]
