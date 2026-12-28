import type { GeoJSONSource, MapMouseEvent } from 'maplibre-gl'
import { TargetIcon, XIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import type { MapView } from '@/components/map/map-canvas'
import type { PlaceDots } from '@/components/map/place-dots'
import { Confirm } from '@/components/confirm'
import { Button } from '@/components/ui/button'
import { useChangeLeads } from '@/hooks/queries'
import type { Bounds } from '@/lib/geo'
import { num, plural } from '@/lib/format'
import type { PlaceFilter } from '@/lib/types'
import { ExportMenu } from './export-menu'

const SOURCE = 'area'
const SMALL = 6 // pixels: a click rather than a drag
const MOST = 500 // leads at once

const outline = (box: Bounds | undefined) => {
  const [w, s, e, n] = box ?? [0, 0, 0, 0]
  return {
    type: 'FeatureCollection' as const,
    features: box ? [{ type: 'Feature' as const, properties: {}, geometry: { type: 'Polygon' as const, coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] } }] : [],
  }
}

/** Shows the chosen area, and while `drawing` lets the user drag a new one. */
export function useArea(view: (MapView & { dots: PlaceDots }) | null, box: Bounds | undefined, drawing: boolean, onDone: (box: Bounds | null) => void) {
  useEffect(() => {
    if (!view) return
    const { map, ink } = view
    map.addSource(SOURCE, { type: 'geojson', data: outline(undefined) })
    map.addLayer({ id: 'area-fill', type: 'fill', source: SOURCE, paint: { 'fill-color': ink.orange, 'fill-opacity': 0.1 } })
    map.addLayer({ id: 'area-line', type: 'line', source: SOURCE, paint: { 'line-color': ink.orange, 'line-width': 2 } })
  }, [view])
  useEffect(() => { view?.map.getSource<GeoJSONSource>(SOURCE)?.setData(outline(box)) }, [view, box])

  useEffect(() => {
    if (!view || !drawing) return
    const { map, dots } = view
    const holder = map.getCanvasContainer()
    const show = (b: Bounds | undefined) => map.getSource<GeoJSONSource>(SOURCE)?.setData(outline(b))
    let start: MapMouseEvent | null = null
    const between = (a: MapMouseEvent, b: MapMouseEvent): Bounds =>
      [Math.min(a.lngLat.lng, b.lngLat.lng), Math.min(a.lngLat.lat, b.lngLat.lat), Math.max(a.lngLat.lng, b.lngLat.lng), Math.max(a.lngLat.lat, b.lngLat.lat)]
    const subscriptions = [
      map.on('mousedown', (e) => { start = e }),
      map.on('mousemove', (e) => { if (start) show(between(start, e)) }),
      map.on('mouseup', (e) => {
        if (start && Math.max(Math.abs(e.point.x - start.point.x), Math.abs(e.point.y - start.point.y)) > SMALL) onDone(between(start, e))
        start = null
      }),
    ]
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onDone(null) }
    window.addEventListener('keydown', key)
    map.dragPan.disable()
    dots.pause(true)
    holder.style.cursor = 'crosshair'
    show(undefined)
    return () => {
      subscriptions.forEach((s) => s.unsubscribe())
      window.removeEventListener('keydown', key)
      map.dragPan.enable()
      dots.pause(false)
      holder.style.cursor = ''
      show(box) // back to the last one when nothing was drawn
    }
  }, [view, drawing, onDone, box])
}

/** What can be done with everything inside the area. */
export function AreaBar({ dots, filter, box, count, columns, onClear }: {
  dots: PlaceDots; filter: PlaceFilter; box: Bounds; count: number | undefined; columns: string[]; onClear: () => void
}) {
  const change = useChangeLeads()
  const [keys, setKeys] = useState<string[] | null>(null)
  const tooMany = (count ?? 0) > MOST
  return (
    <section aria-label="Chosen area" className="absolute top-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-lg border bg-card py-1.5 pr-1.5 pl-4 text-sm whitespace-nowrap shadow-md">
      <span className="mr-2 font-medium tabular-nums" aria-live="polite">{count === undefined ? 'Counting…' : `${plural(count, 'place')} in this area`}</span>
      <Button variant="outline" disabled={!count || tooMany || change.isPending}
        onClick={() => setKeys(dots.within(box))}><TargetIcon data-icon="inline-start" />Add to leads{tooMany && ` (${num(MOST)} at most)`}</Button>
      <ExportMenu filter={filter} columns={columns} count={count} />
      <Button variant="ghost" size="icon-sm" aria-label="Clear area" onClick={onClear}><XIcon /></Button>
      <Confirm open={!!keys} onOpenChange={(open) => !open && setKeys(null)} title={`Add ${plural(keys?.length ?? 0, 'place')} to your leads?`}
        description="They start as new leads. Places that are already in your leads stay as they are." action="Add to leads"
        onConfirm={() => keys && change.mutate({ add: keys }, { onSuccess: () => toast.success(`${plural(keys.length, 'place')} from this area ${keys.length === 1 ? 'is' : 'are'} in your leads`) })} />
    </section>
  )
}
