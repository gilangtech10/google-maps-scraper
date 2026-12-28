import type { Map } from 'maplibre-gl'
import { placesNear, type PointSet } from '@/lib/geo'

const REACH = 9 // pixels around the pointer
export const MOST = 25

/** The places under a click, nearest first: usually one, or several that share a building. */
export function placesAt(set: PointSet, lng: number, lat: number, zoom: number): string[] {
  const near = placesNear(set, lng, lat, zoom, REACH, MOST)
  if (!near.length) return []
  // far out one click covers whole streets, so offer a list only where the dots truly overlap
  const [x, y] = set.lngLat(near[0])
  const same = zoom >= 16 ? near : near.filter((i) => Math.abs(set.lngLat(i)[0] - x) < 2e-5 && Math.abs(set.lngLat(i)[1] - y) < 2e-5)
  return same.map(set.key)
}

/** Shows a hand over dots that can be clicked. Returns the clean-up. */
export function trackDots(map: Map, latest: () => PointSet | undefined, minZoom: number) {
  let frame = 0
  const move = map.on('mousemove', (e) => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      if (map.getZoom() < minZoom) return
      const set = latest()
      const hit = set && placesNear(set, e.lngLat.lng, e.lngLat.lat, map.getZoom(), REACH, 1).length > 0
      map.getCanvas().style.cursor = hit ? 'pointer' : ''
    })
  })
  return () => { cancelAnimationFrame(frame); move.unsubscribe() }
}
