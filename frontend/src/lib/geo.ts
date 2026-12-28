import type { Feature, MultiPolygon, Point } from 'geojson'
import type { Region } from './types'

/** Outlines arrive as polygons > rings > [x, y, dx, dy, ...] in units of 0.00005 degrees. */
export type Outline = number[][][]
export type Shape = Region & { rings: Outline }
export type Bounds = [west: number, south: number, east: number, north: number]
type Ring = [number, number][]

export const INDONESIA: Bounds = [94.8, -11.2, 141.2, 6.3]
const UNIT = 20_000

function unpack(flat: number[]): Ring {
  const out: Ring = []
  let x = 0
  let y = 0
  for (let i = 0; i < flat.length; i += 2) {
    x += flat[i]
    y += flat[i + 1]
    out.push([x / UNIT, y / UNIT])
  }
  return out
}

/** Twice the signed area, and the centre of mass, of one ring. */
function centre(ring: Ring): { area: number; at: [number, number] } {
  const [ox, oy] = ring[0]
  let area = 0
  let cx = 0
  let cy = 0
  for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = [ring[i - 1][0] - ox, ring[i - 1][1] - oy]
    const [bx, by] = [ring[i][0] - ox, ring[i][1] - oy]
    const cross = ax * by - bx * ay
    area += cross
    cx += (ax + bx) * cross
    cy += (ay + by) * cross
  }
  return { area: Math.abs(area), at: area ? [ox + cx / (3 * area), oy + cy / (3 * area)] : [ox, oy] }
}

export interface RegionProps {
  code: string
  name: string
  places: number
  scanned: number // 0–1
}

export function toGeoJson(shapes: Shape[]) {
  const areas: Feature<MultiPolygon, RegionProps>[] = []
  const labels: Feature<Point, { code: string; name: string; size: number; places: number }>[] = []
  for (const s of shapes) {
    const coordinates = s.rings.map((polygon) => polygon.map(unpack))
    const main = coordinates.map((p) => centre(p[0])).reduce((a, b) => (b.area > a.area ? b : a))
    areas.push({
      type: 'Feature',
      properties: { code: s.code, name: s.name, places: s.places, scanned: s.villages ? s.scanned / s.villages : 0 },
      geometry: { type: 'MultiPolygon', coordinates },
    })
    labels.push({ type: 'Feature', properties: { code: s.code, name: s.name, size: main.area, places: s.places }, geometry: { type: 'Point', coordinates: main.at } })
  }
  return {
    areas: { type: 'FeatureCollection' as const, features: areas },
    labels: { type: 'FeatureCollection' as const, features: labels },
  }
}

export function boundsOf(shapes: Shape[]): Bounds | null {
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const shape of shapes)
    for (const [outer] of shape.rings)
      for (const [x, y] of unpack(outer)) {
        w = Math.min(w, x); s = Math.min(s, y); e = Math.max(e, x); n = Math.max(n, y)
      }
  return w < Infinity ? [w, s, e, n] : null
}

// ---- which regions to show ----------------------------------------------------
/** 1 = cities, 2 = districts, 3 = villages: the level that is comfortable to click at this zoom. */
export const levelAt = (zoom: number) => (zoom < 7.5 ? 1 : zoom < 11 ? 2 : 3)

/** The view widened to a coarse grid, so that small moves reuse what is already loaded. */
export function snapBox([w, s, e, n]: Bounds, level: number): Bounds {
  if (level === 1) return [-180, -90, 180, 90]
  const cell = level === 2 ? 1 : 0.2
  const down = (v: number) => +(Math.floor(v / cell) * cell).toFixed(1)
  const up = (v: number) => +(Math.ceil(v / cell) * cell).toFixed(1)
  return [down(w), down(s), up(e), up(n)]
}

// ---- places as points -----------------------------------------------------------
/** Web Mercator position (0–1), split into a coarse and a fine part: 32-bit floats alone jitter when zoomed in. */
export function project(lng: number, lat: number, out: Float32Array, i: number) {
  const x = (lng + 180) / 360
  const y = 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI)
  out[i] = x
  out[i + 1] = y
  out[i + 2] = x - out[i]
  out[i + 3] = y - out[i + 1]
}

export interface PointSet {
  count: number
  positions: Float32Array // x, y, fine x, fine y per place
  kinds: Uint8Array // see lib/kinds.ts
  busy: Uint8Array // 0–255, how many reviews on a logarithmic scale
  scores: Uint8Array // lead score, 0–100
  lngLat: (i: number) => [number, number]
  key: (i: number) => string
}

