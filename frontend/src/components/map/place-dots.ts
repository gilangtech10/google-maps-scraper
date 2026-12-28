import { type Map, type MapMouseEvent, Marker } from 'maplibre-gl'
import { type DotStyle, EVERYTHING, groupOf, isShown } from '@/lib/dots'
import { type Bounds, placesNear, type PointSet, topWithin } from '@/lib/geo'
import { belowLabels, type Ink } from './basemap'
import { ICON, NamedPlaces } from './named-places'
import { dotSize, PointsLayer } from './points-layer'

const REACH = 9 // pixels around the pointer, at least
const REST = 90 // milliseconds the pointer stays on a dot before it counts
export const MOST = 25

export interface Hovered {
  key: string
  others: number // more places on the same spot
  x: number // the middle of the dot, in pixels from the corner of the map
  y: number
  gap: number // from there to the edge of the dot
}

type Pointer = Pick<MapMouseEvent, 'point' | 'lngLat'>

/** The places on one map: draws them, and knows which one is under the pointer. */
export class PlaceDots {
  readonly map: Map
  readonly layer: PointsLayer
  private named: NamedPlaces
  private minZoom: number
  private set?: PointSet
  private style = EVERYTHING
  private paused = false
  private changed = new Set<() => void>()
  private ring?: Marker

  constructor(map: Map, ink: Ink, minZoom: number) {
    this.map = map
    this.minZoom = minZoom
    this.layer = new PointsLayer('places', ink)
    map.addLayer(this.layer, belowLabels(map))
    this.named = new NamedPlaces(map, ink)
    map.on('moveend', this.refresh)
  }

  private refresh = () => {
    void this.named.update(this.set, this.style)
    this.changed.forEach((tell) => tell())
  }

  /** Calls back whenever other places are in view. Returns the clean-up. */
  onChange(tell: () => void) {
    this.changed.add(tell)
    return () => { this.changed.delete(tell) }
  }

  /** How many places are shown in a box or in view, and the first of them: the busiest, or the best leads. */
  top(limit: number, box?: Bounds) {
    const b = this.map.getBounds()
    const { set, style } = this
    if (!set) return null
    const { total, top } = topWithin(set, box ?? [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], style.by === 'score' ? set.scores : set.busy, limit, isShown(set, style))
    return { total, places: top.map((i) => ({ key: set.key(i), at: set.lngLat(i), group: groupOf(set.kinds[i], set.scores[i], style) })) }
  }

  /** Rings a place, or none. */
  highlight(at: [number, number] | null) {
    this.ring?.remove()
    if (!at) return
    const element = document.createElement('div')
    element.className = 'pointer-events-none size-8 rounded-full border-3 border-primary'
    this.ring = new Marker({ element }).setLngLat(at).addTo(this.map)
  }

  load(set: PointSet) {
    this.layer.set(set)
    this.identify(set)
  }

  /** Says which places the dots are, when they were drawn before that was known. */
  identify(set: PointSet) {
    this.set = set
    this.refresh()
  }

  /** Leaves the pointer alone while something else, such as drawing an area, needs it. */
  pause(on: boolean) {
    this.paused = on
  }

  restyle(style: DotStyle) {
    this.style = style
    this.layer.restyle(style)
    this.refresh()
  }

  /** The place under the pointer: icons and names first, they lie on top. */
  private hit({ point, lngLat }: Pointer): { i: number; named: boolean } | undefined {
    const zoom = this.map.getZoom()
    if (this.paused || !this.set || zoom < this.minZoom) return undefined
    const icon = this.named.at(point, this.set)
    if (icon !== undefined) return { i: icon, named: true }
    const [i] = placesNear(this.set, lngLat.lng, lngLat.lat, zoom, REACH, 1, isShown(this.set, this.style))
    return i === undefined ? undefined : { i, named: false }
  }

  /** That place first, then the others in the same building. */
  private stack(i: number): string[] {
    const { lngLat, key } = this.set!
    const [x, y] = lngLat(i)
    const near = placesNear(this.set!, x, y, 19, 40, MOST, isShown(this.set!, this.style))
    const same = near.filter((j) => j !== i && Math.abs(lngLat(j)[0] - x) < 2e-5 && Math.abs(lngLat(j)[1] - y) < 2e-5)
    return [i, ...same].slice(0, MOST).map(key)
  }

  /** The places under a click: usually one, or several that share a building. */
  at(pointer: Pointer): string[] {
    const hit = this.hit(pointer)
    return hit ? this.stack(hit.i) : []
  }

  /** Every place that is shown inside a box. */
  within([w, s, e, n]: Bounds): string[] {
    const { set } = this
    if (!set) return []
    const shown = isShown(set, this.style)
    const keys: string[] = []
    for (let i = 0; i < set.count; i++) {
      const [x, y] = set.lngLat(i)
      if (x >= w && x <= e && y >= s && y <= n && shown(i)) keys.push(set.key(i))
    }
    return keys
  }

  /** Shows a hand over dots that can be clicked and reports the one the pointer rests on. Returns the clean-up. */
  track(onHover: (dot: Hovered | null) => void) {
    const { map } = this
    let frame = 0
    let timer = 0
    let over: string | null = null
    const leave = () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      if (over !== null) onHover(null)
      over = null
    }
    const move = map.on('mousemove', (e) => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (map.getZoom() < this.minZoom) return leave()
        const hit = this.hit(e)
        map.getCanvas().style.cursor = hit ? 'pointer' : ''
        const key = hit ? this.set!.key(hit.i) : null
        if (key === over) return
        leave()
        over = key
        if (!hit || !key) return
        timer = window.setTimeout(() => {
          const { x, y } = map.project(this.set!.lngLat(hit.i))
          onHover({ key, others: this.stack(hit.i).length - 1, x, y, gap: (hit.named ? ICON : dotSize(map.getZoom())) / 2 + 6 })
        }, REST)
      })
    })
    const subscriptions = [move, map.on('mouseout', leave), map.on('movestart', leave), map.on('click', leave)]
    return () => { leave(); subscriptions.forEach((s) => s.unsubscribe()) }
  }
}
