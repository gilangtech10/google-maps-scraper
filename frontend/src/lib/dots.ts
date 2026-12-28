import { FAMILIES } from './kinds'
import type { PointSet } from './geo'

/** Which dots are shown. The same choice decides what can be clicked. */
export interface DotStyle {
  hide: number[] // kinds
}
export const EVERYTHING: DotStyle = { hide: [] }
export const HIDDEN = 255
const FAMILY = [0, 1, 2, 3, 4, 5, 6, 7].map((kind) => FAMILIES.findIndex((f) => f.kinds.includes(kind)))

/** The colour group a dot belongs to, or HIDDEN. */
export const groupOf = (kind: number, style: DotStyle) => (style.hide.includes(kind) ? HIDDEN : FAMILY[kind])
export const isShown = (set: PointSet, style: DotStyle) => (i: number) => groupOf(set.kinds[i], style) !== HIDDEN

/** Hides the kinds of a family, or brings them back. */
export function toggleFamily(hide: number[], kinds: number[]): number[] {
  return kinds.every((k) => hide.includes(k)) ? hide.filter((k) => !kinds.includes(k)) : [...new Set([...hide, ...kinds])].sort()
}
