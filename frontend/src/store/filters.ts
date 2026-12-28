import { create } from 'zustand'
import type { DotStyle } from '@/lib/dots'
import type { PlaceFilter } from '@/lib/types'

export const EMPTY: PlaceFilter = { hide_closed: true }
const LEVELS = ['province', 'city', 'district', 'village'] as const

interface Filters {
  filter: PlaceFilter
  order: string
  desc: boolean
  selected: string | null
  view: 'table' | 'map'
  colour: DotStyle['by'] // of the dots on the map
  list: boolean // next to the map
  patch: (p: Partial<PlaceFilter>) => void
  replace: (f: Partial<PlaceFilter>) => void
  sort: (key: string) => void
  select: (key: string | null) => void
  setView: (view: Filters['view']) => void
  setColour: (colour: Filters['colour']) => void
  setList: (list: boolean) => void
}

/** Changing a region clears the narrower ones: a district only means something inside its city. */
export function applyPatch(filter: PlaceFilter, patch: Partial<PlaceFilter>): PlaceFilter {
  const next: PlaceFilter = { ...filter, ...patch }
  const changed = LEVELS.findIndex((l) => l in patch)
  if (changed >= 0) for (const l of LEVELS.slice(changed + 1)) if (!(l in patch)) delete next[l]
  for (const k of Object.keys(next) as (keyof PlaceFilter)[]) {
    if (k !== 'hide_closed' && (next[k] === undefined || next[k] === '' || next[k] === false || next[k] === 0 || (Array.isArray(next[k]) && !next[k].length))) delete next[k]
  }
  return next
}

export const useFilters = create<Filters>((set) => ({
  filter: EMPTY,
  order: 'first_seen',
  desc: true,
  selected: null,
  view: 'table',
  colour: 'kind',
  list: true,
  patch: (p) => set((s) => ({ filter: applyPatch(s.filter, p), selected: null })),
  replace: (f) => set({ filter: { ...EMPTY, ...f }, selected: null }),
  sort: (key) => set((s) => (s.order === key ? { desc: !s.desc } : { order: key, desc: false })),
  select: (selected) => set({ selected }),
  setView: (view) => set({ view }),
  setColour: (colour) => set({ colour }),
  setList: (list) => set({ list }),
}))
