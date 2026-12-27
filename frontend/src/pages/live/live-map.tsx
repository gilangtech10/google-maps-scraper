import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { belowLabels } from '@/components/map/basemap'
import { MapCanvas, type MapView } from '@/components/map/map-canvas'
import { PointsLayer } from '@/components/map/points-layer'
import { addRegions, setRegions, trackHover } from '@/components/map/region-layers'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/api'
import { boundsOf, project, toGeoJson } from '@/lib/geo'
import { plural } from '@/lib/format'
import type { JobArea, QueryEvent } from '@/lib/types'
import { useLive } from '@/store/live'

const STATE = { pending: 0, running: 1, saturated: 2, completed: 2 }

/** The job's villages on a real map. New places drop in as they are found. */
export default function LiveMap({ jobId, areas }: { jobId: number; areas: JobArea[] | undefined }) {
  const [view, setView] = useState<(MapView & { points: PointsLayer }) | null>(null)
  const [hovered, setHovered] = useState<string | null>(null)
  const shapes = useQuery({ queryKey: ['job-shapes', jobId], queryFn: () => api.jobShapes(jobId), staleTime: Infinity }).data
  const bounds = useMemo(() => shapes && boundsOf(shapes), [shapes])

  const onReady = useCallback(({ map, ink }: MapView) => {
    const state = ['coalesce', ['feature-state', 'state'], 0]
    addRegions(map, ink, {
      color: ['case', ['==', state, 1], ink.orange, ink.green] as never,
      opacity: ['match', state, 1, 0.22, 2, 0.16, 0] as never,
    }, false)
    const points = new PointsLayer('places', ink.green, ink.orange)
    map.addLayer(points, belowLabels(map))
    const stop = trackHover(map, setHovered)
    setView({ map, ink, points })
    return () => { stop(); setView(null) }
  }, [])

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
    const waiting: Float32Array[] = []
    let loaded = false
    api.points({ job_id: jobId, hide_closed: false }).then((p) => p.positions, () => new Float32Array(0)).then((positions) => {
      if (!alive) return
      view.points.set(positions)
      loaded = true
      waiting.forEach((w) => view.points.add(w))
    })
    const stop = useLive.subscribe(({ queries }) => {
      const fresh = queries.slice(last ? queries.lastIndexOf(last) + 1 : 0)
      if (!fresh.length) return
      last = fresh.at(-1)
      const found = fresh.flatMap((q) => q.points)
      if (!found.length) return
      const positions = new Float32Array(found.length * 4)
      found.forEach(([lng, lat], i) => project(lng, lat, positions, i * 4))
      if (loaded) view.points.add(positions)
      else waiting.push(positions)
    })
    return () => { alive = false; stop() }
  }, [view, jobId])

  const area = hovered ? areas?.find((a) => a.code === hovered) : undefined
  if (!bounds) return <div className="flex-1 p-5"><Skeleton className="h-full" /></div>
  return (
    <MapCanvas label="Map of the villages in this job" bounds={bounds} onReady={onReady}>
      {area && (
        <div className="pointer-events-none absolute top-3 left-3 rounded-lg border bg-card/95 px-3 py-2 text-sm">
          <div className="font-medium">{area.name}</div>
          <div className="text-muted-foreground">{plural(area.found, 'place')}, {plural(area.queries, 'query', 'queries')}</div>
        </div>
      )}
    </MapCanvas>
  )
}
