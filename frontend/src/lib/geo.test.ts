import { describe, expect, it } from 'vitest'
import { boundsOf, decodePoints, levelAt, placesNear, pointBounds, type Shape, snapBox, standouts, toGeoJson, topWithin } from './geo'

// a 0.01 degree square whose south-west corner is at 106.8, -6.2
const square: Shape = {
  code: '31.71', name: 'Square', level: 1, villages: 4, scanned: 1, places: 9,
  rings: [[[2_136_000, -124_000, 200, 0, 0, 200, -200, 0, 0, -200]]],
}

function pack(points: [number, number, bigint, bigint][]) {
  const view = new DataView(new ArrayBuffer(8 + points.length * 27))
  view.setUint32(0, points.length, true)
  points.forEach(([lng, lat, a, b], i) => {
    view.setInt32(8 + i * 8, Math.round(lng * 1e6), true)
    view.setInt32(12 + i * 8, Math.round(lat * 1e6), true)
    view.setBigUint64(8 + points.length * 8 + i * 16, a)
    view.setBigUint64(16 + points.length * 8 + i * 16, b)
    ;[i % 8, 100 + i, 50 + i].forEach((v, j) => view.setUint8(8 + points.length * 24 + i * 3 + j, v % 256))
  })
  return view.buffer
}

describe('region outlines', () => {
  it('unpacks steps into coordinates and labels the middle', () => {
    const { areas, labels } = toGeoJson([square])
    const ring = areas.features[0].geometry.coordinates[0][0]
    expect(ring).toHaveLength(5)
    expect(ring[2][0]).toBeCloseTo(106.81)
    expect(ring[2][1]).toBeCloseTo(-6.19)
    expect(ring[4]).toEqual(ring[0])
    expect(areas.features[0].properties.scanned).toBe(0.25)
    expect(labels.features[0].geometry.coordinates[0]).toBeCloseTo(106.805)
    expect(labels.features[0].geometry.coordinates[1]).toBeCloseTo(-6.195)
  })
  it('finds the box around shapes', () => {
    expect(boundsOf([square])?.map((v) => +v.toFixed(3))).toEqual([106.8, -6.2, 106.81, -6.19])
    expect(boundsOf([])).toBeNull()
  })
  it('gets finer with zoom and keeps the same box for small moves', () => {
    expect([5, 9, 12].map(levelAt)).toEqual([1, 2, 3])
    expect(snapBox([106.81, -6.23, 106.95, -6.11], 3)).toEqual(snapBox([106.82, -6.24, 106.96, -6.12], 3))
    expect(snapBox([106.81, -6.23, 106.95, -6.11], 3)).toEqual([106.8, -6.4, 107, -6])
  })
})

describe('places as points', () => {
  const set = decodePoints(pack([
    [106.8, -6.2, 0x2e69f5d2e764b12dn, 0xfedcba9876543210n],
    [106.8001, -6.2, 1n, 2n],
    [107.5, -6.9, 3n, 4n],
  ]))
  it('restores positions and keys', () => {
    expect(set.count).toBe(3)
    expect(set.lngLat(0)).toEqual([106.8, -6.2])
    expect(set.key(0)).toBe('0x2e69f5d2e764b12d:0xfedcba9876543210')
    expect(set.key(1)).toBe('0x1:0x2')
    expect([...set.kinds]).toEqual([0, 1, 2])
    expect([...set.busy]).toEqual([100, 101, 102])
    expect([...set.scores]).toEqual([50, 51, 52])
  })
  it('finds places near a click, nearest first, by screen distance', () => {
    expect(placesNear(set, 106.80009, -6.2, 15, 10)).toEqual([1, 0])
    expect(placesNear(set, 106.80009, -6.2, 19, 10)).toEqual([1])
    expect(placesNear(set, 100, 0, 15, 10)).toEqual([])
  })
  it('picks the most important place of every patch of map', () => {
    const near: [number, number, number, number] = [106.7, -6.3, 106.9, -6.1]
    expect(standouts(set, near, 12, set.busy, 40, 9)).toEqual([1])
    expect(standouts(set, near, 19, set.busy, 40, 9)).toEqual([1, 0])
    expect(standouts(set, near, 12, [9, 1, 1], 40, 9)).toEqual([0])
    expect(standouts(set, near, 12, set.busy, 40, 9, (i) => i !== 1)).toEqual([0])
    expect(standouts(set, [106, -7, 108, -6], 12, set.busy, 40, 1)).toEqual([2])
  })
  it('lists the most important places in a box', () => {
    const all: [number, number, number, number] = [106, -7, 108, -6]
    expect(topWithin(set, all, set.busy, 2)).toEqual({ total: 3, top: [2, 1] })
    expect(topWithin(set, all, set.busy, 9)).toEqual({ total: 3, top: [2, 1, 0] })
    expect(topWithin(set, [106.7, -6.3, 106.9, -6.1], set.busy, 1, (i) => i !== 1)).toEqual({ total: 1, top: [0] })
    expect(topWithin(set, [0, 0, 1, 1], set.busy, 5)).toEqual({ total: 0, top: [] })
  })
  it('ignores strays when framing the map', () => {
    const many = decodePoints(pack([...Array.from({ length: 300 }, (_, i): [number, number, bigint, bigint] => [106 + i / 1000, -6, 1n, 1n]), [-179, 52, 1n, 1n]]))
    const [w, , e, n] = pointBounds(many)!
    expect(w).toBeGreaterThanOrEqual(106)
    expect(e).toBeLessThan(106.4)
    expect(n).toBeCloseTo(-6)
    expect(pointBounds(decodePoints(pack([])))).toBeNull()
  })
})
