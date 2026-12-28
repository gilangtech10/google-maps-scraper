import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ExpandIcon, ZoomOutIcon } from 'lucide-react'
import type { PointLike } from 'maplibre-gl'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { belowLabels } from '@/components/map/basemap'
import { MapCanvas, type MapView } from '@/components/map/map-canvas'
import { KindLegend } from '@/components/map/kind-legend'
import { usePin } from '@/components/map/pin'
import { placesAt, trackDots } from '@/components/map/place-dots'
import { PointsLayer } from '@/components/map/points-layer'
import { addRegions, setRegions } from '@/components/map/region-layers'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { api } from '@/lib/api'
import { boundsOf, INDONESIA, type PointSet, type Shape, toGeoJson } from '@/lib/geo'
import { compact, num, plural } from '@/lib/format'
import { EMPTY, useFilters } from '@/store/filters'

// the page scrolls as usual; holding Ctrl zooms the map
const OPTIONS = { cooperativeGestures: true, locale: { 'CooperativeGesturesHandler.WindowsHelpText': 'Hold Ctrl and scroll to zoom the map' } }
const PADDING = { top: 96, bottom: 24, left: 24, right: 24 }
const BIGGEST = 20 // pixels
const DOTS = 6.5 // zoom at which the circles start to make way for the places themselves
const CLOSE = 8.5 // from here on a click means a place, before it a city

const oneDigit = (n: number) => { const unit = 10 ** Math.floor(Math.log10(n)); return Math.max(1, Math.round(n / unit) * unit) }

