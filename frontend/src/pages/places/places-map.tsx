import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query'
import { Marker } from 'maplibre-gl'
import { XIcon } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { belowLabels } from '@/components/map/basemap'
import { MapCanvas, type MapView } from '@/components/map/map-canvas'
import { PointsLayer } from '@/components/map/points-layer'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { api } from '@/lib/api'
import { placesNear, pointBounds, type PointSet } from '@/lib/geo'
import { num } from '@/lib/format'
import type { PlaceFilter } from '@/lib/types'
import { useFilters } from '@/store/filters'

const REACH = 9 // pixels around the pointer
const MOST = 25

/** Every place that matches the filters, on the map. Shares its filters and detail panel with the table. */
export default function PlacesMap({ filter }: { filter: PlaceFilter }) {
  const [view, setView] = useState<(MapView & { layer: PointsLayer }) | null>(null)
  const [stack, setStack] = useState<string[]>([])
  const selected = useFilters((s) => s.selected)
  const points = useQuery({
    queryKey: ['place-points', filter],
    queryFn: ({ signal }) => api.points(filter, signal),
    placeholderData: keepPreviousData,
    structuralSharing: false,
    gcTime: 60_000,
  })
  const latest = useRef<PointSet | undefined>(undefined)

  const onReady = useCallback(({ map, ink }: MapView) => {
    const layer = new PointsLayer('places', ink.green, ink.orange)
    map.addLayer(layer, belowLabels(map))
    let frame = 0
    map.on('mousemove', (e) => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const hit = latest.current && map.getZoom() > 9 && placesNear(latest.current, e.lngLat.lng, e.lngLat.lat, map.getZoom(), REACH, 1).length > 0
        map.getCanvas().style.cursor = hit ? 'pointer' : ''
      })
    })
    map.on('click', (e) => {
      const set = latest.current
      if (!set) return
      const zoom = map.getZoom()
      const near = placesNear(set, e.lngLat.lng, e.lngLat.lat, zoom, REACH, MOST)
      // far out one click covers whole streets, so offer a list only where the dots truly overlap
      const [x, y] = near.length ? set.lngLat(near[0]) : [0, 0]
      const same = zoom >= 16 ? near : near.filter((i) => Math.abs(set.lngLat(i)[0] - x) < 2e-5 && Math.abs(set.lngLat(i)[1] - y) < 2e-5)
      const keys = same.map(set.key)
      setStack(keys.length > 1 ? keys : [])
      useFilters.getState().select(keys.length === 1 ? keys[0] : null)
    })
    setView({ map, ink, layer })
    return () => { cancelAnimationFrame(frame); setView(null) }
  }, [])

  const fitted = useRef(false)
  useEffect(() => {
    latest.current = points.data
    if (!view || !points.data) return
    view.layer.set(points.data.positions)
    if (points.isPlaceholderData) return
    setStack([])
    const bounds = pointBounds(points.data)
    if (bounds) view.map.fitBounds(bounds, { padding: 50, maxZoom: 15, animate: fitted.current })
    fitted.current = true
  }, [view, points.data, points.isPlaceholderData])

  // the selected place, wherever it was picked: here, in the list or in the table
  const place = useQuery({ queryKey: ['places', 'detail', selected], queryFn: () => api.place(selected!), enabled: !!selected }).data
  useEffect(() => {
    if (!view || !selected || place?.key !== selected || place.lng === null || place.lat === null) return
    const at: [number, number] = [place.lng, place.lat]
    const dot = document.createElement('div')
    dot.className = 'size-5 rounded-full border-3 border-primary bg-primary/20 ring-2 ring-card'
    const marker = new Marker({ element: dot }).setLngLat(at).addTo(view.map)
    if (!view.map.getBounds().contains(at)) view.map.easeTo({ center: at, zoom: Math.max(15, view.map.getZoom()) })
    return () => { marker.remove() }
  }, [view, place, selected])

  return (
    <MapCanvas label="Map of places" onReady={onReady}>
      {points.isFetching && (
        <div className="absolute top-3 left-3 flex items-center gap-2 rounded-lg border bg-card/95 px-3 py-2 text-sm"><Spinner />Loading places…</div>
      )}
      {points.isError && <div className="absolute top-3 left-3 rounded-lg border bg-card/95 px-3 py-2 text-sm text-destructive">{points.error.message}</div>}
      {points.data?.count === 0 && !points.isFetching && (
        <div className="absolute top-3 left-3 rounded-lg border bg-card/95 px-3 py-2 text-sm">No places match these filters.</div>
      )}
      {stack.length > 0 && <Stack keys={stack} selected={selected} onClose={() => setStack([])} />}
    </MapCanvas>
  )
}

/** Several businesses on one spot, such as a mall or an office block. */
function Stack({ keys, selected, onClose }: { keys: string[]; selected: string | null; onClose: () => void }) {
  const places = useQueries({ queries: keys.map((key) => ({ queryKey: ['places', 'detail', key], queryFn: () => api.place(key) })) })
  return (
    <section aria-label="Places at this spot" className="absolute top-3 left-3 flex max-h-[70%] w-72 flex-col rounded-lg border bg-card">
      <header className="flex h-10 shrink-0 items-center justify-between border-b pr-1.5 pl-3 text-sm font-medium">
        {num(keys.length)}{keys.length === MOST && '+'} places at this spot
        <Button variant="ghost" size="icon-xs" aria-label="Close list" onClick={onClose}><XIcon /></Button>
      </header>
      <ul className="min-h-0 overflow-y-auto p-1.5">
        {places.map((p, i) => (
          <li key={keys[i]}>
            <button type="button" aria-pressed={selected === keys[i]} onClick={() => useFilters.getState().select(keys[i])}
              className="flex w-full flex-col rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-accent">
              <span className="w-full truncate">{p.data?.name ?? '…'}</span>
              <span className="w-full truncate text-xs text-muted-foreground">{p.data?.category ?? ''}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
