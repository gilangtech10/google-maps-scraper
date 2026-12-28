import { describe, expect, it } from 'vitest'
import { groupOf, HIDDEN, toggleFamily } from './dots'

describe('dots', () => {
  it('groups kinds by colour and hides what is switched off', () => {
    expect([1, 2, 4, 0].map((kind) => groupOf(kind, { hide: [] }))).toEqual([0, 1, 2, 3])
    expect([1, 2].map((kind) => groupOf(kind, { hide: [2] }))).toEqual([0, HIDDEN])
  })
  it('switches a whole family at once', () => {
    expect(toggleFamily([1], [3, 4, 5])).toEqual([1, 3, 4, 5])
    expect(toggleFamily([1, 4], [3, 4, 5])).toEqual([1, 3, 4, 5])
    expect(toggleFamily([1, 3, 4, 5], [3, 4, 5])).toEqual([1])
  })
})
