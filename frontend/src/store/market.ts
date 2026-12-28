import { create } from 'zustand'

export type MarketSort = 'name' | 'places' | 'usual' | 'reviews_each' | 'rating' | 'weak' | 'no_website'

interface Market {
  view: 'where' | 'what'
  category: string | null // null: the most common one
  parent: string // region code, '' for the whole country
  openings: boolean
  sort: MarketSort
  desc: boolean
  set: (p: Partial<Pick<Market, 'view' | 'category' | 'parent' | 'openings'>>) => void
  sortBy: (key: MarketSort) => void
}

export const EMPTY_MARKET = { category: null, parent: '', openings: false }

export const useMarket = create<Market>((set) => ({
  view: 'where',
  ...EMPTY_MARKET,
  sort: 'places',
  desc: true,
  set: (p) => set(p),
  sortBy: (key) => set((s) => (s.sort === key ? { desc: !s.desc } : { sort: key, desc: key !== 'name' })),
}))
