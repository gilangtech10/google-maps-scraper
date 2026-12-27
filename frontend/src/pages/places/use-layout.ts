import { useMemo } from 'react'
import { useSaveSettings, useSettings } from '@/hooks/queries'
import type { ColumnInfo, TableLayout } from '@/lib/types'

export interface Layout {
  columns: ColumnInfo[] // every column, in the user's order
  visible: ColumnInfo[]
  sizes: Record<string, number>
  toggle: (key: string) => void
  move: (key: string, before: string) => void
  resize: (sizes: Record<string, number>) => void
  showAll: () => void
  reset: () => void
}

/** Column order, visibility and widths, saved with the user's preferences. Exports follow the same layout. */
export function useLayout(all: ColumnInfo[] | undefined): Layout | null {
  const saved = useSettings().table
  const save = useSaveSettings()
  return useMemo(() => {
    if (!all) return null
    const known = new Set(all.map((c) => c.key))
    const order = (saved?.order ?? []).filter((k) => known.has(k))
    // columns added in a newer version go to the end
    const keys = [...order, ...all.map((c) => c.key).filter((k) => !order.includes(k))]
    const hidden = new Set(saved ? [...saved.hidden, ...all.filter((c) => !saved.order.includes(c.key) && !c.default).map((c) => c.key)]
      : all.filter((c) => !c.default).map((c) => c.key))
    const byKey = new Map(all.map((c) => [c.key, c]))
    const columns = keys.map((k) => byKey.get(k)!)
    const visible = columns.filter((c) => !hidden.has(c.key))
    const sizes = saved?.sizes ?? {}
    const store = (patch: Partial<TableLayout>) => save({ table: { order: keys, hidden: [...hidden], sizes, ...patch } })
    return {
      columns,
      visible,
      sizes,
      toggle: (key) => {
        const next = new Set(hidden)
        if (next.has(key)) next.delete(key)
        else if (visible.length > 1) next.add(key)
        store({ hidden: [...next] })
      },
      move: (key, before) => {
        if (key === before) return
        const next = keys.filter((k) => k !== key)
        const from = keys.indexOf(key)
        const to = keys.indexOf(before)
        next.splice(next.indexOf(before) + (from < to ? 1 : 0), 0, key)
        store({ order: next })
      },
      resize: (changed) => store({ sizes: { ...sizes, ...changed } }),
      showAll: () => store({ hidden: [] }),
      reset: () => save({ table: null }),
    }
  }, [all, saved, save])
}
