import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MapCanvas, type MapView } from '@/components/map/map-canvas'
import { HoverCard } from '@/components/map/hover-card'
import { KindLegend } from '@/components/map/kind-legend'
import { usePin } from '@/components/map/pin'
import { PlaceDots } from '@/components/map/place-dots'
import { addRegions, setRegions, trackHover } from '@/components/map/region-layers'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/api'
import { EVERYTHING } from '@/lib/dots'
import { boundsOf, project, toGeoJson } from '@/lib/geo'
import { plural } from '@/lib/format'
import type { JobArea, QueryEvent } from '@/lib/types'
import { useLive } from '@/store/live'

const STATE = { pending: 0, running: 1, saturated: 2, completed: 2 }

/** The job's villages on a real map. New places drop in as they are found. */
export default function LiveMap({ jobId, areas, selected, onPick }: {
  jobId: number; areas: JobArea[] | undefined; selected: string | null; onPick: (keys: string[]) => void
}) {
  const [view, setView] = useState<(MapView & { dots: PlaceDots }) | null>(null)
  const [style, setStyle] = useState(EVERYTHING)
  const [hovered, setHovered] = useState<string | null>(null)
  const shapes = useQuery({ queryKey: ['job-shapes', jobId], queryFn: () => api.jobShapes(jobId), staleTime: Infinity }).data
  const stale = useRef(true) // there are dots of which the place is not known yet
  const bounds = useMemo(() => shapes && boundsOf(shapes), [shapes])

  const onReady = useCallback(({ map, ink }: MapView) => {
    const state = ['coalesce', ['feature-state', 'state'], 0]
    addRegions(map, ink, {
      color: ['case', ['==', state, 1], ink.orange, ink.green] as never,
      opacity: ['match', state, 1, 0.22, 2, 0.16, 0] as never,
    }, false)
    const dots = new PlaceDots(map, ink, 0)
    const stopHover = trackHover(map, setHovered)
    // new dots arrive without their identity: ask for it only when somebody looks around, or the job is done
    const identify = async () => {
      if (!stale.current) return
      stale.current = false
      await api.points({ job_id: jobId, hide_closed: false }).then((set) => dots.identify(set), () => { stale.current = true })
    }
    map.on('click', (e) => void identify().then(() => onPick(dots.at(e))))
    map.on('moveend', () => void identify())
    const stopWaiting = useLive.subscribe((now, before) => { if (now.outcome && now.outcome !== before.outcome) void identify() })
    setView({ map, ink, dots })
    return () => { stopHover(); stopWaiting(); setView(null) }
  }, [jobId, onPick])
  usePin(view?.map, selected)
  useEffect(() => view?.dots.restyle(style), [view, style])

  useEffect(() => {
    if (view && shapes) setRegions(view.map, toGeoJson(shapes))
  }, [view, shapes])
  useEffect(() => {
    if (!view || !shapes) return
    for (const a of areas ?? []) view.map.setFeatureState({ source: 'regions', id: a.code }, { state: STATE[a.status] })
  }, [view, shapes, areas])

  // what the job found before this map opened, then everything that comes in after it
  useEffect(() => {
    if (!view) return
    let alive = true
    let last: QueryEvent | undefined = useLive.getState().queries.at(-1)
    const waiting: [Float32Array, number[]][] = []
    let loaded = false
    api.points({ job_id: jobId, hide_closed: false }).then((set) => {
      if (!alive) return
      stale.current = waiting.length > 0
      view.dots.load(set)
    }, () => {}).then(() => {
      if (!alive) return
      loaded = true
      waiting.forEach((w) => view.dots.layer.add(...w))
    })
    const stop = useLive.subscribe(({ queries }) => {
      const fresh = queries.slice(last ? queries.lastIndexOf(last) + 1 : 0)
      if (!fresh.length) return
      last = fresh.at(-1)
      const found = fresh.flatMap((q) => q.points)
      if (!found.length) return
      stale.current = true
      const positions = new Float32Array(found.length * 4)
      found.forEach(([lng, lat], i) => project(lng, lat, positions, i * 4))
      const kinds = found.map(([, , kind]) => kind)
      if (loaded) view.dots.layer.add(positions, kinds)
      else waiting.push([positions, kinds])
    })
    return () => { alive = false; stop() }
  }, [view, jobId])

  const area = hovered ? areas?.find((a) => a.code === hovered) : undefined
  if (!bounds) return <div className="flex-1 p-5"><Skeleton className="h-full" /></div>
  return (
    <MapCanvas label="Map of the villages in this job" bounds={bounds} onReady={onReady}>
      <HoverCard dots={view?.dots} />
      <div className="absolute right-3 bottom-8 rounded-lg border bg-card/95 px-3 py-2"><KindLegend style={style} onChange={setStyle} /></div>
      {area && (
        <div className="pointer-events-none absolute top-3 left-3 rounded-lg border bg-card/95 px-3 py-2 text-sm">
          <div className="font-medium">{area.name}</div>
          <div className="text-muted-foreground">{plural(area.found, 'place')}, {plural(area.queries, 'query', 'queries')}</div>
        </div>
      )}
    </MapCanvas>
  )
}
