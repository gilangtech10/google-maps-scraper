import type { QueryClient } from '@tanstack/react-query'
import { type Map, Marker } from 'maplibre-gl'
import { placeQuery } from '@/hooks/queries'
import { dec } from '@/lib/format'
import { placesNear, type PointSet } from '@/lib/geo'
import { dotSize } from './points-layer'

const REACH = 9 // pixels around the pointer, at least
const NAME_AFTER = 90 // milliseconds of rest before the name is looked up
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

/** Shows a hand and the name over dots that can be clicked. Returns the clean-up. */
export function trackDots(map: Map, client: QueryClient, latest: () => PointSet | undefined, minZoom: number) {
  let frame = 0
  let timer = 0
  let over: string | null = null
  const element = document.createElement('div')
  element.className = 'pointer-events-none z-10 max-w-64 rounded-md border bg-popover px-2.5 py-1.5 text-sm text-popover-foreground shadow-md'
  const label = new Marker({ element, anchor: 'bottom' })

  const show = async (set: PointSet, i: number, key: string) => {
    const place = await client.fetchQuery(placeQuery(key)).catch(() => null)
    if (!place || over !== key) return
    const name = document.createElement('div')
    name.className = 'truncate font-medium'
    name.textContent = place.name
    const note = document.createElement('div')
    note.className = 'truncate text-xs text-muted-foreground'
    note.textContent = [place.category, place.rating !== null && `★ ${dec(place.rating)}`].filter(Boolean).join('  ')
    element.replaceChildren(name, note)
    label.setOffset([0, -dotSize(map.getZoom()) / 2 - 6]).setLngLat(set.lngLat(i)).addTo(map)
  }
  const leave = () => {
    cancelAnimationFrame(frame)
    clearTimeout(timer)
    over = null
    label.remove()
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
      if (key) timer = window.setTimeout(() => void show(set!, hit!, key), NAME_AFTER)
    })
  })
  const subscriptions = [move, map.on('mouseout', leave), map.on('zoomstart', leave), map.on('click', leave)]
  return () => { leave(); subscriptions.forEach((s) => s.unsubscribe()) }
}