/** A circle per city, its area matching the number of places collected. Zoomed in, every place is a dot that can be clicked. */
export default function CoverageMap({ selected, onPick }: { selected: string | null; onPick: (keys: string[]) => void }) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const [view, setView] = useState<(MapView & { layer: PointsLayer }) | null>(null)
  const [hovered, setHovered] = useState<string | null>(null)
  const [zoom, setZoom] = useState({ dots: false, wanted: false }) // wanted: stays on, so the dots are fetched only once
  const shapes = useQuery({ queryKey: ['region-shapes', 'all-cities'], queryFn: ({ signal }) => api.shapes({ level: 1 }, signal), staleTime: 60_000 }).data
  const byCode = useMemo(() => new Map(shapes?.map((s) => [s.code, s])), [shapes])
  const most = useMemo(() => Math.max(10, ...(shapes?.map((s) => s.places) ?? [])), [shapes])
  const points = useQuery({
    queryKey: ['place-points', EMPTY], queryFn: ({ signal }) => api.points(EMPTY, signal), enabled: zoom.wanted, structuralSharing: false, gcTime: 60_000,
  })
  const latest = useRef<{ points?: PointSet; cities: Map<string, Shape> }>({ cities: new Map() })
  useEffect(() => { latest.current = { points: points.data, cities: byCode } }, [points.data, byCode])

  const onReady = useCallback(({ map, ink }: MapView) => {
    addRegions(map, ink, { color: ink.green, opacity: 0 }, false)
    map.setPaintProperty('region-line', 'line-opacity', 0.3)
    const layer = new PointsLayer('places', ink)
    map.addLayer(layer, belowLabels(map))
    map.setLayerZoomRange('places', DOTS, 24)
    const fade = (from: number) => ['interpolate', ['linear'], ['zoom'], DOTS, from, CLOSE, 0] as never
    map.addLayer({
      id: 'amount', type: 'circle', source: 'region-names', maxzoom: CLOSE, filter: ['>', ['get', 'places'], 0], layout: { 'circle-sort-key': ['-', ['get', 'places']] },
      paint: { 'circle-color': ink.green, 'circle-opacity': fade(0.45), 'circle-stroke-color': ink.green, 'circle-stroke-width': 1.25, 'circle-stroke-opacity': fade(1) },
    })
    // a circle can reach over its neighbours: pointing at it means its own city, not the land underneath
    const cityAt = (at: PointLike) => map.queryRenderedFeatures(at, { layers: ['amount', 'region-fill'] })[0]?.properties.code as string | undefined
    let outlined: string | null = null
    const outline = (code: string | null) => {
      if (code === outlined) return
      outlined = code
      map.setFilter('region-hover', ['==', ['get', 'code'], code ?? ''])
    }
    const point = (code: string | null) => {
      setHovered(code)
      outline(map.getZoom() < CLOSE ? code : null) // close up it would only cross the streets
    }
    map.on('mousemove', (e) => {
      const code = cityAt(e.point) ?? null
      point(code)
      if (map.getZoom() < CLOSE) map.getCanvas().style.cursor = code ? 'pointer' : ''
    })
    map.on('mouseout', () => point(null))
    const stopDots = trackDots(map, client, () => latest.current.points, CLOSE)
    const zoomed = () => {
      if (map.getZoom() >= CLOSE) outline(null)
      const dots = map.getZoom() >= DOTS
      setZoom((z) => (z.dots === dots ? z : { dots, wanted: z.wanted || dots }))
    }
    map.on('zoom', zoomed)
    zoomed()
    map.on('click', (e) => {
      if (map.getZoom() >= CLOSE) {
        const set = latest.current.points
        return onPick(set ? placesAt(set, e.lngLat.lng, e.lngLat.lat, map.getZoom()) : [])
      }
      const code = cityAt(e.point)
      const city = code && latest.current.cities.get(code)
      // the mainland only: far-off islands would put the middle of the map in the sea
      const main = city && [...city.rings].sort((a, b) => b[0].length - a[0].length).slice(0, 1)
      const camera = main && map.cameraForBounds(boundsOf([{ ...city, rings: main }])!, { padding: 30 })
      if (camera) map.easeTo({ center: camera.center, zoom: Math.max(CLOSE + 0.5, camera.zoom ?? 0), duration: 900 })
    })
    setView({ map, ink, layer })
    return () => { stopDots(); setView(null) }
  }, [client, onPick])

  useEffect(() => {
    if (!view || !shapes) return
    setRegions(view.map, toGeoJson(shapes))
    view.map.setPaintProperty('amount', 'circle-radius', ['max', 2, ['*', BIGGEST, ['sqrt', ['/', ['get', 'places'], most]]]] as never)
  }, [view, shapes, most])
  useEffect(() => {
    if (view && points.data) view.layer.set(points.data.positions, points.data.kinds)
  }, [view, points.data])
  usePin(view?.map, selected)

  const city: Shape | undefined = hovered ? byCode.get(hovered) : undefined
  return (
    <MapCanvas label="Map of cities and places" padding={PADDING} options={OPTIONS} onReady={onReady}>
      <div className="absolute top-3 right-14 flex gap-2">
        {zoom.dots && points.isFetching && <span className="flex items-center gap-2 rounded-lg border bg-card/95 px-3 text-sm"><Spinner />Loading places…</span>}
        {zoom.dots && (
          <Button size="sm" variant="outline" className="bg-card dark:bg-card" onClick={() => { onPick([]); view?.map.fitBounds(INDONESIA, { padding: PADDING }) }}>
            <ZoomOutIcon data-icon="inline-start" />All Indonesia
          </Button>
        )}
        <Button size="sm" variant="outline" className="bg-card dark:bg-card" onClick={() => { useFilters.getState().setView('map'); void navigate('/places') }}>
          <ExpandIcon data-icon="inline-start" />Full map
        </Button>
      </div>
      <div className="pointer-events-none absolute right-3 bottom-8 rounded-lg border bg-card/95 px-3 py-2 text-xs text-muted-foreground">
        {city && (
          <div className="flex min-w-36 flex-col text-sm">
            <span className="font-medium text-foreground">{city.name}</span>
            <span>{city.places ? plural(city.places, 'place') : 'Nothing collected yet'}</span>
            <span>{num(city.scanned)} of {plural(city.villages, 'village')} scanned</span>
          </div>
        )}
        {city && zoom.dots && <div className="my-2 border-t" />}
        {zoom.dots ? <KindLegend /> : !city && (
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
