import { create } from 'zustand'
import type { Region } from '@/lib/types'

export type Tick = 'none' | 'some' | 'all'

/** Village codes nest ("31.71.01.1002"), so every ancestor's tally follows from the codes alone. */
export function tally(codes: Iterable<string>): Map<string, number> {
  const out = new Map<string, number>()
  for (const code of codes) {
    for (let i = code.length; i > 0; i = code.lastIndexOf('.', i - 1)) {
      const prefix = code.slice(0, i)
      out.set(prefix, (out.get(prefix) ?? 0) + 1)
    }
  }
  return out
}

export function tickOf(region: Pick<Region, 'code' | 'villages'>, counts: Map<string, number>): Tick {
  const n = counts.get(region.code) ?? 0
  return n === 0 ? 'none' : n >= region.villages ? 'all' : 'some'
}

interface Selection {
  codes: Set<string>
  counts: Map<string, number>
  path: string[] // open province, city, district
  mode: 'full_scan' | 'keyword'
  keywords: string
  view: 'list' | 'map'
  focus: string | null // region the map should move to
  add: (codes: string[]) => void
  removeUnder: (code: string) => void
  clear: () => void
  open: (path: string[], focus?: string) => void
  setView: (view: Selection['view']) => void
  setMode: (mode: Selection['mode']) => void
  setKeywords: (text: string) => void
}

const withCodes = (codes: Set<string>) => ({ codes, counts: tally(codes) })

export const useSelection = create<Selection>((set) => ({
  codes: new Set(),
  counts: new Map(),
  path: ['31', '31.71'],
  mode: 'full_scan',
  keywords: '',
  view: 'list',
  focus: null,
  add: (codes) => set((s) => withCodes(new Set([...s.codes, ...codes]))),
  removeUnder: (code) =>
    set((s) => withCodes(new Set([...s.codes].filter((c) => c !== code && !c.startsWith(`${code}.`))))),
  clear: () => set(withCodes(new Set())),
  open: (path, focus) => set(focus ? { path, focus } : { path }),
  setView: (view) => set({ view }),
  setMode: (mode) => set({ mode }),
  setKeywords: (keywords) => set({ keywords }),
}))
