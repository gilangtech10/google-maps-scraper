import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query'
import { ListIcon, SquareDashedMousePointerIcon, XIcon } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MapCanvas, type MapView } from '@/components/map/map-canvas'
import { DotLegend } from '@/components/map/dot-legend'
import { HoverCard } from '@/components/map/hover-card'
import { usePin } from '@/components/map/pin'
import { MOST, PlaceDots } from '@/components/map/place-dots'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { placeQuery } from '@/hooks/queries'
import { api } from '@/lib/api'
import { pointBounds } from '@/lib/geo'
import { num } from '@/lib/format'
import type { PlaceFilter } from '@/lib/types'
import { useFilters } from '@/store/filters'
import { AreaBar, useArea } from './area'
import { PlaceList } from './place-list'

const NONE: number[] = []

/** Every place that matches the filters, on the map. Shares its filters and detail panel with the table. */
export default function PlacesMap({ filter: all, count, columns }: { filter: PlaceFilter; count: number | undefined; columns: string[] }) {
  const [view, setView] = useState<(MapView & { dots: PlaceDots }) | null>(null)
  // what the legend hides is hidden right here, and an area is only outlined, without loading the places again
  const hide = useFilters((s) => s.filter.hide_kinds) ?? NONE
  const min = useFilters((s) => s.filter.min_score) ?? 0
  const by = useFilters((s) => s.colour)
  const style = useMemo(() => ({ by, hide, min }), [by, hide, min])
  const filter = useMemo(() => ({ ...all, hide_kinds: undefined, min_score: undefined, box: undefined }), [all])
  const [stack, setStack] = useState<string[]>([])
  const selected = useFilters((s) => s.selected)
  const box = useFilters((s) => s.filter.box)
  const list = useFilters((s) => s.list)
  const [hovered, setHovered] = useState<string | null>(null)
  const [drawing, setDrawing] = useState(false)
  const isDrawing = useRef(drawing)
  useEffect(() => { isDrawing.current = drawing }, [drawing])
  useArea(view, box, drawing, useCallback((b) => {
    setDrawing(false)
    if (b) useFilters.getState().patch({ box: b })
  }, []))
  const points = useQuery({
    queryKey: ['place-points', filter],
    queryFn: ({ signal }) => api.points(filter, signal),
    placeholderData: keepPreviousData,
    structuralSharing: false,
    gcTime: 60_000,
  })

  const onReady = useCallback(({ map, ink }: MapView) => {
    const dots = new PlaceDots(map, ink, 0)
    map.on('click', (e) => {
      if (isDrawing.current) return
      const keys = dots.at(e)
      setStack(keys.length > 1 ? keys : [])
      useFilters.getState().select(keys.length === 1 ? keys[0] : null)
    })
    setView({ map, ink, dots })
    return () => setView(null)
  }, [])

  useEffect(() => view?.dots.restyle(style), [view, style])
  const fitted = useRef<string | null>(null) // the filter the view was last fitted to
  const single = useRef(selected !== null)
  const cameFor = useRef(selected) // opened to see this one place: start there instead of showing them all
  useEffect(() => {
    if (!view || !points.data) return
    view.dots.load(points.data)
    const wanted = JSON.stringify(filter)
    if (points.isPlaceholderData || fitted.current === wanted) return // the same places again, only fresher: leave the view alone
    setStack([])
    const bounds = pointBounds(points.data)
    if (bounds && (fitted.current || !single.current)) view.map.fitBounds(bounds, { padding: 50, maxZoom: 15, animate: !!fitted.current })
    fitted.current = wanted
  }, [view, points.data, points.isPlaceholderData, filter])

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
    <>
      {list && view && <PlaceList dots={view.dots} by={by} box={box} hovered={hovered} />}
      <MapCanvas label="Map of places" onReady={onReady}>
        <div className="absolute top-3 left-3 flex gap-2">
          <Button variant="outline" className="bg-card aria-pressed:border-primary dark:bg-card dark:aria-pressed:border-primary" aria-pressed={list} onClick={() => useFilters.getState().setList(!list)}>
            <ListIcon data-icon="inline-start" />List
          </Button>
          <Button variant="outline" className="bg-card aria-pressed:border-primary dark:bg-card dark:aria-pressed:border-primary" aria-pressed={drawing} onClick={() => setDrawing(!drawing)}>
            <SquareDashedMousePointerIcon data-icon="inline-start" />{drawing ? 'Drag over the map' : 'Select area'}
          </Button>
        </div>
        {view && box && !drawing && <AreaBar dots={view.dots} filter={all} box={box} count={count} columns={columns} onClear={() => useFilters.getState().patch({ box: undefined })} />}
        {points.isFetching && (
          <div className="absolute top-14 left-3 flex items-center gap-2 rounded-lg border bg-card/95 px-3 py-2 text-sm"><Spinner />Loading places…</div>
        )}
        {points.isError && <div className="absolute top-14 left-3 rounded-lg border bg-card/95 px-3 py-2 text-sm text-destructive">{points.error.message}</div>}
        {points.data?.count === 0 && !points.isFetching && (
          <div className="absolute top-14 left-3 rounded-lg border bg-card/95 px-3 py-2 text-sm">No places match these filters.</div>
        )}
        <div className="absolute right-3 bottom-8 rounded-lg border bg-card/95 px-3 py-2">
          <DotLegend scores style={style} onChange={(s) => {
            if (s.by !== by) useFilters.getState().setColour(s.by)
            else useFilters.getState().patch({ hide_kinds: s.hide, min_score: s.min })
          }} />
        </div>
        <HoverCard dots={view?.dots} onHover={setHovered} />
        {stack.length > 0 && <Stack keys={stack} selected={selected} onClose={() => setStack([])} />}
      </MapCanvas>
    </>
  )
}

/** Several businesses on one spot, such as a mall or an office block. */
function Stack({ keys, selected, onClose }: { keys: string[]; selected: string | null; onClose: () => void }) {
  const places = useQueries({ queries: keys.map((key) => placeQuery(key)) })
  return (
    <section aria-label="Places at this spot" className="absolute top-14 left-3 flex max-h-[70%] w-72 flex-col rounded-lg border bg-card">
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
