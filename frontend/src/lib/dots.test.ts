import { describe, expect, it } from 'vitest'
import { EVERYTHING, groupOf, HIDDEN, toggleFamily } from './dots'

describe('dots', () => {
  it('groups kinds by colour and hides what is switched off', () => {
    expect([1, 2, 4, 0].map((kind) => groupOf(kind, 0, EVERYTHING))).toEqual([0, 1, 2, 3])
    expect([1, 2].map((kind) => groupOf(kind, 0, { ...EVERYTHING, hide: [2] }))).toEqual([0, HIDDEN])
  })
  it('groups by lead score, best first', () => {
    const style = { ...EVERYTHING, by: 'score' as const }
    expect([100, 85, 84, 50, 0].map((score) => groupOf(1, score, style))).toEqual([0, 0, 1, 2, 3])
    expect([90, 69].map((score) => groupOf(1, score, { ...style, min: 70 }))).toEqual([0, HIDDEN])
    expect(groupOf(1, 90, { ...style, hide: [1] })).toBe(HIDDEN)
  })
  it('switches a whole family at once', () => {
    expect(toggleFamily([1], [3, 4, 5])).toEqual([1, 3, 4, 5])
    expect(toggleFamily([1, 4], [3, 4, 5])).toEqual([1, 3, 4, 5])
    expect(toggleFamily([1, 3, 4, 5], [3, 4, 5])).toEqual([1])
  })
})
