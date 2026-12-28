import { create } from 'zustand'
import type { PlaceFilter } from '@/lib/types'
import { applyPatch } from './filters'

export const EMPTY_FINDER: PlaceFilter = { hide_closed: true, reachable: true, lead: 'no', website: 'no' }

interface Finder {
  view: 'find' | 'pipeline'
  filter: PlaceFilter
  selected: string | null
  setView: (view: Finder['view']) => void
  patch: (p: Partial<PlaceFilter>) => void
  select: (key: string | null) => void
}

export const useFinder = create<Finder>((set) => ({
  view: 'find',
  filter: EMPTY_FINDER,
  selected: null,
  setView: (view) => set({ view, selected: null }),
  patch: (p) => set((s) => ({ filter: applyPatch(s.filter, p), selected: null })),
  select: (selected) => set({ selected }),
}))
