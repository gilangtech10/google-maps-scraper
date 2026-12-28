import { keepPreviousData, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { XIcon } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { belowLabels } from '@/components/map/basemap'
import { MapCanvas, type MapView } from '@/components/map/map-canvas'
import { KindLegend } from '@/components/map/kind-legend'
import { usePin } from '@/components/map/pin'
import { MOST, placesAt, trackDots } from '@/components/map/place-dots'
import { PointsLayer } from '@/components/map/points-layer'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { placeQuery } from '@/hooks/queries'
import { api } from '@/lib/api'
import { pointBounds, type PointSet } from '@/lib/geo'
import { num } from '@/lib/format'
import type { PlaceFilter } from '@/lib/types'
import { useFilters } from '@/store/filters'

/** Every place that matches the filters, on the map. Shares its filters and detail panel with the table. */
export default function PlacesMap({ filter }: { filter: PlaceFilter }) {
  const client = useQueryClient()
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
    const layer = new PointsLayer('places', ink)
    map.addLayer(layer, belowLabels(map))
    const stop = trackDots(map, client, () => latest.current, 9)
    map.on('click', (e) => {
      const set = latest.current
      if (!set) return
      const keys = placesAt(set, e.lngLat.lng, e.lngLat.lat, map.getZoom())
      setStack(keys.length > 1 ? keys : [])
      useFilters.getState().select(keys.length === 1 ? keys[0] : null)
    })
    setView({ map, ink, layer })
    return () => { stop(); setView(null) }
  }, [client])

  const fitted = useRef(false)
  const single = useRef(selected !== null)
  const cameFor = useRef(selected) // opened to see this one place: start there instead of showing them all
  useEffect(() => {
    latest.current = points.data
    if (!view || !points.data) return
    view.layer.set(points.data.positions, points.data.kinds)
    if (points.isPlaceholderData) return
    setStack([])
    const bounds = pointBounds(points.data)
    if (bounds && (fitted.current || !single.current)) view.map.fitBounds(bounds, { padding: 50, maxZoom: 15, animate: fitted.current })
    fitted.current = true
  }, [view, points.data, points.isPlaceholderData])

  // the selected place, wherever it was picked: here, in the list or in the table
  const place = usePin(view?.map, selected, false)
  useEffect(() => {
    if (!view || !selected || place?.key !== selected || place.lng === null || place.lat === null) return
    const at: [number, number] = [place.lng, place.lat]
    if (cameFor.current === selected) view.map.jumpTo({ center: at, zoom: 15 })
    else if (!view.map.getBounds().contains(at)) view.map.easeTo({ center: at, zoom: Math.max(15, view.map.getZoom()) })
    cameFor.current = null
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
      <div className="pointer-events-none absolute right-3 bottom-8 rounded-lg border bg-card/95 px-3 py-2"><KindLegend /></div>
      {stack.length > 0 && <Stack keys={stack} selected={selected} onClose={() => setStack([])} />}
    </MapCanvas>
  )
}

/** Several businesses on one spot, such as a mall or an office block. */
function Stack({ keys, selected, onClose }: { keys: string[]; selected: string | null; onClose: () => void }) {
  const places = useQueries({ queries: keys.map((key) => placeQuery(key)) })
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
