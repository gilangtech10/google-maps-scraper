import type { PointSet } from './geo'
import { FAMILIES } from './kinds'

/** How the dots are coloured and which are shown. The same choice decides what can be clicked. */
export interface DotStyle {
  by: 'kind' | 'score'
  hide: number[] // kinds
  min: number // lead score
}
export const EVERYTHING: DotStyle = { by: 'kind', hide: [], min: 0 }

/** Lead scores in four steps of one colour, the strongest for the best leads: about one place in twelve. */
export const BANDS = [
  { from: 85, label: '85 and up', light: '#44208a', dark: '#d2c3ff' },
  { from: 70, label: '70 to 84', light: '#6b45b5', dark: '#a288e0' },
  { from: 50, label: '50 to 69', light: '#8f74c9', dark: '#7c63b8' },
  { from: 0, label: 'Under 50', light: '#b3a4d6', dark: '#5b4a86' },
]

export const HIDDEN = 255
const FAMILY = [0, 1, 2, 3, 4, 5, 6, 7].map((kind) => FAMILIES.findIndex((f) => f.kinds.includes(kind)))

/** The colour group a dot belongs to (a place in FAMILIES or BANDS), or HIDDEN. */
export function groupOf(kind: number, score: number, style: DotStyle): number {
  if (score < style.min || style.hide.includes(kind)) return HIDDEN
  return style.by === 'kind' ? FAMILY[kind] : BANDS.findIndex((b) => score >= b.from)
}
export const isShown = (set: PointSet, style: DotStyle) => (i: number) => groupOf(set.kinds[i], set.scores[i], style) !== HIDDEN

/** Hides the kinds of a family, or brings them back. */
export function toggleFamily(hide: number[], kinds: number[]): number[] {
  return kinds.every((k) => hide.includes(k)) ? hide.filter((k) => !kinds.includes(k)) : [...new Set([...hide, ...kinds])].sort()
}
