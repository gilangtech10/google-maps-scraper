import { create } from 'zustand'
import type { DotStyle } from '@/lib/dots'
import type { PlaceFilter, SavedView } from '@/lib/types'

export const EMPTY: PlaceFilter = { hide_closed: true }
const LEVELS = ['province', 'city', 'district', 'village'] as const

interface Filters {
  filter: PlaceFilter
  order: string
  desc: boolean
  selected: string | null
  picked: ReadonlySet<string> // ticked in the table
  all: boolean // everything that matches is ticked, loaded or not
  view: 'table' | 'map'
  colour: DotStyle['by'] // of the dots on the map
  list: boolean // next to the map
  patch: (p: Partial<PlaceFilter>) => void
  replace: (f: Partial<PlaceFilter>) => void
  sort: (key: string) => void
  select: (key: string | null) => void
  pick: (keys: ReadonlySet<string>) => void
  pickAll: () => void
  open: (v: SavedView) => void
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

const NOTHING = { selected: null, picked: new Set<string>(), all: false }

export const useFilters = create<Filters>((set) => ({
  filter: EMPTY,
  order: 'first_seen',
  desc: true,
  ...NOTHING,
  view: 'table',
  colour: 'kind',
  list: true,
  patch: (p) => set((s) => ({ filter: applyPatch(s.filter, p), ...NOTHING })),
  replace: (f) => set({ filter: { ...EMPTY, ...f }, ...NOTHING }),
  sort: (key) => set((s) => (s.order === key ? { desc: !s.desc } : { order: key, desc: false })),
  select: (selected) => set({ selected }),
  pick: (picked) => set({ picked, all: false }),
  pickAll: () => set({ picked: NOTHING.picked, all: true }),
  open: ({ filter, order, desc }) => set({ filter: { ...EMPTY, ...filter }, order, desc, ...NOTHING }),
  setView: (view) => set({ view }),
  setColour: (colour) => set({ colour }),
  setList: (list) => set({ list }),
}))
