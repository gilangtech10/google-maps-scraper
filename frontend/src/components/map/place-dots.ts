import type { LngLat, Map } from 'maplibre-gl'
import { type DotStyle, EVERYTHING, isShown } from '@/lib/dots'
import { placesNear, type PointSet } from '@/lib/geo'
import { belowLabels, type Ink } from './basemap'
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

/** The places on one map: draws them, and knows which one is under the pointer. */
export class PlaceDots {
  readonly map: Map
  readonly layer: PointsLayer
  private minZoom: number
  private set?: PointSet
  private style = EVERYTHING

  constructor(map: Map, ink: Ink, minZoom: number) {
    this.map = map
    this.minZoom = minZoom
    this.layer = new PointsLayer('places', ink)
    map.addLayer(this.layer, belowLabels(map))
  }

  load(set: PointSet) {
    this.layer.set(set.positions, set.kinds)
    this.identify(set)
  }

  /** Says which places the dots are, when they were drawn before that was known. */
  identify(set: PointSet) {
    this.set = set
  }

  restyle(style: DotStyle) {
    this.style = style
    this.layer.restyle(style)
  }

  private near(at: LngLat, limit: number): number[] {
    const zoom = this.map.getZoom()
    if (!this.set || zoom < this.minZoom) return []
    return placesNear(this.set, at.lng, at.lat, zoom, Math.max(REACH, dotSize(zoom) / 2), limit, isShown(this.set, this.style))
  }

  /** The places under a click, nearest first: usually one, or several that share a building. */
  at(point: LngLat): string[] {
    const near = this.near(point, MOST)
    if (!near.length) return []
    const { lngLat, key } = this.set!
    // offer a list only where the dots truly overlap: far out one click covers whole streets, close up the icons are wide
    const [x, y] = lngLat(near[0])
    return near.filter((i) => Math.abs(lngLat(i)[0] - x) < 2e-5 && Math.abs(lngLat(i)[1] - y) < 2e-5).map(key)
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
        const hit = this.near(e.lngLat, 1)[0]
        map.getCanvas().style.cursor = hit === undefined ? '' : 'pointer'
        const key = hit === undefined ? null : this.set!.key(hit)
        if (key === over) return
        leave()
        over = key
        if (!key) return
        timer = window.setTimeout(() => {
          const { x, y } = map.project(this.set!.lngLat(hit))
          onHover({ key, others: this.at(e.lngLat).length - 1, x, y, gap: dotSize(map.getZoom()) / 2 + 6 })
        }, REST)
      })
    })
    const subscriptions = [move, map.on('mouseout', leave), map.on('movestart', leave), map.on('click', leave)]
    return () => { leave(); subscriptions.forEach((s) => s.unsubscribe()) }
  }
}