export function decodePoints(buffer: ArrayBuffer): PointSet {
  const count = new Uint32Array(buffer, 0, 1)[0]
  const coords = new Int32Array(buffer, 8, count * 2)
  const keys = new DataView(buffer, 8 + count * 8)
  const traits = new Uint8Array(buffer, 8 + count * 24, count * 3)
  const [kinds, busy, scores] = [new Uint8Array(count), new Uint8Array(count), new Uint8Array(count)]
  for (let i = 0; i < count; i++) {
    kinds[i] = traits[3 * i]
    busy[i] = traits[3 * i + 1]
    scores[i] = traits[3 * i + 2]
  }
  const lngLat = (i: number): [number, number] => [coords[2 * i] / 1e6, coords[2 * i + 1] / 1e6]
  const positions = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) project(coords[2 * i] / 1e6, coords[2 * i + 1] / 1e6, positions, i * 4)
  const hex = (at: number) => keys.getBigUint64(at).toString(16)
  return { count, positions, kinds, busy, scores, lngLat, key: (i) => `0x${hex(i * 16)}:0x${hex(i * 16 + 8)}` }
}

/** Every place within `radius` pixels of a point, nearest first. Fast enough to scan a million on each click. */
export function placesNear(set: PointSet, lng: number, lat: number, zoom: number, radius: number, limit = 40, shown?: (i: number) => boolean): number[] {
  const at = new Float32Array(4)
  project(lng, lat, at, 0)
  const reach = radius / (512 * 2 ** zoom)
  const { positions: p } = set
  const hits: [number, number][] = []
  for (let i = 0; i < set.count; i++) {
    const dx = p[4 * i] - at[0] + (p[4 * i + 2] - at[2])
    if (dx > reach || dx < -reach) continue
    const dy = p[4 * i + 1] - at[1] + (p[4 * i + 3] - at[3])
    const d = dx * dx + dy * dy
    if (d <= reach * reach && (!shown || shown(i))) hits.push([d, i])
  }
  return hits.sort((a, b) => a[0] - b[0]).slice(0, limit).map(([, i]) => i)
}

/** The most important place in every `cell` pixels of a box, the most important first: what is worth a name on the map. */
export function standouts(set: PointSet, [w, s, e, n]: Bounds, zoom: number, weight: ArrayLike<number>, cell: number, limit: number, shown?: (i: number) => boolean): number[] {
  const corner = new Float32Array(8)
  project(w, n, corner, 0)
  project(e, s, corner, 4)
  const [x0, y0, x1, y1] = [corner[0], corner[1], corner[4], corner[5]]
  const cells = (512 * 2 ** zoom) / cell
  const columns = Math.ceil((x1 - x0) * cells) + 1
  const best = new Map<number, number>()
  const { positions: p } = set
  for (let i = 0; i < set.count; i++) {
    const [x, y] = [p[4 * i], p[4 * i + 1]]
    if (x < x0 || x > x1 || y < y0 || y > y1 || (shown && !shown(i))) continue
    const at = Math.floor((y - y0) * cells) * columns + Math.floor((x - x0) * cells)
    const top = best.get(at)
    if (top === undefined || weight[i] > weight[top]) best.set(at, i)
  }
  return [...best.values()].sort((a, b) => weight[b] - weight[a] || a - b).slice(0, limit)
}

/** How many places a box holds, and the most important of them. Counts per weight instead of sorting, so a million is no trouble. */
export function topWithin(set: PointSet, [w, s, e, n]: Bounds, weight: Uint8Array, limit: number, shown?: (i: number) => boolean): { total: number; top: number[] } {
  const inside: number[] = []
  const per = new Uint32Array(256)
  for (let i = 0; i < set.count; i++) {
    const [x, y] = set.lngLat(i)
    if (x < w || x > e || y < s || y > n || (shown && !shown(i))) continue
    inside.push(i)
    per[weight[i]]++
  }
  let least = 255
  for (let sum = per[255]; least > 0 && sum < limit; sum += per[least]) least--
  // equals in a fixed order too, or the list would shuffle whenever the places are loaded again
  const order = (a: number, b: number) => weight[b] - weight[a] || set.busy[b] - set.busy[a] || set.positions[4 * a] - set.positions[4 * b]
  const top = inside.filter((i) => weight[i] >= least).sort(order).slice(0, limit)
  return { total: inside.length, top }
}

/** Where most places are. Ignores the odd one with a wrong position on the other side of the world. */
export function pointBounds(set: PointSet): Bounds | null {
  if (!set.count) return null
  const step = Math.max(1, Math.floor(set.count / 4000))
  const xs: number[] = []
  const ys: number[] = []
  for (let i = 0; i < set.count; i += step) {
    const [x, y] = set.lngLat(i)
    xs.push(x)
    ys.push(y)
  }
  const span = (v: number[]): [number, number] => {
    v.sort((a, b) => a - b)
    const cut = Math.floor(v.length * 0.01)
    return [v[cut], v[v.length - 1 - cut]]
  }
  const [w, e] = span(xs)
  const [s, n] = span(ys)
  return [w, s, e, n]
}
