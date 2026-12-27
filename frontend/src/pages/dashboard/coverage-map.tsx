import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { MapCanvas, type MapView } from '@/components/map/map-canvas'
import { addRegions, setRegions, trackHover } from '@/components/map/region-layers'
import { api } from '@/lib/api'
import { type Shape, toGeoJson } from '@/lib/geo'
import { compact, num, plural } from '@/lib/format'
import { useSelection } from '@/store/selection'

const OPTIONS = { scrollZoom: false }
const PADDING = { top: 96, bottom: 24, left: 24, right: 24 }
const BIGGEST = 20 // pixels

const oneDigit = (n: number) => { const unit = 10 ** Math.floor(Math.log10(n)); return Math.max(1, Math.round(n / unit) * unit) }

/** A circle per city, its area matching the number of places collected. Drawn from local outlines, so it works offline. */
export default function CoverageMap() {
  const navigate = useNavigate()
  const [view, setView] = useState<MapView | null>(null)
  const [hovered, setHovered] = useState<string | null>(null)
  const shapes = useQuery({ queryKey: ['region-shapes', 'all-cities'], queryFn: ({ signal }) => api.shapes({ level: 1 }, signal), staleTime: 60_000 }).data
  const byCode = useMemo(() => new Map(shapes?.map((s) => [s.code, s])), [shapes])
  const most = useMemo(() => Math.max(10, ...(shapes?.map((s) => s.places) ?? [])), [shapes])

  const onReady = useCallback(({ map, ink }: MapView) => {
    addRegions(map, ink, { color: ink.green, opacity: 0 }, false)
    map.setPaintProperty('region-line', 'line-opacity', 0.3)
    map.addLayer({
      id: 'amount', type: 'circle', source: 'region-names', filter: ['>', ['get', 'places'], 0], layout: { 'circle-sort-key': ['-', ['get', 'places']] },
      paint: { 'circle-color': ink.green, 'circle-opacity': 0.45, 'circle-stroke-color': ink.green, 'circle-stroke-width': 1.25 },
    })
    const stop = trackHover(map, setHovered)
    map.on('click', 'region-fill', (e) => {
      const code = e.features?.[0]?.properties.code as string
      useSelection.getState().open([code.slice(0, 2), code], code)
      useSelection.getState().setView('map')
      void navigate('/scan')
    })
    setView({ map, ink })
    return () => { stop(); setView(null) }
  }, [navigate])

  useEffect(() => {
    if (!view || !shapes) return
    setRegions(view.map, toGeoJson(shapes))
    view.map.setPaintProperty('amount', 'circle-radius', ['max', 2, ['*', BIGGEST, ['sqrt', ['/', ['get', 'places'], most]]]] as never)
  }, [view, shapes, most])

  const city: Shape | undefined = hovered ? byCode.get(hovered) : undefined
  return (
    <MapCanvas label="Map of cities by number of places" padding={PADDING} streets={false} labels={false} options={OPTIONS} onReady={onReady}>
      <div className="pointer-events-none absolute right-3 bottom-3 rounded-lg border bg-card/95 px-3 py-2 text-xs text-muted-foreground">
        {city ? (
          <div className="flex min-w-36 flex-col text-sm">
            <span className="font-medium text-foreground">{city.name}</span>
            <span>{city.places ? plural(city.places, 'place') : 'Nothing collected yet'}</span>
            <span>{num(city.scanned)} of {plural(city.villages, 'village')} scanned</span>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            Places per city
            {[oneDigit(most / 20), most].map((n) => (
              <span key={n} className="flex items-center gap-1.5 tabular-nums">
                <span className="rounded-full border border-success bg-success/45" style={{ width: 2 * BIGGEST * Math.sqrt(n / most), aspectRatio: 1 }} />{compact(n)}
              </span>
            ))}
          </div>
        )}
      </div>
    </MapCanvas>
  )
}
