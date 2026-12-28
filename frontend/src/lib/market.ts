import type { MarketRow } from './types'

/** Rows without a value always go last, whichever way the column is sorted. */
export function sortRows(rows: MarketRow[], key: Exclude<keyof MarketRow, 'filter' | 'opening'>, desc: boolean, openingsOnly: boolean): MarketRow[] {
  const side = desc ? -1 : 1
  return rows.filter((r) => r.opening || !openingsOnly).sort((a, b) => {
    const [x, y] = [a[key] ?? null, b[key] ?? null]
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1
    return side * (typeof x === 'string' ? x.localeCompare(String(y)) : x - Number(y))
  })
}
