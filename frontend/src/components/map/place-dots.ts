import type { Map } from 'maplibre-gl'
import { placesNear, type PointSet } from '@/lib/geo'
import { dotSize } from './points-layer'

const REACH = 9 // pixels around the pointer, at least
const REST = 90 // milliseconds the pointer stays on a dot before it counts
export const MOST = 25
const reach = (zoom: number) => Math.max(REACH, dotSize(zoom) / 2)

/** The places under a click, nearest first: usually one, or several that share a building. */
export function placesAt(set: PointSet, lng: number, lat: number, zoom: number): string[] {
  const near = placesNear(set, lng, lat, zoom, reach(zoom), MOST)
  if (!near.length) return []
  // offer a list only where the dots truly overlap: far out one click covers whole streets, close up the icons are wide
  const [x, y] = set.lngLat(near[0])
  return near.filter((i) => Math.abs(set.lngLat(i)[0] - x) < 2e-5 && Math.abs(set.lngLat(i)[1] - y) < 2e-5).map(set.key)
}

export interface Hovered {
  key: string
  others: number // more places on the same spot
  x: number // the middle of the dot, in pixels from the corner of the map
  y: number
  gap: number // from there to the edge of the dot
}

/** Shows a hand over dots that can be clicked and reports the one the pointer rests on. Returns the clean-up. */
export function trackDots(map: Map, latest: () => PointSet | undefined, minZoom: number, onHover: (dot: Hovered | null) => void) {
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
      const zoom = map.getZoom()
      if (zoom < minZoom) return leave()
      const set = latest()
      const hit = set ? placesNear(set, e.lngLat.lng, e.lngLat.lat, zoom, reach(zoom), 1)[0] : undefined
      map.getCanvas().style.cursor = hit === undefined ? '' : 'pointer'
      const key = set && hit !== undefined ? set.key(hit) : null
      if (key === over) return
      leave()
      over = key
      if (!key) return
      timer = window.setTimeout(() => {
        const at = set!.lngLat(hit!)
        const { x, y } = map.project(at)
        onHover({ key, others: placesAt(set!, ...at, zoom).length - 1, x, y, gap: dotSize(zoom) / 2 + 6 })
      }, REST)
    })
  })
  const subscriptions = [move, map.on('mouseout', leave), map.on('movestart', leave), map.on('click', leave)]
  return () => { leave(); subscriptions.forEach((s) => s.unsubscribe()) }
}
