import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { Map } from 'maplibre-gl'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MapCanvas, type MapView } from '@/components/map/map-canvas'
import { addRegions, setRegions, trackHover } from '@/components/map/region-layers'
import { Spinner } from '@/components/ui/spinner'
import { api } from '@/lib/api'
import { boundsOf, type Bounds, levelAt, type Shape, snapBox, toGeoJson } from '@/lib/geo'
import { num, plural } from '@/lib/format'
import { tickOf, useSelection } from '@/store/selection'
import { useToggleRegion } from './use-toggle-region'

const WHAT = ['provinces', 'cities', 'districts', 'villages']

/** Click regions on the map to tick them. The closer you zoom, the finer the regions. */
export default function RegionMap() {
  const [view, setView] = useState<MapView | null>(null)
  const [area, setArea] = useState<{ level: number; box: Bounds }>({ level: 1, box: [-180, -90, 180, 90] })
  const [hovered, setHovered] = useState<string | null>(null)
  const counts = useSelection((s) => s.counts)
  const focus = useSelection((s) => s.focus)
  const toggle = useToggleRegion()

  const shapes = useQuery({
    queryKey: ['region-shapes', area.level, area.box.join()],
    queryFn: ({ signal }) => api.shapes(area, signal),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  })
  const byCode = useMemo(() => new globalThis.Map(shapes.data?.map((s) => [s.code, s])), [shapes.data])
  const latest = useRef(byCode)
  useEffect(() => {
    latest.current = byCode
  }, [byCode])

  const onReady = useCallback(({ map, ink }: MapView) => {
    const tick = ['coalesce', ['feature-state', 'tick'], 0]
    addRegions(map, ink, {
      color: ['case', ['>', tick, 0], ink.orange, ink.green] as never,
      opacity: ['case', ['==', tick, 2], 0.42, ['==', tick, 1], 0.18, ['*', 0.28, ['get', 'scanned']]] as never,
    })
    const look = () => {
      const level = levelAt(map.getZoom())
      const box = snapBox(map.getBounds().toArray().flat() as Bounds, level)
      setArea((old) => (old.level === level && old.box.join() === box.join() ? old : { level, box }))
    }
    look()
    map.on('moveend', look)
    const stopHover = trackHover(map, setHovered)
    map.on('click', 'region-fill', (e) => {
      const shape = latest.current.get(e.features?.[0]?.properties.code as string)
      if (shape) void toggle(shape)
    })
    setView({ map, ink })
    return () => { stopHover(); setView(null) }
  }, [toggle])

  useEffect(() => {
    if (view && shapes.data) setRegions(view.map, toGeoJson(shapes.data))
  }, [view, shapes.data])
  useEffect(() => {
    if (view && shapes.data) paintTicks(view.map, shapes.data, counts)
  }, [view, shapes.data, counts])

  // a region picked in the search box
  useEffect(() => {
    if (!view || !focus) return
    let alive = true
    void api.shapes({ code: focus }).then((s) => {
      const bounds = boundsOf(s)
      if (alive && bounds) view.map.fitBounds(bounds, { padding: 60, maxZoom: 14 })
      if (alive) useSelection.setState({ focus: null })
    }, () => {})
    return () => { alive = false }
  }, [view, focus])

  const region = hovered ? byCode.get(hovered) : undefined
  return (
    <MapCanvas label="Map of regions. Click a region to select it." labels={false} onReady={onReady}>
      <div className="pointer-events-none absolute top-3 left-3 flex w-64 flex-col gap-1 rounded-lg border bg-card/95 p-3 text-sm">
        {region ? <RegionInfo region={region} ticked={tickOf(region, counts)} /> : (
          <>
            <span className="flex items-center gap-2 font-medium">Picking {WHAT[area.level]}{shapes.isFetching && <Spinner />}</span>
            <span className="text-muted-foreground">{area.level === 3 ? 'Zoom out for districts and cities.' : `Zoom in to pick ${WHAT[area.level + 1]}.`}</span>
          </>
        )}
      </div>
      <ul className="pointer-events-none absolute bottom-10 left-3 flex gap-4 rounded-md border bg-card/95 px-3 py-1.5 text-xs text-muted-foreground">
        <li className="flex items-center gap-1.5"><span className="size-2.5 rounded-xs bg-primary" />Selected</li>
        <li className="flex items-center gap-1.5"><span className="size-2.5 rounded-xs bg-success" />Already scanned</li>
      </ul>
    </MapCanvas>
  )
}

function RegionInfo({ region: r, ticked }: { region: Shape; ticked: 'none' | 'some' | 'all' }) {
  return (
    <>
      <span className="font-medium">{r.name}</span>
      <span className="text-muted-foreground">
        {r.level < 3 && `${plural(r.villages, 'village')}, `}
        {r.scanned === 0 ? 'not scanned yet' : r.level === 3 ? 'scanned' : `${num(r.scanned)} scanned`}
        {r.places > 0 && `, ${plural(r.places, 'place')}`}
      </span>
      <span className="text-muted-foreground">Click to {ticked === 'all' ? 'remove' : 'select'}</span>
    </>
  )
}

function paintTicks(map: Map, shapes: Shape[], counts: globalThis.Map<string, number>) {
  for (const s of shapes) {
    const tick = tickOf(s, counts)
    map.setFeatureState({ source: 'regions', id: s.code }, { tick: tick === 'all' ? 2 : tick === 'some' ? 1 : 0 })
  }
}
